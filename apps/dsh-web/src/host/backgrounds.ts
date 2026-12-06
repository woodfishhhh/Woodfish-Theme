import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  BACKGROUND_IMAGE_LIMITS,
  backgroundImageExtension,
  readBackgroundImageInfo,
} from '@woodfish/theme-core';
import { DshBackgroundEntry } from '../protocol';

const INDEX_FILE = 'index.json';
const LOCK_DIR = 'index.lock';
const VALID_ID = /^[a-f0-9]{16}$/;
const MANAGED_IMAGE = /^([a-f0-9]{16})\.(?:jpg|png|webp)$/;
const LOCK_STALE_MS = 30_000;
const LOCK_ATTEMPTS = 100;
const LOCK_RACE_CODES = ['ENOENT', 'EPERM', 'EACCES', 'EBUSY'];

export class BackgroundCapacityError extends Error {
  readonly status = 409;
  constructor() {
    super(`背景图片最多保存 ${BACKGROUND_IMAGE_LIMITS.maxStoredCount} 张`);
    this.name = 'BackgroundCapacityError';
  }
}

export class BackgroundRequestTooLargeError extends Error {
  readonly status = 413;
  constructor() {
    super('请求体超过 40 MB 限制');
    this.name = 'BackgroundRequestTooLargeError';
  }
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const sanitizeName = (raw: string | null): string =>
  (raw ?? '')
    .replace(/[\r\n\t\0]/g, ' ')
    .trim()
    .slice(0, 80) || '背景图片';
const fileNameFor = (entry: Pick<DshBackgroundEntry, 'id' | 'type'>): string =>
  `${entry.id}.${backgroundImageExtension(entry.type)}`;
const contentId = (bytes: Uint8Array): string =>
  crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const hasCode = (error: unknown, ...codes: string[]): boolean =>
  codes.includes((error as NodeJS.ErrnoException).code ?? '');

function unlinkIgnoreMissing(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch (err) {
    if (!hasCode(err, 'ENOENT')) throw err;
  }
}

function staleOwner(pid: number, timestamp: number): boolean {
  if (Date.now() - timestamp <= LOCK_STALE_MS) return false;
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    return hasCode(err, 'ESRCH');
  }
}

function removeEmptyLock(lock: string, ignoreWindowsBusy = false): void {
  try {
    fs.rmdirSync(lock);
  } catch (err) {
    const allowed = [
      'ENOENT',
      'ENOTEMPTY',
      'EEXIST',
      ...(ignoreWindowsBusy && process.platform === 'win32' ? ['EPERM', 'EACCES', 'EBUSY'] : []),
    ];
    if (!hasCode(err, ...allowed)) throw err;
  }
}

const waitLock = (ms: number): void => {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

function safeLstat(target: string): fs.Stats | undefined | null {
  try {
    return fs.lstatSync(target, { throwIfNoEntry: false });
  } catch (err) {
    if (hasCode(err, ...LOCK_RACE_CODES)) return null;
    throw err;
  }
}

export class HostBackgroundStore {
  constructor(private readonly directory: string) {}
  private indexPath = (): string => path.join(this.directory, INDEX_FILE);
  private lockPath = (): string => path.join(this.directory, LOCK_DIR);

  private readIndex(): DshBackgroundEntry[] | undefined {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.indexPath(), 'utf8')) as {
        entries?: DshBackgroundEntry[];
      };
      if (!Array.isArray(parsed.entries)) throw new Error('背景索引格式无效');
      const ok = parsed.entries.every(
        (e) =>
          e &&
          typeof e === 'object' &&
          typeof e.id === 'string' &&
          VALID_ID.test(e.id) &&
          typeof e.name === 'string' &&
          (e.type === 'image/jpeg' || e.type === 'image/png' || e.type === 'image/webp') &&
          typeof e.width === 'number' &&
          typeof e.height === 'number'
      );
      if (!ok) throw new Error('背景索引条目无效');
      return parsed.entries;
    } catch (err) {
      if (hasCode(err, 'ENOENT')) return undefined;
      throw err;
    }
  }

  private writeIndex(entries: readonly DshBackgroundEntry[]): void {
    fs.mkdirSync(this.directory, { recursive: true });
    const temp = `${this.indexPath()}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify({ entries }, null, 2)}\n`, 'utf8');
      fs.renameSync(temp, this.indexPath());
    } catch (err) {
      unlinkIgnoreMissing(temp);
      throw err;
    }
  }

  private clearStaleLock(gate: string, finalAttempt: boolean): boolean {
    const stat = safeLstat(gate);
    if (stat === null) return false;
    if (!stat) return true;
    let ownerPath = gate;
    try {
      if (stat.isFile()) {
        const [pid, time] = fs.readFileSync(gate, 'utf8').trim().split(/\s+/).map(Number);
        if (!staleOwner(pid, time || stat.mtimeMs)) return false;
        fs.unlinkSync(gate);
      } else if (stat.isDirectory()) {
        const [owner] = fs.readdirSync(gate);
        if (owner) {
          ownerPath = path.join(gate, owner);
          const [pid, time] = owner.split('_').map(Number);
          if (!staleOwner(pid, time || stat.mtimeMs)) return false;
          fs.rmdirSync(ownerPath);
        }
        removeEmptyLock(gate);
      } else {
        throw new Error(`背景索引锁类型无效：${gate}`);
      }
      return !fs.lstatSync(gate, { throwIfNoEntry: false });
    } catch (err) {
      if (hasCode(err, 'ENOENT')) return false;
      if (!hasCode(err, 'EPERM', 'EACCES', 'EBUSY', 'EISDIR', 'ENOTDIR')) throw err;
      const current = safeLstat(gate);
      if (!current || current.ino !== stat.ino || current.isFile() !== stat.isFile()) return false;
      if (ownerPath !== gate && !safeLstat(ownerPath)) return false;
      if (finalAttempt) throw err;
      return false;
    }
  }

  private withIndexLock<T>(operation: () => T): T {
    fs.mkdirSync(this.directory, { recursive: true });
    const lock = this.lockPath();
    const owner = `${process.pid}_${Date.now()}_${crypto.randomUUID()}`;
    const staging = `${lock}.staging.${owner}`;
    fs.mkdirSync(staging);
    let held = false;
    try {
      fs.mkdirSync(path.join(staging, owner));
      for (let i = 0; i < LOCK_ATTEMPTS; i += 1) {
        const last = i === LOCK_ATTEMPTS - 1;
        if (this.clearStaleLock(lock, last)) {
          try {
            fs.renameSync(staging, lock);
            held = true;
            break;
          } catch (err) {
            if (!hasCode(err, 'ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES', 'EBUSY', 'ENOTDIR')) {
              throw err;
            }
            if (last && !fs.existsSync(lock)) throw err;
          }
        }
        waitLock(Math.min(20, 2 + i));
      }
      if (!held) throw new Error('背景索引暂时被其他进程占用，请稍后重试');
      for (let i = 0; i < LOCK_ATTEMPTS; i += 1) {
        if (this.clearStaleLock(`${lock}.d`, i === LOCK_ATTEMPTS - 1)) return operation();
        waitLock(Math.min(20, 2 + i));
      }
      throw new Error('背景索引暂时被其他进程占用，请稍后重试');
    } finally {
      if (held) {
        fs.rmdirSync(path.join(lock, owner));
        removeEmptyLock(lock, true);
      } else {
        fs.rmSync(staging, { recursive: true, force: true });
      }
    }
  }

  private recoverIndex(): DshBackgroundEntry[] {
    const entries: DshBackgroundEntry[] = [];
    for (const file of fs.readdirSync(this.directory)) {
      const match = MANAGED_IMAGE.exec(file);
      if (!match) continue;
      try {
        const target = path.join(this.directory, file);
        const stat = fs.lstatSync(target);
        if (!stat.isFile() || stat.size > BACKGROUND_IMAGE_LIMITS.maxStoredBytes) {
          throw new Error('无效的图片文件');
        }
        const bytes = fs.readFileSync(target);
        const info = readBackgroundImageInfo(bytes);
        const id = match[1];
        if (!info || fileNameFor({ id, type: info.type }) !== file || contentId(bytes) !== id) {
          throw new Error('文件名与图片内容不符');
        }
        entries.push({ id, name: file, ...info, bytes: bytes.length, addedAt: stat.mtimeMs });
      } catch (err) {
        throw new Error(`无法从原图恢复背景索引：${file}：${String(err)}`);
      }
    }
    if (entries.length) this.writeIndex(entries.sort((a, b) => b.addedAt - a.addedAt));
    return entries;
  }

  private reconcileEntries(entries: readonly DshBackgroundEntry[]): DshBackgroundEntry[] {
    const present = entries.filter((e) => {
      try {
        fs.statSync(path.join(this.directory, fileNameFor(e)));
        return true;
      } catch (err) {
        if (hasCode(err, 'ENOENT')) return false;
        throw err;
      }
    });
    if (present.length !== entries.length) this.writeIndex(present);
    const indexed = new Set(present.map(fileNameFor));
    for (const file of fs.readdirSync(this.directory, { withFileTypes: true })) {
      if (file.isFile() && MANAGED_IMAGE.test(file.name) && !indexed.has(file.name)) {
        unlinkIgnoreMissing(path.join(this.directory, file.name));
      }
    }
    return present;
  }

  list(): DshBackgroundEntry[] {
    return (this.readIndex() ?? []).filter((e) =>
      fs.existsSync(path.join(this.directory, fileNameFor(e)))
    );
  }

  read(id: string): { entry: DshBackgroundEntry; bytes: Uint8Array } | null {
    if (!VALID_ID.test(id)) return null;
    const entry = this.readIndex()?.find((item) => item.id === id);
    if (!entry) return null;
    try {
      const bytes = fs.readFileSync(path.join(this.directory, fileNameFor(entry)));
      return { entry, bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
    } catch {
      return null;
    }
  }

  save(name: string, bytes: Uint8Array): DshBackgroundEntry {
    if (bytes.byteLength === 0) throw new Error('图片内容为空');
    if (bytes.byteLength > BACKGROUND_IMAGE_LIMITS.maxStoredBytes) {
      throw new Error('压缩后的图片超过 6 MB 限制');
    }
    const info = readBackgroundImageInfo(bytes);
    if (!info) throw new Error('只支持有效的 JPG、PNG 或 WebP 图片');
    const id = contentId(bytes);
    const entry: DshBackgroundEntry = {
      id,
      name: sanitizeName(name),
      ...info,
      bytes: bytes.byteLength,
      addedAt: Date.now(),
    };
    return this.withIndexLock(() => {
      const index = this.readIndex();
      const existing = index ? this.reconcileEntries(index) : this.recoverIndex();
      if (
        !existing.some((i) => i.id === id) &&
        existing.length >= BACKGROUND_IMAGE_LIMITS.maxStoredCount
      ) {
        throw new BackgroundCapacityError();
      }
      const target = path.join(this.directory, fileNameFor(entry));
      const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
      let created = false;
      try {
        if (!fs.existsSync(target)) {
          fs.writeFileSync(temp, bytes);
          fs.renameSync(temp, target);
          created = true;
        }
        this.writeIndex([entry, ...existing.filter((i) => i.id !== id)]);
        return entry;
      } catch (err) {
        unlinkIgnoreMissing(temp);
        if (created) unlinkIgnoreMissing(target);
        throw err;
      }
    });
  }

  remove(id: string): boolean {
    if (!VALID_ID.test(id)) return false;
    return this.withIndexLock(() => {
      const entries = this.readIndex() ?? this.recoverIndex();
      const target = entries.find((i) => i.id === id);
      if (!target) return false;
      unlinkIgnoreMissing(path.join(this.directory, fileNameFor(target)));
      this.writeIndex(entries.filter((i) => i.id !== id));
      return true;
    });
  }
}

async function readLimitedBody(request: Request): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > BACKGROUND_IMAGE_LIMITS.maxInputBytes) {
    throw new BackgroundRequestTooLargeError();
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > BACKGROUND_IMAGE_LIMITS.maxInputBytes) throw new BackgroundRequestTooLargeError();
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return bytes;
}

export async function handleBackgroundsRequest(
  store: HostBackgroundStore,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const id = url.searchParams.get('id');
    if (id) {
      const found = store.read(id);
      if (!found) return jsonResponse({ ok: false, error: '图片不存在' }, 404);
      const body = new Uint8Array(found.bytes.byteLength);
      body.set(found.bytes);
      return new Response(body.buffer, {
        status: 200,
        headers: {
          'content-type': found.entry.type,
          'cache-control': 'private, max-age=31536000, immutable',
        },
      });
    }
    return jsonResponse({ ok: true, entries: store.list() });
  }
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'GET, POST' } });
  }
  const action = url.searchParams.get('action') ?? 'upload';
  if (action === 'delete') {
    let id = url.searchParams.get('id') ?? '';
    try {
      const body = await readLimitedBody(request);
      if (body.byteLength > 0) {
        const payload = JSON.parse(new TextDecoder().decode(body)) as { id?: unknown };
        if (!id && typeof payload.id === 'string') id = payload.id;
      }
    } catch (err) {
      if (err instanceof BackgroundRequestTooLargeError) {
        return jsonResponse({ ok: false, error: err.message }, err.status);
      }
      return jsonResponse({ ok: false, error: '无效的删除请求' }, 400);
    }
    return jsonResponse({ ok: true, removed: store.remove(id), id });
  }
  if (action !== 'upload')
    return jsonResponse({ ok: false, error: `不支持的操作：${action}` }, 400);

  const isJson = (request.headers.get('content-type') ?? '')
    .toLowerCase()
    .includes('application/json');
  let name = url.searchParams.get('name') ?? '';
  let bytes: Uint8Array;
  try {
    const body = await readLimitedBody(request);
    if (isJson) {
      const payload = JSON.parse(new TextDecoder().decode(body)) as {
        name?: unknown;
        dataBase64?: unknown;
      };
      if (typeof payload.dataBase64 !== 'string' || !payload.dataBase64.length) {
        return jsonResponse({ ok: false, error: '缺少图片数据' }, 400);
      }
      if (typeof payload.name === 'string' && payload.name.trim()) name = payload.name;
      const buf = Buffer.from(payload.dataBase64, 'base64');
      bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else {
      bytes = body;
    }
  } catch (err) {
    if (err instanceof BackgroundRequestTooLargeError) {
      return jsonResponse({ ok: false, error: err.message }, err.status);
    }
    if (isJson) return jsonResponse({ ok: false, error: '请求体不是有效的 JSON' }, 400);
    throw err;
  }
  try {
    return jsonResponse({ ok: true, entry: store.save(name, bytes) });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      err instanceof BackgroundCapacityError ? err.status : 400
    );
  }
}
