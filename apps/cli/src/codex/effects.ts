import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { CODEX_EFFECTS_KEY, CODEX_USER_CSS_KEY, legacyEffectValues } from '@woodfish/chatgpt-app';
import {
  EFFECTS_LEDGER_FILE,
  EFFECTS_RELOAD_FILE,
  LoadedEffect,
  SyncResult,
  USER_CSS_FILE,
  buildEffectsScript,
  readUserCss,
  readUserEffects,
  resetEffectValues,
  restoreBuiltinEffect,
  seedEffectValues,
  syncUserEffects,
  toScriptLiteral,
  writeEffectValues,
} from '@woodfish/effects';
import { isEffectId } from '@woodfish/theme-core';
import { WoodfishPaths } from '../paths';

const LEGACY_KEYS = ['codeGradient', 'codeGlow', 'glass', 'accent', 'caret', 'bodyText'];
const SETTING_ALIASES: Readonly<Record<string, { id: string; rename?: Record<string, string> }>> = {
  bodyText: { id: 'rainbow-text' },
  codeGradient: { id: 'code-gradient' },
  codeGlow: { id: 'code-gradient', rename: { enabled: 'glow', intensity: 'glowIntensity' } },
};

export function hasLegacyEffectSettings(codex: unknown): boolean {
  if (!codex || typeof codex !== 'object') return false;
  const raw = codex as Record<string, unknown>;
  const bg = raw.background;
  return (
    LEGACY_KEYS.some((k) => k in raw) ||
    (Boolean(bg) && typeof bg === 'object' && 'enabled' in (bg as object))
  );
}

export function ensureEffects(paths: WoodfishPaths, legacyCodex?: unknown): SyncResult {
  const result = syncUserEffects(paths.effectsDir);
  if (legacyCodex !== undefined) {
    for (const [id, values] of Object.entries(legacyEffectValues(legacyCodex))) {
      try {
        seedEffectValues(paths.effectsDir, id, values);
      } catch {
        // Broken effect folder keeps its defaults.
      }
    }
  }
  return result;
}

export const loadCodexEffects = (paths: WoodfishPaths): LoadedEffect[] =>
  readUserEffects(paths.effectsDir);

export const codexEffectsListScript = (
  paths: WoodfishPaths,
  globalKey = CODEX_EFFECTS_KEY
): string => buildEffectsScript(loadCodexEffects(paths), 'codex', globalKey);

export const readCodexUserCss = (paths: WoodfishPaths): string => readUserCss(paths.effectsDir);

export const codexEffectsScript = (
  paths: WoodfishPaths,
  globalKey = CODEX_EFFECTS_KEY,
  userCssKey = CODEX_USER_CSS_KEY
): string =>
  `${codexEffectsListScript(paths, globalKey)}\nglobalThis[${toScriptLiteral(userCssKey)}] = ${toScriptLiteral(readCodexUserCss(paths))};`;

export const userCssPath = (paths: WoodfishPaths): string =>
  path.join(paths.effectsDir, USER_CSS_FILE);
export const resetUserCss = (paths: WoodfishPaths): void => {
  restoreBuiltinEffect(paths.effectsDir, USER_CSS_FILE);
};

export function openUserCss(paths: WoodfishPaths): void {
  const file = userCssPath(paths);
  if (!fs.existsSync(file)) resetUserCss(paths);
  const cmd =
    process.platform === 'win32'
      ? 'explorer.exe'
      : process.platform === 'darwin'
        ? 'open'
        : 'xdg-open';
  spawn(cmd, [file], { detached: true, stdio: 'ignore' })
    .on('error', () => undefined)
    .unref();
}

export function applyEffectsPatch(paths: WoodfishPaths, patch: unknown): string[] {
  const changed: string[] = [];
  if (!patch || typeof patch !== 'object') return changed;
  const { effects, reset } = patch as { effects?: unknown; reset?: unknown };
  if (Array.isArray(reset)) {
    for (const id of reset) {
      if (isEffectId(id)) {
        resetEffectValues(paths.effectsDir, id);
        changed.push(id);
      }
    }
  }
  if (effects && typeof effects === 'object') {
    for (const [id, values] of Object.entries(effects as Record<string, unknown>)) {
      if (isEffectId(id)) {
        writeEffectValues(paths.effectsDir, id, values);
        changed.push(id);
      }
    }
  }
  return changed;
}

export function watchEffectsDir(dir: string): (onChange: (reload: boolean) => void) => () => void {
  return (onChange) => {
    fs.mkdirSync(dir, { recursive: true });
    let timer: ReturnType<typeof setTimeout> | null = null;
    let reload = false;
    const watcher = fs.watch(dir, { recursive: true }, (_event, file) => {
      const name = file ? path.basename(String(file)) : '';
      if (name === EFFECTS_LEDGER_FILE || name.endsWith('.tmp')) return;
      reload ||= name === EFFECTS_RELOAD_FILE;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const asked = reload;
        reload = false;
        onChange(asked);
      }, 250);
    });
    watcher.on('error', () => undefined);
    return () => {
      if (timer) clearTimeout(timer);
      watcher.close();
    };
  };
}

export const kebabCase = (key: string): string =>
  key.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`);

export function splitSettingsPatch(
  patch: Record<string, unknown>,
  knownEffects: readonly string[]
): { file: Record<string, unknown>; effects: Record<string, Record<string, unknown>> } {
  const file: Record<string, unknown> = {};
  const effects: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (
      key === 'palette' ||
      key === 'customCss' ||
      key === 'backgroundImage' ||
      key === 'fontPreset' ||
      key === 'performanceMode'
    ) {
      file[key] = value;
      continue;
    }
    const alias = SETTING_ALIASES[key];
    const id = alias?.id ?? (knownEffects.includes(key) ? key : kebabCase(key));
    if (!knownEffects.includes(id) || !value || typeof value !== 'object') {
      throw new Error(`没有名为 ${key} 的设置或效果（效果见 woodfish codex effects）`);
    }
    const values: Record<string, unknown> = {};
    for (const [param, raw] of Object.entries(value as Record<string, unknown>)) {
      if (id === 'background' && param === 'image') file.backgroundImage = raw;
      else values[alias?.rename?.[param] ?? param] = raw;
    }
    if (Object.keys(values).length) effects[id] = { ...effects[id], ...values };
  }
  return { file, effects };
}
