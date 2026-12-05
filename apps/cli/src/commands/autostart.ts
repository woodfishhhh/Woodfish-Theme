import * as fs from 'fs';
import * as path from 'path';
import { RISK_TEXT_SHA256 } from '../cli/consent';
import { isDebugPortAlive } from '../cdp/http';
import { readJson, writeJson, loadSettings, loadWatcherState } from '../store';
import { CodexInstallation, CodexPlatform, CodexRuntimeState } from '../platform';
import { CommandContext, CommandError, EXIT, installPrivateCopy, isProcessAlive } from './context';
import {
  ensureConsent,
  requireInstallation,
  runWatcher,
  startCodexWithPort,
  waitForExit,
} from './inject';

/** Codex started this recently (by the user, without a port) is restarted with one. */
export const FRESH_START_SECONDS = 90;
/** A Codex started with a port gets this long to open it (`launch` waits as long). */
export const PORT_STARTUP_SECONDS = 45;
const POLL_MS = 2000;
/** Backoff poll interval while idle and `fs.watch` is actively watching Codex's data dir. */
export const IDLE_WATCH_POLL_MS = 15000;
/** Periodic re-verification window for steady `leave` state to bound PID-reuse risk. */
export const LEAVE_REVERIFY_MS = 90000;
export const MAX_LOG_BYTES = 1024 * 1024;
const LOG_STAT_CHECK_INTERVAL = 16;

export type DaemonAction = 'idle' | 'attach' | 'wait' | 'restart' | 'leave';

export interface DaemonObservation {
  running: boolean;
  mainPid: number | null;
  ageSeconds: number | null;
  debugPortAlive: boolean;
  /** Codex was started with a debugging port (it may not answer yet). */
  portRequested: boolean;
  /** A `launch` watcher already serves this port. */
  otherWatcherAlive: boolean;
  /** The Codex process the daemon already decided about. */
  handledPid: number | null;
}

/**
 * What the daemon does with what it sees. It never kills a Codex session that has been
 * running for a while: only a fresh start without a port is restarted, once per process.
 */
export function decideDaemonAction(seen: DaemonObservation): DaemonAction {
  if (!seen.running || seen.mainPid === null) {
    return 'idle';
  }
  if (seen.debugPortAlive) {
    return seen.otherWatcherAlive ? 'wait' : 'attach';
  }
  // A launch in progress (`launch`, the Start menu entry): the port answers seconds later.
  if (seen.portRequested && seen.ageSeconds !== null && seen.ageSeconds <= PORT_STARTUP_SECONDS) {
    return 'wait';
  }
  if (seen.mainPid === seen.handledPid) {
    return 'leave';
  }
  return seen.ageSeconds !== null && seen.ageSeconds <= FRESH_START_SECONDS ? 'restart' : 'leave';
}

interface DaemonState {
  pid: number;
  startedAt: string;
}

export interface DaemonLogFs {
  mkdirSync: typeof fs.mkdirSync;
  statSync: typeof fs.statSync;
  renameSync: typeof fs.renameSync;
  truncateSync: typeof fs.truncateSync;
  rmSync: typeof fs.rmSync;
  appendFileSync: typeof fs.appendFileSync;
}

/**
 * Appends timestamped lines to the daemon log and rotates `daemon.log` → `daemon.log.1`
 * whenever its size would exceed `maxBytes` (checked on startup and periodically on writes).
 */
export function createDaemonLogger(
  logFile: string,
  maxBytes = MAX_LOG_BYTES,
  fsOps: DaemonLogFs = fs
): (message: string) => void {
  fsOps.mkdirSync(path.dirname(logFile), { recursive: true });
  let estimatedBytes = 0;
  let writesSinceCheck = 0;

  const rotateIfNeeded = (incomingBytes: number): void => {
    let currentBytes = estimatedBytes;
    const shouldStat =
      writesSinceCheck === 0 ||
      writesSinceCheck >= LOG_STAT_CHECK_INTERVAL ||
      estimatedBytes + incomingBytes > maxBytes;
    if (shouldStat) {
      writesSinceCheck = 0;
      try {
        currentBytes = fsOps.statSync(logFile).size;
      } catch {
        currentBytes = 0;
      }
      estimatedBytes = currentBytes;
    }
    if (currentBytes > 0 && currentBytes + incomingBytes > maxBytes) {
      const backup = `${logFile}.1`;
      let rotated = false;
      try {
        // Rename directly onto backup (atomic on POSIX and Windows MoveFileExW).
        fsOps.renameSync(logFile, backup);
        rotated = true;
      } catch {
        try {
          fsOps.truncateSync(logFile, 0);
          rotated = true;
        } catch {
          try {
            fsOps.rmSync(logFile, { force: true });
            rotated = true;
          } catch {
            // Locked (e.g. Windows EBUSY/EPERM); keep estimatedBytes and retry later.
          }
        }
      }
      if (rotated) {
        estimatedBytes = 0;
        writesSinceCheck = 0;
      } else {
        writesSinceCheck = 1;
      }
    }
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
      // Never let a transient log lock crash the background daemon.
    }
  };
}

function daemonLogger(
  context: CommandContext,
  maxBytes = MAX_LOG_BYTES
): (message: string) => void {
  return createDaemonLogger(context.paths.daemonLog, maxBytes);
}

/**
 * The running Codex. The installation is looked up once, and again only when no Codex
 * process matches it (an MSIX update moves the install folder).
 */
function observeCodex(
  platform: CodexPlatform,
  known: CodexInstallation | null
): { installation: CodexInstallation | null; state: CodexRuntimeState | null } {
  if (!platform.isRunning()) {
    return { installation: known, state: null };
  }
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

/**
 * Sleeps between polls while Codex is closed, but wakes as soon as anything in Codex's data
 * folder changes. Codex writes there within a second of starting, long before its window
 * shows (about 7 s on the test machine), so a start from the user's own shortcut is
 * restarted before a window appears. Plain polling remains when the folder is missing or
 * cannot be watched; the watch is closed while Codex runs, since it writes there constantly.
 */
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
  const stop = (): void => {
    closeWatcher();
    wake?.();
  };
  const setDir = (nextDir: string | null): void => {
    if (nextDir === dir) {
      return;
    }
    dir = nextDir;
    closeWatcher();
  };
  const sleepOrWake = (ms: number, watchedMs = ms): Promise<void> => {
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
    const delay = watcher ? watchedMs : ms;
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        wake = null;
        resolve();
      };
      const timer = setTimeout(done, delay);
      wake = done;
    });
  };
  return { sleep: sleepOrWake, setDir, isWatching: () => watcher !== null, stop };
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
  isDebugPortAlive?: (port: number, fetchImpl?: typeof fetch) => Promise<boolean>;
}

/**
 * Hidden `woodfish codex daemon`, started at logon by the autostart task. Keeps the effects
 * on across Codex restarts and MSIX updates (the install folder is looked up again for
 * every Codex start).
 */
export async function daemonCommand(
  context: CommandContext,
  options: DaemonCommandOptions = {}
): Promise<number> {
  const checkProcessAlive = options.isProcessAlive ?? isProcessAlive;
  const checkPortAlive = options.isDebugPortAlive ?? isDebugPortAlive;
  const now = options.now ?? Date.now;
  const pollMs = options.pollMs ?? POLL_MS;
  const idleWatchPollMs = options.idleWatchPollMs ?? options.pollMs ?? IDLE_WATCH_POLL_MS;
  const leaveReverifyMs = options.leaveReverifyMs ?? LEAVE_REVERIFY_MS;
  const log = daemonLogger(context, options.maxLogBytes);
  if (loadSettings(context.paths).consent?.riskTextSha256 !== RISK_TEXT_SHA256) {
    log('还没有同意调试端口的风险说明，常驻进程退出');
    return EXIT.consentRequired;
  }
  const other = readJson<DaemonState>(context.paths.daemonStateFile);
  if (other && other.pid !== process.pid && checkProcessAlive(other.pid)) {
    log(`常驻进程 ${other.pid} 已在运行，本进程退出`);
    return EXIT.ok;
  }
  writeJson(context.paths.daemonStateFile, {
    pid: process.pid,
    startedAt: new Date().toISOString(),
  });
  log('常驻进程已启动');

  const platform = context.platform();
  let installation: CodexInstallation | null = null;
  try {
    installation = platform.discover().installation;
    // Remembered by the platform: spares the first restart a PowerShell round trip.
    platform.isElevated();
  } catch (error) {
    log(`出错：${(error as Error).message}`);
  }
  const naps = codexStartNaps(installation ? platform.userDataDir(installation) : null);
  const shutdown = new AbortController();
  let wakeSleep: (() => void) | null = null;

  const sleepAbortable = (ms: number): Promise<void> => {
    if (shutdown.signal.aborted) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        wakeSleep = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      wakeSleep = done;
    });
  };

  const requestShutdown = (): void => {
    if (shutdown.signal.aborted) {
      return;
    }
    log('收到退出信号，常驻进程正在退出');
    shutdown.abort();
    naps.stop();
    wakeSleep?.();
  };

  if (options.signal?.aborted) {
    requestShutdown();
  } else {
    options.signal?.addEventListener('abort', requestShutdown, { once: true });
  }
  process.on('SIGINT', requestShutdown);
  process.on('SIGTERM', requestShutdown);

  let handledPid: number | null = null;
  let steady: SteadyState | null = null;

  const isOtherWatcherAlive = (port: number | null): boolean => {
    const watcher = loadWatcherState(context.paths);
    return (
      port !== null &&
      watcher !== undefined &&
      watcher.pid !== process.pid &&
      watcher.port === port &&
      checkProcessAlive(watcher.pid)
    );
  };

  /**
   * Zero-subprocess fast path for steady `wait` / `leave` states: checks PID liveness and
   * loopback debug port without spawning `tasklist.exe` or PowerShell/WMI.
   */
  const checkSteadyState = async (): Promise<DaemonAction | null> => {
    if (!steady) {
      return null;
    }
    if (!checkProcessAlive(steady.pid)) {
      steady = null;
      return null;
    }
    if (steady.kind === 'leave') {
      if (
        now() < steady.nextVerifyAt &&
        (steady.port === null || !(await checkPortAlive(steady.port, context.fetchImpl)))
      ) {
        return 'leave';
      }
      steady = null;
      return null;
    }
    if (steady.kind === 'wait-watcher') {
      if (
        (await checkPortAlive(steady.port, context.fetchImpl)) &&
        isOtherWatcherAlive(steady.port)
      ) {
        return 'wait';
      }
      steady = null;
      return null;
    }
    if (now() <= steady.deadlineMs && !(await checkPortAlive(steady.port, context.fetchImpl))) {
      return 'wait';
    }
    steady = null;
    return null;
  };

  try {
    for (
      let iteration = 0;
      !shutdown.signal.aborted && iteration !== options.maxIterations;
      iteration += 1
    ) {
      let action: DaemonAction = 'idle';
      try {
        const fastAction = await checkSteadyState();
        if (fastAction !== null) {
          action = fastAction;
        } else {
          const seen = observeCodex(platform, installation);
          if (seen.installation !== installation) {
            installation = seen.installation;
            naps.setDir(installation ? platform.userDataDir(installation) : null);
          }
          const state = seen.state;
          const port = state?.debugPort ?? null;
          const debugPortAlive = port !== null && (await checkPortAlive(port, context.fetchImpl));
          action = decideDaemonAction({
            running: Boolean(state?.main),
            mainPid: state?.main?.pid ?? null,
            ageSeconds: state?.main?.ageSeconds ?? null,
            debugPortAlive,
            portRequested: port !== null,
            otherWatcherAlive: isOtherWatcherAlive(port),
            handledPid,
          });
          if (action === 'idle') {
            handledPid = null;
            steady = null;
          } else {
            naps.stop();
          }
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
            if (debugPortAlive) {
              steady = { kind: 'wait-watcher', pid: state.main.pid, port };
            } else {
              const ageMs = (state.main.ageSeconds ?? 0) * 1000;
              steady = {
                kind: 'wait-port-startup',
                pid: state.main.pid,
                port,
                deadlineMs: now() + Math.max(0, PORT_STARTUP_SECONDS * 1000 - ageMs),
              };
            }
          }
        }
      } catch (error) {
        steady = null;
        log(`出错：${(error as Error).message}`);
      }
      if (shutdown.signal.aborted) {
        break;
      }
      if (action === 'idle') {
        await naps.sleep(pollMs, idleWatchPollMs);
      } else {
        await sleepAbortable(pollMs);
      }
    }
  } finally {
    process.off('SIGINT', requestShutdown);
    process.off('SIGTERM', requestShutdown);
    options.signal?.removeEventListener('abort', requestShutdown);
    naps.stop();
    try {
      const current = readJson<DaemonState>(context.paths.daemonStateFile);
      if (current?.pid === process.pid) {
        fs.rmSync(context.paths.daemonStateFile, { force: true });
      }
    } catch {
      // Best-effort state cleanup on shutdown.
    }
  }
  return EXIT.ok;
}

function stopDaemon(context: CommandContext): void {
  const state = readJson<DaemonState>(context.paths.daemonStateFile);
  if (state && state.pid !== process.pid && isProcessAlive(state.pid)) {
    try {
      process.kill(state.pid);
    } catch {
      // Already gone.
    }
  }
  fs.rmSync(context.paths.daemonStateFile, { force: true });
}

/** `woodfish codex autostart [on|off]`: keep the effects on after restarts and updates. */
export async function autostartCommand(
  context: CommandContext,
  mode: string | undefined,
  options: { acceptRisk: boolean }
): Promise<number> {
  const platform = context.platform();
  if (mode === undefined) {
    const command = platform.readAutostart();
    const daemon = readJson<DaemonState>(context.paths.daemonStateFile);
    context.io.out(command ? `自动恢复：已开启（${command}）` : '自动恢复：未开启');
    context.io.out(
      `常驻进程：${daemon && isProcessAlive(daemon.pid) ? `${daemon.pid} 运行中` : '未运行'}`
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
  if (mode !== 'on') {
    throw new CommandError('用法：woodfish codex autostart [on|off]', EXIT.usage);
  }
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

/** Used by `uninstall`: removes the logon task and stops the daemon. */
export function removeAutostart(context: CommandContext): void {
  stopDaemon(context);
  if (context.platform().removeAutostart()) {
    context.io.out('已删除自动恢复的登录任务。');
  }
}
