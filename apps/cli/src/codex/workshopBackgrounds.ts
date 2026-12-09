import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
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
const VIDEO_HEAD_BYTES = 4096;
const IMAGE_MAX_PIXELS = 16 * 1024 * 1024;
const GIF_MAX_FRAMES = 300;
const GIF_MAX_TOTAL_PIXELS = 64 * 1024 * 1024;

type WorkshopImage = { data: Buffer; type: string };
type WorkshopProject = { entry: CodexWorkshopEntry; folder: string };
type ProjectManifest = { kind: 'image' | 'video'; file: unknown; preview: unknown; title: unknown };

interface WorkshopBackgrounds {
  list(): CodexWorkshopEntry[];
  video(id: string): { file: string; type: BackgroundVideoType } | null;
  image(id: string): WorkshopImage | null;
  preview(id: string): WorkshopImage | null;
}

function withRegularFile<T>(file: string, read: (fd: number, size: number) => T): T | null {
  try {
    const fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0)
    );
    try {
      const stat = fs.fstatSync(fd);
      return stat.isFile() && stat.size > 0 ? read(fd, stat.size) : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Steam can replace, remove or lock a file while updating a library.
    return null;
  }
}

function readUpTo(fd: number, length: number): Buffer {
  const data = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const read = fs.readSync(fd, data, offset, length - offset, offset);
    if (!read) break;
    offset += read;
  }
  return data.subarray(0, offset);
}

function readBoundedFile(file: string, maxBytes: number): Buffer | null {
  return withRegularFile(file, (fd, size) => {
    if (size > maxBytes) return null;
    // Read one extra byte on the same descriptor to detect growth without an unbounded read.
    const data = readUpTo(fd, size + 1);
    return data.length === size ? data : null;
  });
}

function steamRoots(): string[] {
  if (process.platform !== 'win32') return [];
  const defaultRoot = process.env['ProgramFiles(x86)'];
  let registryRoot: string | undefined;
  try {
    const result = execFileSync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    registryRoot = /^\s*SteamPath\s+REG_SZ\s+(.+)$/m.exec(result)?.[1].trim();
  } catch {
    // Steam can be installed in the default folder without a per-user registry entry.
  }
  return [registryRoot, defaultRoot && path.join(defaultRoot, 'Steam')].filter(
    (root): root is string => typeof root === 'string' && path.isAbsolute(root)
  );
}

function canonicalDirectory(dir: string): string | null {
  try {
    const resolved = fs.realpathSync.native(dir);
    // Do not change the trusted root through a symlink or a junction at any ancestor.
    return path.relative(dir, resolved) === '' && fs.lstatSync(dir).isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

function canonicalChildDirectory(parent: string, name: string): string | null {
  const child = canonicalDirectory(path.join(parent, name));
  return child && path.dirname(child) === parent ? child : null;
}

function containedFile(folder: string, name: unknown): string | null {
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
    if (canonicalDirectory(folder) !== folder) return null;
    const file = fs.realpathSync.native(path.join(folder, ...segments));
    // Both paths are canonical; compare their actual names even on case-sensitive Windows volumes.
    const prefix = folder.endsWith(path.sep) ? folder : folder + path.sep;
    return file.startsWith(prefix) && fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function libraryFolders(roots: string[]): string[] {
  const libraries = new Set<string>();
  for (const root of roots) {
    if (!path.isAbsolute(root)) continue;
    const library = canonicalDirectory(path.resolve(root));
    if (!library) continue;
    libraries.add(library);
    const steamapps = canonicalChildDirectory(library, 'steamapps');
    const manifest = steamapps && containedFile(steamapps, 'libraryfolders.vdf');
    const bytes = manifest && readBoundedFile(manifest, MANIFEST_MAX_BYTES);
    if (!bytes) continue;
    for (const match of bytes.toString('utf8').matchAll(/"path"\s+"((?:\\.|[^"\\])*)"/gi)) {
      const listed = match[1].replace(/\\\\/g, '\\');
      if (!path.isAbsolute(listed)) continue;
      const resolved = canonicalDirectory(path.resolve(listed));
      if (resolved) libraries.add(resolved);
    }
  }
  return [...libraries];
}

function readProjectManifest(folder: string): ProjectManifest | null {
  const file = containedFile(folder, 'project.json');
  const bytes = file && readBoundedFile(file, MANIFEST_MAX_BYTES);
  if (!bytes) return null;
  try {
    const project: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    if (!project || typeof project !== 'object' || Array.isArray(project)) return null;
    const { title, type, file, preview } = project as Record<string, unknown>;
    const kind = typeof type === 'string' ? type.toLowerCase() : '';
    return kind === 'image' || kind === 'video' ? { kind, file, preview, title } : null;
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

function readWorkshopImage(folder: string, name: unknown, allowGif: boolean): WorkshopImage | null {
  const file = containedFile(folder, name);
  const data = file && readBoundedFile(file, BACKGROUND_IMAGE_LIMITS.maxStoredBytes);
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

function scanWorkshop(roots: string[]): Map<string, WorkshopProject> {
  const projects = new Map<string, WorkshopProject>();
  for (const library of libraryFolders(roots)) {
    const workshop = WORKSHOP.reduce<string | null>(
      (dir, child) => (dir ? canonicalChildDirectory(dir, child) : null),
      library
    );
    if (!workshop) continue;
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(workshop, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of items) {
      if (!item.isDirectory() || !WORKSHOP_ID.test(item.name)) continue;
      const id = `we-${item.name}`;
      if (projects.has(id)) continue;
      const folder = canonicalChildDirectory(workshop, item.name);
      if (!folder) continue;
      const manifest = readProjectManifest(folder);
      if (!manifest || !containedFile(folder, manifest.file)) continue;
      const { kind, title } = manifest;
      const name = typeof title === 'string' ? title.trim().slice(0, 100) || item.name : item.name;
      projects.set(id, {
        entry: { id, name, kind, ...(kind === 'video' && { video: true }) },
        folder,
      });
    }
  }
  return projects;
}

export function createWorkshopBackgrounds(discover = steamRoots): WorkshopBackgrounds {
  let projects: Map<string, WorkshopProject> | undefined;
  function find(id: string): { folder: string; manifest: ProjectManifest } | null {
    if (!isWorkshopBackgroundId(id)) return null;
    projects ??= scanWorkshop(discover());
    const project = projects.get(id);
    if (!project) return null;
    const manifest = readProjectManifest(project.folder);
    return manifest?.kind === project.entry.kind ? { folder: project.folder, manifest } : null;
  }
  return {
    list() {
      projects = scanWorkshop(discover());
      return [...projects.values()]
        .map(({ entry }) => entry)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    video(id) {
      const project = find(id);
      if (project?.manifest.kind !== 'video') return null;
      const file = containedFile(project.folder, project.manifest.file);
      if (!file) return null;
      // Originals stay in Steam. Sniff the same descriptor's header and size without an import cap.
      return withRegularFile(file, (fd, size) => {
        const format = readBackgroundVideoFormat(readUpTo(fd, VIDEO_HEAD_BYTES), size);
        return format ? { file, type: format.type } : null;
      });
    },
    image(id) {
      const project = find(id);
      return project?.manifest.kind === 'image'
        ? readWorkshopImage(project.folder, project.manifest.file, false)
        : null;
    },
    preview(id) {
      const project = find(id);
      return project ? readWorkshopImage(project.folder, project.manifest.preview, true) : null;
    },
  };
}
