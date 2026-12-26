import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { applyCodexSettingsPatch, isWorkshopBackgroundId } from '@woodfish/chatgpt-app';
import { RISK_TEXT, RISK_TEXT_SHA256 } from '../cli/consent';
import { confirm } from '../cli/io';
import { fetchTargets, isDebugPortAlive } from '../cdp/http';
import { isMainWindowTarget, looksLikeCodexTargets } from '../cdp/targets';
import { evaluateInMainWindows } from '../inject/pages';
import { DISPOSE_EXPRESSION, OVERLAY_STATE_EXPRESSION, loadOverlayBundle } from '../inject/payload';
import {
  cleanInterruptedVideoImports,
  findBackgroundVideo,
  listBackgrounds,
  readBackground,
  readVideoThumbnail,
  saveBackground,
  saveBackgroundVideo,
  saveVideoThumbnail,
} from '../codex/backgrounds';
import {
  applyEffectsPatch,
  codexEffectsListScript,
  ensureEffects,
  openUserCss,
  readCodexUserCss,
  resetUserCss,
  watchEffectsDir,
} from '../codex/effects';
import { createWorkshopBackgrounds } from '../codex/workshopBackgrounds';
import { hasLocalSceneEngine, readLocalSceneEngine } from '../inject/sceneEngine';
import { startWatcher, watchFile } from '../inject/watcher';
import { CodexInstallation, CodexPlatform, CodexRuntimeState } from '../platform';
import {
  decideProcessStop,
  isVerifiedWoodfishProcess,
  verifyRecordedProcess,
} from '../platform/processIdentity';
import {
  loadSettings,
  loadWatcherState,
  migrateSettings,
  readWatcherStateResult,
  saveSettings,
  saveWatcherState,
  sha256,
} from '../store';
import { forgetBackground } from './background';
import {
  CommandContext,
  CommandError,
  EXIT,
  getProcessProbe,
  pickFreePort,
  selfCommand,
  selfEnv,
  sleep,
  terminateProcess,
  waitFor,
} from './context';

const CODEX_PLUS_DEFAULT_PORT = 9229;

export interface OverlayState {
  url: string;
  controller: { version: string; build: string; source: string } | null;
  active: string | null;
  degraded: string[];
  probe: Record<string, number> | null;
  theme: string | null;
  accent: string;
  surface: string;
  styles: number;
  painted: number;
  effects: Array<{
    id: string;
    name: string;
    enabled: boolean;
    state: string;
    error: string | null;
  }>;
}

export async function ensureConsent(context: CommandContext, acceptRisk: boolean): Promise<void> {
  const settings = loadSettings(context.paths);
  if (settings.consent?.riskTextSha256 === RISK_TEXT_SHA256) return;
  context.io.out(RISK_TEXT);
  context.io.out('');
  let accepted = acceptRisk;
  if (!accepted) {
    if (!context.io.interactive) {
      throw new CommandError(
        '需要先同意上面的风险说明：请在终端中交互运行，或加上 --accept-risk',
        EXIT.consentRequired
      );
    }
    accepted = (await context.io.ask('输入 yes 表示同意并继续：')).toLowerCase() === 'yes';
  }
  if (!accepted) throw new CommandError('未同意风险说明，已取消', EXIT.consentRequired);
  saveSettings(context.paths, {
    ...settings,
    consent: { riskTextSha256: RISK_TEXT_SHA256, acceptedAt: new Date().toISOString() },
  });
}

export function requireInstallation(platform: CodexPlatform): CodexInstallation {
  const { installation, problem } = platform.discover();
  if (!installation) throw new CommandError(problem);
  return installation;
}

export async function waitForExit(
  platform: CodexPlatform,
  installation: CodexInstallation
): Promise<void> {
  if (
    !(await waitFor(() => {
      const state = platform.inspect(installation);
      return state.main === null && state.processCount === 0;
    }, 15000))
  ) {
    throw new CommandError(
      'Codex 没有在 15 秒内退出，请手动从托盘或任务管理器结束所有 ChatGPT.exe 后重试'
    );
  }
  await sleep(300);
}

async function stopCodex(
  context: CommandContext,
  platform: CodexPlatform,
  installation: CodexInstallation,
  state: CodexRuntimeState,
  assumeYes: boolean,
  reason: string
): Promise<boolean> {
  if (!state.main && state.processCount === 0) return true;
  if (
    !(await confirm(
      context.io,
      `${reason}需要重启 Codex。关闭窗口只会缩到托盘，所以会结束 Codex 的全部进程，正在运行的任务可能被中断。继续吗？`,
      assumeYes
    ))
  ) {
    return false;
  }
  platform.stop(installation, state);
  await waitForExit(platform, installation);
  return true;
}

function spawnWatcher(context: CommandContext, port: number): number {
  fs.mkdirSync(context.paths.runtimeDir, { recursive: true });
  const log = fs.openSync(context.paths.watcherLog, 'a');
  const self = selfCommand(context, ['codex', 'watch', '--port', String(port)]);
  const child = spawn(self.command, self.args, {
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
    env: selfEnv(context),
  });
  child.unref();
  fs.closeSync(log);
  if (!child.pid) throw new CommandError('无法启动后台监视进程');
  return child.pid;
}

export function isWatcherAlive(context: CommandContext): boolean {
  const verification = verifyRecordedProcess(
    readWatcherStateResult(context.paths),
    'watcher',
    getProcessProbe(context)
  );
  return isVerifiedWoodfishProcess(verification);
}

export function stopWatcher(context: CommandContext): void {
  const verification = verifyRecordedProcess(
    readWatcherStateResult(context.paths),
    'watcher',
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
    saveWatcherState(context.paths, undefined);
  }
}

export async function readOverlayStates(
  context: CommandContext,
  port: number
): Promise<OverlayState[]> {
  return (await evaluateInMainWindows(port, OVERLAY_STATE_EXPRESSION, {
    fetchImpl: context.fetchImpl,
  })) as OverlayState[];
}

export async function startCodexWithPort(
  context: CommandContext,
  platform: CodexPlatform,
  installation: CodexInstallation
): Promise<number> {
  const port = await pickFreePort();
  context.io.out(`正在以本机调试端口 ${port} 启动 Codex……`);
  const settings = loadSettings(context.paths).codex;
  platform.launchWithPort(installation, port, !settings.pauseVideoWhenUnfocused);
  const lastProbe: {
    value:
      | { kind: 'none' }
      | { kind: 'error'; message: string }
      | { kind: 'targets'; summary: string[] };
  } = { value: { kind: 'none' } };
  const ready = await waitFor(async () => {
    try {
      const targets = await fetchTargets(port, context.fetchImpl);
      if (looksLikeCodexTargets(targets) && targets.some(isMainWindowTarget)) return true;
      lastProbe.value = {
        kind: 'targets',
        summary: targets.slice(0, 5).map((t) => `${t.type}:${t.url}`),
      };
      return false;
    } catch (error) {
      lastProbe.value = {
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
      };
      return false;
    }
  }, 45000);
  if (!ready) {
    let runtime: CodexRuntimeState | null = null;
    try {
      runtime = platform.inspect(installation);
    } catch {
      runtime = null;
    }
    let relayError: string | null = null;
    try {
      relayError = platform.lastLaunchError?.() ?? null;
    } catch {
      relayError = null;
    }
    const probe = lastProbe.value;
    let reason: string;
    if (runtime && !runtime.main && runtime.processCount === 0) {
      reason =
        'Codex 启动后没有检测到运行中的 ChatGPT.exe 进程（可能被安全软件拦截或提权启动失败）。';
    } else if (probe.kind === 'targets') {
      const observed = probe.summary.length ? probe.summary.join('、') : '空列表';
      reason = `Codex 调试端口 ${port} 已响应，但 45 秒内未匹配到主窗口（最后观察到的目标：${observed}）。`;
    } else if (runtime && runtime.debugPort !== port) {
      const current = runtime.debugPort !== null ? `（当前端口 ${runtime.debugPort}）` : '';
      reason = `Codex 已启动，但主进程未带上调试端口 ${port}${current}（疑似残留或管理员实例拦截了单实例锁，请在任务管理器中结束所有 ChatGPT.exe 后重试）。`;
    } else if (runtime?.debugPort === port && probe.kind === 'error') {
      reason = `Codex 主进程已带上调试端口 ${port}，但端口未响应（${probe.message}），可能是启动过慢或 Codex 更新后不再支持。`;
    } else {
      const detail = probe.kind === 'error' ? `（${probe.message}）` : '';
      reason = `Codex 启动后没有打开调试端口 ${port}${detail}，可能是 Codex 更新后不再支持。`;
    }
    const relayNote = relayError ? `提权启动错误：${relayError}。` : '';
    throw new CommandError(`${reason}${relayNote}可改用 \`woodfish codex theme apply\`。`);
  }
  if (platform.inspect(installation).debugPort !== port) {
    throw new CommandError(`端口 ${port} 上响应的不是刚启动的 Codex，已停止`);
  }
  return port;
}

export interface LaunchOptions {
  assumeYes: boolean;
  acceptRisk: boolean;
}

export async function launchCommand(
  context: CommandContext,
  options: LaunchOptions
): Promise<number> {
  const platform = context.platform();
  const installation = requireInstallation(platform);
  await ensureConsent(context, options.acceptRisk);
  const state = platform.inspect(installation);
  let port: number;

  if (
    state.main &&
    state.debugPort &&
    (await isDebugPortAlive(state.debugPort, context.fetchImpl))
  ) {
    port = state.debugPort;
    context.io.out(`Codex 已开启调试端口 ${port}，直接接入。`);
    if (port === CODEX_PLUS_DEFAULT_PORT) {
      context.io.out(
        '这个端口看起来是 Codex++ 打开的；若同时启用了 Woodfish 用户脚本，用户脚本会优先生效。'
      );
    }
  } else {
    if (state.main && !options.assumeYes && !context.io.interactive) {
      throw new CommandError(
        '为开启注入，需要重启正在运行的 Codex（会结束它的全部进程，正在运行的任务可能被中断）。确认后加上 --yes 再运行',
        EXIT.confirmRequired
      );
    }
    if (
      !(await stopCodex(context, platform, installation, state, options.assumeYes, '为开启注入，'))
    ) {
      context.io.out('已取消。');
      return EXIT.failure;
    }
    port = await startCodexWithPort(context, platform, installation);
  }

  const bundleSha256 = sha256(loadOverlayBundle());
  const watcher = loadWatcherState(context.paths);
  if (!(
    watcher &&
    watcher.port === port &&
    watcher.bundleSha256 === bundleSha256 &&
    isWatcherAlive(context)
  )) {
    stopWatcher(context);
    saveWatcherState(context.paths, {
      pid: spawnWatcher(context, port),
      port,
      startedAt: new Date().toISOString(),
      bundleSha256,
      role: 'codex-watch',
      executableName: path.basename(context.nodePath || process.execPath),
    });
  }

  const states = await waitFor(async () => {
    try {
      const result = await readOverlayStates(context, port);
      return result.length > 0 && result.every((p) => p.controller) ? result : undefined;
    } catch {
      return undefined;
    }
  }, 20000);
  if (!states)
    throw new CommandError(`效果没有在 20 秒内生效，请查看日志：${context.paths.watcherLog}`);
  context.io.out(
    states.some((p) => p.controller?.source === 'userscript')
      ? '已接入。当前由 Codex++ 用户脚本提供效果，Woodfish 注入会自动让位。'
      : `已开启 Woodfish 效果（${states.length} 个窗口）。修改设置：woodfish codex settings --set …`
  );
  context.io.out(
    '撤下效果：woodfish codex stop-inject；关闭调试端口：woodfish codex relaunch --normal'
  );
  return EXIT.ok;
}

export async function runWatcher(
  context: CommandContext,
  port: number,
  log: (message: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const bundle = loadOverlayBundle();
  let keepBackgroundRendering = false;
  try {
    const platform = context.platform();
    const { installation } = platform.discover();
    const runtime = installation ? platform.inspect(installation) : undefined;
    const commandLine = runtime?.debugPort === port ? (runtime.main?.commandLine ?? '') : '';
    keepBackgroundRendering =
      /(?:^|\s|\x22)--disable-backgrounding-occluded-windows(?=\s|\x22|$)/.test(commandLine);
  } catch (error) {
    log('无法读取 Codex 启动参数，继续注入并沿用默认的视频暂停行为：' + (error as Error).message);
  }
  try {
    cleanInterruptedVideoImports(context.paths);
  } catch (error) {
    log(`无法检查中断的视频导入：${(error as Error).message}`);
  }
  if (migrateSettings(context.paths)) log('已把 codex.json 里旧的效果设置搬进效果文件夹');
  const synced = ensureEffects(context.paths);
  if (synced.created.length + synced.updated.length > 0) {
    log(`效果文件夹已更新：新增 ${synced.created.length} 个文件，升级 ${synced.updated.length} 个`);
  }
  if (synced.kept.length) log(`这些效果文件你改过，没有覆盖：${synced.kept.join('、')}`);
  if (synced.removed.length)
    log(`这些效果已不再随包提供，你没改过，已删除：${synced.removed.join('、')}`);
  if (synced.retiredKept.length) {
    log(`这些效果已不再随包提供，你改过所以留着：${synced.retiredKept.join('、')}`);
  }
  // Construction does not probe Steam; all discovery is behind explicit opt-in.
  const sceneEngineFile = path.join(context.paths.dataDir, 'woodfish-scene-engine.js');
  const workshop = createWorkshopBackgrounds(undefined, await hasLocalSceneEngine(sceneEngineFile));
  const workshopEnabled = (): boolean => loadSettings(context.paths).codex.workshopEnabled;
  const watcher = await startWatcher({
    port,
    bundle,
    keepBackgroundRendering,
    loadSettings: () => loadSettings(context.paths).codex,
    watchSettings: watchFile(context.paths.settingsFile),
    loadEffects: () => codexEffectsListScript(context.paths),
    loadUserCss: () => readCodexUserCss(context.paths),
    watchEffects: watchEffectsDir(context.paths.effectsDir),
    saveSettingsPatch: (patch: unknown): void => {
      const changed = applyEffectsPatch(context.paths, patch);
      if (changed.length) log(`已保存效果参数：${changed.join('、')}`);
      const stored = loadSettings(context.paths);
      const codex = applyCodexSettingsPatch(stored.codex, patch);
      if (JSON.stringify(codex) !== JSON.stringify(stored.codex)) {
        saveSettings(context.paths, { ...stored, codex });
      }
    },
    backgrounds: {
      list: () => listBackgrounds(context.paths),
      workshopEnabled,
      listWorkshop: () => (workshopEnabled() ? workshop.list() : []),
      workshopPreview: (id) => (workshopEnabled() ? workshop.preview(id) : null),
      workshopScene: (id) => (workshopEnabled() ? workshop.scene(id) : null),
      loadSceneEngine: () => readLocalSceneEngine(sceneEngineFile),
      get: (id: string) =>
        isWorkshopBackgroundId(id)
          ? workshopEnabled()
            ? workshop.image(id)
            : null
          : readBackground(context.paths, id),
      video: (id: string) =>
        isWorkshopBackgroundId(id)
          ? workshopEnabled()
            ? workshop.video(id)
            : null
          : findBackgroundVideo(context.paths, id),
      save: (name: string, data: Buffer) => saveBackground(context.paths, data, name).id,
      saveVideo: async (name, file) => (await saveBackgroundVideo(context.paths, file, name)).id,
      getThumbnail: (id) => readVideoThumbnail(context.paths, id),
      saveThumbnail: (id, data) => saveVideoThumbnail(context.paths, id, data),
      remove: (id: string): void => {
        forgetBackground(context, id);
      },
    },
    userCss: { open: () => openUserCss(context.paths), reset: () => resetUserCss(context.paths) },
    log,
    fetchImpl: context.fetchImpl,
  });
  const onAbort = (): void => void watcher.stop().catch(() => undefined);
  if (signal?.aborted) onAbort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  const now = new Date();
  const createdMs = now.getTime() - Math.max(0, Math.round(process.uptime() * 1000));
  saveWatcherState(context.paths, {
    pid: process.pid,
    port,
    startedAt: now.toISOString(),
    bundleSha256: sha256(bundle),
    role: process.argv.includes('daemon') ? 'codex-daemon' : 'codex-watch',
    processCreatedAt: new Date(createdMs).toISOString(),
    executableName: path.basename(process.execPath),
  });
  log(`监视进程已启动，端口 ${port}，已注入 ${watcher.pages()} 个窗口`);
  try {
    await watcher.closed;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (loadWatcherState(context.paths)?.pid === process.pid) {
      saveWatcherState(context.paths, undefined);
    }
  }
}

export async function watchCommand(context: CommandContext, port: number): Promise<number> {
  await runWatcher(context, port, (m) => context.io.out(`[${new Date().toISOString()}] ${m}`));
  return EXIT.ok;
}

export async function stopInjectCommand(context: CommandContext): Promise<number> {
  const watcher = loadWatcherState(context.paths);
  stopWatcher(context);
  const platform = context.platform();
  const { installation } = platform.discover();
  const port =
    watcher?.port ?? (installation ? platform.inspect(installation).debugPort : null) ?? null;
  if (port && (await isDebugPortAlive(port, context.fetchImpl))) {
    await evaluateInMainWindows(port, DISPOSE_EXPRESSION, { fetchImpl: context.fetchImpl });
    const states = await readOverlayStates(context, port);
    if (
      states.some((p) => p.controller?.source === 'cdp' || (p.controller === null && p.styles > 0))
    ) {
      throw new CommandError('部分窗口的效果没有完全撤下，请重启 Codex');
    }
    context.io.out('已撤下 Woodfish 注入效果。');
    context.io.out('调试端口要等 Codex 重启后才会关闭：woodfish codex relaunch --normal');
  } else {
    context.io.out('当前没有运行中的注入。');
  }
  return EXIT.ok;
}

export async function relaunchNormalCommand(
  context: CommandContext,
  assumeYes: boolean
): Promise<number> {
  stopWatcher(context);
  const platform = context.platform();
  const installation = requireInstallation(platform);
  if (
    !(await stopCodex(
      context,
      platform,
      installation,
      platform.inspect(installation),
      assumeYes,
      '为关闭调试端口，'
    ))
  ) {
    context.io.out('已取消。');
    return EXIT.failure;
  }
  platform.launchNormal(installation);
  context.io.out('已正常启动 Codex，调试端口已关闭。');
  return EXIT.ok;
}

export async function restartForNativeTheme(
  context: CommandContext,
  assumeYes: boolean
): Promise<void> {
  const platform = context.platform();
  const { installation } = platform.discover();
  if (!installation) return;
  const state = platform.inspect(installation);
  if (!state.main) return context.io.out('下次启动 Codex 时生效。');
  const injected = isWatcherAlive(context);
  if (!(await stopCodex(context, platform, installation, state, assumeYes, '为让配色生效，'))) {
    return context.io.out('配色将在 Codex 下次重启后生效。');
  }
  stopWatcher(context);
  if (injected) {
    await launchCommand(context, { assumeYes: true, acceptRisk: false });
    return context.io.out('配色会在启动后十几秒内加载，Woodfish 效果保持开启。');
  }
  platform.launchNormal(installation);
  context.io.out('已重启 Codex，配色会在启动后十几秒内加载。');
}
