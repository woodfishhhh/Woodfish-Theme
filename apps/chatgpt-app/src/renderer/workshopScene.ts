import { BackgroundStore } from './background';
import { prepareWorkshopClock } from './workshopClock';

type SceneSource = {
  scenePkg(signal: AbortSignal): Promise<ArrayBuffer>;
  project(): Promise<unknown>;
  dispose(): void;
};

type Scene = {
  canvas: HTMLCanvasElement;
  paused: boolean;
  setFit(fit: 'cover' | 'contain'): void;
  setProperties(values: Record<string, string>): void;
  pushPointer(x: number, y: number, buttons: number): void;
  load(source: SceneSource): Promise<void>;
  destroy(): void;
};

type Engine = {
  createScene(
    host: HTMLElement,
    options: {
      fps: number;
      renderDpr: number;
      fit: 'cover' | 'contain';
      audio: null;
      media: null;
      pointer: null;
      volume: number;
      scripts: false;
      localAssets: 'off';
      bake: false;
      mountTimeoutMs: number;
    }
  ): Scene;
};

function readScenePackage(file: Blob, signal: AbortSignal): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const abort = (): void => reader.abort();
    signal.addEventListener('abort', abort, { once: true });
    reader.onloadend = (): void => signal.removeEventListener('abort', abort);
    reader.onload = (): void => resolve(reader.result as ArrayBuffer);
    reader.onerror = (): void =>
      reject(new Error('Failed to read scene package', { cause: reader.error }));
    reader.onabort = (): void =>
      reject(new Error('Scene package read aborted', { cause: signal.reason }));
    reader.readAsArrayBuffer(file);
  });
}

function createSceneSource(file: Blob, project: Record<string, unknown>): SceneSource {
  let bytes: (ArrayBuffer & { transfer?(length: number): ArrayBuffer }) | undefined;
  return {
    async scenePkg(signal): Promise<ArrayBuffer> {
      const loaded = await readScenePackage(file, signal);
      signal.throwIfAborted();
      bytes = loaded;
      return loaded;
    },
    project: () => Promise.resolve(project),
    dispose(): void {
      // WebWallGL has destroyed the scene before disposing its source.
      // Drop the owned backing store even if old typed-array views still await GC.
      bytes?.transfer?.(0);
      bytes = undefined;
    },
  };
}

export function startWorkshopScene(
  id: string,
  store: Pick<BackgroundStore, 'getScene'>,
  currentFit: () => 'cover' | 'contain',
  ready: () => void,
  fallback: () => void
): { sync: () => void; captureFrame: () => HTMLCanvasElement | undefined; dispose: () => void } {
  const host = document.createElement('div');
  host.id = 'woodfish-codex-workshop-scene';
  host.setAttribute('aria-hidden', 'true');
  const events = new AbortController();
  let scene: Scene | undefined;
  let mountedReady = false;
  let appliedFit: 'cover' | 'contain' | undefined;
  let revealFrame: number | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const sync = (): void => {
    if (!scene || !mountedReady) return;
    const fit = currentFit();
    if (fit !== appliedFit) {
      scene.setFit(fit);
      appliedFit = fit;
    }
  };
  const captureFrame = (): HTMLCanvasElement | undefined => {
    const source = mountedReady ? scene?.canvas : undefined;
    if (!source?.width || !source.height) return undefined;
    const frame = document.createElement('canvas');
    try {
      if (source.getContext('webgl2')?.isContextLost()) return undefined;
      const context = frame.getContext('2d', { alpha: false });
      if (!context) return undefined;
      frame.width = source.width;
      frame.height = source.height;
      // WebWallGL preserves its drawing buffer between frames.
      context.drawImage(source, 0, 0);
      return frame;
    } catch {
      frame.width = 0;
      frame.height = 0;
      return undefined;
    }
  };
  const dispose = (): void => {
    events.abort();
    if (revealFrame !== undefined) window.cancelAnimationFrame(revealFrame);
    clearInterval(timer);
    const mounted = scene;
    scene = undefined;
    mountedReady = false;
    // WebWallGL can allocate the context before its normal renderer disposal is installed.
    const gl = host
      .querySelector<HTMLCanvasElement>('canvas[data-webwallgl-gl]')
      ?.getContext('webgl2');
    try {
      mounted?.destroy();
    } finally {
      if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
      host.remove();
    }
  };
  const run = async (): Promise<void> => {
    const media = await store.getScene?.(id, events.signal);
    if (events.signal.aborted) return;
    const engine = (globalThis as { __woodfishLocalSceneEngine?: Engine })
      .__woodfishLocalSceneEngine;
    if (!media || !engine) throw new Error('场景不可用');
    const { file, project, values } = await prepareWorkshopClock(media.file, media.project);
    if (events.signal.aborted) return;
    document.body.prepend(host);
    appliedFit = currentFit();
    const mounted = engine.createScene(host, {
      fps: 30,
      renderDpr: 1,
      fit: appliedFit,
      audio: null,
      media: null,
      pointer: null,
      volume: 0,
      scripts: false,
      localAssets: 'off',
      bake: false,
      mountTimeoutMs: 12_000,
    });
    scene = mounted;
    await mounted.load(createSceneSource(file, { ...project, type: 'scene' }));
    if (events.signal.aborted) return;
    window.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType !== 'mouse' || mounted.paused) return;
        const bounds = mounted.canvas.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width;
        const y = (event.clientY - bounds.top) / bounds.height;
        if (x >= 0 && x <= 1 && y >= 0 && y <= 1) mounted.pushPointer(x, y, 0);
      },
      { capture: true, passive: true, signal: events.signal }
    );
    if (values) {
      let previous = '';
      timer = setInterval(() => {
        if (!scene || scene.paused) return;
        const next = values(new Date());
        const key = JSON.stringify(next);
        if (key === previous) return;
        previous = key;
        scene.setProperties(next);
      }, 1000);
    }
    scene.canvas.addEventListener(
      'webglcontextlost',
      () => {
        dispose();
        fallback();
      },
      { once: true, signal: events.signal }
    );
    // Give the live canvas a paint cycle below the outgoing image before removing it.
    host.dataset.woodfishSceneRendered = '';
    revealFrame = window.requestAnimationFrame(() => {
      revealFrame = window.requestAnimationFrame(() => {
        revealFrame = undefined;
        mountedReady = true;
        sync();
        host.dataset.woodfishSceneReady = '';
        ready();
      });
    });
  };
  void run().catch(() => {
    if (events.signal.aborted) return;
    dispose();
    fallback();
  });
  return { sync, captureFrame, dispose };
}
