import { base64ToBlob, blobToBase64 } from '@woodfish/renderer-runtime';
import { isBackgroundVideoType } from '../backgroundVideo';
import {
  CODEX_BACKGROUND_BINDING,
  CODEX_WORKSHOP_SCENE_TYPE,
  CodexBackgroundEntry,
  CodexBackgroundRequest,
  CodexOverlaySource,
  CodexWorkshopEntry,
} from '../protocol';
import { CODEX_DEFAULT_BACKGROUND_ID, isWorkshopBackgroundId } from '../settings';

/** The bundled 《彩云》 (base64 WebP), inlined only into the Codex++ user script. */
declare const __WOODFISH_CODEX_DEFAULT_BACKGROUND__: string | undefined;

const REPLY_TIMEOUT_MS = 20000;
const VIDEO_UPLOAD_TIMEOUT_MS = 120000;
const VIDEO_PARSE_DIALOG_ID = 'woodfish-video-parse-failure';
/** After a reload the watcher adds the binding again on the load event, after we start. */
const BINDING_WAIT_MS = 10000;
const BINDING_POLL_MS = 200;

type Answer = {
  entries?: CodexBackgroundEntry[];
  workshop?: CodexWorkshopEntry[];
  id?: string;
  type?: string;
  data?: string;
  file?: true;
  video?: Blob;
  scene?: Record<string, unknown>;
  sceneFile?: File;
};
type Request = CodexBackgroundRequest extends infer R
  ? R extends { nonce: string }
    ? Omit<R, 'nonce'>
    : never
  : never;

export function showVideoParseFailure(modal = true): (() => void) | undefined {
  if (document.getElementById(VIDEO_PARSE_DIALOG_ID)) return;
  const dialog = document.createElement('dialog');
  dialog.id = VIDEO_PARSE_DIALOG_ID;
  dialog.setAttribute('aria-label', '视频解析失败');
  dialog.style.cssText =
    'padding: 20px 24px; max-width: min(360px, 90vw); border: 1px solid GrayText; border-radius: 12px; background: Canvas; color: CanvasText; color-scheme: light dark;';
  const form = document.createElement('form');
  form.method = 'dialog';
  const message = document.createElement('p');
  message.textContent = '视频解析失败。文件可能已损坏，或当前 Codex 无法解码此视频。';
  const close = document.createElement('button');
  close.textContent = '确定';
  close.autofocus = modal;
  close.style.cssText =
    'margin-top: 12px; padding: 4px 14px; border: 1px solid GrayText; border-radius: 6px;';
  form.append(message, close);
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  if (modal) {
    dialog.showModal();
  } else {
    dialog.style.cssText +=
      '; position: fixed; inset: auto 16px 16px auto; margin: 0; z-index: 10000;';
    dialog.setAttribute('open', '');
  }
  return () => dialog.remove();
}

export interface BackgroundStore {
  /** True when pictures can be saved (a watcher is listening behind the binding). */
  readonly canSave: boolean;
  get(id: string): Promise<Blob>;
  list(): Promise<CodexBackgroundEntry[]>;
  listWorkshop?(): Promise<CodexWorkshopEntry[]>;
  getScene?(
    id: string,
    signal?: AbortSignal
  ): Promise<{ file: File; project: Record<string, unknown> } | null>;
  setWorkshopEnabled?(enabled: boolean): void;
  /** Saves a prepared picture; resolves with its id. */
  upload(name: string, picture: Blob, original?: File): Promise<string>;
  pendingFile?(nonce: string): File | HTMLInputElement | undefined;
  getThumbnail?(id: string): Promise<Blob | null>;
  saveThumbnail?(id: string, picture: Blob): Promise<void>;
  remove(id: string): Promise<void>;
  /** The watcher's answer to a request (untrusted input). */
  reply(nonce: string, reply: unknown): void;
  dispose(): void;
}

function readAnswer(reply: unknown): Answer {
  if (reply === null || typeof reply !== 'object') {
    throw new Error('监视进程没有返回结果');
  }
  const value = reply as { ok?: unknown; error?: unknown };
  if (value.ok !== true) {
    throw new Error(typeof value.error === 'string' ? value.error : '监视进程没有完成操作');
  }
  return reply;
}

/**
 * Pictures for the background layer. With a CDP injection the watcher keeps them in
 * Woodfish's data folder and hands them over through their own binding, once per page
 * and picture; the injected script itself only carries the picture's id. A Codex++ user
 * script has no watcher and only knows the bundled default.
 */
export function createBackgroundStore(source: CodexOverlaySource): BackgroundStore {
  const blobs = new Map<string, Blob>();
  let lastVideo: { id: string; blob: Blob } | null = null;
  const pending = new Map<
    string,
    {
      resolve: (answer: Answer) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof globalThis.setTimeout>;
      file?: File | HTMLInputElement;
      workshop: boolean;
    }
  >();
  const embedded =
    typeof __WOODFISH_CODEX_DEFAULT_BACKGROUND__ === 'string'
      ? __WOODFISH_CODEX_DEFAULT_BACKGROUND__
      : null;
  let counter = 0;
  let workshopEnabled = false;
  let workshopRevision = 0;

  function cache(id: string, blob: Blob): void {
    if (isBackgroundVideoType(blob.type)) lastVideo = { id, blob };
    else blobs.set(id, blob);
  }

  function binding(): ((payload: string) => void) | null {
    const candidate = (globalThis as unknown as Record<string, unknown>)[CODEX_BACKGROUND_BINDING];
    return source === 'cdp' && typeof candidate === 'function'
      ? (candidate as (payload: string) => void)
      : null;
  }

  async function waitForBinding(): Promise<((payload: string) => void) | null> {
    for (let waited = 0; source === 'cdp' && waited < BINDING_WAIT_MS; waited += BINDING_POLL_MS) {
      const call = binding();
      if (call) {
        return call;
      }
      await new Promise((resolve) => globalThis.setTimeout(resolve, BINDING_POLL_MS));
    }
    return binding();
  }

  function sceneAbortError(signal?: AbortSignal): Error {
    const reason: unknown = signal?.reason;
    return reason instanceof Error ? reason : new Error('场景请求已取消', { cause: reason });
  }

  async function send(request: Request, upload?: File, signal?: AbortSignal): Promise<Answer> {
    const workshop =
      request.type === 'list-workshop' || ('id' in request && isWorkshopBackgroundId(request.id));
    const revision = workshopRevision;
    if (workshop && !workshopEnabled) throw new Error('创意工坊未启用');
    const call = await waitForBinding();
    if (signal?.aborted) throw sceneAbortError(signal);
    if (workshop && revision !== workshopRevision) throw new Error('创意工坊设置已改变');
    if (!call) {
      throw new Error(
        source === 'cdp' ? '监视进程没有响应' : 'Codex++ 用户脚本模式只能使用默认背景'
      );
    }
    counter += 1;
    const nonce = `${Date.now().toString(36)}-${counter}`;
    const file =
      request.type === 'get' || request.type === 'get-scene'
        ? document.createElement('input')
        : upload;
    if (file instanceof HTMLInputElement) file.type = 'file';
    let abort: (() => void) | undefined;
    const answer = await new Promise<Answer>((resolve, reject) => {
      const timer = globalThis.setTimeout(
        () => {
          pending.delete(nonce);
          reject(new Error('监视进程没有响应'));
        },
        request.type === 'upload-video' ? VIDEO_UPLOAD_TIMEOUT_MS : REPLY_TIMEOUT_MS
      );
      pending.set(nonce, { resolve, reject, timer, file, workshop });
      abort = (): void => {
        pending.delete(nonce);
        globalThis.clearTimeout(timer);
        reject(sceneAbortError(signal));
      };
      signal?.addEventListener('abort', abort, { once: true });
      call(JSON.stringify({ ...request, nonce }));
    }).finally(() => {
      if (abort) signal?.removeEventListener('abort', abort);
    });
    if (signal?.aborted) throw sceneAbortError(signal);
    if (workshop && revision !== workshopRevision) throw new Error('创意工坊设置已改变');
    return answer;
  }

  return {
    canSave: source === 'cdp',
    setWorkshopEnabled(enabled): void {
      if (enabled === workshopEnabled) return;
      workshopEnabled = enabled;
      workshopRevision += 1;
      if (enabled) return;
      for (const [nonce, entry] of pending) {
        if (!entry.workshop) continue;
        pending.delete(nonce);
        globalThis.clearTimeout(entry.timer);
        entry.reject(new Error('创意工坊未启用'));
      }
    },
    async listWorkshop(): Promise<CodexWorkshopEntry[]> {
      if (source !== 'cdp' || !workshopEnabled) return [];
      const answer = await send({ type: 'list-workshop' });
      return Array.isArray(answer.workshop) ? answer.workshop : [];
    },
    async getScene(id, signal) {
      if (source !== 'cdp' || !workshopEnabled) return null;
      const { scene, sceneFile } = await send({ type: 'get-scene', id }, undefined, signal);
      return scene && sceneFile ? { file: sceneFile, project: scene } : null;
    },
    async get(id: string): Promise<Blob> {
      if (lastVideo?.id === id) return lastVideo.blob;
      const cached = blobs.get(id);
      if (cached) {
        return cached;
      }
      let blob: Blob;
      if (source !== 'cdp' && id === CODEX_DEFAULT_BACKGROUND_ID && embedded) {
        blob = base64ToBlob(embedded, 'image/webp');
      } else {
        const answer = await send({ type: 'get', id });
        if (answer.video) {
          blob = answer.video;
        } else if (isWorkshopBackgroundId(id) && answer.type === CODEX_WORKSHOP_SCENE_TYPE) {
          return new Blob([], { type: CODEX_WORKSHOP_SCENE_TYPE });
        } else if (typeof answer.data === 'string' && typeof answer.type === 'string') {
          blob = base64ToBlob(answer.data, answer.type);
        } else {
          throw new Error('监视进程返回的图片无效');
        }
      }
      if (!isWorkshopBackgroundId(id)) cache(id, blob);
      return blob;
    },
    async list(): Promise<CodexBackgroundEntry[]> {
      if (source !== 'cdp') {
        return [];
      }
      const answer = await send({ type: 'list' });
      return Array.isArray(answer.entries) ? answer.entries : [];
    },
    async upload(name: string, picture: Blob, original?: File): Promise<string> {
      const video = isBackgroundVideoType(picture.type);
      if (video && !original) throw new Error('找不到选中的视频文件');
      const answer = video
        ? await send({ type: 'upload-video', name }, original)
        : await send({ type: 'upload', name, data: await blobToBase64(picture) });
      if (typeof answer.id !== 'string') {
        throw new Error('监视进程没有返回图片编号');
      }
      if (!video) cache(answer.id, picture);
      return answer.id;
    },
    pendingFile: (nonce) => pending.get(nonce)?.file,
    async getThumbnail(id): Promise<Blob | null> {
      const { data, type } = await send({ type: 'get-thumbnail', id });
      return typeof data === 'string'
        ? base64ToBlob(
            data,
            isWorkshopBackgroundId(id) && typeof type === 'string' ? type : 'image/webp'
          )
        : null;
    },
    async saveThumbnail(id, picture): Promise<void> {
      await send({ type: 'save-thumbnail', id, data: await blobToBase64(picture) });
    },
    async remove(id: string): Promise<void> {
      await send({ type: 'remove', id });
      blobs.delete(id);
      if (lastVideo?.id === id) lastVideo = null;
    },
    reply(nonce: string, reply: unknown): void {
      const entry = pending.get(nonce);
      if (!entry) {
        return;
      }
      pending.delete(nonce);
      globalThis.clearTimeout(entry.timer);
      try {
        const answer = readAnswer(reply);
        if (answer.file) {
          const video = entry.file instanceof HTMLInputElement ? entry.file.files?.[0] : null;
          if (video && answer.scene && typeof answer.scene === 'object') {
            entry.resolve({ ...answer, sceneFile: video });
          } else if (
            !video ||
            typeof answer.type !== 'string' ||
            !isBackgroundVideoType(answer.type)
          ) {
            throw new Error('监视进程返回的视频无效');
          } else {
            // A slice only adjusts the MIME type. Chromium keeps it backed by the disk file.
            entry.resolve({ ...answer, video: video.slice(0, video.size, answer.type) });
          }
        } else {
          entry.resolve(answer);
        }
      } catch (error) {
        entry.reject(error as Error);
      }
    },
    dispose(): void {
      document.getElementById(VIDEO_PARSE_DIALOG_ID)?.remove();
      for (const entry of pending.values()) {
        globalThis.clearTimeout(entry.timer);
        entry.reject(new Error('背景面板已关闭'));
      }
      pending.clear();
      blobs.clear();
      lastVideo = null;
    },
  };
}
