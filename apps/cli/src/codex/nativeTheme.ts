import * as fs from 'fs';
import * as path from 'path';
import {
  CHROME_THEME_TABLES,
  ChromeThemeMode,
  CodexPaletteSlug,
  findCodexPalette,
  paletteMode,
  paletteToChromeTheme,
} from '@woodfish/chatgpt-app';
import { WoodfishPaths } from '../paths';
import { readJson, sha256, writeFileAtomic, writeFileInPlace, writeJson } from '../store';
import { TomlEditError, TomlScalar, TomlSet, editToml, parseToml, readTomlValue } from './tomlEdit';

export type ManagedChangeId = ChromeThemeMode | 'appearance';
export const MANAGED_CHANGE_IDS: readonly ManagedChangeId[] = ['dark', 'light', 'appearance'];
export type CodexAppearance = 'system' | 'light' | 'dark';
export const CODEX_APPEARANCES: readonly CodexAppearance[] = ['system', 'light', 'dark'];

interface PreviousValue {
  table: string[];
  key: string;
  value: TomlScalar | null;
}

export interface NativeThemeManifest {
  version: 2;
  id: ManagedChangeId;
  configPath: string;
  value: string;
  appliedAt: string;
  sequence: number;
  sha256Before: string;
  sha256After: string;
  backupFile: string;
  previous: PreviousValue[];
  createdTables: string[][];
  createdFile: boolean;
}

const manifestPath = (paths: WoodfishPaths, id: ManagedChangeId): string =>
  path.join(paths.backupsDir, `native-${id}.json`);

export const readNativeThemeManifest = (
  paths: WoodfishPaths,
  id: ManagedChangeId
): NativeThemeManifest | undefined => readJson<NativeThemeManifest>(manifestPath(paths, id));

export const listNativeThemeManifests = (paths: WoodfishPaths): NativeThemeManifest[] =>
  MANAGED_CHANGE_IDS.map((id) => readNativeThemeManifest(paths, id))
    .filter((m): m is NativeThemeManifest => m !== undefined)
    .sort((a, b) => b.sequence - a.sequence);

const scalarOrNull = (v: unknown): TomlScalar | null =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : null;

interface ManagedChange {
  id: ManagedChangeId;
  value: string;
  sets: TomlSet[];
  ensureTables: string[][];
}

export interface ApplyResult {
  id: ManagedChangeId;
  changed: boolean;
  manifest: NativeThemeManifest;
}

export type RestoreOutcome = 'nothing-to-restore' | 'restored-exact' | 'restored-keys';

function restoreManagedChange(paths: WoodfishPaths, id: ManagedChangeId): RestoreOutcome {
  const manifest = readNativeThemeManifest(paths, id);
  if (!manifest) return 'nothing-to-restore';
  const current = fs.existsSync(manifest.configPath) ? fs.readFileSync(manifest.configPath) : null;
  let outcome: RestoreOutcome = 'restored-keys';
  if (current && sha256(current) === manifest.sha256After) {
    if (manifest.createdFile) fs.rmSync(manifest.configPath, { force: true });
    else writeFileInPlace(manifest.configPath, fs.readFileSync(manifest.backupFile));
    outcome = 'restored-exact';
  } else if (current) {
    const { text } = editToml(current.toString('utf8'), {
      sets: manifest.previous
        .filter((e) => e.value !== null)
        .map((e) => ({ table: e.table, key: e.key, value: e.value as TomlScalar })),
      removes: manifest.previous
        .filter((e) => e.value === null)
        .map((e) => ({ table: e.table, key: e.key })),
      removeTablesIfEmpty: [...manifest.createdTables].reverse(),
    });
    writeFileInPlace(manifest.configPath, text);
  }
  fs.rmSync(manifestPath(paths, id), { force: true });
  return outcome;
}

function applyManagedChange(
  paths: WoodfishPaths,
  change: ManagedChange,
  now: () => Date
): ApplyResult {
  if (readNativeThemeManifest(paths, change.id)) restoreManagedChange(paths, change.id);
  const configPath = paths.codexConfig;
  const createdFile = !fs.existsSync(configPath);
  const originalBytes = createdFile ? Buffer.alloc(0) : fs.readFileSync(configPath);
  const originalText = originalBytes.toString('utf8');
  if (Buffer.from(originalText, 'utf8').compare(originalBytes) !== 0) {
    throw new TomlEditError('config.toml 不是有效的 UTF-8，未做修改');
  }
  const parsed = parseToml(originalText);
  const previous = change.sets.map((s) => ({
    table: [...s.table],
    key: s.key,
    value: scalarOrNull(readTomlValue(parsed, s.table, s.key)),
  }));
  const { text, createdTables } = editToml(originalText, {
    ensureTables: change.ensureTables,
    sets: change.sets,
  });
  const sequence = listNativeThemeManifests(paths).reduce((m, e) => Math.max(m, e.sequence), 0) + 1;
  const stamp = now().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(paths.backupsDir, `config.toml.${change.id}.${stamp}.bak`);
  writeFileAtomic(backupFile, originalBytes);
  const manifest: NativeThemeManifest = {
    version: 2,
    id: change.id,
    configPath,
    value: change.value,
    appliedAt: now().toISOString(),
    sequence,
    sha256Before: sha256(originalBytes),
    sha256After: sha256(text),
    backupFile,
    previous,
    createdTables,
    createdFile,
  };
  writeJson(manifestPath(paths, change.id), manifest);
  const current = fs.existsSync(configPath) ? fs.readFileSync(configPath) : Buffer.alloc(0);
  if (sha256(current) !== manifest.sha256Before) {
    fs.rmSync(manifestPath(paths, change.id), { force: true });
    throw new TomlEditError('config.toml 在修改过程中被其他程序改动，已放弃写入，请重试');
  }
  writeFileInPlace(configPath, text);
  return { id: change.id, changed: text !== originalText, manifest };
}

export function applyNativeTheme(
  paths: WoodfishPaths,
  slug: CodexPaletteSlug,
  now: () => Date = () => new Date()
): ApplyResult {
  const palette = findCodexPalette(slug);
  const mode = paletteMode(palette);
  const theme = paletteToChromeTheme(palette);
  const table = CHROME_THEME_TABLES[mode].split('.');
  const semantic = [...table, 'semanticColors'];
  return applyManagedChange(
    paths,
    {
      id: mode,
      value: slug,
      ensureTables: [table, [...table, 'fonts'], semantic],
      sets: [
        { table, key: 'accent', value: theme.accent },
        { table, key: 'accentSource', value: theme.accentSource },
        { table, key: 'contrast', value: theme.contrast },
        { table, key: 'ink', value: theme.ink },
        { table, key: 'opaqueWindows', value: theme.opaqueWindows },
        { table, key: 'surface', value: theme.surface },
        { table: semantic, key: 'diffAdded', value: theme.semanticColors.diffAdded },
        { table: semantic, key: 'diffRemoved', value: theme.semanticColors.diffRemoved },
        { table: semantic, key: 'skill', value: theme.semanticColors.skill },
      ],
    },
    now
  );
}

export function applyAppearance(
  paths: WoodfishPaths,
  appearance: CodexAppearance,
  now: () => Date = () => new Date()
): ApplyResult {
  return applyManagedChange(
    paths,
    {
      id: 'appearance',
      value: appearance,
      ensureTables: [['desktop']],
      sets: [{ table: ['desktop'], key: 'appearanceTheme', value: appearance }],
    },
    now
  );
}

export interface RestoreSummary {
  restored: Array<{ id: ManagedChangeId; outcome: Exclude<RestoreOutcome, 'nothing-to-restore'> }>;
}

export function restoreNativeTheme(
  paths: WoodfishPaths,
  ids: readonly ManagedChangeId[] = MANAGED_CHANGE_IDS
): RestoreSummary {
  const restored: RestoreSummary['restored'] = [];
  for (const m of listNativeThemeManifests(paths)) {
    if (!ids.includes(m.id)) continue;
    const outcome = restoreManagedChange(paths, m.id);
    if (outcome !== 'nothing-to-restore') restored.push({ id: m.id, outcome });
  }
  return { restored };
}
