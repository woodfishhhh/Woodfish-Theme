import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import {
  BackgroundVideoType,
  CodexWorkshopEntry,
  isWorkshopBackgroundId,
  readBackgroundVideoFormat,
} from '@woodfish/chatgpt-app';
import { BACKGROUND_IMAGE_LIMITS, readBackgroundImageInfo } from '@woodfish/theme-core';

const WORKSHOP = ['steamapps', 'workshop', 'content', '431960'];
const WORKSHOP_ID = /^[0-9]{1,20}$/;
const MANIFEST_MAX_BYTES = 1024 * 1024;
const SCENE_PACKAGE_MAX_BYTES = 256 * 1024 * 1024;
const VIDEO_HEAD_BYTES = 4096;
const IMAGE_MAX_PIXELS = 16 * 1024 * 1024;
const GIF_MAX_FRAMES = 300;
const GIF_MAX_TOTAL_PIXELS = 64 * 1024 * 1024;
const SCAN_BATCH_SIZE = 8;
const execFileAsync = promisify(execFile);
const realpathNative = promisify(fs.realpath.native);

type WorkshopImage = { data: Buffer; type: string };
type WorkshopProject = { entry: CodexWorkshopEntry; folder: string };
type ProjectManifest = {
  kind: CodexWorkshopEntry['kind'];
  file: unknown;
  preview: unknown;
  title: unknown;
  project: Record<string, unknown>;
};

interface WorkshopBackgrounds {
  list(): Promise<CodexWorkshopEntry[]>;
  video(id: string): Promise<{ file: string; type: BackgroundVideoType } | null>;
  image(id: string): Promise<WorkshopImage | null>;
  preview(id: string): Promise<WorkshopImage | null>;
  scene(id: string): Promise<{ file: string; project: Record<string, unknown> } | null>;
}

async function withRegularFile<T>(
  file: string,
  read: (fd: FileHandle, size: number) => T | Promise<T>
): Promise<T | null> {
  try {
    const fd = await fs.promises.open(
      file,
      fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0)
    );
    try {
      const stat = await fd.stat();
      return stat.isFile() && stat.size > 0 ? await read(fd, stat.size) : null;
    } finally {
      await fd.close();
    }
  } catch {
    // Steam can replace, remove or lock a file while updating a library.
    return null;
  }
}

async function readUpTo(fd: FileHandle, length: number): Promise<Buffer> {
  const data = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await fd.read(data, offset, length - offset, offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return data.subarray(0, offset);
}

function readBoundedFile(file: string, maxBytes: number): Promise<Buffer | null> {
  return withRegularFile(file, async (fd, size) => {
    if (size > maxBytes) return null;
    // Read one extra byte on the same descriptor to detect growth without an unbounded read.
    const data = await readUpTo(fd, size + 1);
    return data.length === size ? data : null;
  });
}

function isLocalAbsolute(root: string): boolean {
  return path.isAbsolute(root) && !/^[\\/]{2}/.test(root);
}

async function steamRoots(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  const programFiles = process.env['ProgramFiles(x86)'];
  const defaultRoot =
    programFiles && isLocalAbsolute(programFiles) ? path.join(programFiles, 'Steam') : undefined;
  let registryRoot: string | undefined;
  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 2500 }
    );
    registryRoot = /^\s*SteamPath\s+REG_SZ\s+(.+)$/m.exec(stdout)?.[1].trim();
  } catch {
    // Steam can be installed in the default folder without a per-user registry entry.
  }
  return [registryRoot, defaultRoot].filter(
    (root): root is string => typeof root === 'string' && isLocalAbsolute(root)
  );
}

async function canonicalDirectory(dir: string): Promise<string | null> {
  if (!isLocalAbsolute(dir)) return null;
  try {
    const resolved = await realpathNative(dir);
    // Do not change the trusted root through a symlink or a junction at any ancestor.
    return isLocalAbsolute(resolved) &&
      path.relative(dir, resolved) === '' &&
      (await fs.promises.lstat(dir)).isDirectory()
      ? resolved
      : null;
  } catch {
    return null;
  }
}

async function canonicalChildDirectory(parent: string, name: string): Promise<string | null> {
  const child = await canonicalDirectory(path.join(parent, name));
  return child && path.dirname(child) === parent ? child : null;
}

async function containedFile(folder: string, name: unknown): Promise<string | null> {
  if (typeof name !== 'string' || !name || path.win32.isAbsolute(name)) return null;
  const segments = name.split(/[\\/]/);
  // Reject parent traversal, alternate data streams and Win32 path aliases such as `.. `.
  if (
    segments.some(
      (part) => !part || /[ .]$|[<>:"|?*]/.test(part) || Array.from(part).some((ch) => ch < ' ')
    )
  )
    return null;
  try {
    if ((await canonicalDirectory(folder)) !== folder) return null;
    const file = await realpathNative(path.join(folder, ...segments));
    // Both paths are canonical; compare their actual names even on case-sensitive Windows volumes.
    const prefix = folder.endsWith(path.sep) ? folder : folder + path.sep;
    return file.startsWith(prefix) && (await fs.promises.stat(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}

async function libraryFolders(roots: string[]): Promise<string[]> {
  const libraries = new Set<string>();
  for (const root of roots) {
    if (!isLocalAbsolute(root)) continue;
    const library = await canonicalDirectory(path.resolve(root));
    if (!library) continue;
    libraries.add(library);
    const steamapps = await canonicalChildDirectory(library, 'steamapps');
    const manifest = steamapps && (await containedFile(steamapps, 'libraryfolders.vdf'));
    const bytes = manifest && (await readBoundedFile(manifest, MANIFEST_MAX_BYTES));
    if (!bytes) continue;
    for (const match of bytes.toString('utf8').matchAll(/"path"\s+"((?:\\.|[^"\\])*)"/gi)) {
      const listed = match[1].replace(/\\\\/g, '\\');
      if (!isLocalAbsolute(listed)) continue;
      const resolved = await canonicalDirectory(path.resolve(listed));
      if (resolved) libraries.add(resolved);
    }
  }
  return [...libraries];
}

async function readProjectManifest(folder: string): Promise<ProjectManifest | null> {
  const file = await containedFile(folder, 'project.json');
  const bytes = file && (await readBoundedFile(file, MANIFEST_MAX_BYTES));
  if (!bytes) return null;
  try {
    const project: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    if (!project || typeof project !== 'object' || Array.isArray(project)) return null;
    const { title, type, file, preview } = project as Record<string, unknown>;
    const kind = typeof type === 'string' ? type.toLowerCase() : '';
    return kind === 'image' || kind === 'video' || kind === 'scene'
      ? { kind, file, preview, title, project: project as Record<string, unknown> }
      : null;
  } catch {
    return null;
  }
}

function imageDimensionsAllowed(width: number, height: number): boolean {
  return (
    width > 0 &&
    height > 0 &&
    width <= BACKGROUND_IMAGE_LIMITS.maxDecodeEdge &&
    height <= BACKGROUND_IMAGE_LIMITS.maxDecodeEdge &&
    width * height <= IMAGE_MAX_PIXELS
  );
}

function skipGifSubBlocks(data: Buffer, at: number): number {
  while (at < data.length) {
    const size = data[at++];
    if (!size) return at;
    at += size;
  }
  return -1;
}

function gifPreviewAllowed(data: Buffer): boolean {
  if (data.length < 13) return false;
  const width = data.readUInt16LE(6);
  const height = data.readUInt16LE(8);
  if (!imageDimensionsAllowed(width, height)) return false;
  const colorTableBytes = (flags: number): number => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);
  let at = 13 + colorTableBytes(data[10]);
  let frames = 0;
  while (at < data.length) {
    const block = data[at++];
    if (block === 0x3b) return frames > 0 && at === data.length;
    if (block === 0x21) {
      at = skipGifSubBlocks(data, at + 1); // Skip the extension label before its data.
    } else if (block === 0x2c && at + 9 < data.length) {
      const left = data.readUInt16LE(at);
      const top = data.readUInt16LE(at + 2);
      const frameWidth = data.readUInt16LE(at + 4);
      const frameHeight = data.readUInt16LE(at + 6);
      // Compositing a small rectangle can still populate a full canvas per frame.
      frames++;
      if (
        !frameWidth ||
        !frameHeight ||
        left + frameWidth > width ||
        top + frameHeight > height ||
        frames > GIF_MAX_FRAMES ||
        frames * width * height > GIF_MAX_TOTAL_PIXELS
      )
        return false;
      at += 9 + colorTableBytes(data[at + 8]);
      const codeSize = data[at++];
      if (at >= data.length || codeSize < 2 || codeSize > 8 || !data[at]) return false;
      at = skipGifSubBlocks(data, at);
    } else {
      return false;
    }
    if (at < 0) return false;
  }
  return false;
}

function staticPng(data: Buffer): boolean {
  if (data.readUInt32BE(8) !== 13) return false; // IHDR size
  let hasImage = false;
  for (let at = 8; at + 12 <= data.length;) {
    const size = data.readUInt32BE(at);
    const next = at + 12 + size; // length, type, payload, CRC
    if (next > data.length) return false;
    const type = data.toString('latin1', at + 4, at + 8);
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return false;
    if (type === 'IDAT') hasImage = true;
    if (type === 'IEND') return hasImage && size === 0 && next === data.length;
    at = next;
  }
  return false;
}

function staticWebp(data: Buffer, width: number, height: number): boolean {
  if (data.readUInt32LE(4) + 8 !== data.length) return false;
  let hasImage = false;
  let at = 12;
  while (at + 8 <= data.length) {
    const type = data.toString('latin1', at, at + 4);
    const size = data.readUInt32LE(at + 4);
    const payload = at + 8;
    const next = payload + size + (size % 2);
    if (next > data.length) return false;
    if (type === 'ANIM' || type === 'ANMF') return false;
    if (type === 'VP8X' && (at !== 12 || size !== 10 || data[payload] & 0x02)) return false;
    if (type === 'VP8 ' || type === 'VP8L') {
      if (hasImage) return false;
      if (type === 'VP8 ') {
        if (
          size < 10 ||
          data.readUIntBE(payload + 3, 3) !== 0x9d012a ||
          (data.readUInt16LE(payload + 6) & 0x3fff) !== width ||
          (data.readUInt16LE(payload + 8) & 0x3fff) !== height
        )
          return false;
      } else {
        if (size < 5 || data[payload] !== 0x2f) return false;
        const bits = data.readUInt32LE(payload + 1);
        if ((bits & 0x3fff) + 1 !== width || ((bits >>> 14) & 0x3fff) + 1 !== height) return false;
      }
      hasImage = true;
    }
    at = next;
  }
  return hasImage && at === data.length;
}

async function readWorkshopImage(
  folder: string,
  name: unknown,
  allowGif: boolean
): Promise<WorkshopImage | null> {
  const file = await containedFile(folder, name);
  const data = file && (await readBoundedFile(file, BACKGROUND_IMAGE_LIMITS.maxStoredBytes));
  if (!data) return null;
  const header = data.toString('latin1', 0, 6);
  if (header === 'GIF87a' || header === 'GIF89a') {
    return allowGif && gifPreviewAllowed(data) ? { data, type: 'image/gif' } : null;
  }
  const info = readBackgroundImageInfo(data);
  if (!info || !imageDimensionsAllowed(info.width, info.height)) return null;
  // Only GIF has a frame budget here; reject animation in other containers before decoding.
  if (info.type === 'image/png' && !staticPng(data)) return null;
  if (info.type === 'image/webp' && !staticWebp(data, info.width, info.height)) return null;
  return { data, type: info.type };
}

async function workshopDirectory(library: string): Promise<string | null> {
  let dir: string | null = library;
  for (const child of WORKSHOP) {
    if (!dir) return null;
    dir = await canonicalChildDirectory(dir, child);
  }
  return dir;
}

async function scenePackage(folder: string, name: unknown): Promise<string | null> {
  const candidate = typeof name === 'string' && /\.pkg$/i.test(name) ? name : 'scene.pkg';
  const file = await containedFile(folder, candidate);
  if (!file) return null;
  const valid = await withRegularFile(file, async (fd, size) => {
    if (size < 16 || size > SCENE_PACKAGE_MAX_BYTES) return false;
    const head = await readUpTo(fd, 12);
    return (
      head.length === 12 &&
      head.readUInt32LE(0) === 8 &&
      /^PKGV\d{4}$/.test(head.toString('latin1', 4))
    );
  });
  return valid ? file : null;
}

async function projectFile(
  folder: string,
  manifest: ProjectManifest,
  scenes: boolean
): Promise<string | null> {
  if (manifest.kind !== 'scene') return containedFile(folder, manifest.file);
  return scenes ? scenePackage(folder, manifest.file) : null;
}

async function readProject(
  workshop: string,
  item: string,
  scenes: boolean
): Promise<WorkshopProject | null> {
  const folder = await canonicalChildDirectory(workshop, item);
  if (!folder) return null;
  const manifest = await readProjectManifest(folder);
  if (!manifest || !(await projectFile(folder, manifest, scenes))) return null;
  const { kind, title } = manifest;
  const name = typeof title === 'string' ? title.trim().slice(0, 100) || item : item;
  return {
    entry: { id: 'we-' + item, name, kind, ...(kind === 'video' && { video: true }) },
    folder,
  };
}

async function scanWorkshop(
  libraries: string[],
  scenes: boolean
): Promise<Map<string, WorkshopProject>> {
  const projects = new Map<string, WorkshopProject>();
  for (const library of libraries) {
    const workshop = await workshopDirectory(library);
    if (!workshop) continue;
    let batch: Promise<WorkshopProject | null>[] = [];
    const collect = async (): Promise<void> => {
      for (const project of await Promise.all(batch)) {
        if (project) projects.set(project.entry.id, project);
      }
      batch = [];
    };
    try {
      for await (const item of await fs.promises.opendir(workshop)) {
        if (!item.isDirectory() || !WORKSHOP_ID.test(item.name) || projects.has('we-' + item.name))
          continue;
        batch.push(readProject(workshop, item.name, scenes));
        if (batch.length === SCAN_BATCH_SIZE) await collect();
      }
    } catch {
      // The Workshop directory may disappear during an update.
    }
    if (batch.length) await collect();
  }
  return projects;
}

export function createWorkshopBackgrounds(
  discover: () => string[] | Promise<string[]> = steamRoots,
  scenes = false
): WorkshopBackgrounds {
  let projects: Map<string, WorkshopProject> | undefined;
  let libraries: string[] | undefined;
  let discovering: Promise<string[]> | undefined;
  let listing: Promise<CodexWorkshopEntry[]> | undefined;

  function getLibraries(refresh: boolean): Promise<string[]> {
    if (discovering) return discovering;
    if (!refresh && libraries) return Promise.resolve(libraries);
    discovering = Promise.resolve()
      .then(discover)
      .then(libraryFolders)
      .then((found) => (libraries = found))
      .finally(() => (discovering = undefined));
    return discovering;
  }

  async function find(id: string): Promise<{ folder: string; manifest: ProjectManifest } | null> {
    if (!isWorkshopBackgroundId(id)) return null;
    const cached = projects?.get(id);
    if (cached) {
      const manifest = await readProjectManifest(cached.folder);
      return manifest?.kind === cached.entry.kind ? { folder: cached.folder, manifest } : null;
    }
    if (projects) return null;
    // Restore a saved selection without enumerating the entire Workshop on startup.
    for (const library of await getLibraries(false)) {
      const workshop = await workshopDirectory(library);
      const folder = workshop && (await canonicalChildDirectory(workshop, id.slice(3)));
      const manifest = folder && (await readProjectManifest(folder));
      if (folder && manifest && (await projectFile(folder, manifest, scenes)))
        return { folder, manifest };
    }
    return null;
  }
  return {
    list() {
      // Several attached settings pages can request the same scan at once.
      listing ??= getLibraries(true)
        .then((found) => scanWorkshop(found, scenes))
        .then((found) => {
          projects = found;
          return [...found.values()]
            .map(({ entry }) => entry)
            .sort((a, b) => a.name.localeCompare(b.name));
        })
        .finally(() => (listing = undefined));
      return listing;
    },
    async video(id) {
      const project = await find(id);
      if (project?.manifest.kind !== 'video') return null;
      const file = await containedFile(project.folder, project.manifest.file);
      if (!file) return null;
      // Originals stay in Steam. Sniff the same descriptor's header and size without an import cap.
      return withRegularFile(file, async (fd, size) => {
        const format = readBackgroundVideoFormat(await readUpTo(fd, VIDEO_HEAD_BYTES), size);
        return format ? { file, type: format.type } : null;
      });
    },
    async image(id) {
      const project = await find(id);
      return project?.manifest.kind === 'image'
        ? readWorkshopImage(project.folder, project.manifest.file, false)
        : null;
    },
    async preview(id) {
      const project = await find(id);
      return project ? readWorkshopImage(project.folder, project.manifest.preview, true) : null;
    },
    async scene(id) {
      if (!scenes) return null;
      const entry = await find(id);
      if (entry?.manifest.kind !== 'scene') return null;
      const file = await scenePackage(entry.folder, entry.manifest.file);
      return file ? { file, project: entry.manifest.project } : null;
    },
  };
}
