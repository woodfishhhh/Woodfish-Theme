import { createStyleManager } from '@woodfish/renderer-runtime';
import {
  CODEX_BACKGROUND_VIDEO_FRAME,
  CODEX_BACKGROUND_VIDEO_READY,
  CODEX_BACKGROUND_VIDEO_STILL,
} from '../backgroundVideo';
import { BackgroundStore, createBackgroundStore } from '../renderer/background';
import { createCodexBackgroundLayer } from '../renderer/backgroundLayer';
import {
  CODEX_DEFAULT_BACKGROUND_ID,
  composeCodexCoreView,
  normalizeCodexSettings,
} from '../settings';

const VIDEO_ID = '123456789abc';
const background = composeCodexCoreView(normalizeCodexSettings({ backgroundImage: VIDEO_ID }), {
  background: { enabled: true },
}).background;
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
const originalShowModal = HTMLDialogElement.prototype.showModal;

beforeEach(() => {
  jest.useFakeTimers();
  const paused = new WeakMap<HTMLMediaElement, boolean>();
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  jest.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
    this: HTMLMediaElement
  ) {
    return paused.get(this) ?? true;
  });
  jest.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement
  ) {
    paused.set(this, false);
  });
  jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement
  ) {
    paused.set(this, true);
  });
  jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  URL.createObjectURL = jest.fn((blob: Blob) => `blob:${blob.type}`);
  URL.revokeObjectURL = jest.fn();
  HTMLDialogElement.prototype.showModal = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
  HTMLDialogElement.prototype.showModal = originalShowModal;
  document.querySelectorAll('dialog').forEach((node) => node.remove());
});

function setup(pauseOnStartup = true) {
  const get = jest.fn(
    async (id: string) => new Blob(['test'], { type: id === VIDEO_ID ? 'video/mp4' : 'image/webp' })
  );
  const store: BackgroundStore = {
    canSave: true,
    get,
    list: async () => [],
    upload: async () => '',
    remove: async () => undefined,
    reply: () => undefined,
    dispose: () => undefined,
  };
  const report = jest.fn();
  const layer = createCodexBackgroundLayer(
    createStyleManager({ idPrefix: 'test-' }),
    store,
    report,
    pauseOnStartup
  );
  return { layer, get, report };
}

it('retries a transient read and restores the same selected video', async () => {
  const { layer, get } = setup();
  get.mockRejectedValueOnce(new Error('temporarily unavailable'));
  try {
    await layer.show(background);
    expect(document.querySelector('video')).toBeNull();
    expect(document.getElementById('test-background-image')?.textContent).toContain(
      'blob:image/webp'
    );
    await jest.advanceTimersByTimeAsync(1000);
    expect(document.querySelector('video')?.hasAttribute(CODEX_BACKGROUND_VIDEO_READY)).toBe(true);
    expect(get.mock.calls.map(([id]) => id)).toEqual([
      VIDEO_ID,
      CODEX_DEFAULT_BACKGROUND_ID,
      VIDEO_ID,
    ]);
  } finally {
    layer.dispose();
  }
});

it('releases the selected video before asking the store for the default background', async () => {
  const { layer, get } = setup();
  try {
    await layer.show(background);
    const video = document.querySelector('video')!;
    const switching = layer.show({ ...background, image: CODEX_DEFAULT_BACKGROUND_ID });
    expect(video.isConnected).toBe(false);
    expect(video.hasAttribute('src')).toBe(false);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video/mp4');
    await switching;
    expect(get.mock.calls.at(-1)).toEqual([CODEX_DEFAULT_BACKGROUND_ID]);
  } finally {
    layer.dispose();
  }
});

it('removes a failed video, restores a static background and keeps it on settings updates', async () => {
  const { layer, get, report } = setup();
  try {
    await layer.show(background);
    const video = document.querySelector('video')!;
    expect(video.hasAttribute(CODEX_BACKGROUND_VIDEO_READY)).toBe(true);

    video.dispatchEvent(new Event('error'));
    await jest.advanceTimersByTimeAsync(0);
    expect(document.querySelector('video')).toBeNull();
    expect(document.querySelector('canvas')).toBeNull();
    expect(document.getElementById('test-background-image')?.textContent).toContain(
      'blob:image/webp'
    );
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video/mp4');
    expect(report).toHaveBeenCalledWith('视频解码失败');
    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled();
    expect(document.querySelector('dialog')?.textContent).toContain('视频解析失败');
    createBackgroundStore('cdp').dispose();
    expect(document.querySelector('dialog')).toBeNull();

    await layer.show({ ...background, blur: background.blur + 1 });
    expect(get.mock.calls.map(([id]) => id)).toEqual([
      VIDEO_ID,
      CODEX_DEFAULT_BACKGROUND_ID,
      CODEX_DEFAULT_BACKGROUND_ID,
    ]);
    expect(document.querySelector('video')).toBeNull();
  } finally {
    layer.dispose();
  }
});

it('keeps the foreground watchdog without repeatedly copying decoded frames', async () => {
  const { layer } = setup();
  const draw = jest.fn();
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D);
  try {
    await layer.show(background);
    const video = document.querySelector('video')!;
    const frame = document.querySelector('canvas')!;
    let frameCount = 0;
    Object.defineProperties(video, {
      readyState: { value: 2 },
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
      getVideoPlaybackQuality: {
        value: () => ({ totalVideoFrames: ++frameCount, droppedVideoFrames: 0 }),
      },
    });
    video.dispatchEvent(new Event('loadeddata'));
    await jest.advanceTimersByTimeAsync(4000);
    expect(frameCount).toBe(4);
    expect(draw).toHaveBeenCalledTimes(1);
    jest.mocked(document.hasFocus).mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    expect(draw).toHaveBeenCalledTimes(2);
    layer.dispose();
    expect([frame.width, frame.height]).toEqual([0, 0]);
  } finally {
    layer.dispose();
  }
});

it('waits while hidden and falls back if visible playback stops presenting frames', async () => {
  const { layer, report } = setup();
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    await layer.show(background);
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'getVideoPlaybackQuality', {
      value: () => ({ totalVideoFrames: 10, droppedVideoFrames: 0 }),
    });
    await jest.advanceTimersByTimeAsync(6000);
    expect(video.isConnected).toBe(true);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await jest.advanceTimersByTimeAsync(6000);
    expect(report).toHaveBeenCalledWith('视频连续 5 秒没有新画面');
    expect(video.isConnected).toBe(false);
    expect(document.getElementById('test-background-image')).not.toBeNull();
  } finally {
    layer.dispose();
  }
});

it('keeps the same video and time when focus changes, even after the stall interval', async () => {
  const { layer, report } = setup();
  const focus = jest.mocked(document.hasFocus);
  const draw = jest.fn();
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D);
  try {
    await layer.show(background);
    const video = document.querySelector('video')!;
    const frame = document.querySelector('canvas')!;
    Object.defineProperties(video, {
      readyState: { value: 2 },
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
    });
    video.currentTime = 3.25;

    focus.mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    expect(video.paused).toBe(true);
    expect(video.hasAttribute(CODEX_BACKGROUND_VIDEO_STILL)).toBe(true);
    expect(frame.hasAttribute(CODEX_BACKGROUND_VIDEO_FRAME)).toBe(true);
    expect([frame.width, frame.height]).toEqual([1920, 1080]);
    expect(draw).toHaveBeenCalledWith(video, 0, 0);
    layer.fallbackVideo(VIDEO_ID);
    await jest.advanceTimersByTimeAsync(7000);
    expect(document.querySelector('video')).toBe(video);
    expect(report).not.toHaveBeenCalled();

    focus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    await jest.advanceTimersByTimeAsync(0);
    expect(video.paused).toBe(false);
    expect(video.hasAttribute(CODEX_BACKGROUND_VIDEO_STILL)).toBe(false);
    expect(video.currentTime).toBe(3.25);
  } finally {
    layer.dispose();
  }
});

it.each([true, false])(
  'keeps the launch-time video pause mode (%s) after a settings change',
  async (pauseOnStartup) => {
    const { layer, report } = setup(pauseOnStartup);
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    try {
      await layer.show({ ...background, pauseVideoWhenUnfocused: pauseOnStartup });
      const video = document.querySelector('video')!;
      jest.mocked(document.hasFocus).mockReturnValue(false);
      window.dispatchEvent(new Event('blur'));
      await jest.advanceTimersByTimeAsync(7000);
      expect(video.paused).toBe(pauseOnStartup);
      expect(video.hasAttribute(CODEX_BACKGROUND_VIDEO_STILL)).toBe(pauseOnStartup);
      expect(document.querySelector('video')).toBe(video);
      expect(report).not.toHaveBeenCalled();

      await layer.show({ ...background, pauseVideoWhenUnfocused: !pauseOnStartup });
      expect(video.paused).toBe(pauseOnStartup);
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(video.hasAttribute(CODEX_BACKGROUND_VIDEO_STILL)).toBe(pauseOnStartup);
      expect(video.paused).toBe(pauseOnStartup);
    } finally {
      layer.dispose();
    }
  }
);

it('does not count watchdog missedChecks before initial playback becomes ready', async () => {
  const { layer, report } = setup();
  let finishPlay!: () => void;
  jest.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishPlay = resolve;
      })
  );
  try {
    const showing = layer.show(background);
    await jest.advanceTimersByTimeAsync(7000);
    expect(report).not.toHaveBeenCalled();
    expect(document.querySelector('video')?.hasAttribute(CODEX_BACKGROUND_VIDEO_READY)).toBe(false);

    finishPlay();
    await showing;
    const video = document.querySelector('video')!;
    expect(video.hasAttribute(CODEX_BACKGROUND_VIDEO_READY)).toBe(true);
    Object.defineProperty(video, 'getVideoPlaybackQuality', {
      value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
    });
    await jest.advanceTimersByTimeAsync(5000);
    expect(report).toHaveBeenCalledWith('视频连续 5 秒没有新画面');
  } finally {
    layer.dispose();
  }
});
