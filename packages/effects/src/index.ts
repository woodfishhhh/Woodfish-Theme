import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import {
  EffectHost,
  EffectManifest,
  EffectManifestError,
  EffectValues,
  defaultEffectValues,
  isEffectId,
  normalizeEffectManifest,
  normalizeEffectValues,
  patchEffectValues,
} from '@woodfish/theme-core';

declare const __WOODFISH_BUILTIN_EFFECTS__: Record<string, string> | undefined;

export const EFFECTS_LEDGER_FILE = '.woodfish-shipped.json';
export const EFFECT_MANIFEST_FILE = 'effect.json';
export const EFFECT_VALUES_FILE = 'params.json';
export const EFFECT_SCRIPT_FILE = 'effect.js';
export const EFFECT_STYLE_FILE = 'effect.css';
export const EFFECTS_RELOAD_FILE = '.reload';
export const USER_CSS_FILE = 'user.css';

const MAX_SCRIPT_BYTES = 512 * 1024;
const MAX_STYLE_BYTES = 128 * 1024;
const MAX_JSON_BYTES = 64 * 1024;

export function woodfishDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir()
): string {
  if (env.WOODFISH_DATA_DIR) return env.WOODFISH_DATA_DIR;
  if (platform === 'win32') {
    return path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Woodfish');
  }
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Woodfish');
  return path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'Woodfish');
}

export function woodfishEffectsDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir()
): string {
  return env.WOODFISH_EFFECTS_DIR ?? path.join(woodfishDataDir(env, platform, home), 'effects');
}

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function writeFileAtomic(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, data);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

let cachedBuiltins: Record<string, string> | null = null;

export function builtinEffectFiles(): Record<string, string> {
  if (typeof __WOODFISH_BUILTIN_EFFECTS__ === 'object' && __WOODFISH_BUILTIN_EFFECTS__) {
    return __WOODFISH_BUILTIN_EFFECTS__;
  }
  if (!cachedBuiltins) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readBuiltinEffectFiles } = require('../scripts/files.js') as {
      readBuiltinEffectFiles: () => Record<string, string>;
    };
    cachedBuiltins = readBuiltinEffectFiles();
  }
  return cachedBuiltins;
}

interface LedgerEntry {
  sha256: string;
  version: number;
}
interface Ledger {
  files: Record<string, LedgerEntry>;
}

function readLedger(dir: string): Ledger {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(dir, EFFECTS_LEDGER_FILE), 'utf8')
    ) as Ledger;
    return parsed && typeof parsed.files === 'object' && parsed.files ? parsed : { files: {} };
  } catch {
    return { files: {} };
  }
}

function versionOf(files: Record<string, string>, relative: string): number {
  const folder = relative.split('/')[0];
  const manifest = files[`${folder}/${EFFECT_MANIFEST_FILE}`];
  if (!relative.includes('/') || !manifest) return 1;
  try {
    const v = (JSON.parse(manifest) as { version?: unknown }).version;
    return typeof v === 'number' && v >= 1 ? Math.floor(v) : 1;
  } catch {
    return 1;
  }
}

export interface SyncResult {
  created: string[];
  updated: string[];
  kept: string[];
  removed: string[];
  retiredKept: string[];
}

export function syncUserEffects(
  dir: string,
  files: Record<string, string> = builtinEffectFiles()
): SyncResult {
  const result: SyncResult = { created: [], updated: [], kept: [], removed: [], retiredKept: [] };
  const ledger = readLedger(dir);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(dir, ...relative.split('/'));
    const shipped = sha256(content);
    const version = versionOf(files, relative);
    const known = ledger.files[relative];
    let current: string | null = null;
    try {
      current = sha256(fs.readFileSync(target));
    } catch {
      current = null;
    }
    if (current === shipped) {
      ledger.files[relative] = { sha256: shipped, version };
    } else if (current === null) {
      if (!known) {
        writeFileAtomic(target, content);
        ledger.files[relative] = { sha256: shipped, version };
        result.created.push(relative);
      }
    } else if (known && current === known.sha256) {
      if (version >= known.version) {
        writeFileAtomic(target, content);
        ledger.files[relative] = { sha256: shipped, version };
        result.updated.push(relative);
      }
    } else {
      result.kept.push(relative);
    }
  }
  retireUnshipped(dir, ledger, files, result);
  writeFileAtomic(path.join(dir, EFFECTS_LEDGER_FILE), `${JSON.stringify(ledger, null, 2)}\n`);
  return result;
}

function removeEmptyEffectFolder(folder: string): string[] {
  if (!fs.existsSync(folder)) return [];
  const files = fs.readdirSync(folder);
  if (files.length === 1 && files[0] === EFFECT_VALUES_FILE) {
    fs.rmSync(path.join(folder, EFFECT_VALUES_FILE));
    files.length = 0;
  }
  if (files.length === 0) fs.rmdirSync(folder);
  return files;
}

function retireUnshipped(
  dir: string,
  ledger: Ledger,
  files: Record<string, string>,
  result: SyncResult
): void {
  const shippedFolders = new Set(Object.keys(files).map((r) => r.split('/')[0]));
  const groups = new Map<string, string[]>();
  for (const rel of Object.keys(ledger.files)) {
    if (rel in files) continue;
    const folder = rel.split('/')[0];
    const group = rel.includes('/') && !shippedFolders.has(folder) ? folder : rel;
    const list = groups.get(group);
    if (list) list.push(rel);
    else groups.set(group, [rel]);
  }
  for (const [group, relatives] of groups) {
    const edited = relatives.some((rel) => {
      const target = path.join(dir, ...rel.split('/'));
      return fs.existsSync(target) && sha256(fs.readFileSync(target)) !== ledger.files[rel].sha256;
    });
    for (const rel of relatives) {
      if (!edited) fs.rmSync(path.join(dir, ...rel.split('/')), { force: true });
      delete ledger.files[rel];
    }
    if (edited) {
      result.retiredKept.push(group);
      continue;
    }
    if (group !== relatives[0]) removeEmptyEffectFolder(path.join(dir, group));
    result.removed.push(group);
  }
}

export function removeShippedEffects(dir: string): string[] {
  for (const [rel, entry] of Object.entries(readLedger(dir).files)) {
    const target = path.join(dir, ...rel.split('/'));
    if (fs.existsSync(target) && sha256(fs.readFileSync(target)) === entry.sha256) {
      fs.rmSync(target);
    }
  }
  fs.rmSync(path.join(dir, EFFECTS_LEDGER_FILE), { force: true });
  fs.rmSync(path.join(dir, EFFECTS_RELOAD_FILE), { force: true });
  if (!fs.existsSync(dir)) return [];
  const left: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) left.push(entry.name);
    else {
      for (const f of removeEmptyEffectFolder(path.join(dir, entry.name))) {
        left.push(`${entry.name}/${f}`);
      }
    }
  }
  if (left.length === 0) fs.rmdirSync(dir);
  return left;
}

export function restoreBuiltinEffect(
  dir: string,
  id: string,
  files: Record<string, string> = builtinEffectFiles()
): string[] {
  const restored: string[] = [];
  const ledger = readLedger(dir);
  for (const [rel, content] of Object.entries(files)) {
    if (!rel.startsWith(`${id}/`) && rel !== id) continue;
    const target = path.join(dir, ...rel.split('/'));
    const digest = sha256(content);
    if (fs.existsSync(target) && sha256(fs.readFileSync(target)) !== digest) {
      fs.copyFileSync(target, `${target}.bak`);
    }
    writeFileAtomic(target, content);
    ledger.files[rel] = { sha256: digest, version: versionOf(files, rel) };
    restored.push(rel);
  }
  if (restored.length === 0) throw new Error(`Woodfish 没有自带名为 ${id} 的效果`);
  writeFileAtomic(path.join(dir, EFFECTS_LEDGER_FILE), `${JSON.stringify(ledger, null, 2)}\n`);
  return restored;
}

export interface LoadedEffect {
  id: string;
  dir: string;
  manifest: EffectManifest | null;
  values: EffectValues | null;
  script: string | null;
  css: string | null;
  hash: string;
  error?: string;
}

function readOptional(file: string, limit: number, label: string): string | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  if (stat.size > limit) {
    throw new EffectManifestError(`${label} 太大（超过 ${Math.round(limit / 1024)} KB）`);
  }
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new EffectManifestError(`${label} 不是有效的 JSON：${(err as Error).message}`);
  }
}

export function wrapEffectScript(script: string): string {
  return `function (module, exports) {\n${script}\n}`;
}

export function checkEffectScript(script: string, filename = EFFECT_SCRIPT_FILE): void {
  try {
    new vm.Script(`(${wrapEffectScript(script)})`, { filename });
  } catch (err) {
    const stack = String((err as Error).stack ?? '');
    const line = /:(\d+)\s*$/m.exec(stack.split('\n')[0] ?? '')?.[1];
    const lineNumber = line ? Number(line) - 1 : null;
    throw new EffectManifestError(
      `${filename}${lineNumber ? ` 第 ${lineNumber} 行` : ''}有语法错误：${(err as Error).message}`
    );
  }
}

type EffectFileReader = (name: string, limit: number) => string | null;

function loadEffect(id: string, dir: string, read: EffectFileReader): LoadedEffect {
  const loaded: LoadedEffect = {
    id,
    dir,
    manifest: null,
    values: null,
    script: null,
    css: null,
    hash: '',
  };
  try {
    const manifestText = read(EFFECT_MANIFEST_FILE, MAX_JSON_BYTES) ?? '';
    const script = read(EFFECT_SCRIPT_FILE, MAX_SCRIPT_BYTES);
    const css = read(EFFECT_STYLE_FILE, MAX_STYLE_BYTES);
    loaded.hash = sha256(`${manifestText}\0${script ?? ''}\0${css ?? ''}`).slice(0, 16);
    loaded.manifest = normalizeEffectManifest(parseJson(manifestText, EFFECT_MANIFEST_FILE));
    const valuesText = read(EFFECT_VALUES_FILE, MAX_JSON_BYTES);
    loaded.values = normalizeEffectValues(
      loaded.manifest,
      valuesText === null ? {} : parseJson(valuesText, EFFECT_VALUES_FILE)
    );
    if (script !== null) checkEffectScript(script);
    else if (!loaded.manifest.core && css === null) {
      throw new EffectManifestError('缺少 effect.js（或 effect.css）');
    }
    if (css !== null && /<\/style/i.test(css)) {
      throw new EffectManifestError('effect.css 里不能出现 </style');
    }
    loaded.script = script;
    loaded.css = css;
  } catch (err) {
    loaded.error = (err as Error).message;
  }
  return loaded;
}

export function readEffect(dir: string, id: string): LoadedEffect | null {
  const folder = path.join(dir, id);
  if (!fs.existsSync(path.join(folder, EFFECT_MANIFEST_FILE))) return null;
  return loadEffect(id, folder, (name, limit) =>
    readOptional(path.join(folder, name), limit, name)
  );
}

export function builtinEffects(): LoadedEffect[] {
  const files = builtinEffectFiles();
  return Object.keys(files)
    .filter((f) => f.endsWith(`/${EFFECT_MANIFEST_FILE}`))
    .map((f) => f.slice(0, -EFFECT_MANIFEST_FILE.length - 1))
    .filter((id) => isEffectId(id))
    .sort()
    .map((id) => loadEffect(id, id, (name) => files[`${id}/${name}`] ?? null));
}

export function readUserCss(dir: string): string {
  return readOptional(path.join(dir, USER_CSS_FILE), MAX_STYLE_BYTES, USER_CSS_FILE) ?? '';
}

export function readUserEffects(dir: string): LoadedEffect[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && isEffectId(e.name))
    .map((e) => e.name)
    .sort()
    .map((id) => readEffect(dir, id))
    .filter((e): e is LoadedEffect => e !== null);
}

function requireEffect(
  dir: string,
  id: string
): { manifest: EffectManifest; values: EffectValues } {
  if (!isEffectId(id)) throw new Error(`效果名无效：${String(id)}`);
  const effect = readEffect(dir, id);
  if (!effect) throw new Error(`没有名为 ${id} 的效果（${path.join(dir, id)}）`);
  if (!effect.manifest) throw new Error(`${id}：${effect.error ?? 'effect.json 无法使用'}`);
  return {
    manifest: effect.manifest,
    values: effect.values ?? defaultEffectValues(effect.manifest),
  };
}

const writeValues = (dir: string, id: string, values: EffectValues): void =>
  writeFileAtomic(path.join(dir, id, EFFECT_VALUES_FILE), `${JSON.stringify(values, null, 2)}\n`);

export function writeEffectValues(dir: string, id: string, patch: unknown): EffectValues {
  const { manifest, values } = requireEffect(dir, id);
  const next = patchEffectValues(manifest, values, patch);
  writeValues(dir, id, next);
  return next;
}

export function resetEffectValues(dir: string, id: string): EffectValues {
  const { manifest } = requireEffect(dir, id);
  const values = defaultEffectValues(manifest);
  writeValues(dir, id, values);
  return values;
}

export function seedEffectValues(dir: string, id: string, raw: unknown): boolean {
  if (
    fs.existsSync(path.join(dir, id, EFFECT_VALUES_FILE)) ||
    !fs.existsSync(path.join(dir, id, EFFECT_MANIFEST_FILE))
  ) {
    return false;
  }
  const { manifest } = requireEffect(dir, id);
  writeValues(dir, id, normalizeEffectValues(manifest, raw));
  return true;
}

export function requestEffectsReload(dir: string): void {
  writeFileAtomic(path.join(dir, EFFECTS_RELOAD_FILE), `${new Date().toISOString()}\n`);
}

export function toScriptLiteral(value: unknown): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/</g, '\\u003c');
}

export type EffectValuesOverride = (effect: LoadedEffect & { manifest: EffectManifest }) => unknown;

export function buildEffectsList(
  effects: readonly LoadedEffect[],
  host: EffectHost,
  override?: EffectValuesOverride
): string {
  const entries = effects
    .filter((e) => !e.manifest || e.manifest.hosts.includes(host))
    .map((e) => {
      if (!e.manifest || e.error) {
        const m = e.manifest ?? normalizeEffectManifest({ name: e.id, hosts: [host] });
        return `{ id: ${toScriptLiteral(e.id)}, hash: ${toScriptLiteral(e.hash)}, manifest: ${toScriptLiteral(m)}, values: ${toScriptLiteral(e.values ?? defaultEffectValues(m))}, error: ${toScriptLiteral(e.error ?? 'effect.json 无法使用')} }`;
      }
      const values = override
        ? normalizeEffectValues(e.manifest, override({ ...e, manifest: e.manifest }))
        : (e.values ?? defaultEffectValues(e.manifest));
      const parts = [
        `id: ${toScriptLiteral(e.id)}`,
        `hash: ${toScriptLiteral(e.hash)}`,
        `manifest: ${toScriptLiteral(e.manifest)}`,
        `values: ${toScriptLiteral(values)}`,
      ];
      if (e.css !== null) parts.push(`css: ${toScriptLiteral(e.css)}`);
      if (e.script !== null) parts.push(`factory: ${wrapEffectScript(e.script)}`);
      return `{\n${parts.join(',\n')}\n}`;
    });
  return `[\n${entries.join(',\n')}\n]`;
}

export function buildEffectsScript(
  effects: readonly LoadedEffect[],
  host: EffectHost,
  globalKey: string,
  override?: EffectValuesOverride
): string {
  return `globalThis[${toScriptLiteral(globalKey)}] = ${buildEffectsList(effects, host, override)};`;
}

export function buildEffectsModule(
  effects: readonly LoadedEffect[],
  host: EffectHost,
  override?: EffectValuesOverride,
  userCss = ''
): string {
  return `export default ${buildEffectsList(effects, host, override)};\nexport const userCss = ${toScriptLiteral(userCss)};\n`;
}
