import { buildHostCornerCss, prepareCornerRadii } from '@woodfish/renderer-runtime';
import {
  CursorSettings,
  CursorThemeDefaultKey,
  DEFAULT_RUNTIME_SETTINGS,
  ThemeRuntimeSettings,
  normalizeRuntimeSettings,
} from '../../types/features';
import { buildBackgroundCss } from './background';
import { buildGlassCss, buildNativeWindowCss } from './glass';
import { buildUniversalOverlayCss, shouldInstallOverlayBootstrap } from './overlay';

export type RuntimeCssAssets = {
  themeVariables?: string;
  cursorDefaults?: CursorThemeDefaults;
  activityBar: string;
  tabBar: string;
  overlayBootstrap: string;
  nativeWindowHook: string;
  cursorCore: string;
  cursorGlow: string;
  backgroundImage?: string | null;
  effectsUrl?: string | null;
};

export type RuntimePayload = { css: string; bootstrap: string };
export type CursorThemeDefaults = Partial<
  Pick<
    CursorSettings,
    'animationDuration' | 'gradientStops' | 'borderRadius' | 'glowBlur' | 'glowOpacity'
  >
>;

export const DEFAULT_BEARDED_THEME_VARIABLES = `:root {
  --woodfish-activity-badge-gradient: linear-gradient(45deg, #eacd61, #ea618e);
  --woodfish-activity-badge-text-color: rgb(70 70 70);
  --woodfish-tab-border-gradient: linear-gradient(to right, #eacd61, #ea618e, #3cec85, #61afea);
}`;

const cursorGradient = (stops: string[]): string => `linear-gradient(180deg, ${stops.join(', ')})`;

function applyThemeCursorDefaults(
  cursor: CursorSettings,
  defaults: CursorThemeDefaults | undefined,
  explicit: Partial<Record<CursorThemeDefaultKey, boolean>> | undefined
): CursorSettings {
  if (!defaults) return cursor;
  const base = DEFAULT_RUNTIME_SETTINGS.cursor;
  const pick = <K extends 'animationDuration' | 'borderRadius' | 'glowBlur' | 'glowOpacity'>(
    k: K
  ): number => {
    const val = defaults[k];
    return val !== undefined && explicit?.[k] !== true && cursor[k] === base[k] ? val : cursor[k];
  };
  const sameStops =
    cursor.gradientStops.length === base.gradientStops.length &&
    cursor.gradientStops.every((v, i) => v === base.gradientStops[i]);
  return {
    ...cursor,
    animationDuration: pick('animationDuration'),
    gradientStops:
      defaults.gradientStops && explicit?.gradientStops !== true && sameStops
        ? [...defaults.gradientStops]
        : [...cursor.gradientStops],
    borderRadius: pick('borderRadius'),
    glowBlur: pick('glowBlur'),
    glowOpacity: pick('glowOpacity'),
  };
}

function applyCursorSettings(css: string, cursor: CursorSettings): string {
  const configured = css
    .replace(/(?:30|8)s/g, `${cursor.animationDuration}s`)
    .replace(/border-radius:\s*(?:90|2)px/gi, `border-radius: ${cursor.borderRadius}px`);
  return configured.includes('--woodfish-cursor-gradient')
    ? configured
    : configured.replace(
        /linear-gradient\([\s\S]*?\)\s*!important;/gi,
        `${cursorGradient(cursor.gradientStops)} !important;`
      );
}

function buildCursorCss(
  settings: CursorSettings,
  assets: RuntimeCssAssets,
  squircle: boolean
): string {
  const gradient = cursorGradient(settings.gradientStops);
  const vars = [
    ':root {',
    `  --woodfish-cursor-gradient: ${gradient};`,
    `  --woodfish-cursor-animation-duration: ${settings.animationDuration}s;`,
    `  --woodfish-cursor-border-radius: ${settings.borderRadius}px;`,
    `  --woodfish-cursor-glow-filter: ${settings.glowBlur > 0 ? `blur(${settings.glowBlur}px)` : 'none'};`,
    `  --woodfish-cursor-glow-opacity: ${settings.glowOpacity};`,
    '}',
  ].join('\n');
  const core = applyCursorSettings(assets.cursorCore, settings);
  const smooth = squircle && settings.borderRadius >= 5;
  const parts: string[] = [vars, smooth ? prepareCornerRadii(core) : core];
  if (!/linear-gradient\(/i.test(core)) {
    parts.push(`div.cursor {\n  background: ${gradient} !important;\n}`);
  }
  if (settings.glow) {
    const strength = Math.max(0, Math.min(1, settings.glowOpacity));
    const blur = Math.max(0, settings.glowBlur);
    const layer = applyCursorSettings(assets.cursorGlow, settings)
      .replace(
        /filter:\s*none\s*!important;/gi,
        `filter: ${blur > 0 ? `blur(${blur}px)` : 'none'} !important;`
      )
      .replace(
        /opacity:\s*(?:0(?:\.\d+)?|1(?:\.0+)?)\s*!important;/gi,
        `opacity: ${strength} !important;`
      )
      .replace(/rgba\(255,\s*255,\s*255,\s*0\.7\)/gi, `rgba(255, 255, 255, ${strength})`);
    parts.push(smooth ? prepareCornerRadii(layer) : layer);
    if (!/linear-gradient\(/i.test(layer)) {
      parts.push(
        `.monaco-editor .cursors-layer .cursor::before,\ndiv.cursor::after {\n  background: ${gradient} !important;\n}`
      );
    }
  }
  if (settings.customRules.length) parts.push(settings.customRules.join('\n'));
  return parts.join('\n\n');
}

const VSCODE_CORNER_CSS = buildHostCornerCss(
  '.monaco-workbench',
  ['--vscode-cornerRadius-medium', '--vscode-cornerRadius-large', '--vscode-cornerRadius-xLarge'],
  ':where(.monaco-switch, .monaco-switch-thumb, [role="switch"], [role="radio"], .monaco-count-badge, .badge-content, .avatar, .accounts-avatar, .extension-badge, .chat-submit-button, input[type="radio"])'
);

export function buildRuntimeCss(settings: ThemeRuntimeSettings, assets: RuntimeCssAssets): string {
  const safe = normalizeRuntimeSettings(settings);
  if (!safe.overlay.enabled) return '/* Woodfish runtime payload */\n';
  const parts: string[] = ['/* Woodfish runtime payload */'];
  for (const chunk of [
    assets.themeVariables?.trim(),
    assets.activityBar.trim(),
    assets.tabBar.trim(),
  ]) {
    if (chunk) parts.push(chunk);
  }
  const overlayCss = buildUniversalOverlayCss(safe);
  if (overlayCss) parts.push(overlayCss);
  if (safe.syntaxGradient.enabled && safe.syntaxGradient.customRules.length) {
    parts.push(safe.syntaxGradient.customRules.join('\n'));
  }
  if (safe.glow.enabled && safe.glow.customRules.length) {
    parts.push(safe.glow.customRules.join('\n'));
  }
  if (safe.cursor.enabled) {
    parts.push(
      buildCursorCss(
        applyThemeCursorDefaults(safe.cursor, assets.cursorDefaults, safe.explicitSettings?.cursor),
        assets,
        safe.squircleCorners.enabled
      )
    );
  }
  const glass = buildGlassCss(safe.glass);
  if (safe.squircleCorners.enabled) parts.push(VSCODE_CORNER_CSS, prepareCornerRadii(glass));
  else parts.push(glass);
  parts.push(
    buildNativeWindowCss(safe.glass),
    buildBackgroundCss(safe.background, assets.backgroundImage ?? null)
  );
  if (safe.effects.enabled && assets.effectsUrl) {
    parts.push(`:root {\n  --woodfish-effects-url: ${JSON.stringify(assets.effectsUrl)};\n}`);
  }
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

export const buildRuntimeBootstrap = (
  settings: ThemeRuntimeSettings,
  assets: RuntimeCssAssets
): string =>
  shouldInstallOverlayBootstrap(normalizeRuntimeSettings(settings))
    ? assets.overlayBootstrap.trim()
    : '';

export const buildRuntimePayload = (
  settings: ThemeRuntimeSettings,
  assets: RuntimeCssAssets
): RuntimePayload => ({
  css: buildRuntimeCss(settings, assets),
  bootstrap: buildRuntimeBootstrap(settings, assets),
});

export { DEFAULT_RUNTIME_SETTINGS, normalizeRuntimeSettings };
