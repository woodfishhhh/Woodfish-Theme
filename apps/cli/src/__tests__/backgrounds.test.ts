import { execFileSync } from 'node:child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CODEX_BACKGROUND_VIDEO_MAX_BYTES } from '@woodfish/chatgpt-app';
import { withBackgroundIndex } from '../codex/backgroundIndexLock';
import { Io } from '../cli/io';
import { run } from '../cli';
import {
  cleanInterruptedVideoImports,
  listBackgrounds,
  findBackgroundVideo,
  loadDefaultBackground,
  readBackground,
  readVideoThumbnail,
  removeBackground,
  saveBackground,
  saveBackgroundVideo,
  saveVideoThumbnail,
} from '../codex/backgrounds';
import { WatcherBackgrounds, answerBackgroundRequest } from '../inject/watcher';
import { resolvePaths } from '../paths';
import { loadSettings } from '../store';

function png(width: number, height: number, padding = 64): Buffer {
  const header = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'ascii');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return Buffer.concat([header, Buffer.alloc(padding, width % 251)]);
}

function memoryIo(): Io & { output: string[] } {
  const output: string[] = [];
  return {
    output,
    interactive: false,
    out: (message) => output.push(message),
    err: (message) => output.push(`ERR ${message}`),
    ask: async () => '',
  };
}

let sandbox: string;
let paths: ReturnType<typeof resolvePaths>;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-bg-'));
  paths = resolvePaths({
    WOODFISH_DATA_DIR: path.join(sandbox, 'data'),
    WOODFISH_RUNTIME_DIR: path.join(sandbox, 'run'),
    CODEX_HOME: path.join(sandbox, 'codex'),
    WOODFISH_CODEX_PLUS_DIR: path.join(sandbox, 'Codex++'),
  });
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('background storage', () => {
  it('reclaims a stale index ticket even if its PID is in use', () => {
    const dir = path.join(sandbox, 'ticket-test');
    fs.mkdirSync(dir);
    const file = path.join(dir, `.index-ticket-${process.pid}-0123456789abcdef`);
    fs.writeFileSync(file, '1');
    const stale = new Date(Date.now() - 60_000);
    fs.utimesSync(file, stale, stale);
    expect(withBackgroundIndex(dir, () => 'updated')).toBe('updated');
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('waits for a transient Windows sharing error when reading a ticket', () => {
    const dir = path.join(sandbox, 'ticket-test');
    fs.mkdirSync(dir);
    const file = path.join(dir, `.index-ticket-${process.pid}-0123456789abcdef`);
    fs.writeFileSync(file, '1');
    const nativeFs = jest.requireActual<typeof fs>('fs');
    const read = nativeFs.readFileSync;
    let reads = 0;
    const spy = jest.spyOn(nativeFs, 'readFileSync').mockImplementation((...args) => {
      if (args[0] === file) {
        if (++reads === 1) throw Object.assign(new Error('sharing violation'), { code: 'EBUSY' });
        fs.rmSync(file);
      }
      return read(...args);
    });
    try {
      expect(withBackgroundIndex(dir, () => 'updated')).toBe('updated');
      expect(reads).toBe(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps one hashed copy per picture in the data folder', () => {
    const entry = saveBackground(paths, png(1920, 1080), '  我的\u0007图片  ');
    expect(entry.id).toMatch(/^[0-9a-f]{12}$/);
    expect(entry).toMatchObject({ name: '我的图片', type: 'image/png', width: 1920, height: 1080 });
    expect(fs.existsSync(path.join(paths.dataDir, 'backgrounds', `${entry.id}.png`))).toBe(true);
    saveBackground(paths, png(1920, 1080), 'again');
    expect(listBackgrounds(paths).map((item) => item.name)).toEqual(['again']);
    expect(readBackground(paths, entry.id)?.data.equals(png(1920, 1080))).toBe(true);
    expect(removeBackground(paths, entry.id)).toBe(true);
    expect(listBackgrounds(paths)).toEqual([]);
    expect(readBackground(paths, entry.id)).toBeNull();
  });

  it('skips index lookup for non-saved background ids in findBackgroundVideo', () => {
    const dir = path.join(paths.dataDir, 'backgrounds');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.json'), '{broken json');
    expect(findBackgroundVideo(paths, 'caiyun')).toBeNull();
    expect(findBackgroundVideo(paths, 'not-an-id')).toBeNull();
  });

  it('retries transient file lock errors when finalizing a video import', async () => {
    const file = path.join(sandbox, 'retry.mp4');
    fs.writeFileSync(file, Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00'));
    const nativeFs = jest.requireActual<typeof fs>('fs');
    const realRename = nativeFs.renameSync;
    let calls = 0;
    const spy = jest.spyOn(nativeFs, 'renameSync').mockImplementation((from, to) => {
      if (String(from).endsWith('upload') && ++calls === 1) {
        throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      }
      return realRename(from, to);
    });
    try {
      const entry = await saveBackgroundVideo(paths, file, 'retry.mp4');
      expect(calls).toBe(2);
      expect(findBackgroundVideo(paths, entry.id)?.type).toBe('video/mp4');
    } finally {
      spy.mockRestore();
    }
  });

  it('validates content, size and edge before keeping anything', () => {
    expect(() => saveBackground(paths, Buffer.from('<svg/>'), 'x')).toThrow('只支持');
    expect(() => saveBackground(paths, Buffer.from('RIFF0000AVI 0000'), 'x.avi')).toThrow('只支持');
    expect(() => saveBackground(paths, png(4000, 3000), 'x')).toThrow('需要先缩小');
    expect(() => saveBackground(paths, Buffer.alloc(0), 'x')).toThrow('大小');
    expect(listBackgrounds(paths)).toEqual([]);
  });

  it.each([
    ['webm', 'video/webm', '\x1a\x45\xdf\xa3\x9f\x42\x82\x84webm0000'],
    ['mkv', 'video/x-matroska', '\x1a\x45\xdf\xa3\x9f\x42\x82\x88matroska'],
    ['mov', 'video/quicktime', '\x00\x00\x00\x14ftypqt  00000000'],
  ])('stores and reloads %s by its container header', async (extension, type, header) => {
    const bytes = Buffer.from(header, 'latin1');
    const file = path.join(sandbox, 'original');
    fs.writeFileSync(file, bytes);
    const entry = await saveBackgroundVideo(paths, file, 'video');
    expect(entry).toMatchObject({ type, video: true, file: `${entry.id}.${extension}` });
    fs.rmSync(file);
    const video = findBackgroundVideo(paths, entry.id);
    expect(video?.type).toBe(type);
    expect(video && fs.readFileSync(video.file)).toEqual(bytes);
    expect(readBackground(paths, entry.id)).toBeNull();
  });

  it('skips index lookup for non-saved background ids in findBackgroundVideo', () => {
    const dir = path.join(paths.dataDir, 'backgrounds');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.json'), '{broken json');
    expect(findBackgroundVideo(paths, 'caiyun')).toBeNull();
    expect(findBackgroundVideo(paths, 'not-an-id')).toBeNull();
  });

  it('retries transient file lock errors when finalizing a video import', async () => {
    const file = path.join(sandbox, 'retry.mp4');
    fs.writeFileSync(file, Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00'));
    const nativeFs = jest.requireActual<typeof fs>('fs');
    const realRename = nativeFs.renameSync;
    let calls = 0;
    const spy = jest.spyOn(nativeFs, 'renameSync').mockImplementation((from, to) => {
      if (String(from).endsWith('upload') && ++calls === 1) {
        throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      }
      return realRename(from, to);
    });
    try {
      const entry = await saveBackgroundVideo(paths, file, 'retry.mp4');
      expect(calls).toBe(2);
      expect(findBackgroundVideo(paths, entry.id)?.type).toBe('video/mp4');
    } finally {
      spy.mockRestore();
    }
  });

  it('rejects an over-limit video without reading or copying the full file', async () => {
    const file = path.join(sandbox, 'large.mp4');
    fs.writeFileSync(file, Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00'));
    fs.truncateSync(file, CODEX_BACKGROUND_VIDEO_MAX_BYTES + 1);
    await expect(saveBackgroundVideo(paths, file, 'large')).rejects.toThrow('216 MB');
    expect(listBackgrounds(paths)).toHaveLength(0);
  });

  it('only removes staged files whose owning process has exited', () => {
    const exited = Number(execFileSync(process.execPath, ['-p', 'process.pid']).toString());
    const dir = path.join(paths.dataDir, 'backgrounds');
    const stale = path.join(dir, `.video-${exited}-Abcd12`);
    const active = path.join(dir, `.video-${process.pid}-Abcd12`);
    for (const staging of [stale, active]) {
      fs.mkdirSync(staging, { recursive: true });
      fs.writeFileSync(path.join(staging, 'upload'), 'partial');
    }
    cleanInterruptedVideoImports(paths);
    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.existsSync(path.join(active, 'upload'))).toBe(true);
  });

  it('reads a saved video thumbnail and removes it with its video', async () => {
    const file = path.join(sandbox, 'original.mp4');
    fs.writeFileSync(file, Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00'));
    const { id } = await saveBackgroundVideo(paths, file, 'video');
    const preview = Buffer.alloc(30);
    preview.write('RIFF', 0);
    preview.write('WEBPVP8X', 8);
    saveVideoThumbnail(paths, id, preview);
    expect(readVideoThumbnail(paths, id)).toEqual(preview);
    expect(removeBackground(paths, id)).toBe(true);
    saveVideoThumbnail(paths, id, preview);
    expect(readVideoThumbnail(paths, id)).toBeNull();
    expect(fs.existsSync(path.join(paths.dataDir, 'backgrounds', `${id}.thumb.webp`))).toBe(false);
  });

  it('rejects animated WebP at the storage boundary', () => {
    const picture = Buffer.alloc(30);
    picture.write('RIFF', 0);
    picture.write('WEBPVP8X', 8);
    picture[20] = 0x02;
    expect(() => saveBackground(paths, picture, 'animated.webp')).toThrow('不支持动态 WebP');
    expect(listBackgrounds(paths)).toEqual([]);
  });

  it('keeps at most 30 pictures', () => {
    for (let index = 0; index < 30; index += 1) {
      saveBackground(paths, png(100 + index, 100), `p${index}`);
    }
    expect(() => saveBackground(paths, png(999, 100), 'one more')).toThrow('最多保存 30 个');
    // Saving a picture that is already there is still fine.
    expect(saveBackground(paths, png(100, 100), 'again').name).toBe('again');
  });

  it('serves the bundled 《彩云》 as a WebP', () => {
    expect(loadDefaultBackground().subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(readBackground(paths, 'caiyun')?.type).toBe('image/webp');
  });
});

describe('background binding answers', () => {
  const store = (): WatcherBackgrounds => ({
    list: () => listBackgrounds(paths),
    get: (id) => readBackground(paths, id),
    save: (name, data) => saveBackground(paths, data, name).id,
    remove: (id) => {
      removeBackground(paths, id);
    },
  });

  it('uploads, lists, reads and removes pictures', () => {
    const upload = answerBackgroundRequest(store(), {
      type: 'upload',
      nonce: 'n-1',
      name: 'sky',
      data: png(800, 600).toString('base64'),
    });
    expect(upload?.reply.ok).toBe(true);
    const id = upload?.reply.ok ? upload.reply.id : '';
    expect(answerBackgroundRequest(store(), { type: 'list', nonce: 'n-2' })?.reply).toEqual({
      ok: true,
      entries: [{ id, name: 'sky' }],
    });
    const got = answerBackgroundRequest(store(), { type: 'get', nonce: 'n-3', id });
    expect(got?.reply).toMatchObject({ ok: true, type: 'image/png' });
    expect(answerBackgroundRequest(store(), { type: 'remove', nonce: 'n-4', id })?.reply).toEqual({
      ok: true,
    });
    expect(answerBackgroundRequest(store(), { type: 'get', nonce: 'n-5', id })?.reply.ok).toBe(
      false
    );
  });

  it('lists a large video without exposing its bytes through the image binding', async () => {
    const file = path.join(sandbox, 'loop.mp4');
    fs.writeFileSync(file, Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00'));
    fs.truncateSync(file, 45 * 1024 * 1024);
    const { id } = await saveBackgroundVideo(paths, file, 'loop.mp4');
    expect(answerBackgroundRequest(store(), { type: 'list', nonce: 'video-list' })?.reply).toEqual({
      ok: true,
      entries: [{ id, name: 'loop.mp4', video: true }],
    });
    const loaded = answerBackgroundRequest(store(), { type: 'get', nonce: 'video-get', id })?.reply;
    expect(loaded?.ok).toBe(false);
    const saved = findBackgroundVideo(paths, id);
    expect(saved?.type).toBe('video/mp4');
    expect(saved && fs.statSync(saved.file).size).toBe(45 * 1024 * 1024);
  });

  it('ignores malformed requests and refuses bad data', () => {
    expect(answerBackgroundRequest(store(), { type: 'list' })).toBeNull();
    expect(answerBackgroundRequest(store(), { type: 'list', nonce: '<script>' })).toBeNull();
    expect(
      answerBackgroundRequest(store(), { type: 'upload', nonce: 'a', data: '!!' })?.reply
    ).toEqual({ ok: false, error: '图片数据无效' });
    expect(
      answerBackgroundRequest(store(), { type: 'get', nonce: 'a', id: '../codex' })?.reply.ok
    ).toBe(false);
    expect(answerBackgroundRequest(store(), { type: 'eval', nonce: 'a' })?.reply.ok).toBe(false);
  });
});

/** The background effect's values as saved in its folder. */
function backgroundValues(): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(path.join(paths.effectsDir, 'background', 'params.json'), 'utf8')
  ) as Record<string, unknown>;
}

describe('woodfish codex background', () => {
  it('imports a JPEG whose frame header follows an EXIF segment larger than 4 KB', async () => {
    const io = memoryIo();
    const file = path.join(sandbox, 'photo.jpg');
    const exif = Buffer.alloc(5010);
    exif.writeUInt16BE(0xffe1);
    exif.writeUInt16BE(exif.length - 2, 2);
    exif.write('Exif\0\0', 4);
    const frame = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 8, 0x02, 0xd0, 0x05, 0x00, 1, 1, 0x11, 0]);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), exif, frame, Buffer.from([0xff, 0xd9])]);
    fs.writeFileSync(file, jpeg);
    expect(await run(['codex', 'background', 'set', file], { io, context: { paths } })).toBe(0);
    const id = loadSettings(paths).codex.backgroundImage;
    expect(readBackground(paths, id)).toEqual({ type: 'image/jpeg', data: jpeg });
  });

  it('saves, switches, resets, clears and removes', async () => {
    const io = memoryIo();
    const context = { paths };
    const file = path.join(sandbox, 'sky.png');
    fs.writeFileSync(file, png(1280, 720));
    expect(await run(['codex', 'background', 'set', file], { io, context })).toBe(0);
    const id = loadSettings(paths).codex.backgroundImage;
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    fs.rmSync(file);
    expect(readBackground(paths, id)).not.toBeNull();

    expect(await run(['codex', 'background', 'list'], { io, context })).toBe(0);
    expect(io.output.some((line) => line.startsWith(`* ${id}`))).toBe(true);

    expect(await run(['codex', 'background', 'use', 'gradient'], { io, context })).toBe(0);
    expect(loadSettings(paths).codex.backgroundImage).toBe('gradient');
    expect(await run(['codex', 'background', 'use', 'nope'], { io, context })).toBe(2);

    expect(await run(['codex', 'background', 'clear'], { io, context })).toBe(0);
    expect(backgroundValues().enabled).toBe(false);

    await run(['codex', 'background', 'use', id], { io, context });
    expect(await run(['codex', 'background', 'remove', id], { io, context })).toBe(0);
    expect(loadSettings(paths).codex.backgroundImage).toBe('caiyun');

    await run(['codex', 'settings', '--set', 'background.opacity=0.4'], { io, context });
    expect(await run(['codex', 'background', 'reset'], { io, context })).toBe(0);
    expect(loadSettings(paths).codex.backgroundImage).toBe('caiyun');
    expect(backgroundValues()).toMatchObject({ enabled: true, opacity: 0.15 });
  });

  it('refuses files that are not pictures', async () => {
    const io = memoryIo();
    const file = path.join(sandbox, 'notes.png');
    fs.writeFileSync(file, 'not a picture');
    expect(await run(['codex', 'background', 'set', file], { io, context: { paths } })).toBe(1);
    expect(io.output.join('\n')).toContain('只支持 JPG、PNG、静态 WebP 图片');
  });
});
