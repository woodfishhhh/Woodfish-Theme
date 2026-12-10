import * as fs from 'fs';
import {
  CODEX_BACKGROUND_BINDING,
  CODEX_CONTROLLER_KEY,
  CODEX_EFFECTS_RELOAD_KEY,
  CODEX_KEEP_BACKGROUND_RENDERING_KEY,
  CODEX_LOG_BINDING,
  CODEX_RELOAD_BINDING,
  CODEX_SETTINGS_BINDING,
  CODEX_USER_CSS_KEY,
  CODEX_WORKSHOP_SCENE_TYPE,
  CodexBackgroundEntry,
  CodexBackgroundReply,
  CodexWorkshopEntry,
  CodexSettings,
  isCodexBackgroundId,
  isWorkshopBackgroundId,
  isSavedBackgroundId,
  normalizeCodexSettings,
} from '@woodfish/chatgpt-app';
import { BACKGROUND_IMAGE_LIMITS } from '@woodfish/theme-core';
import { VIDEO_THUMBNAIL_MAX_BYTES } from '../codex/backgrounds';
import { CdpConnection, CdpEvent, WebSocketConstructor, evaluate } from '../cdp/client';
import { fetchVersion } from '../cdp/http';
import { isMainWindowTarget, validateDebuggerUrl } from '../cdp/targets';
import { sha256 } from '../store';
import { localSceneEngine, localSceneEngineReady } from './sceneEngine';
import {
  DISPOSE_EXPRESSION,
  buildIncrementalUpdateScript,
  buildInjectionScript,
  extractBundleBuildId,
  toScriptLiteral,
} from './payload';

interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
}

interface AttachedPage {
  sessionId: string;
  scriptId: string | null;
  newDocRevision: number;
  appliedRevision: number;
  queue: Promise<void>;
}

interface DiskSnapshot {
  readonly settings: CodexSettings;
  readonly settingsJson: string;
  readonly effectsScript: string;
  readonly userCss: string | undefined;
  readonly reloads: number;
  readonly contentKey: string;
  readonly fullKey: string;
}

interface WatcherSnapshot extends DiskSnapshot {
  readonly revision: number;
}

interface RefreshRequest {
  force: boolean;
  skipOriginSessionId: string | null;
}

const SELF_WRITE_WINDOW_MS = 2500;
const VIDEO_GPU_CHECK_MS = 2000;
const MAX_BINDING_PAYLOAD = 4096;
const MAX_BACKGROUND_PAYLOAD = Math.ceil(BACKGROUND_IMAGE_LIMITS.maxStoredBytes / 3) * 4 + 1024;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const NONCE = /^[A-Za-z0-9-]{1,64}$/;

type MaybePromise<T> = T | Promise<T>;
type BackgroundPicture = { type: string; data: Buffer };

export interface WatcherBackgrounds {
  list: () => CodexBackgroundEntry[];
  listWorkshop?: () => MaybePromise<CodexWorkshopEntry[]>;
  workshopEnabled?: () => boolean;
  workshopPreview?: (id: string) => MaybePromise<BackgroundPicture | null>;
  workshopScene?: (
    id: string
  ) => MaybePromise<{ file: string; project: Record<string, unknown> } | null>;
  loadSceneEngine?: () => MaybePromise<string>;
  get: (id: string) => MaybePromise<BackgroundPicture | null>;
  video?: (id: string) => MaybePromise<{ type: string; file: string } | null>;
  save: (name: string, data: Buffer) => string;
  saveVideo?: (name: string, file: string) => Promise<string>;
  getThumbnail?: (id: string) => Buffer | null;
  saveThumbnail?: (id: string, data: Buffer) => void;
  remove: (id: string) => void;
}

export async function answerBackgroundRequest(
  store: WatcherBackgrounds,
  request: unknown
): Promise<{ nonce: string; reply: CodexBackgroundReply } | null> {
  if (!request || typeof request !== 'object') return null;
  const { type, nonce, id, name, data } = request as Record<string, unknown>;
  if (typeof nonce !== 'string' || !NONCE.test(nonce)) return null;
  const fail = (error: string): { nonce: string; reply: CodexBackgroundReply } => ({
    nonce,
    reply: { ok: false, error },
  });
  try {
    const workshopEnabled = (): boolean => store.workshopEnabled?.() === true;
    if (type === 'list-workshop') {
      const entries = workshopEnabled() ? ((await store.listWorkshop?.()) ?? []) : [];
      return {
        nonce,
        reply: {
          ok: true,
          workshop: workshopEnabled() ? entries : [],
        },
      };
    }
    const isWorkshop = typeof id === 'string' && isWorkshopBackgroundId(id);
    if (isWorkshop) {
      if (!workshopEnabled()) return fail('创意工坊未启用');
      if (type === 'remove' || type === 'save-thumbnail') return fail('工坊素材仅供只读引用');
      if (type === 'get-thumbnail') {
        const pic = await store.workshopPreview?.(id);
        if (!workshopEnabled()) return fail('创意工坊未启用');
        return {
          nonce,
          reply: { ok: true, ...(pic && { type: pic.type, data: pic.data.toString('base64') }) },
        };
      }
    }
    if (type === 'list') {
      return {
        nonce,
        reply: {
          ok: true,
          entries: store
            .list()
            .map(({ id, name, video }) => ({ id, name, ...(video && { video }) })),
        },
      };
    }
    if (type === 'get') {
      const pic = isCodexBackgroundId(id) ? await store.get(id) : null;
      if (isWorkshop && !workshopEnabled()) return fail('创意工坊未启用');
      return pic
        ? { nonce, reply: { ok: true, type: pic.type, data: pic.data.toString('base64') } }
        : fail('找不到这个背景');
    }
    if (type === 'upload') {
      if (typeof data !== 'string' || !BASE64.test(data)) return fail('图片数据无效');
      const saved = store.save(typeof name === 'string' ? name : '', Buffer.from(data, 'base64'));
      return { nonce, reply: { ok: true, id: saved } };
    }
    if (type === 'remove') {
      if (typeof id !== 'string' || !isSavedBackgroundId(id)) return fail('图片编号无效');
      store.remove(id);
      return { nonce, reply: { ok: true } };
    }
    if (type === 'get-thumbnail' && isCodexBackgroundId(id) && store.getThumbnail) {
      const thumbnail = store.getThumbnail(id);
      return {
        nonce,
        reply: { ok: true, ...(thumbnail && { data: thumbnail.toString('base64') }) },
      };
    }
    if (type === 'save-thumbnail' && isCodexBackgroundId(id) && store.saveThumbnail) {
      if (
        typeof data !== 'string' ||
        data.length > Math.ceil(VIDEO_THUMBNAIL_MAX_BYTES / 3) * 4 ||
        !BASE64.test(data)
      ) {
        return fail('视频缩略图无效');
      }
      store.saveThumbnail(id, Buffer.from(data, 'base64'));
      return { nonce, reply: { ok: true } };
    }
  } catch (error) {
    return fail((error as Error).message);
  }
  return fail('不支持的操作');
}

export interface WatcherOptions {
  port: number;
  bundle: string;
  keepBackgroundRendering?: boolean;
  loadSettings: () => CodexSettings;
  watchSettings?: (onChange: () => void) => () => void;
  loadEffects?: () => string;
  loadUserCss?: () => string;
  watchEffects?: (onChange: (reload: boolean) => void) => () => void;
  saveSettingsPatch?: (patch: unknown) => void;
  backgrounds?: WatcherBackgrounds;
  userCss?: { open(): void; reset(): void };
  expectedBuild?: string | null;
  log?: (message: string) => void;
  WebSocketCtor?: WebSocketConstructor;
  fetchImpl?: typeof fetch;
  healthIntervalMs?: number;
}

export interface RunningWatcher {
  pages(): number;
  refresh(force?: boolean): Promise<void>;
  reload(): Promise<void>;
  stop(): Promise<void>;
  closed: Promise<void>;
}

export async function startWatcher(options: WatcherOptions): Promise<RunningWatcher> {
  const log = options.log ?? ((): void => undefined);
  const version = await fetchVersion(options.port, options.fetchImpl);
  const browserUrl = validateDebuggerUrl(version.webSocketDebuggerUrl, options.port);
  const connection = await CdpConnection.open(browserUrl, { WebSocketCtor: options.WebSocketCtor });
  const pages = new Map<string, AttachedPage>();
  const attaching = new Set<string>();
  const expectedBuild =
    options.expectedBuild !== undefined
      ? options.expectedBuild
      : extractBundleBuildId(options.bundle);
  let reloads = 0;
  let revisionCounter = 0;
  let lastSelfWrite: { contentKey: string; at: number } | null = null;
  let refreshRunning = false;
  let pendingRefresh: RefreshRequest | null = null;
  const refreshWaiters: Array<() => void> = [];

  const readDiskSnapshot = (): DiskSnapshot => {
    const settings = normalizeCodexSettings(options.loadSettings());
    const settingsJson = JSON.stringify(settings);
    const effectsScript = options.loadEffects ? options.loadEffects() : '';
    const userCss = options.loadUserCss ? options.loadUserCss() : undefined;
    const contentKey = sha256(
      `${settingsJson}\0${effectsScript}\0${userCss === undefined ? '' : `1:${userCss}`}`
    );
    return {
      settings,
      settingsJson,
      effectsScript,
      userCss,
      reloads,
      contentKey,
      fullKey: `${contentKey}:${reloads}`,
    };
  };

  const buildColdScript = (state: WatcherSnapshot): string => {
    const parts = [
      `globalThis[${toScriptLiteral(CODEX_KEEP_BACKGROUND_RENDERING_KEY)}] = ${options.keepBackgroundRendering === true};`,
    ];
    if (options.loadEffects) parts.push(state.effectsScript);
    if (state.userCss !== undefined) {
      parts.push(
        `globalThis[${toScriptLiteral(CODEX_USER_CSS_KEY)}] = ${toScriptLiteral(state.userCss)};`
      );
    }
    if (options.loadEffects) {
      parts.push(`globalThis[${toScriptLiteral(CODEX_EFFECTS_RELOAD_KEY)}] = ${state.reloads};`);
    }
    return buildInjectionScript(state.settings, options.bundle, parts.join('\n'));
  };

  let snapshot: WatcherSnapshot = { ...readDiskSnapshot(), revision: revisionCounter };
  let stopped = false;
  let lastGpuCrashCount: number | undefined;
  let checkedBackgroundId: string | undefined;
  let watchingVideo = false;
  let checkingGpu = false;

  async function checkVideoGpu(): Promise<void> {
    if (stopped || connection.isClosed || !options.backgrounds || checkingGpu) return;
    const backgrounds = options.backgrounds;
    const backgroundId = snapshot.settings.backgroundImage;
    const workshopEnabled = snapshot.settings.workshopEnabled;
    const checkKey = `${backgroundId}:${workshopEnabled}`;
    const stillSelected = (): boolean =>
      !stopped &&
      !connection.isClosed &&
      snapshot.settings.backgroundImage === backgroundId &&
      snapshot.settings.workshopEnabled === workshopEnabled;
    checkingGpu = true;
    try {
      if (checkKey !== checkedBackgroundId) {
        const isVideo = isWorkshopBackgroundId(backgroundId)
          ? backgrounds.workshopEnabled?.() === true && !!(await backgrounds.video?.(backgroundId))
          : backgrounds.list().some((entry) => entry.id === backgroundId && entry.video);
        if (!stillSelected()) return;
        watchingVideo = isVideo;
        checkedBackgroundId = checkKey;
        lastGpuCrashCount = undefined;
      }
      if (
        !watchingVideo ||
        (isWorkshopBackgroundId(backgroundId) && backgrounds.workshopEnabled?.() !== true)
      )
        return;
      const info = (await connection.send('SystemInfo.getInfo')) as {
        gpu?: { auxAttributes?: { processCrashCount?: number } };
      };
      const count = info.gpu?.auxAttributes?.processCrashCount;
      if (!stillSelected() || typeof count !== 'number') return;
      const previous = lastGpuCrashCount;
      lastGpuCrashCount = count;
      if (previous === undefined || count <= previous) return;
      log('检测到 Chromium GPU 进程重启，检查当前视频背景');
      const expr = `globalThis.${CODEX_CONTROLLER_KEY}?.fallbackVideoBackground?.(${toScriptLiteral(backgroundId)})`;
      await Promise.allSettled(
        [...pages.values()].map((page) => evaluate(connection, expr, page.sessionId))
      );
    } finally {
      checkingGpu = false;
    }
  }

  const pollVideoGpu = (): void => {
    void checkVideoGpu().catch(() => undefined);
  };

  const enqueuePageOp = (page: AttachedPage, task: () => Promise<void>): Promise<void> => {
    const next = page.queue.then(task, task);
    page.queue = next.catch(() => undefined);
    return next;
  };

  const hasSession = (sessionId: string | undefined): boolean =>
    Boolean(sessionId && [...pages.values()].some((p) => p.sessionId === sessionId));

  function onSettingsBinding(originSessionId: string, payload: unknown): void {
    if (!options.saveSettingsPatch || typeof payload !== 'string') return;
    if (payload.length > MAX_BINDING_PAYLOAD) return log('忽略过大的设置改动');
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      return log(`保存设置失败：${(error as Error).message}`);
    }
    let drifted = refreshRunning || pendingRefresh !== null;
    if (!drifted) {
      try {
        drifted = readDiskSnapshot().contentKey !== snapshot.contentKey;
      } catch {
        drifted = true;
      }
    }
    try {
      options.saveSettingsPatch(parsed);
    } catch (error) {
      return log(`保存设置失败：${(error as Error).message}`);
    }
    log('已保存设置面板中的改动');
    void scheduleRefresh({ skipOriginSessionId: drifted ? null : originSessionId });
  }

  async function withBackgroundFile<T>(
    sessionId: string,
    nonce: string,
    use: (objectId: string) => Promise<T>
  ): Promise<T> {
    const expression = `globalThis.${CODEX_CONTROLLER_KEY}?.backgroundFile?.(${toScriptLiteral(nonce)})`;
    const response = await connection.send('Runtime.evaluate', { expression }, sessionId);
    const objectId = (response.result as { objectId?: string } | undefined)?.objectId;
    if (!objectId) throw new Error('找不到选中的背景文件');
    try {
      return await use(objectId);
    } finally {
      await connection
        .send('Runtime.releaseObject', { objectId }, sessionId)
        .catch(() => undefined);
    }
  }

  let uploadingVideo = false;
  async function handleBackgroundRequest(
    store: WatcherBackgrounds,
    sessionId: string,
    req: Record<string, unknown>,
    nonce: string
  ): Promise<CodexBackgroundReply | undefined> {
    if (
      typeof req.id === 'string' &&
      isWorkshopBackgroundId(req.id) &&
      store.workshopEnabled?.() !== true
    ) {
      return { ok: false, error: '创意工坊未启用' };
    }
    if (req.type === 'get-scene' && typeof req.id === 'string' && isWorkshopBackgroundId(req.id)) {
      const scene = await store.workshopScene?.(req.id);
      if (store.workshopEnabled?.() !== true) return { ok: false, error: '创意工坊未启用' };
      if (!scene || !store.loadSceneEngine) return { ok: true };
      await withBackgroundFile(sessionId, nonce, async (objectId) => {
        if (store.workshopEnabled?.() !== true) throw new Error('创意工坊未启用');
        if (!(await evaluate(connection, localSceneEngineReady, sessionId))) {
          const source = await store.loadSceneEngine?.();
          if (!source) throw new Error('未安装场景渲染器');
          if (store.workshopEnabled?.() !== true) throw new Error('创意工坊未启用');
          await evaluate(connection, localSceneEngine(source), sessionId);
        }
        if (store.workshopEnabled?.() !== true) throw new Error('创意工坊未启用');
        await connection.send(
          'DOM.setFileInputFiles',
          { objectId, files: [scene.file] },
          sessionId
        );
      });
      if (store.workshopEnabled?.() !== true) return { ok: false, error: '创意工坊未启用' };
      return { ok: true, file: true, scene: scene.project };
    }
    if (req.type === 'get' && isCodexBackgroundId(req.id)) {
      if (isWorkshopBackgroundId(req.id) && (await store.workshopScene?.(req.id))) {
        if (store.workshopEnabled?.() !== true) return { ok: false, error: '创意工坊未启用' };
        return { ok: true, type: CODEX_WORKSHOP_SCENE_TYPE };
      }
      const video = await store.video?.(req.id);
      if (video) {
        await withBackgroundFile(sessionId, nonce, (objectId) => {
          if (isWorkshopBackgroundId(req.id as string) && store.workshopEnabled?.() !== true) {
            throw new Error('创意工坊未启用');
          }
          return connection.send(
            'DOM.setFileInputFiles',
            { objectId, files: [video.file] },
            sessionId
          );
        });
        if (isWorkshopBackgroundId(req.id) && store.workshopEnabled?.() !== true) {
          return { ok: false, error: '创意工坊未启用' };
        }
        return { ok: true, type: video.type, file: true };
      }
    }
    if (req.type === 'upload-video' && store.saveVideo) {
      if (uploadingVideo) return { ok: false, error: '已有视频正在导入，请稍后重试' };
      uploadingVideo = true;
      try {
        const path = await withBackgroundFile(sessionId, nonce, async (objectId) => {
          const result = await connection.send('DOM.getFileInfo', { objectId }, sessionId);
          if (typeof result.path !== 'string' || !result.path) {
            throw new Error('找不到选中的视频文件');
          }
          return result.path;
        });
        const id = await store.saveVideo(typeof req.name === 'string' ? req.name : '', path);
        return { ok: true, id };
      } finally {
        uploadingVideo = false;
      }
    }
    return (await answerBackgroundRequest(store, req))?.reply;
  }

  async function onBackgroundBinding(sessionId: string, payload: unknown): Promise<void> {
    const store = options.backgrounds;
    if (!store || typeof payload !== 'string') return;
    if (payload.length > MAX_BACKGROUND_PAYLOAD) return log('忽略过大的背景请求');
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;
    const req = parsed as Record<string, unknown>;
    const nonce = req.nonce;
    if (typeof nonce !== 'string' || !NONCE.test(nonce)) return;
    let reply: CodexBackgroundReply | undefined;
    try {
      reply = await handleBackgroundRequest(store, sessionId, req, nonce);
    } catch (error) {
      reply = { ok: false, error: (error as Error).message };
    }
    if (!reply) return;
    const kind = req.type;
    if (kind === 'upload' || kind === 'upload-video' || kind === 'remove') {
      log(reply.ok ? `背景素材：${kind} 完成` : `背景素材：${reply.error}`);
    }
    const expr = `globalThis.${CODEX_CONTROLLER_KEY}?.backgroundReply?.(${toScriptLiteral(nonce)}, ${toScriptLiteral(reply)})`;
    void evaluate(connection, expr, sessionId).catch((e: Error) =>
      log(`回复背景图片请求失败：${e.message}`)
    );
  }

  async function addBindings(sessionId: string): Promise<void> {
    const names = [
      ...(options.saveSettingsPatch ? [CODEX_SETTINGS_BINDING] : []),
      ...(options.backgrounds ? [CODEX_BACKGROUND_BINDING] : []),
      ...(options.loadEffects ? [CODEX_RELOAD_BINDING, CODEX_LOG_BINDING] : []),
    ];
    for (const name of names) await connection.send('Runtime.addBinding', { name }, sessionId);
  }

  function onReloadBinding(payload: unknown): void {
    const action = payload === 'open-user-css' || payload === 'reset-user-css' ? payload : null;
    if (!action || !options.userCss) {
      log('页面请求刷新效果');
      void reload();
      return;
    }
    try {
      if (action === 'open-user-css') {
        options.userCss.open();
        log('已打开 user.css');
      } else {
        options.userCss.reset();
        log('user.css 已恢复默认');
      }
    } catch (error) {
      log(`user.css：${(error as Error).message}`);
    }
  }

  function onLogBinding(payload: unknown): void {
    if (typeof payload !== 'string' || payload.length > MAX_BINDING_PAYLOAD) return;
    try {
      const { id, message } = JSON.parse(payload) as { id?: unknown; message?: unknown };
      log(`效果 ${String(id)} 出错：${String(message)}`);
    } catch {
      // Not from the overlay.
    }
  }

  async function coldInject(
    targetId: string,
    page: AttachedPage,
    state: WatcherSnapshot
  ): Promise<void> {
    const source = buildColdScript(state);
    if (page.scriptId) {
      await connection
        .send(
          'Page.removeScriptToEvaluateOnNewDocument',
          { identifier: page.scriptId },
          page.sessionId
        )
        .catch(() => undefined);
    }
    const added = await connection.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source },
      page.sessionId
    );
    page.scriptId = typeof added.identifier === 'string' ? added.identifier : null;
    await evaluate(connection, source, page.sessionId);
    page.newDocRevision = page.appliedRevision = state.revision;
    log(`已注入窗口 ${targetId}`);
  }

  async function updatePage(
    targetId: string,
    page: AttachedPage,
    state: WatcherSnapshot,
    diff: { effectsChanged: boolean; userCssChanged: boolean; reloaded: boolean }
  ): Promise<void> {
    const includeEffects = Boolean(options.loadEffects && (diff.effectsChanged || diff.reloaded));
    const includeUserCss = state.userCss !== undefined && (includeEffects || diff.userCssChanged);
    const expr = buildIncrementalUpdateScript({
      settings: state.settings,
      effectsScript: includeEffects ? state.effectsScript : undefined,
      userCss: includeUserCss ? state.userCss : undefined,
      reloads: state.reloads,
      expectedBuild,
    });
    const result = await evaluate(connection, expr, page.sessionId);
    if (result === 'updated' || result === 'userscript') {
      page.appliedRevision = state.revision;
      return;
    }
    log(`窗口 ${targetId} 增量热更新回退冷注入（状态：${String(result)}）`);
    await coldInject(targetId, page, state);
  }

  async function attach(info: TargetInfo): Promise<void> {
    if (
      stopped ||
      pages.has(info.targetId) ||
      attaching.has(info.targetId) ||
      !isMainWindowTarget(info)
    ) {
      return;
    }
    attaching.add(info.targetId);
    try {
      const attached = await connection.send('Target.attachToTarget', {
        targetId: info.targetId,
        flatten: true,
      });
      const sessionId = String(attached.sessionId);
      const page: AttachedPage = {
        sessionId,
        scriptId: null,
        newDocRevision: -1,
        appliedRevision: -1,
        queue: Promise.resolve(),
      };
      pages.set(info.targetId, page);
      await enqueuePageOp(page, async () => {
        await connection.send('Page.enable', {}, sessionId);
        await addBindings(sessionId);
        await coldInject(info.targetId, page, snapshot);
      });
    } catch (error) {
      pages.delete(info.targetId);
      log(`注入窗口 ${info.targetId} 失败：${(error as Error).message}`);
    } finally {
      attaching.delete(info.targetId);
    }
  }

  const forget = (pred: (targetId: string, page: AttachedPage) => boolean): void => {
    for (const [id, page] of pages) if (pred(id, page)) pages.delete(id);
  };

  async function ensureActiveNow(targetId: string, page: AttachedPage): Promise<void> {
    if (stopped || pages.get(targetId) !== page) return;
    try {
      const targetState = snapshot;
      const active = await evaluate(
        connection,
        `Boolean(globalThis.${CODEX_CONTROLLER_KEY})`,
        page.sessionId
      );
      if (active !== true) await coldInject(targetId, page, targetState);
      else if (page.appliedRevision < targetState.revision) {
        await updatePage(targetId, page, targetState, {
          effectsChanged: Boolean(options.loadEffects),
          userCssChanged: targetState.userCss !== undefined,
          reloaded: false,
        });
      }
    } catch (error) {
      log(`检查窗口 ${targetId} 失败：${(error as Error).message}`);
    }
  }

  connection.onEvent((event: CdpEvent) => {
    if (event.method === 'Target.targetCreated' || event.method === 'Target.targetInfoChanged') {
      const info = event.params.targetInfo as TargetInfo | undefined;
      if (!info) return;
      if (isMainWindowTarget(info)) void attach(info);
      else if (pages.has(info.targetId)) log(`窗口 ${info.targetId} 离开了主界面`);
    } else if (event.method === 'Target.targetDestroyed') {
      const id = String(event.params.targetId);
      forget((k) => k === id);
    } else if (event.method === 'Target.detachedFromTarget') {
      const sid = String(event.params.sessionId);
      forget((_, p) => p.sessionId === sid);
    } else if (event.method === 'Runtime.bindingCalled' && hasSession(event.sessionId)) {
      const name = event.params.name;
      if (name === CODEX_SETTINGS_BINDING && event.sessionId) {
        onSettingsBinding(event.sessionId, event.params.payload);
      } else if (name === CODEX_BACKGROUND_BINDING && event.sessionId) {
        void onBackgroundBinding(event.sessionId, event.params.payload);
      } else if (name === CODEX_RELOAD_BINDING) onReloadBinding(event.params.payload);
      else if (name === CODEX_LOG_BINDING) onLogBinding(event.params.payload);
    } else if (event.method === 'Page.loadEventFired' && event.sessionId) {
      const entry = [...pages.entries()].find(([, p]) => p.sessionId === event.sessionId);
      if (entry) {
        const [targetId, page] = entry;
        void enqueuePageOp(page, async () => {
          page.appliedRevision = page.newDocRevision;
          await addBindings(page.sessionId).catch((e: Error) =>
            log(`重新注册 binding 失败：${e.message}`)
          );
          await ensureActiveNow(targetId, page);
        });
      }
    }
  });

  await connection.send('Target.setDiscoverTargets', { discover: true });
  pollVideoGpu();
  const existing = await connection.send('Target.getTargets');
  for (const info of (existing.targetInfos as TargetInfo[] | undefined) ?? []) await attach(info);

  const healthTimer = setInterval(() => {
    for (const [id, page] of pages) void enqueuePageOp(page, () => ensureActiveNow(id, page));
  }, options.healthIntervalMs ?? 15000);
  healthTimer.unref();
  const videoGpuTimer = setInterval(pollVideoGpu, VIDEO_GPU_CHECK_MS);
  videoGpuTimer.unref();

  async function runRefresh(request: RefreshRequest): Promise<void> {
    let nextDisk: DiskSnapshot;
    try {
      nextDisk = readDiskSnapshot();
    } catch (error) {
      return log(`读取设置或效果失败：${(error as Error).message}`);
    }
    if (!request.force && nextDisk.fullKey === snapshot.fullKey) return;
    if (
      !request.force &&
      !request.skipOriginSessionId &&
      lastSelfWrite &&
      nextDisk.contentKey === lastSelfWrite.contentKey &&
      nextDisk.contentKey === snapshot.contentKey &&
      Date.now() - lastSelfWrite.at <= SELF_WRITE_WINDOW_MS
    ) {
      return;
    }
    const prev = snapshot;
    const diff = {
      effectsChanged: nextDisk.effectsScript !== prev.effectsScript,
      userCssChanged: nextDisk.userCss !== prev.userCss,
      reloaded: nextDisk.reloads !== prev.reloads || request.force,
    };
    const skipSid =
      request.skipOriginSessionId && !diff.userCssChanged && !diff.reloaded && !request.force
        ? request.skipOriginSessionId
        : null;
    const next: WatcherSnapshot = { ...nextDisk, revision: ++revisionCounter };
    snapshot = next;
    lastSelfWrite = skipSid ? { contentKey: next.contentKey, at: Date.now() } : null;
    for (const [targetId, page] of pages) {
      if (skipSid && page.sessionId === skipSid) {
        await enqueuePageOp(page, () => {
          page.appliedRevision = next.revision;
          return Promise.resolve();
        });
      } else {
        await enqueuePageOp(page, () => updatePage(targetId, page, next, diff)).catch((e: Error) =>
          log(`更新窗口 ${targetId} 失败：${e.message}`)
        );
      }
    }
    log('设置已更新');
  }

  async function drainRefreshes(): Promise<void> {
    refreshRunning = true;
    try {
      while (pendingRefresh !== null && !stopped) {
        const req = pendingRefresh;
        pendingRefresh = null;
        await runRefresh(req);
      }
    } finally {
      refreshRunning = false;
      for (const resolve of refreshWaiters.splice(0)) resolve();
    }
  }

  function scheduleRefresh(
    opts: { force?: boolean; skipOriginSessionId?: string | null } = {}
  ): Promise<void> {
    const incoming: RefreshRequest = {
      force: opts.force ?? false,
      skipOriginSessionId: opts.skipOriginSessionId ?? null,
    };
    if (!pendingRefresh) pendingRefresh = incoming;
    else {
      pendingRefresh.force ||= incoming.force;
      if (pendingRefresh.skipOriginSessionId !== incoming.skipOriginSessionId) {
        pendingRefresh.skipOriginSessionId = null;
      }
    }
    const done = new Promise<void>((resolve) => refreshWaiters.push(resolve));
    if (!refreshRunning) void drainRefreshes();
    return done;
  }

  const refresh = (force = false): Promise<void> => scheduleRefresh({ force });
  const reload = async (): Promise<void> => {
    reloads += 1;
    await refresh(true);
  };
  const unwatch = options.watchSettings?.(() => void refresh());
  const unwatchEffects = options.watchEffects?.((asked: boolean) => {
    if (asked) log('收到刷新效果的请求');
    void (asked ? reload() : refresh());
  });
  const teardown = (): void => {
    clearInterval(healthTimer);
    clearInterval(videoGpuTimer);
    unwatch?.();
    unwatchEffects?.();
  };
  const closed = new Promise<void>((resolve) => {
    connection.onClose(() => {
      teardown();
      log('Codex 已关闭调试连接，监视进程退出');
      resolve();
    });
  });

  return {
    pages: () => pages.size,
    refresh,
    reload,
    async stop(): Promise<void> {
      stopped = true;
      teardown();
      for (const page of pages.values()) {
        if (page.scriptId) {
          await connection
            .send(
              'Page.removeScriptToEvaluateOnNewDocument',
              { identifier: page.scriptId },
              page.sessionId
            )
            .catch(() => undefined);
        }
        await evaluate(connection, DISPOSE_EXPRESSION, page.sessionId).catch(() => undefined);
      }
      connection.close();
    },
    closed,
  };
}

export function watchFile(file: string): (onChange: () => void) => () => void {
  return (onChange) => {
    const listener = (cur: fs.Stats, prev: fs.Stats): void => {
      if (cur.mtimeMs !== prev.mtimeMs || cur.size !== prev.size) onChange();
    };
    fs.watchFile(file, { interval: 1000 }, listener);
    return () => fs.unwatchFile(file, listener);
  };
}
