import { createHash } from 'node:crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  BACKGROUND_FORMAT_HELP,
  BackgroundVideoType,
  CODEX_DEFAULT_BACKGROUND_ID,
  CODEX_BACKGROUND_VIDEO_MAX_BYTES,
  CODEX_BACKGROUND_VIDEO_MAX_MB,
  CodexBackgroundEntry,
  isAnimatedBackgroundWebp,
  isBackgroundVideoType,
  isSavedBackgroundId,
  readBackgroundVideoFormat,
} from '@woodfish/chatgpt-app';
import {
  BACKGROUND_IMAGE_LIMITS,
  BackgroundImageType,
  backgroundImageExtension,
  needsBackgroundCompression,
  readBackgroundImageInfo,
} from '@woodfish/theme-core';
import { WoodfishPaths } from '../paths';
import { readJson, retryFileLock, sha256, writeFileAtomic, writeJson } from '../store';
import { importOwnerExited, withBackgroundIndex } from './backgroundIndexLock';

declare const __WOODFISH_DEFAULT_BACKGROUND__: string | undefined;

const INDEX_FILE = 'index.json';
const NAME_LIMIT = 60;
const MAX_SAVED = 30;
export const VIDEO_THUMBNAIL_MAX_BYTES = 256 * 1024;

type BackgroundFormat =
  | { video: true; type: BackgroundVideoType }
  | { video?: never; type: BackgroundImageType; width: number; height: number };

export type StoredBackground = CodexBackgroundEntry &
  BackgroundFormat & {
    file: string;
    bytes: number;
    addedAt: string;
  };

export class BackgroundError extends Error {}

const backgroundsDir = (paths: WoodfishPaths): string => path.join(paths.dataDir, 'backgrounds');

export function loadDefaultBackground(): Buffer {
  if (typeof __WOODFISH_DEFAULT_BACKGROUND__ === 'string') {
    return Buffer.from(__WOODFISH_DEFAULT_BACKGROUND__, 'base64');
  }
  const rel = path.join('packages', 'renderer-runtime', 'assets', 'caiyun.webp');
  for (const up of ['../../../..', '../../..', '../..']) {
    const c = path.resolve(__dirname, up, rel);
    if (fs.existsSync(c)) return fs.readFileSync(c);
  }
  throw new BackgroundError('找不到默认背景《彩云》，请重新构建 woodfish');
}

function readIndex(paths: WoodfishPaths): StoredBackground[] {
  const index = readJson<{ entries?: StoredBackground[] }>(
    path.join(backgroundsDir(paths), INDEX_FILE)
  );
  return (Array.isArray(index?.entries) ? index.entries : []).filter(
    (e) =>
      Boolean(e) &&
      typeof e === 'object' &&
      typeof e.id === 'string' &&
      isSavedBackgroundId(e.id) &&
      typeof e.file === 'string' &&
      e.file === path.basename(e.file)
  );
}

const writeIndex = (paths: WoodfishPaths, entries: StoredBackground[]): void =>
  writeJson(path.join(backgroundsDir(paths), INDEX_FILE), { version: 1, entries });

export const listBackgrounds = (paths: WoodfishPaths): StoredBackground[] =>
  readIndex(paths).filter((e) => fs.existsSync(path.join(backgroundsDir(paths), e.file)));

const cleanName = (name: string): string =>
  Array.from(name)
    .filter((ch) => ch >= ' ' && ch !== '\u007f')
    .join('')
    .trim()
    .slice(0, NAME_LIMIT) || '背景';

function backgroundFormat(data: Buffer): BackgroundFormat & { extension: string } {
  if (isAnimatedBackgroundWebp(data)) throw new BackgroundError('不支持动态 WebP');
  if (!data.length || data.length > BACKGROUND_IMAGE_LIMITS.maxStoredBytes) {
    throw new BackgroundError('图片大小不对（应在 6 MB 以内）');
  }

  const info = readBackgroundImageInfo(data);
  if (!info) throw new BackgroundError(BACKGROUND_FORMAT_HELP);
  if (needsBackgroundCompression(info, data.length)) {
    throw new BackgroundError(
      `图片需要先缩小（${info.width}×${info.height}，${(data.length / 1048576).toFixed(1)} MB）`
    );
  }
  return { ...info, extension: backgroundImageExtension(info.type) };
}

export function saveBackground(paths: WoodfishPaths, data: Buffer, name: string): StoredBackground {
  return storeBackground(
    paths,
    backgroundFormat(data),
    sha256(data).slice(0, 12),
    data.length,
    name,
    (file) => writeFileAtomic(file, data)
  );
}

function storeBackground(
  paths: WoodfishPaths,
  { extension, ...format }: BackgroundFormat & { extension: string },
  id: string,
  bytes: number,
  name: string,
  persist: (file: string) => void
): StoredBackground {
  const entry: StoredBackground = {
    id,
    name: cleanName(name),
    ...format,
    file: `${id}.${extension}`,
    bytes,
    addedAt: new Date().toISOString(),
  };
  const dir = backgroundsDir(paths);
  return withBackgroundIndex(dir, () => {
    const others = readIndex(paths).filter((c) => c.id !== id);
    if (others.length >= MAX_SAVED) {
      throw new BackgroundError(`最多保存 ${MAX_SAVED} 个背景，请先删除不用的`);
    }
    persist(path.join(dir, entry.file));
    writeIndex(paths, [...others, entry]);
    return entry;
  });
}

export function readBackgroundFileHead(file: string): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(4096);
    return header.subarray(0, fs.readSync(fd, header));
  } finally {
    fs.closeSync(fd);
  }
}

function videoTooLarge(): BackgroundError {
  return new BackgroundError(`视频需在 ${CODEX_BACKGROUND_VIDEO_MAX_MB} MB 以内`);
}

export async function saveBackgroundVideo(
  paths: WoodfishPaths,
  source: string,
  name: string
): Promise<StoredBackground> {
  if (!path.isAbsolute(source)) throw new BackgroundError('找不到选中的视频文件');
  const stat = await fs.promises.stat(source);
  if (!stat.isFile()) throw new BackgroundError('找不到选中的视频文件');
  if (stat.size > CODEX_BACKGROUND_VIDEO_MAX_BYTES) throw videoTooLarge();
  if (!readBackgroundVideoFormat(readBackgroundFileHead(source), stat.size)) {
    throw new BackgroundError(BACKGROUND_FORMAT_HELP);
  }

  const dir = backgroundsDir(paths);
  await fs.promises.mkdir(dir, { recursive: true });
  const staging = await fs.promises.mkdtemp(path.join(dir, `.video-${process.pid}-`));
  const temp = path.join(staging, 'upload');
  const hash = createHash('sha256');
  let bytes = 0;
  try {
    const checksum = new Transform({
      transform(chunk: Buffer, _encoding, callback): void {
        bytes += chunk.length;
        if (bytes > CODEX_BACKGROUND_VIDEO_MAX_BYTES) return callback(videoTooLarge());
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(fs.createReadStream(source), checksum, fs.createWriteStream(temp));
    const video = readBackgroundVideoFormat(readBackgroundFileHead(temp), bytes);
    if (!video) throw new BackgroundError(BACKGROUND_FORMAT_HELP);
    return storeBackground(
      paths,
      { video: true, ...video },
      hash.digest('hex').slice(0, 12),
      bytes,
      name,
      (file): void => {
        // Repeated imports must leave existing disk-backed players' files intact.
        if (!fs.existsSync(file)) retryFileLock(() => fs.renameSync(temp, file));
      }
    );
  } finally {
    try {
      retryFileLock(() => fs.rmSync(temp, { force: true }));
      retryFileLock(() => fs.rmdirSync(staging));
    } catch {
      // A still-locked staging file can be reclaimed after this process exits.
    }
  }
}

export function cleanInterruptedVideoImports(paths: WoodfishPaths): void {
  const dir = backgroundsDir(paths);
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const match = /^\.video-(\d+)-[a-zA-Z0-9]{6}$/.exec(entry.name);
    if (!entry.isDirectory() || !match || !importOwnerExited(Number(match[1]))) continue;
    const staging = path.join(dir, entry.name);
    try {
      fs.rmSync(path.join(staging, 'upload'), { force: true });
      fs.rmdirSync(staging);
    } catch {
      // Another process can clean the same directory, or Windows may still have it locked.
    }
  }
}

const thumbnailFile = (paths: WoodfishPaths, id: string): string =>
  path.join(backgroundsDir(paths), `${id}.thumb.webp`);

export function readVideoThumbnail(paths: WoodfishPaths, id: string): Buffer | null {
  if (!isSavedBackgroundId(id) || !findBackgroundVideo(paths, id)) return null;
  const file = thumbnailFile(paths, id);
  try {
    if (fs.statSync(file).size > VIDEO_THUMBNAIL_MAX_BYTES) return null;
    return fs.readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export function saveVideoThumbnail(paths: WoodfishPaths, id: string, data: Buffer): void {
  const info = readBackgroundImageInfo(data);
  if (
    !isSavedBackgroundId(id) ||
    data.length > VIDEO_THUMBNAIL_MAX_BYTES ||
    info?.type !== 'image/webp' ||
    info.width > 240 ||
    info.height > 240 ||
    isAnimatedBackgroundWebp(data)
  )
    throw new BackgroundError('视频缩略图无效');
  withBackgroundIndex(backgroundsDir(paths), () => {
    if (findBackgroundVideo(paths, id)) writeFileAtomic(thumbnailFile(paths, id), data);
  });
}

export function findBackgroundVideo(
  paths: WoodfishPaths,
  id: string
): { file: string; type: BackgroundVideoType } | null {
  if (!isSavedBackgroundId(id)) return null;
  const entry = readIndex(paths).find((item) => item.id === id);
  if (!entry?.video || !isBackgroundVideoType(entry.type)) return null;
  const file = path.join(backgroundsDir(paths), entry.file);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size || stat.size > CODEX_BACKGROUND_VIDEO_MAX_BYTES) return null;
  return { file, type: entry.type };
}

export function removeBackground(paths: WoodfishPaths, id: string): boolean {
  const dir = backgroundsDir(paths);
  if (!fs.existsSync(dir)) return false;
  return withBackgroundIndex(dir, () => {
    const entries = readIndex(paths);
    const entry = entries.find((c) => c.id === id);
    if (!entry) return false;
    retryFileLock(() => fs.rmSync(path.join(dir, entry.file), { force: true }));
    if (entry.video) retryFileLock(() => fs.rmSync(thumbnailFile(paths, id), { force: true }));
    writeIndex(
      paths,
      entries.filter((c) => c.id !== id)
    );
    return true;
  });
}

export function readBackground(
  paths: WoodfishPaths,
  id: string
): { type: StoredBackground['type']; data: Buffer } | null {
  const entry = readIndex(paths).find((c) => c.id === id);
  if (entry?.video) return null;
  const file = entry ? path.join(backgroundsDir(paths), entry.file) : null;
  const data =
    id === CODEX_DEFAULT_BACKGROUND_ID
      ? loadDefaultBackground()
      : file &&
          (fs.statSync(file, { throwIfNoEntry: false })?.size ?? Infinity) <=
            BACKGROUND_IMAGE_LIMITS.maxStoredBytes
        ? fs.readFileSync(file)
        : null;
  if (!data) return null;
  const info = readBackgroundImageInfo(data);
  return info && data.length <= BACKGROUND_IMAGE_LIMITS.maxStoredBytes
    ? { type: info.type, data }
    : null;
}
