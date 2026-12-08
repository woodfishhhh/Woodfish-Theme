import * as fs from 'fs';
import * as path from 'path';
import { RISK_TEXT_SHA256 } from '../cli/consent';
import { isDebugPortAlive } from '../cdp/http';
import { loadSettings, readWatcherStateResult, writeJson } from '../store';
import { CodexInstallation, CodexPlatform, CodexRuntimeState } from '../platform';
import {
  ProcessProbe,
  buildDaemonState,
  checkPidSignal,
  decideDaemonStartup,
  decideProcessStop,
  isVerifiedWoodfishProcess,
  readDaemonStateFile,
  verifyRecordedProcess,
} from '../platform/processIdentity';
import {
  CommandContext,
  CommandError,
  EXIT,
  getProcessProbe,
  installPrivateCopy,
  isProcessAlive,
  terminateProcess,
} from './context';
import {
  ensureConsent,
  requireInstallation,
  runWatcher,
  startCodexWithPort,
  waitForExit,
} from './inject';

export const FRESH_START_SECONDS = 90;
export const PORT_STARTUP_SECONDS = 45;
const POLL_MS = 2000;
export const IDLE_WATCH_POLL_MS = 15000;
export const LEAVE_REVERIFY_MS = 90000;
export const WATCHER_VERIFY_CACHE_MS = 30000;
export const MAX_LOG_BYTES = 1024 * 1024;
const LOG_STAT_CHECK_INTERVAL = 16;

export type DaemonAction = 'idle' | 'attach' | 'wait' | 'restart' | 'leave';

export interface DaemonObservation {
  running: boolean;
  mainPid: number | null;
  ageSeconds: number | null;
  debugPortAlive: boolean;
  portRequested: boolean;
  otherWatcherAlive: boolean;
  handledPid: number | null;
}

export function decideDaemonAction(seen: DaemonObservation): DaemonAction {
  if (!seen.running || seen.mainPid === null) return 'idle';
  if (seen.debugPortAlive) return seen.otherWatcherAlive ? 'wait' : 'attach';
  if (seen.portRequested && seen.ageSeconds !== null && seen.ageSeconds <= PORT_STARTUP_SECONDS) {
    return 'wait';
  }
  if (seen.mainPid === seen.handledPid) return 'leave';
  return seen.ageSeconds !== null && seen.ageSeconds <= FRESH_START_SECONDS ? 'restart' : 'leave';
}

export interface DaemonLogFs {
  mkdirSync: typeof fs.mkdirSync;
  statSync: typeof fs.statSync;
  renameSync: typeof fs.renameSync;
  truncateSync: typeof fs.truncateSync;
  rmSync: typeof fs.rmSync;
  appendFileSync: typeof fs.appendFileSync;
}

export function createDaemonLogger(
  logFile: string,
  maxBytes = MAX_LOG_BYTES,
  fsOps: DaemonLogFs = fs
): (message: string) => void {
  fsOps.mkdirSync(path.dirname(logFile), { recursive: true });
  let estimatedBytes = 0;
  let writesSinceCheck = 0;

  const rotateIfNeeded = (incoming: number): void => {
    let cur = estimatedBytes;
    if (
      writesSinceCheck === 0 ||
      writesSinceCheck >= LOG_STAT_CHECK_INTERVAL ||
      estimatedBytes + incoming > maxBytes
    ) {
      writesSinceCheck = 0;
      try {
        cur = fsOps.statSync(logFile).size;
      } catch {
        cur = 0;
      }
      estimatedBytes = cur;
    }
    if (cur <= 0 || cur + incoming <= maxBytes) return;
    let rotated = false;
    for (const op of [
      (): void => fsOps.renameSync(logFile, `${logFile}.1`),
      (): void => fsOps.truncateSync(logFile, 0),
      (): void => fsOps.rmSync(logFile, { force: true }),
    ]) {
      try {
        op();
        rotated = true;
        break;
      } catch {
        // Fallback when locked.
      }
    }
    if (rotated) estimatedBytes = writesSinceCheck = 0;
    else writesSinceCheck = 1;
  };

  rotateIfNeeded(0);
  return (message: string): void => {
    const line = `[${new Date().toISOString()}] ${message}\n`;
    const bytes = Buffer.byteLength(line, 'utf8');
    rotateIfNeeded(bytes);
    try {
      fsOps.appendFileSync(logFile, line);
      estimatedBytes += bytes;
      writesSinceCheck += 1;
    } catch {
      // Never crash daemon on transient log lock.
    }
  };
}

function observeCodex(
  platform: CodexPlatform,
  known: CodexInstallation | null
): { installation: CodexInstallation | null; state: CodexRuntimeState | null } {
  if (!platform.isRunning()) return { installation: known, state: null };
  let installation = known ?? platform.discover().installation;
  let state = installation ? platform.inspect(installation) : null;
  if (installation && !state?.main) {
    const fresh = platform.discover().installation;
    if (fresh && fresh.installLocation !== installation.installLocation) {
      installation = fresh;
      state = platform.inspect(fresh);
    }
  }
  return { installation, state };
}

export function codexStartNaps(initialDir: string | null): {
  sleep: (ms: number, watchedMs?: number) => Promise<void>;
  setDir: (nextDir: string | null) => void;
  isWatching: () => boolean;
  stop: () => void;
} {
  let dir = initialDir;
  let watcher: fs.FSWatcher | null = null;
  let wake: (() => void) | null = null;
  const closeWatcher = (): void => {
    watcher?.close();
    watcher = null;
  };
  return {
    sleep: (ms: number, watchedMs = ms): Promise<void> => {
      if (!watcher && dir && fs.existsSync(dir)) {
        try {
          watcher = fs.watch(dir, { recursive: true }, () => wake?.());
          watcher.on('error', () => {
            closeWatcher();
            wake?.();
          });
        } catch {
          watcher = null;
        }
      }
      return new Promise((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          wake = null;
          resolve();
        };
        const timer = setTimeout(done, watcher ? watchedMs : ms);
        wake = done;
      });
    },
    setDir: (next: string | null): void => {
      if (next === dir) return;
      dir = next;
      closeWatcher();
    },
    isWatching: () => watcher !== null,
    stop: (): void => {
      closeWatcher();
      wake?.();
    },
  };
}

type SteadyState =
  | { kind: 'leave'; pid: number; port: number | null; nextVerifyAt: number }
  | { kind: 'wait-watcher'; pid: number; port: number }
  | { kind: 'wait-port-startup'; pid: number; port: number; deadlineMs: number };

export interface DaemonCommandOptions {
  maxIterations?: number;
  pollMs?: number;
  idleWatchPollMs?: number;
  leaveReverifyMs?: number;
  maxLogBytes?: number;
  now?: () => number;
  signal?: AbortSignal;
  isProcessAlive?: (pid: number) => boolean;
  probeProcess?: ProcessProbe;
  isDebugPortAlive?: (port: number, fetchImpl?: typeof fetch) => Promise<boolean>;
}

export async function daemonCommand(
  context: CommandContext,
  options: DaemonCommandOptions = {}
): Promise<number> {
  const checkAlive = options.isProcessAlive ?? isProcessAlive;
  const probe = options.probeProcess ?? getProcessProbe(context);
  const useCustomAliveOnly =
    Boolean(options.isProcessAlive) && !options.probeProcess && !context.probeProcess;
  const checkPort = options.isDebugPortAlive ?? isDebugPortAlive;
  const now = options.now ?? Date.now;
  const pollMs = options.pollMs ?? POLL_MS;
  const idleWatchPollMs = options.idleWatchPollMs ?? options.pollMs ?? IDLE_WATCH_POLL_MS;
  const leaveReverifyMs = options.leaveReverifyMs ?? LEAVE_REVERIFY_MS;
  const log = createDaemonLogger(context.paths.daemonLog, options.maxLogBytes);
  if (loadSettings(context.paths).consent?.riskTextSha256 !== RISK_TEXT_SHA256) {
    log('还没有同意调试端口的风险说明，常驻进程退出');
    return EXIT.consentRequired;
  }
  const existingDaemon = verifyRecordedProcess(
    readDaemonStateFile(context.paths.daemonStateFile),
    'daemon',
    probe
  );
  const startup = decideDaemonStartup(existingDaemon);
  if (startup.logMessage) {
    log(startup.logMessage);
  }
  if (startup.action !== 'start') {
    return EXIT.ok;
  }
  writeJson(context.paths.daemonStateFile, buildDaemonState());
  log('常驻进程已启动');

  const platform = context.platform();
  let installation: CodexInstallation | null = null;
  try {
    installation = platform.discover().installation;
    platform.isElevated();
  } catch (error) {
    log(`出错：${(error as Error).message}`);
  }
  const naps = codexStartNaps(installation ? platform.userDataDir(installation) : null);
  const shutdown = new AbortController();
  let wakeSleep: (() => void) | null = null;
  const sleepAbortable = (ms: number): Promise<void> =>
    shutdown.signal.aborted
      ? Promise.resolve()
      : new Promise((resolve) => {
          const done = (): void => {
            clearTimeout(timer);
            wakeSleep = null;
            resolve();
          };
          const timer = setTimeout(done, ms);
          wakeSleep = done;
        });
  const requestShutdown = (): void => {
    if (shutdown.signal.aborted) return;
    log('收到退出信号，常驻进程正在退出');
    shutdown.abort();
    naps.stop();
    wakeSleep?.();
  };
  if (options.signal?.aborted) requestShutdown();
  else options.signal?.addEventListener('abort', requestShutdown, { once: true });
  process.on('SIGINT', requestShutdown);
  process.on('SIGTERM', requestShutdown);

  let handledPid: number | null = null;
  let steady: SteadyState | null = null;
  let verifiedWatcher: { pid: number; startedAt: string; verifiedAt: number } | null = null;
  const isOtherWatcherAlive = (port: number | null): boolean => {
    if (port === null) return false;
    const parsed = readWatcherStateResult(context.paths);
    if (parsed.status !== 'ok') {
      verifiedWatcher = null;
      return false;
    }
    const w = parsed.state;
    if (w.pid === process.pid || w.port !== port) return false;
    if (useCustomAliveOnly) {
      return checkAlive(w.pid);
    }
    if (
      verifiedWatcher &&
      verifiedWatcher.pid === w.pid &&
      verifiedWatcher.startedAt === w.startedAt &&
      now() - verifiedWatcher.verifiedAt < WATCHER_VERIFY_CACHE_MS &&
      checkPidSignal(w.pid) === 'alive'
    ) {
      return true;
    }
    const verified = isVerifiedWoodfishProcess(verifyRecordedProcess(parsed, 'watcher', probe));
    verifiedWatcher = verified ? { pid: w.pid, startedAt: w.startedAt, verifiedAt: now() } : null;
    return verified;
  };

  const checkSteady = async (): Promise<DaemonAction | null> => {
    if (!steady) return null;
    if (!checkAlive(steady.pid)) {
      steady = null;
      return null;
    }
    if (steady.kind === 'leave') {
      if (
        now() < steady.nextVerifyAt &&
        (steady.port === null || !(await checkPort(steady.port, context.fetchImpl)))
      ) {
        return 'leave';
      }
    } else if (steady.kind === 'wait-watcher') {
      if ((await checkPort(steady.port, context.fetchImpl)) && isOtherWatcherAlive(steady.port)) {
        return 'wait';
      }
    } else if (now() <= steady.deadlineMs && !(await checkPort(steady.port, context.fetchImpl))) {
      return 'wait';
    }
    steady = null;
    return null;
  };

  try {
    for (let i = 0; !shutdown.signal.aborted && i !== options.maxIterations; i += 1) {
      let action: DaemonAction = 'idle';
      try {
        const fast = await checkSteady();
        if (fast !== null) {
          action = fast;
        } else {
          const seen = observeCodex(platform, installation);
          if (seen.installation !== installation) {
            installation = seen.installation;
            naps.setDir(installation ? platform.userDataDir(installation) : null);
          }
          const state = seen.state;
          const port = state?.debugPort ?? null;
          const debugPortAlive = port !== null && (await checkPort(port, context.fetchImpl));
          action = decideDaemonAction({
            running: Boolean(state?.main),
            mainPid: state?.main?.pid ?? null,
            ageSeconds: state?.main?.ageSeconds ?? null,
            debugPortAlive,
            portRequested: port !== null,
            otherWatcherAlive: isOtherWatcherAlive(port),
            handledPid,
          });
          if (action === 'idle') handledPid = steady = null;
          else naps.stop();
          if (action === 'attach' && port !== null) {
            steady = null;
            await runWatcher(context, port, log, shutdown.signal);
            continue;
          }
          if (action === 'restart' && installation && state?.main) {
            steady = null;
            handledPid = state.main.pid;
            log(
              `Codex（进程 ${state.main.pid}，已启动 ${state.main.ageSeconds ?? '?'} 秒）没有调试端口，重启为带效果的 Codex`
            );
            platform.stop(installation, state);
            await waitForExit(platform, installation);
            const started = await startCodexWithPort(
              { ...context, io: { ...context.io, out: log } },
              platform,
              installation
            );
            log(`Codex 已带端口 ${started} 重启`);
            continue;
          }
          if (action === 'leave' && state?.main) {
            if (handledPid !== state.main.pid) {
              handledPid = state.main.pid;
              log(
                `Codex（进程 ${state.main.pid}）已运行一段时间且没有调试端口，不打断它；下次启动 Codex 时生效`
              );
            }
            steady = {
              kind: 'leave',
              pid: state.main.pid,
              port,
              nextVerifyAt: now() + leaveReverifyMs,
            };
          } else if (action === 'wait' && state?.main && port !== null) {
            steady = debugPortAlive
              ? { kind: 'wait-watcher', pid: state.main.pid, port }
              : {
                  kind: 'wait-port-startup',
                  pid: state.main.pid,
                  port,
                  deadlineMs:
                    now() +
                    Math.max(0, PORT_STARTUP_SECONDS * 1000 - (state.main.ageSeconds ?? 0) * 1000),
                };
          }
        }
      } catch (error) {
        steady = null;
        log(`出错：${(error as Error).message}`);
      }
      if (shutdown.signal.aborted) break;
      await (action === 'idle' ? naps.sleep(pollMs, idleWatchPollMs) : sleepAbortable(pollMs));
    }
  } finally {
    process.off('SIGINT', requestShutdown);
    process.off('SIGTERM', requestShutdown);
    options.signal?.removeEventListener('abort', requestShutdown);
    naps.stop();
    try {
      const latest = readDaemonStateFile(context.paths.daemonStateFile);
      if (latest.status === 'ok' && latest.state.pid === process.pid) {
        fs.rmSync(context.paths.daemonStateFile, { force: true });
      }
    } catch {
      // Best-effort cleanup.
    }
  }
  return EXIT.ok;
}

export function stopDaemon(context: CommandContext): void {
  const verification = verifyRecordedProcess(
    readDaemonStateFile(context.paths.daemonStateFile),
    'daemon',
    getProcessProbe(context)
  );
  const decision = decideProcessStop(verification);
  if (decision.action === 'kill' && verification.pid !== undefined) {
    try {
      terminateProcess(context, verification.pid);
    } catch {
      // Already gone.
    }
  }
  if (decision.action === 'kill' || decision.action === 'cleanup-only') {
    fs.rmSync(context.paths.daemonStateFile, { force: true });
  }
}

export async function autostartCommand(
  context: CommandContext,
  mode: string | undefined,
  options: { acceptRisk: boolean }
): Promise<number> {
  const platform = context.platform();
  if (mode === undefined) {
    const cmd = platform.readAutostart();
    const daemon = verifyRecordedProcess(
      readDaemonStateFile(context.paths.daemonStateFile),
      'daemon',
      getProcessProbe(context)
    );
    context.io.out(cmd ? `自动恢复：已开启（${cmd}）` : '自动恢复：未开启');
    context.io.out(
      `常驻进程：${isVerifiedWoodfishProcess(daemon) && daemon.pid !== undefined ? `${daemon.pid} 运行中` : '未运行'}`
    );
    return EXIT.ok;
  }
  if (mode === 'off') {
    stopDaemon(context);
    context.io.out(
      platform.removeAutostart() ? '已关闭自动恢复，并删除了登录任务。' : '自动恢复本来就没有开启。'
    );
    return EXIT.ok;
  }
  if (mode !== 'on') throw new CommandError('用法：woodfish codex autostart [on|off]', EXIT.usage);
  requireInstallation(platform);
  await ensureConsent(context, options.acceptRisk);
  stopDaemon(context);
  const copy = installPrivateCopy(context);
  platform.installAutostart({
    execute: 'conhost.exe',
    args: ['--headless', copy.command, ...copy.args, 'codex', 'daemon'],
  });
  context.io.out('已开启自动恢复：登录 Windows 后，Woodfish 会在后台常驻（无窗口、普通权限）。');
  context.io.out(
    `之后 Codex 每次不带调试端口启动（开机、用原来的快捷方式打开、应用更新后），Woodfish 会马上把它重启为带效果的 Codex，通常在它的窗口出现之前，所以只是比平时晚几秒出现；已运行超过 ${FRESH_START_SECONDS} 秒的 Codex 不会被打断。`
  );
  context.io.out(
    '你原来的 Codex 快捷方式不会被修改。想省掉这次重启：woodfish codex shortcut 会在开始菜单另加一个“Woodfish Codex”，直接带效果启动。'
  );
  context.io.out(`日志：${context.paths.daemonLog}；关闭：woodfish codex autostart off`);
  return EXIT.ok;
}

export function removeAutostart(context: CommandContext): void {
  stopDaemon(context);
  if (context.platform().removeAutostart()) context.io.out('已删除自动恢复的登录任务。');
}
