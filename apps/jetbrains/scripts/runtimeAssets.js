const path = require('node:path');
const { buildSync } = require('esbuild');
const core = require('@woodfish/theme-core');
const { settingsSchema } = require('./settingsSchema');

function tokenCharacterSets() {
  const punctuation = [];
  const trim = [];
  // ASCII covers all punctuation chars in core.isPunctuationOnly; non-ASCII can only be trim whitespace.
  for (let code = 0; code <= 0x7f; code++) {
    const ch = String.fromCharCode(code);
    if (core.isPunctuationOnly(ch)) punctuation.push(code);
    else if (ch.trim() === '') trim.push(code);
  }
  // Unicode whitespace code points in BMP (tested against core.isPunctuationOnly to stay 100% synced).
  for (const code of [
    0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009,
    0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
  ]) {
    if (core.isPunctuationOnly(String.fromCharCode(code) + '!')) trim.push(code);
  }
  return { 'text.punctuation': punctuation.join(','), 'text.trim': trim.join(',') };
}

function runtimeAssets() {
  const js = buildSync({
    entryPoints: [path.join(__dirname, 'runtime/bridge.ts')],
    bundle: true,
    format: 'iife',
    target: 'es2016',
    minify: true,
    legalComments: 'none',
    write: false,
  }).outputFiles[0].text;
  const values = {
    ...tokenCharacterSets(),
    neutralThreshold: core.NEUTRAL_CHROMA_THRESHOLD,
    anchorHue: core.DEFAULT_ANCHOR_HUE,
  };
  for (const [k, v] of Object.entries(core.BACKGROUND_IMAGE_LIMITS)) values['image.' + k] = v;
  for (const [k, v] of Object.entries(core.GLOW_RADII)) values['radius.' + k] = v;
  for (const [group, defaults, ranges] of [
    ['overlay', core.DEFAULT_TEXT_GRADIENT, core.TEXT_GRADIENT_RANGES],
    ['glow', core.DEFAULT_GLOW, core.GLOW_RANGES],
  ]) {
    for (const [k, v] of Object.entries(defaults)) {
      values[`${group}.${k}`] = v;
      values[`${group}.${k}.min`] = ranges[k].minimum;
      values[`${group}.${k}.max`] = ranges[k].maximum;
    }
  }
  return {
    'woodfish/theme-core.js': js,
    'woodfish/settings.properties': settingsSchema(),
    'woodfish/presets.json': JSON.stringify(core.BUILT_IN_PRESETS, null, 2) + '\n',
    'woodfish/defaults.properties':
      Object.entries(values)
        .map(([k, v]) => `${k}=${v}`)
        .join('\n') + '\n',
  };
}
module.exports = { runtimeAssets };
