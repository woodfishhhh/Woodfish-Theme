import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createHighlighter } from 'shiki';
import {
  CAPTURES_DIR,
  COMPARE_SAMPLES,
  STATS_DIR,
  STATS_SAMPLES,
  opaqueHex,
  parseJsonc,
  themeFile,
} from './shared.mjs';

const SHIKI_LANGUAGES = [...new Set([...COMPARE_SAMPLES.map((s) => s.shiki), 'html'])];
export const NO_CAPTURE = '';

export const createShiki = () => createHighlighter({ themes: [], langs: SHIKI_LANGUAGES });

export async function loadTheme(highlighter, slug, parsedTheme = null) {
  const theme = parsedTheme ?? parseJsonc(fs.readFileSync(themeFile(slug), 'utf8'));
  const name = `woodfish-${slug}`;
  await highlighter.loadTheme({ ...theme, name });
  return {
    name,
    background: theme.colors?.['editor.background'] ?? '#000000',
    foreground: theme.colors?.['editor.foreground'],
    theme,
  };
}

export function loadCaptures(dir = CAPTURES_DIR) {
  return Object.fromEntries(
    STATS_SAMPLES.map(({ key, file }) => {
      const captureFile = path.join(dir, `${key}.json`);
      if (!fs.existsSync(captureFile)) {
        throw new Error(
          `${path.relative(process.cwd(), captureFile)} is missing; run pnpm nvim:capture`
        );
      }
      const captures = JSON.parse(fs.readFileSync(captureFile, 'utf8'));
      const sha = createHash('sha256')
        .update(fs.readFileSync(path.join(STATS_DIR, file)))
        .digest('hex');
      if (captures.sha256 !== sha) {
        throw new Error(
          `${key} captures are stale (stats-samples/${file} changed); run pnpm nvim:capture`
        );
      }
      return [key, captures];
    })
  );
}

const isWs = (code) =>
  code === 32 ||
  code === 9 ||
  code === 10 ||
  code === 13 ||
  code === 12 ||
  code === 11 ||
  code === 160;

export function joinChars(highlighter, theme, sample, code, capture) {
  const text = code.endsWith('\n') ? code.slice(0, -1) : code;
  const lines = text.split('\n');
  const tokens = highlighter.codeToTokensBase(text, { lang: sample.shiki, theme: theme.name });
  if (tokens.length !== lines.length || capture.lines.length !== lines.length) {
    throw new Error(
      `${sample.key}: ${lines.length} lines, Shiki ${tokens.length}, captures ${capture.lines.length}`
    );
  }
  const colorCache = new Map();
  const hexOf = (raw) => {
    const k = raw ?? theme.foreground;
    let v = colorCache.get(k);
    if (v === undefined) colorCache.set(k, (v = opaqueHex(k, theme.background)));
    return v;
  };
  const records = [];
  for (let row = 0; row < lines.length; row++) {
    const line = lines[row];
    const [length, ...runs] = capture.lines[row];
    if (length !== line.length)
      throw new Error(`${sample.key}:${row + 1}: captures were taken from different text`);
    const colors = [];
    const styles = [];
    for (const token of tokens[row]) {
      const color = hexOf(token.color);
      const st = Math.max(0, token.fontStyle ?? 0);
      for (let i = 0; i < token.content.length; i++) {
        colors.push(color);
        styles.push(st);
      }
    }
    if (colors.length !== line.length)
      throw new Error(`${sample.key}:${row + 1}: Shiki tokens do not cover the line`);
    const names = new Array(line.length).fill(null);
    for (let i = 0; i < runs.length; i += 3)
      names.fill(capture.names[runs[i + 2]], runs[i], runs[i + 1]);
    for (let col = 0; col < line.length; col++) {
      const u = line.charCodeAt(col);
      if (isWs(u) || (u >= 0xdc00 && u <= 0xdfff) || (u > 127 && /\s/.test(line[col]))) continue;
      records.push({
        row,
        column: col,
        sample: sample.key,
        language: sample.parser,
        char: String.fromCodePoint(line.codePointAt(col)),
        name: names[col],
        color: colors[col],
        style: styles[col],
      });
    }
  }
  return records;
}

export function splitName(name, fallbackLanguage) {
  if (name === null) return { lang: fallbackLanguage, capture: NO_CAPTURE };
  const at = name.indexOf(':');
  return { lang: name.slice(0, at), capture: name.slice(at + 1) };
}

export function tally(records, into = new Map()) {
  for (const { name, color, style, language } of records) {
    const { lang, capture } = splitName(name, language);
    const key = `${lang}\t${capture}`;
    let counts = into.get(key);
    if (!counts) into.set(key, (counts = { color: new Map(), style: new Map() }));
    counts.color.set(color, (counts.color.get(color) ?? 0) + 1);
    counts.style.set(style, (counts.style.get(style) ?? 0) + 1);
  }
  return into;
}

export const majority = (counts) =>
  [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];

// Precomputed per-sample line texts & capture key arrays (reused across all 15 palettes).
const preparedSamplesCache = new WeakMap();

function prepareStatsSamples(captures) {
  let prepared = preparedSamplesCache.get(captures);
  if (prepared) return prepared;
  prepared = STATS_SAMPLES.map((sample) => {
    const raw = fs.readFileSync(path.join(STATS_DIR, sample.file), 'utf8');
    const text = raw.endsWith('\n') ? raw.slice(0, -1) : raw;
    const lines = text.split('\n');
    const cap = captures[sample.key];
    if (cap.lines.length !== lines.length) {
      throw new Error(`${sample.key}: ${lines.length} lines, captures ${cap.lines.length}`);
    }
    const fallbackKey = `${sample.parser}\t${NO_CAPTURE}`;
    const nameKeys = cap.names.map((n) => {
      const at = n.indexOf(':');
      return `${n.slice(0, at)}\t${n.slice(at + 1)}`;
    });
    const lineKeys = lines.map((line, row) => {
      const [length, ...runs] = cap.lines[row];
      if (length !== line.length) {
        throw new Error(`${sample.key}:${row + 1}: captures were taken from different text`);
      }
      const keys = new Array(line.length).fill(fallbackKey);
      for (let i = 0; i < runs.length; i += 3)
        keys.fill(nameKeys[runs[i + 2]], runs[i], runs[i + 1]);
      // Mark whitespace / trailing surrogates as null so inner loop skips them with zero regex.
      for (let col = 0; col < line.length; col++) {
        const u = line.charCodeAt(col);
        if (isWs(u) || (u >= 0xdc00 && u <= 0xdfff) || (u > 127 && /\s/.test(line[col]))) {
          keys[col] = null;
        }
      }
      return keys;
    });
    return { sample, text, lines, lineKeys };
  });
  preparedSamplesCache.set(captures, prepared);
  return prepared;
}

export async function themeTargets(highlighter, slug, captures, parsedTheme = null) {
  const theme = await loadTheme(highlighter, slug, parsedTheme);
  const internal = highlighter.getInternalContext();
  const { colorMap } = internal.setTheme(theme.name);
  const counts = new Map();
  const colorCache = new Map();
  const hexOf = (raw) => {
    const k = raw ?? theme.foreground;
    let v = colorCache.get(k);
    if (v === undefined) colorCache.set(k, (v = opaqueHex(k, theme.background)));
    return v;
  };
  const resolvedColors = colorMap.map((c) => (c ? hexOf(c) : hexOf(theme.foreground)));
  for (const { sample, lines, lineKeys } of prepareStatsSamples(captures)) {
    const grammar = highlighter.getLanguage(sample.shiki);
    let ruleStack = null;
    for (let row = 0; row < lines.length; row++) {
      const line = lines[row];
      const keys = lineKeys[row];
      const res = grammar.tokenizeLine2(line, ruleStack);
      ruleStack = res.ruleStack;
      const toks = res.tokens;
      for (let t = 0; t < toks.length; t += 2) {
        const start = toks[t];
        const end = t + 2 < toks.length ? toks[t + 2] : line.length;
        const meta = toks[t + 1];
        const color = resolvedColors[(meta & 0x01ff8000) >>> 15] ?? hexOf(theme.foreground);
        const st = (meta & 0x00007800) >>> 11;
        for (let col = start; col < end; col++) {
          const key = keys[col];
          if (key === null) continue;
          let g = counts.get(key);
          if (!g) counts.set(key, (g = { color: new Map(), style: new Map() }));
          g.color.set(color, (g.color.get(color) ?? 0) + 1);
          g.style.set(st, (g.style.get(st) ?? 0) + 1);
        }
      }
    }
  }
  const language = {};
  for (const [key, group] of [...counts].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [lang, capture] = key.split('\t');
    if (capture === NO_CAPTURE) continue;
    (language[lang] ??= {})[capture] = { fg: majority(group.color), style: majority(group.style) };
  }
  return { language, counts, theme: theme.theme };
}
