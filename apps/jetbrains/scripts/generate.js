const fs = require('node:fs');
const path = require('node:path');
const { WOODFISH_PALETTES, requireCssColor } = require('@woodfish/theme-core');
const { parseJsonc } = require('../../vscode-extension/scripts/lib/jsonc');
const { contributes } = require('../../vscode-extension/package.json');
const { createResolver, STYLE_BITS } = require('./themeMatch');
const scopeMap = require('./scopeMap');
const { VSCODE_DEFAULTS, EDITOR_COLORS, EDITOR_ATTRIBUTES, extraSettings } = require('./editorMap');
const { keyTable } = require('./keyTable');
const { runtimeAssets } = require('./runtimeAssets');

const vscode = path.resolve(__dirname, '../../vscode-extension');
const resources = path.resolve(__dirname, '../src/main/resources');
const KEY_DOC = path.resolve(__dirname, '../../../docs/hosts/jetbrains-keys.md');
const THEME_ID_PREFIX = 'io.github.woodfishhhh.woodfishtheme';
const SCHEME_VERSION = '142';
const ENTRY_BY_LABEL = new Map(contributes.themes.map((e) => [e.label, e]));

const hex2 = (v) => Math.round(v).toString(16).padStart(2, '0');
function opaque(color, background, factor = 1) {
  const ink = requireCssColor(color);
  const paper = requireCssColor(background);
  const a = ink.alpha * factor;
  const inv = 1 - a;
  return (
    hex2(ink.r * a + paper.r * inv) +
    hex2(ink.g * a + paper.g * inv) +
    hex2(ink.b * a + paper.b * inv)
  ).toUpperCase();
}

const xmlEscape = (v) =>
  v
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const option = (name, value) => `<option name="${xmlEscape(name)}" value="${xmlEscape(value)}"/>`;
const fontType = (s) => (s & STYLE_BITS.bold ? 1 : 0) + (s & STYLE_BITS.italic ? 2 : 0);
const sourceTheme = (palette) =>
  parseJsonc(fs.readFileSync(path.join(vscode, ENTRY_BY_LABEL.get(palette.label).path), 'utf8'));

function editorChrome(theme, palette, resolve) {
  const lookup = (name) => theme.colors[name] ?? VSCODE_DEFAULTS[palette.type][name];
  const background = theme.colors['editor.background'] ?? palette.ui.bg;
  const foreground = theme.colors['editor.foreground'] ?? palette.ui.fg;
  const flat = (name, fallback) => opaque(lookup(name) ?? palette.ui[fallback], background);
  const codeFg = resolve('source').foreground ?? foreground;
  const bgHex = opaque(background, background);
  const colors = {};
  for (const [name, key, fallback] of EDITOR_COLORS) colors[key] = flat(name, fallback);
  const attributes = {
    TEXT: { FOREGROUND: opaque(codeFg, background), BACKGROUND: bgHex },
    INJECTED_LANGUAGE_FRAGMENT: { BACKGROUND: bgHex },
  };
  for (const [name, key, channel, fallback, extra] of EDITOR_ATTRIBUTES) {
    attributes[key] = { [channel]: flat(name, fallback), ...extra };
  }
  const more = extraSettings({
    lookup,
    paint: opaque,
    alpha: (c) => requireCssColor(c).alpha,
    palette,
    background,
    gutterBackground: theme.colors['editorGutter.background'] ?? background,
  });
  Object.assign(colors, more.colors);
  Object.assign(attributes, more.attributes);
  return { colors, attributes, background, foreground };
}

function buildScheme(palette, theme) {
  const resolve = createResolver(theme.tokenColors);
  const chrome = editorChrome(theme, palette, resolve);
  const attributes = { ...chrome.attributes };
  for (const { key, scopes } of scopeMap) {
    const style = resolve(scopes);
    attributes[key] = {
      FOREGROUND: opaque(style.foreground ?? chrome.foreground, chrome.background),
      FONT_TYPE: String(fontType(style.fontStyle)),
    };
  }
  const colorLines = Object.entries(chrome.colors).map(([k, v]) => `    ${option(k, v)}`);
  const attrLines = Object.entries(attributes).map(
    ([k, vals]) =>
      `    <option name="${xmlEscape(k)}"><value>${Object.entries(vals)
        .map(([n, v]) => option(n, v))
        .join('')}</value></option>`
  );
  const parent = palette.type === 'dark' ? 'Darcula' : 'Default';
  return {
    xml: [
      `<scheme name="${xmlEscape(palette.label)}" version="${SCHEME_VERSION}" parent_scheme="${parent}">`,
      '  <colors>',
      colorLines.join('\n'),
      '  </colors>',
      '  <attributes>',
      attrLines.join('\n'),
      '  </attributes>',
      '</scheme>',
      '',
    ].join('\n'),
    chrome,
  };
}

const schemeXml = (palette, theme) => buildScheme(palette, theme).xml;

function uiThemeJson(palette, file) {
  const { ui } = palette;
  const flat = (c, bg) => '#' + opaque(c, bg);
  const selection = flat(ui.selection, ui.bgAlt);
  return (
    JSON.stringify(
      {
        name: palette.label,
        dark: palette.type === 'dark',
        editorScheme: `/themes/${file}.xml`,
        ui: {
          '*': {
            background: ui.bgAlt,
            foreground: ui.fg,
            borderColor: ui.border,
            separatorColor: ui.border,
            disabledForeground: ui.fgSubtle,
            infoForeground: ui.fgMuted,
            selectionBackground: selection,
            selectionForeground: ui.fg,
            selectionInactiveBackground: selection,
            hoverBackground: flat(ui.lineHighlight, ui.bgAlt),
            focusColor: ui.accent,
            underlineColor: ui.accent,
          },
          Panel: { background: ui.bgAlt },
          Tree: { background: ui.bgAlt },
          EditorTabs: { underlinedTabBackground: ui.bg, underlineColor: ui.accent },
          ToolWindow: { Header: { background: ui.bgDeep } },
          StatusBar: { background: ui.bgDeep },
          PopupMenu: { background: ui.bgWidget },
        },
      },
      null,
      2
    ) + '\n'
  );
}

let rootLicenseText = null;
function licenseText(palette) {
  const own = path.join(
    vscode,
    path.dirname(ENTRY_BY_LABEL.get(palette.label).path),
    'LICENSE.txt'
  );
  if (fs.existsSync(own)) return fs.readFileSync(own, 'utf8').replace(/\r\n/g, '\n');
  return (rootLicenseText ??= fs
    .readFileSync(path.join(vscode, '../../LICENSE'), 'utf8')
    .replace(/\r\n/g, '\n'));
}

function render(palette, theme = sourceTheme(palette)) {
  const file = `woodfish-${palette.slug}`;
  return {
    [`themes/${file}.xml`]: schemeXml(palette, theme),
    [`themes/${file}.theme.json`]: uiThemeJson(palette, file),
    [`licenses/${palette.slug}.txt`]: licenseText(palette),
  };
}

function outputs() {
  const files = runtimeAssets();
  for (const palette of WOODFISH_PALETTES) {
    const theme = sourceTheme(palette);
    const file = `woodfish-${palette.slug}`;
    const { xml, chrome } = buildScheme(palette, theme);
    files[`themes/${file}.xml`] = xml;
    files[`themes/${file}.theme.json`] = uiThemeJson(palette, file);
    files[`licenses/${palette.slug}.txt`] = licenseText(palette);
    const text = chrome.attributes.TEXT;
    const editorFg = opaque(chrome.foreground, chrome.background);
    if (text.FOREGROUND !== editorFg) {
      files['woodfish/defaults.properties'] +=
        `foreground.${text.BACKGROUND}.${text.FOREGROUND}=#${editorFg}\n`;
    }
  }
  return files;
}

const themeIds = () =>
  WOODFISH_PALETTES.map((p) => ({
    id: `${THEME_ID_PREFIX}.${p.slug}`,
    path: `/themes/woodfish-${p.slug}.theme.json`,
  }));

function missingRegistrations(root = resources) {
  const xml = fs.readFileSync(path.join(root, 'META-INF/plugin.xml'), 'utf8');
  return themeIds()
    .filter(({ id, path: p }) => !xml.includes(`<themeProvider id="${id}" path="${p}"/>`))
    .map(({ id }) => `META-INF/plugin.xml: themeProvider ${id}`);
}

function main(check, root = resources) {
  const files = outputs();
  const stale = [];
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(root, name);
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== body) {
        stale.push(name);
      }
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
    }
  }
  const doc = keyTable() + '\n';
  if (check) {
    if (
      !fs.existsSync(KEY_DOC) ||
      fs.readFileSync(KEY_DOC, 'utf8').replace(/\r\n/g, '\n') !== doc
    ) {
      stale.push('docs/hosts/jetbrains-keys.md');
    }
    for (const sub of ['themes', 'licenses', 'woodfish']) {
      const dir = path.join(root, sub);
      if (fs.existsSync(dir)) {
        for (const n of fs.readdirSync(dir))
          if (!Object.hasOwn(files, `${sub}/${n}`)) stale.push(`${sub}/${n}`);
      }
    }
    stale.push(...missingRegistrations(root));
  } else {
    fs.writeFileSync(KEY_DOC, doc);
  }
  if (stale.length) {
    throw Error(
      `JetBrains 配色产物缺失、过期或多余，请运行 pnpm jetbrains:generate 并核对 plugin.xml：\n${stale.join('\n')}`
    );
  }
  console.log(
    `${check ? '已核对' : '已生成'} ${WOODFISH_PALETTES.length} 套 JetBrains 配色，${Object.keys(files).length} 个文件。`
  );
}

if (require.main === module) main(process.argv.includes('--check'));
module.exports = { main, opaque, render, schemeXml, uiThemeJson, themeIds, missingRegistrations };
