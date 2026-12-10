import {
  blurBackgroundImage,
  createBackgroundLayer,
  resizeBackgroundImage,
  StyleManager,
} from '@woodfish/renderer-runtime';
import {
  CODEX_BACKGROUND_VIDEO_FRAME,
  CODEX_BACKGROUND_VIDEO_NODE_ID,
  CODEX_BACKGROUND_VIDEO_READY,
  CODEX_BACKGROUND_VIDEO_STILL,
  isAnimatedBackgroundWebp,
  isBackgroundVideoType,
} from '../backgroundVideo';
import {
  CODEX_DEFAULT_BACKGROUND_ID,
  CODEX_GRADIENT_BACKGROUND_ID,
  CodexCoreView,
  isWorkshopBackgroundId,
} from '../settings';
import { BackgroundStore, showVideoParseFailure } from './background';
import { startWorkshopScene } from './workshopScene';
import { CODEX_WORKSHOP_SCENE_TYPE } from '../protocol';

const VIDEO_CHECK_MS = 1000;
const VIDEO_MISSED_CHECKS = 5;
const VIDEO_DECODE_ERROR = '视频解码失败';
const BACKGROUND_READ_RETRY_MS = [1000, 2000];
type BackgroundView = CodexCoreView['background'];

const isForeground = (): boolean => !document.hidden && document.hasFocus();

function captureVideoFrame(video: HTMLVideoElement, frame: HTMLCanvasElement): void {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
  const context = frame.getContext('2d', { alpha: false });
  if (!context) return;
  try {
    if (frame.width !== video.videoWidth) frame.width = video.videoWidth;
    if (frame.height !== video.videoHeight) frame.height = video.videoHeight;
    context.drawImage(video, 0, 0);
    frame.setAttribute(CODEX_BACKGROUND_VIDEO_FRAME, '');
  } catch {
    // A decoded frame may become unavailable as the window loses focus. Keep the last copy.
  }
}

function watchVideoPlayback(
  node: HTMLVideoElement,
  frame: HTMLCanvasElement,
  pauseWhenUnfocused: boolean,
  showVideo: () => void,
  fail: (reason: string) => void
): { sync: () => Promise<void>; dispose: () => void } {
  const listeners = new AbortController();
  const { signal } = listeners;
  let ready = false;
  let starting = false;
  let previousFrames = 0;
  let missedChecks = 0;
  const shouldPause = (): boolean => pauseWhenUnfocused && !isForeground();

  function holdFrame(): void {
    if (node.hasAttribute(CODEX_BACKGROUND_VIDEO_STILL)) return;
    captureVideoFrame(node, frame);
    node.setAttribute(CODEX_BACKGROUND_VIDEO_STILL, '');
  }

  async function sync(): Promise<void> {
    missedChecks = 0;
    if (shouldPause()) holdFrame();
    if (ready && shouldPause()) {
      if (!node.paused) node.pause();
      return;
    }
    if (starting) return;
    if (!node.paused) {
      if (!shouldPause()) node.removeAttribute(CODEX_BACKGROUND_VIDEO_STILL);
      return;
    }
    starting = true;
    try {
      await node.play();
    } catch (error) {
      const interruptedInBackground =
        !isForeground() && error instanceof DOMException && error.name === 'AbortError';
      if (!signal.aborted && !interruptedInBackground) {
        fail(
          error instanceof DOMException && error.name === 'NotSupportedError'
            ? VIDEO_DECODE_ERROR
            : '视频无法开始播放'
        );
      }
      return;
    } finally {
      starting = false;
    }
    if (signal.aborted) return;
    if (!ready) {
      ready = true;
      showVideo();
    }
    if (shouldPause()) holdFrame();
    else node.removeAttribute(CODEX_BACKGROUND_VIDEO_STILL);
    if (shouldPause()) node.pause();
  }

  const onActivityChange = (): void => {
    void sync();
  };
  node.addEventListener('error', () => fail(VIDEO_DECODE_ERROR), { signal });
  node.addEventListener('ended', () => fail('视频意外停止'), { signal });
  node.addEventListener('loadeddata', () => captureVideoFrame(node, frame), { signal });
  document.addEventListener('visibilitychange', onActivityChange, { signal });
  window.addEventListener('focus', onActivityChange, { signal });
  window.addEventListener('blur', onActivityChange, { signal });
  const timer = window.setInterval(() => {
    if (!ready || !isForeground()) {
      missedChecks = 0;
      return;
    }
    const quality = node.getVideoPlaybackQuality();
    const frames = quality.totalVideoFrames - quality.droppedVideoFrames;
    missedChecks = frames !== previousFrames ? 0 : missedChecks + 1;
    previousFrames = frames;
    if (missedChecks >= VIDEO_MISSED_CHECKS) fail('视频连续 5 秒没有新画面');
  }, VIDEO_CHECK_MS);
  return {
    sync,
    dispose(): void {
      listeners.abort();
      window.clearInterval(timer);
    },
  };
}

export function createCodexBackgroundLayer(
  styles: StyleManager,
  store: BackgroundStore,
  reportFailure: (reason: string) => void,
  pauseVideoWhenUnfocused = true
): {
  show: (bg: BackgroundView) => Promise<void>;
  fallbackVideo: (backgroundId: string) => void;
  dispose: () => void;
} {
  const image = createBackgroundLayer(styles);
  let video: {
    id: string;
    node: HTMLVideoElement;
    frame: HTMLCanvasElement;
    url: string;
    playback: ReturnType<typeof watchVideoPlayback>;
  } | null = null;
  let selected: BackgroundView | null = null;
  let failedBackgroundId: string | null = null;
  let wanted: string | null = null;
  let revision = 0;
  let readRetries = 0;
  let readRetry: ReturnType<typeof setTimeout> | undefined;
  let closeVideoFailure: (() => void) | undefined;
  let sceneActivity: AbortController | undefined;
  let scene: ReturnType<typeof startWorkshopScene> | undefined;
  let sceneReady = false;
  let sceneFrame: HTMLCanvasElement | undefined;

  const loadDefault = (): Promise<Blob> => store.get(CODEX_DEFAULT_BACKGROUND_ID);

  function showImage(bg: BackgroundView, key: string, load: () => Promise<Blob>): Promise<void> {
    return image.show(key, load, (picture) =>
      blurBackgroundImage(picture, bg, { width: window.innerWidth, height: window.innerHeight })
    );
  }

  function clearVideo(): void {
    if (!video) return;
    video.playback.dispose();
    video.node.pause();
    video.node.remove();
    video.frame.width = 0;
    video.frame.height = 0;
    video.frame.remove();
    video.node.removeAttribute('src');
    video.node.load();
    URL.revokeObjectURL(video.url);
    video = null;
  }

  function clearScene(): void {
    const current = scene;
    scene = undefined;
    sceneReady = false;
    current?.dispose();
  }

  function clearSceneFrame(): void {
    if (!sceneFrame) return;
    sceneFrame.remove();
    sceneFrame.width = 0;
    sceneFrame.height = 0;
    sceneFrame = undefined;
  }

  function stopScene(): void {
    sceneActivity?.abort();
    sceneActivity = undefined;
    clearScene();
    clearSceneFrame();
  }

  function syncScene(): void {
    const bg = selected;
    if (!bg || !sceneActivity) return;
    if (isForeground() && failedBackgroundId !== bg.image) {
      if (!scene) {
        const mount = startWorkshopScene(
          bg.image,
          store,
          () => (selected?.size === 'contain' ? 'contain' : 'cover'),
          () => {
            if (scene !== mount) return;
            sceneReady = true;
            clearSceneFrame();
            image.dispose();
          },
          (reason) => {
            if (scene !== mount) return;
            failedBackgroundId = bg.image;
            clearScene();
            clearSceneFrame();
            syncScene();
            reportFailure(`工坊场景 ${bg.image}：${reason}`);
          }
        );
        scene = mount;
      }
      scene.sync();
    } else {
      const frame = scene?.captureFrame();
      if (frame) {
        clearSceneFrame();
        sceneFrame = frame;
        frame.id = 'woodfish-codex-workshop-scene-still';
        frame.setAttribute('aria-hidden', 'true');
        document.body.prepend(frame);
      }
      clearScene();
    }
    if (!sceneReady && !sceneFrame)
      void showImage(bg, `${wanted}|scene-fallback`, loadDefault).catch(() => undefined);
  }

  function dispose(): void {
    revision += 1;
    selected = null;
    failedBackgroundId = null;
    wanted = null;
    clearTimeout(readRetry);
    readRetries = 0;
    closeVideoFailure?.();
    closeVideoFailure = undefined;
    stopScene();
    clearVideo();
    image.dispose();
  }

  function useFallback(id: string, reason: string): void {
    if (selected?.image !== id || wanted === null || failedBackgroundId === id) return;
    revision += 1;
    failedBackgroundId = id;
    void showImage(selected, wanted, loadDefault).catch(() => undefined);
    reportFailure(reason);
    if (reason === VIDEO_DECODE_ERROR && isForeground()) {
      closeVideoFailure = showVideoParseFailure(false);
    }
  }

  function failVideo(node: HTMLVideoElement, reason: string): void {
    if (video?.node !== node) return;
    const id = video.id;
    clearVideo();
    useFallback(id, reason);
  }

  async function show(bg: BackgroundView): Promise<void> {
    if (!bg.enabled || bg.image === CODEX_GRADIENT_BACKGROUND_ID) return dispose();
    if (selected?.image !== bg.image) {
      stopScene();
      if (selected && isWorkshopBackgroundId(selected.image)) {
        // Stop showing Workshop media immediately, even while the replacement is loading.
        clearVideo();
        image.dispose();
      }
      failedBackgroundId = null;
      readRetries = 0;
      closeVideoFailure?.();
      closeVideoFailure = undefined;
    }
    selected = bg;
    const key = `${bg.image}|${bg.blur}|${bg.saturate}|${bg.size}`;
    if (wanted === key) return;
    clearTimeout(readRetry);
    wanted = key;
    const request = ++revision;
    if (sceneActivity) return syncScene();
    if (video?.id === bg.image) return;
    if (bg.image === CODEX_DEFAULT_BACKGROUND_ID) clearVideo();

    let picture: Blob;
    try {
      picture = await (failedBackgroundId === bg.image ? loadDefault() : store.get(bg.image));
    } catch {
      if (revision !== request) return;
      clearVideo();
      const delay = BACKGROUND_READ_RETRY_MS[readRetries++];
      if (delay !== undefined) {
        readRetry = setTimeout(() => {
          if (revision !== request || !selected) return;
          wanted = null;
          void show(selected).catch(() => undefined);
        }, delay);
      }
      if (bg.image !== CODEX_DEFAULT_BACKGROUND_ID && failedBackgroundId !== bg.image) {
        await showImage(bg, `${key}|fallback`, loadDefault).catch(() => undefined);
      }
      return;
    }
    if (revision !== request) return;
    readRetries = 0;
    clearVideo();
    if (picture.type === CODEX_WORKSHOP_SCENE_TYPE && isWorkshopBackgroundId(bg.image)) {
      sceneActivity = new AbortController();
      const { signal } = sceneActivity;
      window.addEventListener('blur', syncScene, { signal });
      window.addEventListener('focus', syncScene, { signal });
      document.addEventListener('visibilitychange', syncScene, { signal });
      return syncScene();
    }
    if (!isBackgroundVideoType(picture.type)) {
      const workshop = isWorkshopBackgroundId(bg.image) && failedBackgroundId !== bg.image;
      if (workshop) {
        try {
          // The soft-image path tolerates decode failures; validate a Workshop image first.
          const bitmap = await createImageBitmap(picture);
          bitmap.close();
        } catch {
          if (revision === request) useFallback(bg.image, '工坊图片解码失败');
          return;
        }
        if (revision !== request) return;
      }
      await showImage(bg, workshop ? `${key}|${request}` : key, async () => {
        if (
          picture.type === 'image/webp' &&
          bg.image !== CODEX_DEFAULT_BACKGROUND_ID &&
          failedBackgroundId !== bg.image &&
          isAnimatedBackgroundWebp(new Uint8Array(await picture.slice(0, 21).arrayBuffer()))
        ) {
          // Previously saved animated WebP wallpapers can still be used as a static image.
          return resizeBackgroundImage(picture).catch(loadDefault);
        }
        return picture;
      });
      return;
    }

    const node = document.createElement('video');
    const url = URL.createObjectURL(picture);
    node.id = CODEX_BACKGROUND_VIDEO_NODE_ID;
    node.style.display = 'none';
    node.muted = true;
    node.loop = true;
    node.playsInline = true;
    node.setAttribute('aria-hidden', 'true');
    node.src = url;
    const frame = document.createElement('canvas');
    frame.style.display = 'none';
    frame.setAttribute('aria-hidden', 'true');
    const playback = watchVideoPlayback(
      node,
      frame,
      pauseVideoWhenUnfocused,
      () => {
        image.dispose();
        node.setAttribute(CODEX_BACKGROUND_VIDEO_READY, '');
      },
      (reason) => failVideo(node, reason)
    );
    video = { id: bg.image, node, frame, url, playback };
    document.body.prepend(node, frame);
    await playback.sync();
  }
  return {
    show,
    fallbackVideo(backgroundId): void {
      if (selected?.image !== backgroundId || !isForeground()) return;
      clearVideo();
      useFallback(backgroundId, 'GPU 进程已重启');
    },
    dispose,
  };
}
