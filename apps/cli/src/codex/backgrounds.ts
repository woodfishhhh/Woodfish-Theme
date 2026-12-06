import * as fs from 'fs';
import * as path from 'path';
import {
  CODEX_DEFAULT_BACKGROUND_ID,
  CodexBackgroundEntry,
  isSavedBackgroundId,
} from '@woodfish/chatgpt-app';
import {
  BACKGROUND_IMAGE_LIMITS,
  BackgroundImageType,
  backgroundImageExtension,
  needsBackgroundCompression,
  readBackgroundImageInfo,
} from '@woodfish/theme-core';
import { WoodfishPaths } from '../paths';
import { readJson, sha256, writeFileAtomic, writeJson } from '../store';

declare const __WOODFISH_DEFAULT_BACKGROUND__: string | undefined;

const INDEX_FILE = 'index.json';
const NAME_LIMIT = 60;
const MAX_SAVED = 30;

export interface StoredBackground extends CodexBackgroundEntry {
  type: BackgroundImageType;
  file: string;
  bytes: number;
  width: number;
  height: number;
  addedAt: string;
}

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
    .slice(0, NAME_LIMIT) || '背景图片';

export function saveBackground(paths: WoodfishPaths, data: Buffer, name: string): StoredBackground {
  if (!data.length || data.length > BACKGROUND_IMAGE_LIMITS.maxStoredBytes) {
    throw new BackgroundError('图片大小不对（应在 6 MB 以内）');
  }
  const info = readBackgroundImageInfo(data);
  if (!info) throw new BackgroundError('只支持 JPG、PNG 和 WebP 图片');
  if (needsBackgroundCompression(info, data.length)) {
    throw new BackgroundError(
      `图片需要先缩小（${info.width}×${info.height}，${(data.length / 1048576).toFixed(1)} MB）`
    );
  }
  const id = sha256(data).slice(0, 12);
  const others = readIndex(paths).filter((c) => c.id !== id);
  if (others.length >= MAX_SAVED) {
    throw new BackgroundError(`最多保存 ${MAX_SAVED} 张背景图片，请先删除不用的`);
  }
  const entry: StoredBackground = {
    id,
    name: cleanName(name),
    type: info.type,
    file: `${id}.${backgroundImageExtension(info.type)}`,
    bytes: data.length,
    width: info.width,
    height: info.height,
    addedAt: new Date().toISOString(),
  };
  writeFileAtomic(path.join(backgroundsDir(paths), entry.file), data);
  writeIndex(paths, [...others, entry]);
  return entry;
}

export function removeBackground(paths: WoodfishPaths, id: string): boolean {
  const entries = readIndex(paths);
  const entry = entries.find((c) => c.id === id);
  if (!entry) return false;
  fs.rmSync(path.join(backgroundsDir(paths), entry.file), { force: true });
  writeIndex(
    paths,
    entries.filter((c) => c.id !== id)
  );
  return true;
}

export function readBackground(
  paths: WoodfishPaths,
  id: string
): { type: BackgroundImageType; data: Buffer } | null {
  const entry = readIndex(paths).find((c) => c.id === id);
  const file = entry ? path.join(backgroundsDir(paths), entry.file) : null;
  const data =
    id === CODEX_DEFAULT_BACKGROUND_ID
      ? loadDefaultBackground()
      : file && fs.existsSync(file)
        ? fs.readFileSync(file)
        : null;
  const info = data ? readBackgroundImageInfo(data) : null;
  return data && info && data.length <= BACKGROUND_IMAGE_LIMITS.maxStoredBytes
    ? { type: info.type, data }
    : null;
}
