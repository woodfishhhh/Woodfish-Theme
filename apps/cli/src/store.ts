import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { CodexSettings, normalizeCodexSettings } from '@woodfish/chatgpt-app';
import { ensureEffects, hasLegacyEffectSettings } from './codex/effects';
import { WoodfishPaths } from './paths';
import { ParsedStateResult, isRecordObject, isValidPid } from './platform/processIdentity';

export function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

const FILE_LOCK_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const FILE_LOCK_BACKOFF_MS = [10, 20, 40, 80] as const;

export interface AtomicWriteDeps {
  renameSync?: typeof fs.renameSync;
  sleepMs?: (ms: number) => void;
}

const sleepSync = (ms: number): void => {
  if (ms > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }
};

export function isFileLockError(error: unknown): boolean {
  return FILE_LOCK_CODES.has((error as NodeJS.ErrnoException).code ?? '');
}

export function retryFileLock(action: () => void, wait = sleepSync): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      action();
      return;
    } catch (error) {
      if (!isFileLockError(error) || attempt >= FILE_LOCK_BACKOFF_MS.length) throw error;
      wait(FILE_LOCK_BACKOFF_MS[attempt]);
    }
  }
}

/**
 * Writes via a temp file and rename, so readers never see a half-written file.
 * Retries transient Windows lock errors (`EPERM` / `EBUSY` / `EACCES`) on rename with bounded
 * short backoff while always cleaning up the temporary file.
 */
export function writeFileAtomic(
  file: string,
  data: Buffer | string,
  deps: AtomicWriteDeps = {}
): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const renameSync = deps.renameSync ?? fs.renameSync;
  try {
    fs.writeFileSync(temp, data);
    retryFileLock(() => renameSync(temp, file), deps.sleepMs);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/**
 * Overwrites a file in place (same file, not a rename). Codex's long-running app-server
 * watches `config.toml`; replacing the file by rename leaves it serving a stale copy.
 * Callers keep a backup first, because an in-place write is not atomic.
 */
export function writeFileInPlace(file: string, data: Buffer | string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data, { flag: fs.existsSync(file) ? 'r+' : 'w' });
  fs.truncateSync(file, Buffer.byteLength(data));
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw new Error(`${file} 不是有效的 JSON：${(error as Error).message}`);
  }
}

export function writeJson(file: string, value: unknown): void {
  writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Recorded consent to opening a debugging port; tied to the exact risk text. */
export interface ConsentRecord {
  riskTextSha256: string;
  acceptedAt: string;
}

export interface StoredSettings {
  version: 1;
  codex: CodexSettings;
  consent?: ConsentRecord;
}

export function loadSettings(paths: WoodfishPaths): StoredSettings {
  const stored = readJson<Partial<StoredSettings>>(paths.settingsFile);
  return {
    version: 1,
    codex: normalizeCodexSettings(stored?.codex),
    ...(stored?.consent ? { consent: stored.consent } : {}),
  };
}

export function saveSettings(paths: WoodfishPaths, settings: StoredSettings): void {
  // An older file still has effect settings; move them into the effect folders before the
  // new shape (without them) is written.
  const previous = readJson<Partial<StoredSettings>>(paths.settingsFile);
  if (hasLegacyEffectSettings(previous?.codex)) {
    ensureEffects(paths, previous?.codex);
  }
  writeJson(paths.settingsFile, {
    ...settings,
    codex: normalizeCodexSettings(settings.codex),
  });
}

/**
 * Moves effect settings an older `codex.json` still has into the effect folders and
 * rewrites the file without them. Safe to call any time; does nothing when done.
 */
export function migrateSettings(paths: WoodfishPaths): boolean {
  const raw = readJson<Partial<StoredSettings>>(paths.settingsFile);
  if (!hasLegacyEffectSettings(raw?.codex)) {
    return false;
  }
  saveSettings(paths, loadSettings(paths));
  return true;
}

/** Watcher bookkeeping, so later commands can find and stop it. */
export interface WatcherState {
  pid: number;
  port: number;
  startedAt: string;
  /** sha256 of the overlay bundle the watcher injects; a new CLI build restarts it. */
  bundleSha256?: string;
  role?: 'codex-watch' | 'codex-daemon';
  processCreatedAt?: string;
  executableName?: string;
}

export function parseWatcherState(
  raw: unknown
): Exclude<ParsedStateResult<WatcherState>, { status: 'missing' }> {
  if (!isRecordObject(raw)) {
    return { status: 'invalid', reason: '内容不是 JSON 对象' };
  }
  if (!isValidPid(raw.pid)) {
    return { status: 'invalid', reason: 'PID 不是有效的正整数' };
  }
  if (
    typeof raw.port !== 'number' ||
    !Number.isInteger(raw.port) ||
    raw.port < 1 ||
    raw.port > 65535
  ) {
    return { status: 'invalid', reason: '端口无效' };
  }
  return {
    status: 'ok',
    state: {
      pid: raw.pid,
      port: raw.port,
      startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : '',
      ...(typeof raw.bundleSha256 === 'string' ? { bundleSha256: raw.bundleSha256 } : {}),
      ...(raw.role === 'codex-watch' || raw.role === 'codex-daemon' ? { role: raw.role } : {}),
      ...(typeof raw.processCreatedAt === 'string'
        ? { processCreatedAt: raw.processCreatedAt }
        : {}),
      ...(typeof raw.executableName === 'string' ? { executableName: raw.executableName } : {}),
    },
  };
}

export function readWatcherStateResult(paths: WoodfishPaths): ParsedStateResult<WatcherState> {
  let text: string;
  try {
    text = fs.readFileSync(paths.stateFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'missing' };
    }
    return { status: 'invalid', reason: `读取失败：${(error as Error).message}` };
  }
  try {
    return parseWatcherState(JSON.parse(text));
  } catch (error) {
    return { status: 'invalid', reason: `JSON 损坏：${(error as Error).message}` };
  }
}

export function loadWatcherState(paths: WoodfishPaths): WatcherState | undefined {
  const parsed = readWatcherStateResult(paths);
  return parsed.status === 'ok' ? parsed.state : undefined;
}

export function saveWatcherState(paths: WoodfishPaths, state: WatcherState | undefined): void {
  if (state) {
    writeJson(paths.stateFile, state);
  } else {
    fs.rmSync(paths.stateFile, { force: true });
  }
}
