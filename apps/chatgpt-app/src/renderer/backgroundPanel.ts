import { DEFAULT_BACKGROUND } from '@woodfish/theme-core';
import {
  BackgroundImageError,
  buildBackgroundFillImage,
  resizeBackgroundImage,
} from '@woodfish/renderer-runtime';
import {
  BACKGROUND_VIDEO_EXTENSIONS,
  BACKGROUND_VIDEO_FORMATS,
  CODEX_BACKGROUND_VIDEO_MAX_BYTES,
  CODEX_BACKGROUND_VIDEO_MAX_MB,
  isAnimatedBackgroundWebp,
  isBackgroundVideoType,
  readBackgroundVideoFormat,
} from '../backgroundVideo';
import { CodexBackgroundEntry, CodexWorkshopEntry } from '../protocol';
import {
  CODEX_DEFAULT_BACKGROUND_ID,
  CODEX_GRADIENT_BACKGROUND_ID,
  CodexBackgroundId,
  isWorkshopBackgroundId,
} from '../settings';
import { BackgroundStore, showVideoParseFailure } from './background';
import { Look, element, labelBlock, switchControl } from './panelDom';

export interface BackgroundPanelOptions {
  image: () => CodexBackgroundId;
  choose: (image: CodexBackgroundId) => void;
  workshopEnabled: () => boolean;
  setWorkshopEnabled: (enabled: boolean) => void;
  pauseVideoWhenUnfocused: () => boolean;
  setPauseVideoWhenUnfocused: (pause: boolean) => void;
  store: BackgroundStore;
}

export interface BackgroundSection {
  rows: HTMLElement[];
  sync: () => void;
  dispose: () => void;
}

const hasVideoExtension = (name: string): boolean =>
  BACKGROUND_VIDEO_EXTENSIONS.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase()) &&
  name.includes('.');

class VideoParseError extends Error {
  constructor() {
    super('视频解析失败');
  }
}

export async function prepareBackgroundUpload(file: Blob, name = ''): Promise<Blob> {
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const video = readBackgroundVideoFormat(head, file.size);
  if (video) {
    if (file.size > CODEX_BACKGROUND_VIDEO_MAX_BYTES) {
      throw new BackgroundImageError(`视频需在 ${CODEX_BACKGROUND_VIDEO_MAX_MB} MB 以内`);
    }
    return file.slice(0, file.size, video.type);
  }
  if (isAnimatedBackgroundWebp(head)) throw new BackgroundImageError('不支持动态 WebP');
  if (hasVideoExtension(name) || isBackgroundVideoType(file.type)) throw new VideoParseError();
  return resizeBackgroundImage(file);
}

const isBackgroundFileType = (type: string): boolean =>
  type.startsWith('image/') || isBackgroundVideoType(type);

async function videoThumbnail(picture: Blob): Promise<Blob | null> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(picture);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = (): void => reject(new VideoParseError());
      video.addEventListener('loadeddata', () => (video.videoWidth ? resolve() : fail()), {
        once: true,
      });
      video.addEventListener('error', fail, { once: true });
      timeout = setTimeout(fail, 8000);
      video.src = url;
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 240 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    try {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8));
    } catch {
      return null;
    }
  } finally {
    clearTimeout(timeout);
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

function buildWorkshopSection(
  look: Look,
  options: BackgroundPanelOptions,
  syncBackground: () => void
): BackgroundSection | null {
  const { store } = options;
  if (!store.canSave || !store.listWorkshop) return null;
  const listWorkshop = store.listWorkshop.bind(store);
  const label = '启用 Wallpaper Engine 本地工坊壁纸';
  const toggle = switchControl(label, { 'data-woodfish-workshop-enabled': '' });
  const tiles = element('div', 'woodfish-settings-tiles woodfish-background-tiles', {
    role: 'radiogroup',
    'aria-label': 'Wallpaper Engine 工坊壁纸',
  });
  const status = element('div', 'woodfish-background-status', { role: 'status' });
  const expand = element(
    'button',
    'woodfish-workshop-button woodfish-workshop-toggle',
    {
      type: 'button',
      'aria-expanded': 'false',
    },
    ['展开更多']
  );
  const previousPage = element(
    'button',
    'woodfish-workshop-button',
    {
      type: 'button',
      'aria-label': '上一页',
    },
    ['<<']
  );
  const nextPage = element(
    'button',
    'woodfish-workshop-button',
    {
      type: 'button',
      'aria-label': '下一页',
    },
    ['>>']
  );
  const pageLabel = element('span', '', { role: 'status' });
  const pagination = element(
    'nav',
    'woodfish-workshop-pagination',
    {
      'aria-label': '工坊壁纸分页',
      hidden: '',
    },
    [previousPage, pageLabel, nextPage]
  );
  const actions = element('div', 'woodfish-workshop-actions', { hidden: '' }, [expand, pagination]);
  const gallery = element(
    'div',
    `${look.row} woodfish-settings-gallery-row woodfish-workshop-gallery`,
    { hidden: '' },
    [tiles, status, actions]
  );
  const urls = new Set<string>();
  const pending: { preview: HTMLElement; id: string; request: number }[] = [];
  let loading = 0;
  let enabled = false;
  let disposed = false;
  let revision = 0;
  let entries: CodexWorkshopEntry[] = [];
  let columns = 1;
  let expanded = false;
  let page = 0;
  const active = (request: number): boolean => !disposed && enabled && revision === request;

  async function paintThumbnail(preview: HTMLElement, id: string, request: number): Promise<void> {
    if (!active(request) || !tiles.contains(preview)) return;
    try {
      // Previews are optional. Never read the full wallpaper just to paint its tile.
      const blob = await store.getThumbnail?.(id);
      if (!blob || !active(request) || !tiles.contains(preview)) return;
      const url = URL.createObjectURL(blob);
      urls.add(url);
      preview.style.backgroundImage = `url("${url}")`;
      preview.textContent = '';
    } catch {
      // Keep the image/video label when its preview is missing or unreadable.
    }
  }

  function loadThumbnails(): void {
    while (loading < 3 && pending.length) {
      const { preview, id, request } = pending.shift()!;
      if (!active(request) || !tiles.contains(preview)) continue;
      loading++;
      void paintThumbnail(preview, id, request).finally(() => {
        loading--;
        loadThumbnails();
      });
    }
  }

  const observer =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((items) => {
          for (const { isIntersecting, target } of items) {
            if (!isIntersecting || !(target instanceof HTMLElement) || !tiles.contains(target))
              continue;
            observer?.unobserve(target);
            const id = target.dataset.woodfishWorkshopPreview;
            if (id) pending.push({ preview: target, id, request: revision });
          }
          loadThumbnails();
        });

  function clearTiles(): void {
    observer?.disconnect();
    pending.length = 0;
    tiles.replaceChildren();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  }

  function renderPage(): void {
    if (entries.length <= columns) expanded = false;
    const pageSize = columns * (expanded ? 4 : 1);
    const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
    page = expanded ? Math.min(page, pageCount - 1) : 0;
    clearTiles();
    for (const { id, name, kind } of entries.slice(page * pageSize, (page + 1) * pageSize)) {
      const preview = element(
        'span',
        'woodfish-settings-preview woodfish-background-thumb',
        { 'aria-hidden': 'true', 'data-woodfish-workshop-preview': id },
        [{ video: '视频', image: '图片', scene: '场景' }[kind]]
      );
      tiles.append(
        element(
          'button',
          'woodfish-settings-tile',
          { type: 'button', role: 'radio', 'data-woodfish-background': id },
          [preview, element('span', 'woodfish-workshop-title', { title: name }, [name])]
        )
      );
      if (observer) observer.observe(preview);
      else pending.push({ preview, id, request: revision });
    }
    actions.hidden = entries.length <= columns;
    expand.setAttribute('aria-expanded', String(expanded));
    expand.textContent = expanded ? '收起' : '展开更多';
    pagination.hidden = !expanded || pageCount <= 1;
    previousPage.disabled = page === 0;
    nextPage.disabled = page === pageCount - 1;
    pageLabel.textContent = `${page + 1} / ${pageCount}`;
    loadThumbnails();
    sync();
  }

  function readColumns(): number {
    // Chromium resolves repeat(auto-fill) into one pixel width per grid column.
    const tracks = getComputedStyle(tiles).gridTemplateColumns.match(/\d+(?:\.\d+)?px/g);
    return Math.max(1, tracks?.length ?? 0);
  }

  const resize =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          if (!enabled || disposed || !entries.length || !tiles.clientWidth) return;
          const count = readColumns();
          if (count === columns) return;
          page = Math.floor((page * columns) / count);
          columns = count;
          renderPage();
        });
  resize?.observe(tiles);

  async function load(request: number): Promise<void> {
    status.textContent = '正在读取本地工坊壁纸……';
    try {
      const loaded = await listWorkshop();
      if (!active(request)) return;
      entries = loaded;
      columns = readColumns();
      status.textContent = entries.length ? '' : '未找到受支持的本地工坊壁纸';
      renderPage();
    } catch {
      if (active(request)) status.textContent = '无法读取本地工坊壁纸';
    }
  }

  function sync(): void {
    if (disposed) return;
    const next = options.workshopEnabled();
    toggle.setAttribute('aria-checked', String(next));
    if (enabled !== next) {
      enabled = next;
      const request = ++revision;
      gallery.hidden = !enabled;
      if (enabled) void load(request);
      else {
        entries = [];
        expanded = false;
        page = 0;
        actions.hidden = true;
        status.textContent = '';
        clearTiles();
      }
    }
    for (const tile of tiles.querySelectorAll<HTMLElement>('[data-woodfish-background]')) {
      tile.setAttribute(
        'aria-checked',
        String(tile.dataset.woodfishBackground === options.image())
      );
    }
  }

  toggle.addEventListener('click', () => {
    if (disposed) return;
    options.setWorkshopEnabled(!options.workshopEnabled());
    syncBackground();
  });
  expand.addEventListener('click', () => {
    expanded = !expanded;
    page = 0;
    renderPage();
  });
  previousPage.addEventListener('click', () => {
    page--;
    renderPage();
  });
  nextPage.addEventListener('click', () => {
    page++;
    renderPage();
  });
  tiles.addEventListener('click', (event) => {
    if (disposed || !enabled) return;
    const target = event.target instanceof Element ? event.target : null;
    const choice = target?.closest<HTMLElement>('[data-woodfish-background]');
    const id = choice?.dataset.woodfishBackground;
    if (!id || !isWorkshopBackgroundId(id)) return;
    options.choose(id);
    syncBackground();
  });

  return {
    rows: [
      element('div', look.row, {}, [
        labelBlock(
          look,
          label,
          '支持本地图片和视频，安装场景渲染器后也可使用场景。不支持网页壁纸。关闭后保留选择，暂用默认背景。'
        ),
        element('div', look.rowRight, {}, [toggle]),
      ]),
      gallery,
    ],
    sync,
    dispose(): void {
      disposed = true;
      resize?.disconnect();
      clearTiles();
    },
  };
}

export function buildBackgroundSection(
  look: Look,
  options: BackgroundPanelOptions
): BackgroundSection {
  const { store } = options;
  let entries: CodexBackgroundEntry[] = [];
  let busy = false;
  let disposed = false;
  const thumbs = new Map<string, Promise<string | null>>();
  // Open and decode one video preview at a time.
  let videoQueue = Promise.resolve();

  const status = element('div', 'woodfish-background-status', { role: 'status' });
  const tiles = element('div', 'woodfish-settings-tiles woodfish-background-tiles', {
    role: 'radiogroup',
    'aria-label': '背景素材',
  });
  const input = element('input', '', {
    type: 'file',
    accept: [
      'image/jpeg',
      'image/png',
      'image/webp',
      ...BACKGROUND_VIDEO_EXTENSIONS.map((ext) => `.${ext}`),
    ].join(','),
    hidden: '',
  });
  const pauseLabel = '视频壁纸失焦时暂停';
  const pauseSwitch = switchControl(pauseLabel, { 'data-woodfish-background-pause-video': '' });
  pauseSwitch.addEventListener('click', () => {
    options.setPauseVideoWhenUnfocused(!options.pauseVideoWhenUnfocused());
    sync();
  });
  const say = (text: string): void => {
    status.textContent = text;
  };

  function thumbnail(id: string, video?: boolean): Promise<string | null> {
    let url = thumbs.get(id);
    if (!url) {
      const load = async (): Promise<string | null> => {
        if (disposed) throw new Error('背景面板已关闭');
        if (video) {
          const cached = await store.getThumbnail?.(id).catch(() => null);
          if (disposed) throw new Error('背景面板已关闭');
          if (cached) return URL.createObjectURL(cached);
        }
        const blob = await store.get(id);
        if (disposed) throw new Error('背景面板已关闭');
        const thumb = video
          ? await videoThumbnail(blob)
          : await resizeBackgroundImage(blob, 240, 0.8);
        if (!thumb) return null;
        if (video) void store.saveThumbnail?.(id, thumb).catch(() => undefined);
        return URL.createObjectURL(thumb);
      };
      url = video ? videoQueue.then(load) : load();
      if (video)
        videoQueue = url.then(
          () => undefined,
          () => undefined
        );
      thumbs.set(id, url);
    }
    return url;
  }

  function paintThumbnail(preview: HTMLElement, id: string, video?: boolean): void {
    void thumbnail(id, video)
      .then((url) => {
        if (disposed || !url) return;
        preview.style.backgroundImage = `url("${url}")`;
        if (video) preview.textContent = '';
      })
      .catch(() => undefined);
  }

  const observer =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((items) => {
          for (const { target, isIntersecting } of items) {
            if (!isIntersecting || !(target instanceof HTMLElement) || !target.isConnected)
              continue;
            observer?.unobserve(target);
            const id = target.dataset.woodfishVideoPreview;
            if (id) paintThumbnail(target, id, true);
          }
        });

  function tile({ id, name, video }: CodexBackgroundEntry, removable: boolean): HTMLElement {
    const preview = element(
      'span',
      'woodfish-settings-preview woodfish-background-thumb',
      { 'aria-hidden': 'true' },
      video ? ['视频'] : []
    );
    if (id === CODEX_GRADIENT_BACKGROUND_ID) {
      preview.style.backgroundImage = buildBackgroundFillImage(DEFAULT_BACKGROUND.fill);
    } else if (video && observer) {
      preview.dataset.woodfishVideoPreview = id;
      observer.observe(preview);
    } else {
      paintThumbnail(preview, id, video);
    }
    const button = element(
      'button',
      'woodfish-settings-tile',
      { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-woodfish-background': id },
      [preview, element('span', '', {}, [name])]
    );
    if (!removable) return button;
    return element('div', 'woodfish-background-tile-wrap', {}, [
      button,
      element(
        'button',
        'woodfish-background-remove',
        { type: 'button', 'aria-label': `删除 ${name}`, 'data-woodfish-background-remove': id },
        ['×']
      ),
    ]);
  }

  const workshop = buildWorkshopSection(look, options, sync);

  function sync(): void {
    const saved = options.image();
    const image =
      isWorkshopBackgroundId(saved) && (!workshop || !options.workshopEnabled())
        ? CODEX_DEFAULT_BACKGROUND_ID
        : saved;
    workshop?.sync();
    pauseSwitch.setAttribute('aria-checked', String(options.pauseVideoWhenUnfocused()));
    for (const button of tiles.querySelectorAll<HTMLElement>('[data-woodfish-background]')) {
      button.setAttribute('aria-checked', String(button.dataset.woodfishBackground === image));
    }
  }

  function renderTiles(): void {
    observer?.disconnect();
    const children: HTMLElement[] = [
      tile({ id: CODEX_DEFAULT_BACKGROUND_ID, name: '彩云' }, false),
      tile({ id: CODEX_GRADIENT_BACKGROUND_ID, name: '彩云渐变' }, false),
      ...entries.map((entry) => tile(entry, true)),
    ];
    if (store.canSave) {
      children.push(
        element(
          'button',
          'woodfish-settings-tile woodfish-background-upload',
          { type: 'button', 'data-woodfish-background-upload': '' },
          [
            element(
              'span',
              'woodfish-settings-preview woodfish-background-plus',
              { 'aria-hidden': 'true' },
              ['+']
            ),
            element('span', '', {}, ['上传图片或视频…']),
          ]
        )
      );
    }
    tiles.replaceChildren(...children);
    sync();
  }

  async function upload(file: File): Promise<void> {
    if (busy) return;
    busy = true;
    say('正在处理背景文件……');
    try {
      const picture = await prepareBackgroundUpload(file, file.name);
      const preview = isBackgroundVideoType(picture.type) ? await videoThumbnail(picture) : null;
      if (disposed) return;
      const id = await store.upload(file.name.slice(0, 60) || '背景', picture, file);
      if (preview) void store.saveThumbnail?.(id, preview).catch(() => undefined);
      if (disposed) return;
      if (preview && !thumbs.has(id)) {
        thumbs.set(id, Promise.resolve(URL.createObjectURL(preview)));
      }
      entries = await store.list().catch(() => entries);
      if (disposed) return;
      options.choose(id);
      say(`已使用 ${file.name}`);
      renderTiles();
    } catch (err) {
      if (disposed) return;
      if (err instanceof VideoParseError) showVideoParseFailure();
      say(
        err instanceof BackgroundImageError || err instanceof VideoParseError
          ? err.message
          : `上传失败：${(err as Error).message}`
      );
    } finally {
      busy = false;
    }
  }

  async function removeSaved(id: string): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      if (options.image() === id) options.choose(CODEX_DEFAULT_BACKGROUND_ID);
      await store.remove(id);
      releaseThumbnail(thumbs.get(id));
      thumbs.delete(id);
      if (disposed) return;
      entries = entries.filter((e) => e.id !== id);
      say('已删除');
      renderTiles();
    } catch (err) {
      say(`删除失败：${(err as Error).message}`);
    } finally {
      busy = false;
    }
  }

  function releaseThumbnail(url?: Promise<string | null>): void {
    void url
      ?.then((value) => {
        if (value) URL.revokeObjectURL(value);
      })
      .catch(() => undefined);
  }

  tiles.addEventListener('click', (event) => {
    const t = event.target instanceof Element ? event.target : null;
    if (!t) return;
    const rem = t.closest<HTMLElement>('[data-woodfish-background-remove]');
    if (rem) return void removeSaved(rem.dataset.woodfishBackgroundRemove ?? '');
    if (t.closest('[data-woodfish-background-upload]')) return input.click();
    const choice = t.closest<HTMLElement>('[data-woodfish-background]');
    if (choice) {
      options.choose(choice.dataset.woodfishBackground ?? CODEX_DEFAULT_BACKGROUND_ID);
      say('');
      sync();
    }
  });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void upload(file);
  });

  const onDragOver = (e: DragEvent): void => {
    if (
      [...(e.dataTransfer?.items ?? [])].some(
        (i) => i.kind === 'file' && (isBackgroundFileType(i.type) || i.type === '')
      )
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (e: DragEvent): void => {
    const file =
      [...(e.dataTransfer?.files ?? [])].find(
        (f) => isBackgroundFileType(f.type) || hasVideoExtension(f.name)
      ) ?? null;
    if (file && store.canSave) {
      e.preventDefault();
      e.stopPropagation();
      void upload(file);
    }
  };
  if (store.canSave) {
    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('drop', onDrop, true);
  }

  renderTiles();
  void store
    .list()
    .then((list) => {
      if (!disposed) {
        entries = list;
        renderTiles();
      }
    })
    .catch(() => undefined);

  return {
    rows: [
      element('div', `${look.row} woodfish-settings-gallery-row`, {}, [
        labelBlock(
          look,
          '背景素材',
          store.canSave
            ? `支持 JPG、PNG、静态 WebP 图片，以及 ${CODEX_BACKGROUND_VIDEO_MAX_MB} MB 以内的 ${BACKGROUND_VIDEO_FORMATS} 视频。视频由 Codex 解码，静音循环播放。`
            : 'Codex++ 用户脚本模式没有后台进程，只能使用默认背景和渐变'
        ),
        tiles,
        input,
        status,
      ]),
      ...(workshop?.rows ?? []),
      ...(store.canSave
        ? [
            element('div', look.row, {}, [
              labelBlock(
                look,
                pauseLabel,
                '修改后需完全退出并重新启动 Codex 才会生效。关闭后允许视频壁纸在后台播放，会增加功耗。'
              ),
              element('div', look.rowRight, {}, [pauseSwitch]),
            ]),
          ]
        : []),
    ],
    sync,
    dispose(): void {
      disposed = true;
      workshop?.dispose();
      observer?.disconnect();
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('drop', onDrop, true);
      for (const url of thumbs.values()) releaseThumbnail(url);
      thumbs.clear();
    },
  };
}
