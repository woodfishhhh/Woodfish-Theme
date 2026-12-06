import * as fs from 'fs';
import * as path from 'path';
import {
  CODEX_ADAPTER_VERSION,
  CODEX_CONFIG_KEY,
  CODEX_CONTROLLER_KEY,
  CODEX_EFFECTS_KEY,
  CODEX_EFFECTS_RELOAD_KEY,
  CODEX_USER_CSS_KEY,
  CodexSettings,
  normalizeCodexSettings,
} from '@woodfish/chatgpt-app';
import { loadDefaultBackground } from '../codex/backgrounds';

declare const __WOODFISH_CODEX_OVERLAY__: string | undefined;
declare const __WOODFISH_CODEX_USERSCRIPT__: string | undefined;
declare const __WOODFISH_BACKGROUND_TOKEN__: string | undefined;

export const USERSCRIPT_CONFIG_KEY = '__woodfishCodexUserScriptConfig';
export const USERSCRIPT_EFFECTS_KEY = '__woodfishCodexUserScriptEffects';
export const USERSCRIPT_USER_CSS_KEY = '__woodfishCodexUserScriptUserCss';

export function readAsset(name: string): string {
  for (const rel of ['..', '../..', '../../..']) {
    const candidate = path.resolve(__dirname, rel, 'assets', name);
    if (fs.existsSync(candidate)) return fs.readFileSync(candidate, 'utf8');
  }
  throw new Error(`找不到渲染端脚本 ${name}，请先运行 pnpm codex:build`);
}

export const loadOverlayBundle = (): string =>
  typeof __WOODFISH_CODEX_OVERLAY__ === 'string'
    ? __WOODFISH_CODEX_OVERLAY__
    : readAsset('codex-overlay.js');

export function loadUserScriptBundle(): string {
  if (
    typeof __WOODFISH_CODEX_USERSCRIPT__ === 'string' &&
    typeof __WOODFISH_BACKGROUND_TOKEN__ === 'string'
  ) {
    const picture = loadDefaultBackground().toString('base64');
    return __WOODFISH_CODEX_USERSCRIPT__.replace(__WOODFISH_BACKGROUND_TOKEN__, () => picture);
  }
  return readAsset('codex-userscript.js');
}

export const toScriptLiteral = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/</g, '\\u003c');

const BUNDLE_BUILD_RE = /\(build ([0-9a-f]+)\)/;
export const extractBundleBuildId = (bundle: string): string | null =>
  BUNDLE_BUILD_RE.exec(bundle.split('\n', 1)[0] ?? '')?.[1] ?? null;

export function buildInjectionScript(
  settings: CodexSettings,
  bundle: string,
  effects = ''
): string {
  return [
    `globalThis[${toScriptLiteral(CODEX_CONFIG_KEY)}] = ${toScriptLiteral(normalizeCodexSettings(settings))};`,
    effects,
    bundle,
    '//# sourceURL=woodfish-codex-overlay.js',
  ].join('\n');
}

export interface IncrementalUpdateOptions {
  settings: CodexSettings;
  effectsScript?: string;
  userCss?: string;
  reloads?: number;
  expectedVersion?: string;
  expectedBuild?: string | null;
}

export type IncrementalUpdateResult = 'updated' | 'missing' | 'mismatch' | 'userscript';

export function buildIncrementalUpdateScript(options: IncrementalUpdateOptions): string {
  const safe = normalizeCodexSettings(options.settings);
  const expectedVersion = options.expectedVersion ?? CODEX_ADAPTER_VERSION;
  const expectedBuild = options.expectedBuild ?? null;
  const includeEffects = options.effectsScript !== undefined;
  const includeUserCss = options.userCss !== undefined;
  const buildCheck =
    expectedBuild !== null ? ` || controller.build !== ${toScriptLiteral(expectedBuild)}` : '';
  const lines = [
    '(() => {',
    `  const controller = globalThis[${toScriptLiteral(CODEX_CONTROLLER_KEY)}];`,
    '  if (!controller) return "missing";',
    '  if (controller.source === "userscript") return "userscript";',
    `  if (controller.source !== "cdp" || typeof controller.update !== "function" || controller.version !== ${toScriptLiteral(expectedVersion)}${buildCheck}) return "mismatch";`,
    `  const settings = ${toScriptLiteral(safe)};`,
    `  globalThis[${toScriptLiteral(CODEX_CONFIG_KEY)}] = settings;`,
  ];
  if (includeEffects) {
    if (options.effectsScript) lines.push(options.effectsScript);
    if (includeUserCss) {
      lines.push(
        `  globalThis[${toScriptLiteral(CODEX_USER_CSS_KEY)}] = ${toScriptLiteral(options.userCss)};`
      );
    }
    const reloads = options.reloads ?? 0;
    lines.push(
      `  globalThis[${toScriptLiteral(CODEX_EFFECTS_RELOAD_KEY)}] = ${reloads};`,
      `  controller.update(settings, globalThis[${toScriptLiteral(CODEX_EFFECTS_KEY)}], ${reloads}, globalThis[${toScriptLiteral(CODEX_USER_CSS_KEY)}]);`
    );
  } else if (includeUserCss) {
    lines.push(
      `  globalThis[${toScriptLiteral(CODEX_USER_CSS_KEY)}] = ${toScriptLiteral(options.userCss)};`,
      `  controller.update(settings, undefined, undefined, globalThis[${toScriptLiteral(CODEX_USER_CSS_KEY)}]);`
    );
  } else {
    lines.push('  controller.update(settings);');
  }
  lines.push('  return "updated";', '})()');
  return lines.join('\n');
}

export const OVERLAY_STATE_EXPRESSION = `(() => {
  const c = globalThis.__woodfishCodexController, root = document.documentElement, s = getComputedStyle(root);
  return {
    url: location.href,
    controller: c ? { version: c.version, build: c.build, source: c.source } : null,
    active: root.dataset.woodfishCodex || null,
    degraded: c && typeof c.degraded === 'function' ? c.degraded() : [],
    probe: c && typeof c.probe === 'function' ? c.probe() : null,
    theme: root.getAttribute('data-theme'),
    accent: s.getPropertyValue('--app-color-text-accent').trim(),
    surface: s.getPropertyValue('--app-color-background-surface').trim(),
    styles: document.querySelectorAll('style[id^="woodfish-codex-"], style[id^="codex-plus-ext-woodfish-"]').length,
    painted: document.querySelectorAll('[data-woodfish-overlay-token]').length,
    effects: c && typeof c.effects === 'function' ? c.effects().map((e) => ({ id: e.id, name: e.manifest.name, enabled: e.values.enabled, state: e.state, error: e.error || null })) : [],
  };
})()`;

export const DISPOSE_EXPRESSION = `(() => {
  const c = globalThis.__woodfishCodexController;
  if (c && c.source === 'cdp' && typeof c.dispose === 'function') { c.dispose(); return true; }
  return false;
})()`;
