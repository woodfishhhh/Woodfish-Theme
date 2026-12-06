#!/usr/bin/env node
/*
 * Ports the upstream VS Code themes Woodfish ships unmodified into Woodfish palettes.
 *
 *   node scripts/port-palettes.js          write packages/theme-core/src/palettes/ported.ts
 *   node scripts/port-palettes.js --check  fail if the generated file is stale
 */
const fs = require('fs');
const path = require('path');
const { parseJsonc } = require('./lib/jsonc');
const {
  PALETTE_TOKEN_KEYS,
  PALETTE_UI_KEYS,
  contrastRatio,
  parseCssColor,
  relativeLuminance,
} = require('@woodfish/theme-core');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.resolve(ROOT, '..', '..', 'packages', 'theme-core', 'src', 'palettes', 'ported.ts');

const SOURCES = [
  ['dark', 'bearded', 'Woodfish Dark.json', 'Bearded Theme Arc 10.1.0 (GPL-3.0-only)', 'dark', {}],
  [
    'dracula',
    'dracula',
    'Woodfish Dracula.json',
    'Dracula for Visual Studio Code 2.25.1 (MIT)',
    'dark',
    { warning: '#FFB86C' },
  ],
  ['onedark', 'onedark', 'Woodfish One Dark Pro.json', 'One Dark Pro 3.20.6 (MIT)', 'dark', {}],
  ['tokyonight', 'tokyonight', 'Woodfish Tokyo Night.json', 'Tokyo Night 1.1.2 (MIT)', 'dark', {}],
  [
    'catppuccin-mocha',
    'catppuccin-mocha',
    'Woodfish Catppuccin Mocha.json',
    'Catppuccin for VSCode 3.19.0 (MIT)',
    'dark',
    {},
  ],
  [
    'catppuccin-latte',
    'catppuccin-latte',
    'Woodfish Catppuccin Latte.json',
    'Catppuccin for VSCode 3.19.0 (MIT)',
    'light',
    {},
  ],
  ['nord', 'nord', 'Woodfish Nord.json', 'Nord Visual Studio Code 0.19.0 (MIT)', 'dark', {}],
  ['github-dark', 'github-dark', 'Woodfish GitHub Dark.json', 'GitHub Theme 6.3.5 (MIT)', 'dark', {}],
  [
    'github-light',
    'github-light',
    'Woodfish GitHub Light.json',
    'GitHub Theme 6.3.5 (MIT)',
    'light',
    {},
  ],
  ['nightowl', 'nightowl', 'Woodfish Night Owl.json', 'Night Owl 2.1.1 (MIT)', 'dark', {}],
  ['ayu-mirage', 'ayu-mirage', 'Woodfish Ayu Mirage.json', 'Ayu 1.6.0 (MIT)', 'dark', {}],
  [
    'gruvbox-dark',
    'gruvbox-dark',
    'Woodfish Gruvbox Dark.json',
    'Gruvbox Theme 1.29.2 (MIT)',
    'dark',
    {},
  ],
].map(([slug, folder, file, upstream, type, overrides]) => ({
  slug,
  folder,
  file,
  upstream,
  type,
  overrides,
}));

const parseColor = (v) => (typeof v === 'string' ? parseCssColor(v) : null);
const hex2 = (n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
const toHex = (c) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();

function over(color, base) {
  const top = parseColor(color);
  const bottom = parseColor(base);
  const a = top.alpha;
  return toHex({
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
  });
}

function mix(color, amount, base) {
  const top = parseColor(color);
  return over(toHex(top) + hex2(amount * 255), base);
}

const lum = (c) => relativeLuminance(parseColor(c));
const contrast = (a, b) => contrastRatio(parseColor(a), parseColor(b));

function mixWithMinContrast(fg, baseAmount, bg, surfaces, minRatio) {
  const initial = mix(fg, baseAmount, bg);
  if (surfaces.every((s) => contrast(initial, s) >= minRatio)) return initial;
  for (let pct = Math.ceil(baseAmount * 100); pct <= 100; pct += 1) {
    const candidate = mix(fg, pct / 100, bg);
    if (surfaces.every((s) => contrast(candidate, s) >= minRatio)) return candidate;
  }
  return fg;
}

function normalize(value) {
  const c = parseColor(value);
  return !c ? null : c.alpha < 1 ? toHex(c) + hex2(c.alpha * 255).toUpperCase() : toHex(c);
}

const ROLE_SCOPES = {
  keyword: ['keyword.control', 'keyword'],
  storage: ['storage.type', 'storage'],
  function: ['entity.name.function', 'support.function'],
  type: ['entity.name.type', 'entity.name.class', 'support.type', 'support.class'],
  string: ['string.quoted.double', 'string'],
  number: ['constant.numeric', 'constant'],
  parameter: ['variable.parameter'],
  variable: ['variable.other.readwrite', 'variable.other', 'variable'],
  property: ['variable.other.property', 'support.type.property-name', 'meta.object-literal.key'],
  decorator: ['entity.name.function.decorator', 'meta.decorator', 'punctuation.decorator'],
  operator: ['keyword.operator.assignment', 'keyword.operator'],
  punctuation: ['punctuation.separator', 'punctuation.terminator', 'punctuation'],
  comment: ['comment.line.double-slash', 'comment'],
  tag: ['entity.name.tag'],
  attribute: ['entity.other.attribute-name'],
  regexp: ['string.regexp'],
  escape: ['constant.character.escape'],
  namespace: ['entity.name.namespace', 'entity.name.type.namespace', 'entity.name.type.module'],
  macro: ['entity.name.function.preprocessor', 'meta.preprocessor', 'entity.name.function.macro'],
  self: ['variable.language.this', 'variable.language'],
  invalid: ['invalid.illegal', 'invalid'],
};

function resolveScope(rules, scope) {
  let best = null;
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index];
    const foreground = rule.settings && rule.settings.foreground;
    if (!foreground || rule.scope === undefined) continue;
    const raw = Array.isArray(rule.scope) ? rule.scope : String(rule.scope).split(',');
    for (const s of raw) {
      const sel = s.trim();
      if (!sel || /\s/.test(sel) || (scope !== sel && !scope.startsWith(`${sel}.`))) continue;
      const depth = sel.split('.').length;
      if (!best || depth > best.depth || (depth === best.depth && index >= best.index)) {
        best = { depth, index, foreground };
      }
    }
  }
  return best ? best.foreground : null;
}

function tokenRoles(theme, ui) {
  const rules = theme.tokenColors || [];
  const roles = {};
  for (const [role, scopes] of Object.entries(ROLE_SCOPES)) {
    let found = null;
    for (const scope of scopes) {
      found = resolveScope(rules, scope);
      if (found) break;
    }
    roles[role] = found ? over(found, ui.bg) : role === 'invalid' ? ui.error : ui.fg;
  }
  return roles;
}

const pick = (colors, keys) => keys.map((k) => colors[k]).find((v) => parseColor(v)) || null;
const ANSI_NAMES = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];

function uiRoles(theme, meta, source) {
  const c = theme.colors;
  const bg = toHex(parseColor(c['editor.background']));
  const fg = over(pick(c, ['editor.foreground', 'foreground']), bg);
  const ansi = [
    ...ANSI_NAMES.map((n) => over(c[`terminal.ansi${n}`], bg)),
    ...ANSI_NAMES.map((n) => over(c[`terminal.ansiBright${n}`], bg)),
  ];
  const [accent, accent2] = (String(meta.activityBadgeGradient).match(/#[0-9a-f]{3,8}\b/gi) || []).map((v) =>
    toHex(parseColor(v))
  );
  const chrome = [
    'titleBar.activeBackground',
    'activityBar.background',
    'sideBar.background',
    'editorGroupHeader.tabsBackground',
    'statusBar.background',
    'panel.background',
  ]
    .map((k) => c[k])
    .filter((v) => parseColor(v))
    .map((v) => over(v, bg));
  const bgDeep = [bg, ...chrome].sort((a, b) => lum(a) - lum(b))[0];
  const bgLum = lum(bg);
  const widget = ['editorWidget.background', 'dropdown.background', 'quickInput.background', 'input.background']
    .map((k) => c[k])
    .filter((v) => parseColor(v))
    .map((v) => over(v, bg))
    .find((v) => lum(v) > bgLum);
  const border = ['sideBar.border', 'panel.border', 'editorGroup.border', 'tab.border']
    .map((k) => c[k])
    .filter((v) => {
      const p = parseColor(v);
      return p && p.alpha > 0;
    })
    .map((v) => over(v, bg))
    .find((v) => contrast(v, bg) < 1.6);
  const bgAlt = over(pick(c, ['sideBar.background']) || bg, bg);
  const bgWidget = widget || (source.type === 'light' ? '#FFFFFF' : mix(fg, 0.08, bg));
  const surfaces = [bg, bgAlt, bgDeep, bgWidget];
  const ui = {
    bg,
    bgAlt,
    bgDeep,
    bgWidget,
    border: border || mix(fg, 0.12, bg),
    fg,
    fgMuted: mixWithMinContrast(fg, 0.7, bg, surfaces, 4.5),
    fgSubtle: mixWithMinContrast(fg, 0.48, bg, surfaces, 3.0),
    lineHighlight: normalize(pick(c, ['editor.lineHighlightBackground'])) || mix(fg, 0.05, bg),
    selection: normalize(pick(c, ['editor.selectionBackground'])) || mix(accent, 0.3, bg),
    selectionInactive:
      normalize(pick(c, ['editor.inactiveSelectionBackground', 'editor.selectionBackground'])) ||
      mix(accent, 0.2, bg),
    findMatch: normalize(pick(c, ['editor.findMatchBackground'])) || mix(ansi[3], 0.35, bg),
    accent,
    accentFg: toHex(parseColor(meta.activityBadgeTextColor || fg)),
    accent2,
    error: over(pick(c, ['editorError.foreground']) || ansi[1], bg),
    warning: over(pick(c, ['editorWarning.foreground']) || ansi[3], bg),
    info: over(pick(c, ['editorInfo.foreground', 'textLink.foreground']) || ansi[4], bg),
    success: over(pick(c, ['gitDecoration.untrackedResourceForeground']) || ansi[2], bg),
    ...source.overrides,
  };
  return { ui, ansi };
}

function portPalette(source) {
  const folder = path.join(ROOT, 'themes', source.folder);
  const theme = parseJsonc(fs.readFileSync(path.join(folder, source.file), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(folder, 'theme.meta.json'), 'utf8'));
  const { ui, ansi } = uiRoles(theme, meta, source);
  const metaOut = {
    activityBadgeGradient: meta.activityBadgeGradient,
    ...(meta.activityBadgeTextColor ? { activityBadgeTextColor: meta.activityBadgeTextColor } : {}),
    tabBorderGradient: meta.tabBorderGradient,
    ...(meta.runtime ? { runtime: meta.runtime } : {}),
  };
  return {
    slug: source.slug,
    label: meta.label,
    type: source.type,
    ui,
    tokens: tokenRoles(theme, ui),
    ansi,
    meta: metaOut,
  };
}

const sq = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function formatMeta(meta) {
  const lines = ['    {'];
  lines.push(`      activityBadgeGradient: ${sq(meta.activityBadgeGradient)},`);
  if (meta.activityBadgeTextColor) {
    lines.push(`      activityBadgeTextColor: ${sq(meta.activityBadgeTextColor)},`);
  }
  lines.push(`      tabBorderGradient: ${sq(meta.tabBorderGradient)},`);
  const rtEntries = meta.runtime
    ? Object.entries(meta.runtime).filter(([k]) => k !== 'cursorDefaults')
    : [];
  if (rtEntries.length) {
    lines.push('      runtime: {');
    for (const [k, v] of rtEntries) lines.push(`        ${k}: ${sq(String(v))},`);
    lines.push('      },');
  }
  lines.push('    }');
  return lines.join('\n');
}

function formatCursor(cd) {
  if (!cd) return null;
  const stops = Array.isArray(cd.gradientStops) ? cd.gradientStops.join(' ') : '';
  return `    [${cd.animationDuration}, ${sq(stops)}, ${cd.borderRadius}, ${cd.glowBlur}, ${cd.glowOpacity}]`;
}

function render(palettes) {
  const sources = SOURCES.map(
    (s) => ` * - ${s.slug}: themes/${s.folder}/${s.file}, ${s.upstream}`
  ).join('\n');
  const entries = palettes
    .map((p) => {
      const uiStr = PALETTE_UI_KEYS.map((k) => p.ui[k]).join(' ');
      const tokStr = PALETTE_TOKEN_KEYS.map((k) => p.tokens[k]).join(' ');
      const ansiStr = p.ansi.join(' ');
      const cursor = formatCursor(p.meta.runtime && p.meta.runtime.cursorDefaults);
      return [
        '  definePalette(',
        `    ${sq(p.slug)},`,
        `    ${sq(p.label)},`,
        `    ${sq(p.type)},`,
        `    ${sq(uiStr)},`,
        `    ${sq(tokStr)},`,
        `    ${sq(ansiStr)},`,
        formatMeta(p.meta) + (cursor ? ',' : ''),
        ...(cursor ? [cursor] : []),
        '  ),',
      ].join('\n');
    })
    .join('\n');
  return `/*
 * Generated by apps/vscode-extension/scripts/port-palettes.js; do not edit by hand.
 *
 * Woodfish palettes ported from the upstream VS Code themes the extension ships
 * unmodified (paths relative to apps/vscode-extension):
${sources}
 *
 * The colors are those themes' own; see THIRD_PARTY_NOTICES.md for their licenses.
 */
import { WoodfishPalette, definePalette } from './types';

export const PORTED_PALETTES: readonly WoodfishPalette[] = [
${entries}
];
`;
}

function main() {
  const output = render(SOURCES.map(portPalette));
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== output) {
      console.error(`${path.relative(process.cwd(), OUTPUT)} is stale; run pnpm themes:generate`);
      process.exit(1);
    }
    console.log('✓ ported palettes are up to date');
    return;
  }
  fs.writeFileSync(OUTPUT, output);
  console.log(`✓ ${path.relative(process.cwd(), OUTPUT)}`);
}

main();
