import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CODEX_BACKGROUND_VIDEO_MAX_BYTES } from '@woodfish/chatgpt-app';
import { BACKGROUND_IMAGE_LIMITS } from '@woodfish/theme-core';
import { createWorkshopBackgrounds } from '../codex/workshopBackgrounds';

const CONTENT = path.join('steamapps', 'workshop', 'content', '431960');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP8zwACTGCSAQANHQEDgslx/wAAAABJRU5ErkJggg==',
  'base64'
);
const APNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAACAAAAAgAAAAAAAAAAAAEACgAA6FTcAAAAABBJREFUeJxj/M8AAkxgkgEADR0BA4LJcf8AAAAaZmNUTAAAAAEAAAACAAAAAgAAAAAAAAAAAAEACgAAcyc21AAAABZmZEFUAAAAAnicY2Rg+M/AwMDEAAYACx8BAyVgX34AAAAASUVORK5CYII=',
  'base64'
);
const WEBP = Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAUAAAAcQ/Y/+ByKi/wEA', 'base64');
const ANIMATED_WEBP = Buffer.from(
  'UklGRsQAAABXRUJQVlA4WAoAAAACAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GSgAAAAAAAAAAAAEAAAEAAGQAAAJWUDggMgAAADABAJ0BKgIAAgABQCYloAADcAD+8ut///mwP/bz/wR6Af//0uD//pcH//S4P/SkAAAAQU5NRkYAAAAAAAAAAAABAAABAABkAAAAVlA4IC4AAAA0AQCdASoCAAIAAAAmJaAAA3AA/vtV4///S4P/+lwf/9Lg/9Lg//rV5Vesq6AA',
  'base64'
);
const GIF = Buffer.from('R0lGODdhAgACAIEAAP8AAAAAAAAAAAAAACwAAAAAAgACAAAIBgABCAQQEAA7', 'base64');
const MP4_HEADER = Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00');

type Workshop = ReturnType<typeof createWorkshopBackgrounds>;
let temp: string;
let steam: string;
let workshop: Workshop;

beforeEach(() => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'woodfish-workshop-'));
  steam = path.join(temp, 'steam');
  workshop = createWorkshopBackgrounds(() => [steam]);
});

afterEach(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});

function project(id: string, manifest: Record<string, unknown>, library = steam): string {
  const dir = path.join(library, CONTENT, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.json'), '\uFEFF' + JSON.stringify(manifest));
  return dir;
}

function directoryLink(target: string, link: string): void {
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}

it('lists scenes only with the optional renderer and resolves only contained scene packages', async () => {
  const good = project('1', { title: 'Scene', type: 'scene', file: 'scene.json' });
  const bad = project('2', { type: 'scene', file: '../1/scene.pkg' });
  const corrupt = project('3', { type: 'scene', file: 'broken.pkg' });
  const pkg = path.join(good, 'scene.pkg');
  const header = Buffer.from('\x08\0\0\0PKGV0012\0\0\0\0');
  fs.writeFileSync(pkg, header);
  fs.writeFileSync(path.join(bad, 'scene.pkg'), header);
  fs.writeFileSync(path.join(corrupt, 'broken.pkg'), 'not a scene package');
  expect(await workshop.list()).toEqual([]);
  expect(await workshop.scene('we-1')).toBeNull();
  const withScenes = createWorkshopBackgrounds(() => [steam], true);
  expect((await withScenes.scene('we-1'))?.file).toBe(pkg);
  expect(await withScenes.scene('we-3')).toBeNull();
  expect(await withScenes.list()).toEqual([{ id: 'we-1', name: 'Scene', kind: 'scene' }]);
  expect(await withScenes.scene('we-2')).toBeNull();
  fs.writeFileSync(pkg, header.subarray(0, 12));
  expect(await withScenes.scene('we-1')).toBeNull();
  fs.rmSync(pkg);
  expect(await withScenes.scene('we-1')).toBeNull();
});

function gifWithFrames(width: number, height: number, count: number): Buffer {
  const header = Buffer.from(GIF.subarray(0, 25));
  header.writeUInt16LE(width, 6);
  header.writeUInt16LE(height, 8);
  const frame = GIF.subarray(25, -1);
  return Buffer.concat([header, ...Array<Buffer>(count).fill(frame), Buffer.from([0x3b])]);
}

it('shares concurrent list requests, yields during disk scanning, and returns all batches', async () => {
  for (let id = 1; id <= 25; id++) {
    const dir = project(String(id), { type: 'image', file: 'still' });
    fs.writeFileSync(path.join(dir, 'still'), PNG);
  }
  const discover = jest.fn(() => [steam]);
  const store = createWorkshopBackgrounds(discover);
  const completed = jest.fn();
  const listing = store.list().then(completed);
  const next = store.list();
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(completed).not.toHaveBeenCalled();
  await listing;
  expect(await next).toHaveLength(25);
  expect(discover).toHaveBeenCalledTimes(1);
});

it('can restore a selected item without opening the Workshop listing', async () => {
  const folder = project('1', { type: 'image', file: 'still' });
  fs.writeFileSync(path.join(folder, 'still'), PNG);
  const opendir = jest.spyOn(fs.promises, 'opendir');
  try {
    expect((await workshop.image('we-1'))?.data).toEqual(PNG);
    expect(opendir).not.toHaveBeenCalled();
  } finally {
    opendir.mockRestore();
  }
});

it('never resolves UNC Steam roots or UNC entries read from libraryfolders.vdf', async () => {
  const steamapps = path.join(steam, 'steamapps');
  fs.mkdirSync(steamapps, { recursive: true });
  // NUL ensures even a regression cannot attempt real network I/O.
  const root = '\\\\server\0\\steam';
  const library = '//server\0/workshop';
  fs.writeFileSync(path.join(steamapps, 'libraryfolders.vdf'), '"path" "' + library + '"');
  const native = jest.spyOn(fs.realpath, 'native');
  let createStore!: typeof createWorkshopBackgrounds;
  try {
    jest.isolateModules(() => {
      createStore = jest.requireActual('../codex/workshopBackgrounds').createWorkshopBackgrounds;
    });
    expect(await createStore(() => [root, steam]).list()).toEqual([]);
    expect(native).toHaveBeenCalled();
    expect(native.mock.calls.every(([file]) => !String(file).includes('server'))).toBe(true);
  } finally {
    native.mockRestore();
  }
});

it('discovers Windows-style Steam library manifests and serves only original image/video media', async () => {
  const library = path.join(temp, 'alternate');
  const steamapps = path.join(steam, 'steamapps');
  fs.mkdirSync(steamapps, { recursive: true });
  fs.writeFileSync(
    path.join(steamapps, 'libraryfolders.vdf'),
    `"libraryfolders" { "1" { "path" "${library.replace(/\\/g, '\\\\')}" } }`
  );
  const videoDir = project('1', { title: '  Clip  ', type: 'VIDEO', file: 'clip.bin' }, library);
  const videoFile = path.join(videoDir, 'clip.bin');
  fs.writeFileSync(videoFile, MP4_HEADER);
  const videoSize = CODEX_BACKGROUND_VIDEO_MAX_BYTES + 1;
  fs.truncateSync(videoFile, videoSize);
  const imageDir = project(
    '2',
    { type: 'IMAGE', title: 'Art', file: 'assets\\still', preview: 'thumb.jpg' },
    library
  );
  const stillFile = path.join(imageDir, 'assets', 'still');
  fs.mkdirSync(path.dirname(stillFile));
  fs.writeFileSync(stillFile, PNG);
  const previewFile = path.join(imageDir, 'thumb.jpg');
  fs.writeFileSync(previewFile, GIF);
  for (const [id, type] of [
    ['3', 'scene'],
    ['4', 'web'],
    ['5', 'application'],
    ['invalid', 'image'],
  ]) {
    const dir = project(id, { type, file: 'file.bin', preview: 'preview.gif' }, library);
    fs.writeFileSync(path.join(dir, 'file.bin'), PNG);
    fs.writeFileSync(path.join(dir, 'preview.gif'), GIF);
  }

  expect(await workshop.list()).toEqual([
    { id: 'we-2', name: 'Art', kind: 'image' },
    { id: 'we-1', name: 'Clip', kind: 'video', video: true },
  ]);
  expect(await workshop.video('we-1')).toEqual({
    file: fs.realpathSync.native(videoFile),
    type: 'video/mp4',
  });
  expect(fs.statSync(videoFile).size).toBe(videoSize);
  expect(await workshop.image('we-1')).toBeNull();
  expect(await workshop.video('we-2')).toBeNull();
  expect(await workshop.image('we-2')).toEqual({ data: PNG, type: 'image/png' });
  expect(await workshop.preview('we-2')).toEqual({ data: GIF, type: 'image/gif' });
  expect(await workshop.preview('we-3')).toBeNull();
  expect(await workshop.image('we-invalid')).toBeNull();

  fs.rmSync(videoFile);
  fs.rmSync(stillFile);
  fs.rmSync(previewFile);
  expect(await workshop.video('we-1')).toBeNull();
  expect(await workshop.image('we-2')).toBeNull();
  expect(await workshop.preview('we-2')).toBeNull();
  expect(await workshop.list()).toEqual([]);
});

it('bounds Steam and Workshop manifests and revalidates cached project manifests', async () => {
  const folder = project('1', { type: 'image', file: 'still' });
  fs.writeFileSync(path.join(folder, 'still'), PNG);
  const file = path.join(folder, 'project.json');
  const fullSize = '{"type":"image","file":"still"}'.padEnd(1024 * 1024, ' ');
  fs.writeFileSync(file, fullSize);
  const secondary = path.join(temp, 'secondary');
  const secondFolder = project('2', { type: 'image', file: 'still' }, secondary);
  fs.writeFileSync(path.join(secondFolder, 'still'), PNG);
  const vdf = path.join(steam, 'steamapps', 'libraryfolders.vdf');
  fs.writeFileSync(
    vdf,
    `"path" "${secondary.replace(/\\/g, '\\\\')}"`.padEnd(1024 * 1024 + 1, ' ')
  );

  expect((await workshop.list()).map(({ id }) => id)).toEqual(['we-1']);
  expect((await workshop.image('we-1'))?.data).toEqual(PNG);
  fs.appendFileSync(file, ' ');
  expect(await workshop.image('we-1')).toBeNull();
  fs.writeFileSync(file, '[]');
  expect(await workshop.image('we-1')).toBeNull();
  fs.rmSync(file);
  expect(await workshop.image('we-1')).toBeNull();
  expect(await workshop.list()).toEqual([]);
});

it('sniffs original video content and does not fall back to an image preview', async () => {
  const dir = project('1', { type: 'video', file: 'clip.mp4', preview: 'preview' });
  fs.writeFileSync(path.join(dir, 'clip.mp4'), PNG);
  fs.writeFileSync(path.join(dir, 'preview'), WEBP);
  expect(await workshop.video('we-1')).toBeNull();
  expect(await workshop.image('we-1')).toBeNull();
  expect(await workshop.preview('we-1')).toEqual({ data: WEBP, type: 'image/webp' });
});

it('bounds image and preview bytes, pixels and animation', async () => {
  const dir = project('1', { type: 'image', file: 'image', preview: 'preview' });
  const image = path.join(dir, 'image');
  const preview = path.join(dir, 'preview');
  fs.writeFileSync(image, PNG);
  fs.writeFileSync(preview, gifWithFrames(1024, 1024, 64));
  expect((await workshop.preview('we-1'))?.type).toBe('image/gif');
  expect((await workshop.image('we-1'))?.type).toBe('image/png');

  const oversizedPng = Buffer.from(PNG);
  oversizedPng.writeUInt32BE(5000, 16);
  oversizedPng.writeUInt32BE(5000, 20);
  for (const data of [GIF, APNG, ANIMATED_WEBP, oversizedPng, PNG.subarray(0, -1)]) {
    fs.writeFileSync(image, data);
    expect(await workshop.image('we-1')).toBeNull();
  }
  for (const data of [
    gifWithFrames(2, 2, 301),
    gifWithFrames(1024, 1024, 65),
    GIF.subarray(0, -1),
    APNG,
    ANIMATED_WEBP,
    oversizedPng,
  ]) {
    fs.writeFileSync(preview, data);
    expect(await workshop.preview('we-1')).toBeNull();
  }
  for (const [file, read] of [
    [image, workshop.image],
    [preview, workshop.preview],
  ] as const) {
    fs.writeFileSync(file, PNG);
    fs.truncateSync(file, BACKGROUND_IMAGE_LIMITS.maxStoredBytes + 1);
    expect(await read('we-1')).toBeNull();
  }
});

it('rejects path traversal, absolute paths, streams, and links outside the item', async () => {
  const source = project('1', { type: 'image', file: 'original' });
  const original = path.join(source, 'original');
  fs.writeFileSync(original, PNG);
  const escaped = [original, '../1/original', '.. /1/original', 'C:original', 'original:stream'];
  for (const [index, file] of escaped.entries()) {
    project(String(index + 10), { type: 'image', file });
  }
  const unsafe = project('2', { type: 'image', file: 'linked/original' });
  directoryLink(source, path.join(unsafe, 'linked'));
  const safe = project('3', { type: 'image', file: 'original', preview: 'linked/original' });
  fs.writeFileSync(path.join(safe, 'original'), PNG);
  directoryLink(source, path.join(safe, 'linked'));
  directoryLink(source, path.join(path.dirname(source), '4'));

  expect((await workshop.list()).map(({ id }) => id)).toEqual(['we-1', 'we-3']);
  expect(await workshop.preview('we-3')).toBeNull();
  expect(await workshop.image('we-2')).toBeNull();
  expect(await workshop.image('we-4')).toBeNull();
});

it('rejects linked library and Workshop ancestors before discovery', async () => {
  const outside = path.join(temp, 'outside');
  const folder = project('1', { type: 'image', file: 'original' }, outside);
  fs.writeFileSync(path.join(folder, 'original'), PNG);
  const alias = path.join(temp, 'alias');
  directoryLink(outside, alias);
  expect(await createWorkshopBackgrounds(() => [alias]).list()).toEqual([]);

  fs.mkdirSync(path.join(steam, 'steamapps'), { recursive: true });
  directoryLink(
    path.join(outside, 'steamapps', 'workshop'),
    path.join(steam, 'steamapps', 'workshop')
  );
  expect(await workshop.list()).toEqual([]);
});

it.each(['item', 'Workshop root', 'Steam root'])(
  'rejects a cached %s replaced by a link',
  async (level) => {
    const folder = project('1', { type: 'image', file: 'original', preview: 'original' });
    fs.writeFileSync(path.join(folder, 'original'), PNG);
    expect(await workshop.list()).toHaveLength(1);
    const dir =
      level === 'item' ? folder : level === 'Workshop root' ? path.dirname(folder) : steam;
    const moved = path.join(temp, 'moved');
    fs.renameSync(dir, moved);
    directoryLink(moved, dir);
    expect(await workshop.image('we-1')).toBeNull();
    expect(await workshop.preview('we-1')).toBeNull();
    expect(await workshop.list()).toEqual([]);
  }
);

it.each(['darwin', 'linux'])(
  'skips automatic discovery on %s, but honors injected roots',
  async (platform) => {
    const folder = project('1', { type: 'image', file: 'original' });
    fs.writeFileSync(path.join(folder, 'original'), PNG);
    const original = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...original, value: platform });
    try {
      expect(await createWorkshopBackgrounds().list()).toEqual([]);
      expect(await workshop.list()).toHaveLength(1);
    } finally {
      Object.defineProperty(process, 'platform', original);
    }
  }
);
