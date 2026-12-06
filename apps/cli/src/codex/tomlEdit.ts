/* Surgical, verified edits to a TOML file preserving comments, ordering, EOL and BOM. */
import { parse } from 'smol-toml';

export type TomlScalar = string | number | boolean;
export interface TomlSet {
  table: readonly string[];
  key: string;
  value: TomlScalar;
}
export interface TomlRemove {
  table: readonly string[];
  key: string;
}
export class TomlEditError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'TomlEditError';
  }
}

interface Line {
  content: string;
  eol: string;
}
interface Section {
  path: string[] | null;
  headerLine: number;
  start: number;
  end: number;
}
interface ParsedDocument {
  bom: string;
  lines: Line[];
  eol: string;
  sections: Section[];
  insideMultiline: Set<number>;
}
interface KeyLine {
  index: number;
  path: string[];
  valueStart: number;
}

const BARE_KEY = /^[A-Za-z0-9_-]+/;
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', n: '\n', t: '\t' };

function splitLines(text: string): Line[] {
  const parts = text.split(/(\r?\n)/);
  const lines: Line[] = [];
  for (let i = 0; i < parts.length; i += 2)
    lines.push({ content: parts[i], eol: parts[i + 1] ?? '' });
  return lines;
}

function dominantEol(lines: Line[]): string {
  let crlf = 0;
  let lf = 0;
  for (const l of lines) {
    if (l.eol === '\r\n') crlf += 1;
    else if (l.eol === '\n') lf += 1;
  }
  return crlf > lf ? '\r\n' : '\n';
}

function parseKeySegment(text: string): { key: string; rest: string } | null {
  const s = text.replace(/^[ \t]+/, '');
  if (s.startsWith('"')) {
    let key = '';
    for (let i = 1; i < s.length; i += 1) {
      if (s[i] === '\\') {
        const next = s[++i];
        if (next === undefined || !(next in ESCAPES)) return null;
        key += ESCAPES[next];
      } else if (s[i] === '"') return { key, rest: s.slice(i + 1) };
      else key += s[i];
    }
    return null;
  }
  if (s.startsWith("'")) {
    const close = s.indexOf("'", 1);
    return close === -1 ? null : { key: s.slice(1, close), rest: s.slice(close + 1) };
  }
  const bare = BARE_KEY.exec(s);
  return bare ? { key: bare[0], rest: s.slice(bare[0].length) } : null;
}

function parseDottedKey(text: string): { path: string[]; rest: string } | null {
  const path: string[] = [];
  let rest = text;
  for (;;) {
    const seg = parseKeySegment(rest);
    if (!seg) return null;
    path.push(seg.key);
    rest = seg.rest.replace(/^[ \t]+/, '');
    if (!rest.startsWith('.')) return { path, rest };
    rest = rest.slice(1);
  }
}

function scanMultiline(content: string, state: '"""' | "'''" | null): '"""' | "'''" | null {
  let i = 0;
  let cur = state;
  while (i < content.length) {
    if (cur) {
      const close = content.indexOf(cur, i);
      if (close === -1) return cur;
      i = close + 3;
      cur = null;
      continue;
    }
    const ch = content[i];
    if (ch === '#') return null;
    if (content.startsWith('"""', i) || content.startsWith("'''", i)) {
      cur = content.slice(i, i + 3) as '"""' | "'''";
      i += 3;
    } else if (ch === '"') {
      i += 1;
      while (i < content.length && content[i] !== '"') i += content[i] === '\\' ? 2 : 1;
      i += 1;
    } else if (ch === "'") {
      const close = content.indexOf("'", i + 1);
      i = close === -1 ? content.length : close + 1;
    } else i += 1;
  }
  return cur;
}

function parseDocument(text: string): ParsedDocument {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const lines = splitLines(bom ? text.slice(1) : text);
  const sections: Section[] = [{ path: null, headerLine: -1, start: 0, end: lines.length }];
  const insideMultiline = new Set<number>();
  let multiline: '"""' | "'''" | null = null;

  lines.forEach((line, index) => {
    if (multiline) {
      insideMultiline.add(index);
      multiline = scanMultiline(line.content, multiline);
      return;
    }
    const trimmed = line.content.trim();
    if (trimmed.startsWith('[') && !trimmed.startsWith('[[')) {
      const parsed = parseDottedKey(trimmed.slice(1));
      if (parsed && /^\][ \t]*(?:#.*)?$/.test(parsed.rest)) {
        sections[sections.length - 1].end = index;
        sections.push({
          path: parsed.path,
          headerLine: index,
          start: index + 1,
          end: lines.length,
        });
        return;
      }
    }
    if (trimmed.startsWith('[[')) {
      sections[sections.length - 1].end = index;
      sections.push({ path: ['\0array'], headerLine: index, start: index + 1, end: lines.length });
      return;
    }
    multiline = scanMultiline(line.content, null);
  });
  return { bom, lines, eol: dominantEol(lines), sections, insideMultiline };
}

const samePath = (left: readonly string[] | null, right: readonly string[]): boolean =>
  left !== null && left.length === right.length && left.every((p, i) => p === right[i]);

const findSections = (doc: ParsedDocument, table: readonly string[]): Section[] =>
  doc.sections.filter((s) => samePath(s.path, table));

function keyLines(doc: ParsedDocument, section: Section): KeyLine[] {
  const result: KeyLine[] = [];
  for (let index = section.start; index < section.end; index += 1) {
    if (doc.insideMultiline.has(index)) continue;
    const content = doc.lines[index].content;
    const trimmed = content.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parsed = parseDottedKey(content);
    if (!parsed || !parsed.rest.startsWith('=')) continue;
    const after = parsed.rest.slice(1);
    const offset = after.length - after.replace(/^[ \t]+/, '').length;
    result.push({
      index,
      path: parsed.path,
      valueStart: content.length - parsed.rest.length + 1 + offset,
    });
  }
  return result;
}

function scalarLength(text: string): number | null {
  if (text.startsWith('"""') || text.startsWith("'''") || /^[[{]/.test(text)) return null;
  if (text.startsWith('"')) {
    for (let i = 1; i < text.length; i += 1) {
      if (text[i] === '\\') i += 1;
      else if (text[i] === '"') return i + 1;
    }
    return null;
  }
  if (text.startsWith("'")) {
    const close = text.indexOf("'", 1);
    return close === -1 ? null : close + 1;
  }
  return /^[^\s#,]+/.exec(text)?.[0].length ?? null;
}

function serialize(value: TomlScalar): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new TomlEditError(`只支持整数值：${value}`);
    return String(value);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f"\\\u007f]/.test(value)) {
    throw new TomlEditError(`字符串包含不支持的字符：${JSON.stringify(value)}`);
  }
  return `"${value}"`;
}

export function readTomlValue(
  document: Record<string, unknown>,
  table: readonly string[],
  key: string
): unknown {
  let node: unknown = document;
  for (const part of table) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined;
}

function cloneDocument(value: unknown): unknown {
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(cloneDocument);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, cloneDocument(v)])
    );
  }
  return value;
}

function ensureTable(
  doc: Record<string, unknown>,
  table: readonly string[]
): Record<string, unknown> {
  let node = doc;
  for (const part of table) {
    const next = node[part];
    if (next === undefined) node[part] = {};
    else if (!next || typeof next !== 'object' || Array.isArray(next)) {
      throw new TomlEditError(`${table.join('.')} 不是表`);
    }
    node = node[part] as Record<string, unknown>;
  }
  return node;
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((v, i) => deepEqual(v, right[i]))
    );
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const lk = Object.keys(left).sort();
    const rk = Object.keys(right).sort();
    return (
      deepEqual(lk, rk) &&
      lk.every((k) =>
        deepEqual((left as Record<string, unknown>)[k], (right as Record<string, unknown>)[k])
      )
    );
  }
  return Object.is(left, right);
}

export function parseToml(text: string): Record<string, unknown> {
  try {
    return parse(text.startsWith('\uFEFF') ? text.slice(1) : text);
  } catch (error) {
    throw new TomlEditError(
      `config.toml 无法解析，未做任何修改：${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export interface TomlEditResult {
  text: string;
  createdTables: string[][];
}

export function editToml(
  original: string,
  edits: {
    sets?: readonly TomlSet[];
    removes?: readonly TomlRemove[];
    ensureTables?: readonly (readonly string[])[];
    removeTablesIfEmpty?: readonly (readonly string[])[];
  }
): TomlEditResult {
  const before = parseToml(original);
  const expected = cloneDocument(before) as Record<string, unknown>;
  const doc = parseDocument(original);
  const lines = doc.lines.map((l) => ({ ...l }));
  const insertions = new Map<number, string[]>();
  const removals = new Set<number>();
  const createdTables: string[][] = [];
  const pendingTables = new Map<string, { path: string[]; keys: string[] }>();

  const requireStandardTable = (table: readonly string[]): Section | null => {
    const sections = findSections(doc, table);
    if (sections.length > 1) throw new TomlEditError(`${table.join('.')} 出现了多次，未做修改`);
    const existing = readTomlValue(before, table.slice(0, -1), table[table.length - 1]);
    const implicitOnly =
      existing !== null &&
      typeof existing === 'object' &&
      Object.keys(existing).every((k) =>
        doc.sections.some(
          (s) =>
            s.path !== null &&
            s.path.length > table.length &&
            table.every((p, i) => s.path?.[i] === p) &&
            s.path[table.length] === k
        )
      );
    if (sections.length === 0 && existing !== undefined && !implicitOnly) {
      throw new TomlEditError(
        `${table.join('.')} 使用内联表或点号键定义，Woodfish 不会改写这种写法，请手动修改`
      );
    }
    return sections[0] ?? null;
  };

  const pendingTable = (table: readonly string[]): { path: string[]; keys: string[] } => {
    const label = table.join('.');
    let p = pendingTables.get(label);
    if (!p) {
      p = { path: [...table], keys: [] };
      pendingTables.set(label, p);
      createdTables.push([...table]);
    }
    return p;
  };

  for (const table of edits.ensureTables ?? []) {
    if (!requireStandardTable(table)) {
      pendingTable(table);
      ensureTable(expected, table);
    }
  }

  for (const set of edits.sets ?? []) {
    const serialized = serialize(set.value);
    const section = requireStandardTable(set.table);
    ensureTable(expected, set.table)[set.key] = set.value;
    if (!section) {
      pendingTable(set.table).keys.push(`${set.key} = ${serialized}`);
      continue;
    }
    const entries = keyLines(doc, section);
    if (entries.some((e) => e.path.length > 1 && e.path[0] === set.key)) {
      throw new TomlEditError(`${set.table.join('.')}.${set.key} 使用点号键定义，未做修改`);
    }
    const existing = entries.filter((e) => e.path.length === 1 && e.path[0] === set.key);
    if (existing.length > 1) {
      throw new TomlEditError(`${set.table.join('.')}.${set.key} 重复定义，未做修改`);
    }
    if (existing.length === 1) {
      const e = existing[0];
      const content = lines[e.index].content;
      const len = scalarLength(content.slice(e.valueStart));
      if (len === null)
        throw new TomlEditError(`${set.table.join('.')}.${set.key} 不是简单值，未做修改`);
      lines[e.index].content =
        content.slice(0, e.valueStart) + serialized + content.slice(e.valueStart + len);
      continue;
    }
    const anchor = entries.length ? entries[entries.length - 1].index : section.headerLine;
    const list = insertions.get(anchor) ?? [];
    list.push(`${set.key} = ${serialized}`);
    insertions.set(anchor, list);
  }

  for (const remove of edits.removes ?? []) {
    const section = requireStandardTable(remove.table);
    if (!section) continue;
    for (const e of keyLines(doc, section).filter(
      (x) => x.path.length === 1 && x.path[0] === remove.key
    )) {
      if (scalarLength(lines[e.index].content.slice(e.valueStart)) === null) {
        throw new TomlEditError(`${remove.table.join('.')}.${remove.key} 不是简单值，未做修改`);
      }
      removals.add(e.index);
    }
    const tbl = readTomlValue(
      expected,
      remove.table.slice(0, -1),
      remove.table[remove.table.length - 1]
    );
    if (tbl && typeof tbl === 'object') delete (tbl as Record<string, unknown>)[remove.key];
  }

  for (const table of edits.removeTablesIfEmpty ?? []) {
    const section = findSections(doc, table)[0];
    if (!section) continue;
    const value = readTomlValue(expected, table.slice(0, -1), table[table.length - 1]);
    const hasChildren = doc.sections.some(
      (s) =>
        s.path !== null &&
        !removals.has(s.headerLine) &&
        s.path.length > table.length &&
        table.every((p, i) => s.path?.[i] === p)
    );
    if (
      keyLines(doc, section).some((e) => !removals.has(e.index)) ||
      hasChildren ||
      insertions.has(section.headerLine) ||
      (value && typeof value === 'object' && Object.keys(value).length > 0)
    ) {
      continue;
    }
    removals.add(section.headerLine);
    const prev = section.headerLine - 1;
    if (prev >= 0 && lines[prev].content.trim() === '' && !removals.has(prev)) removals.add(prev);
    for (let depth = table.length; depth > 0; depth -= 1) {
      const p = table.slice(0, depth);
      const parent = p.slice(0, -1);
      const pv = parent.length
        ? readTomlValue(expected, parent.slice(0, -1), parent[parent.length - 1])
        : expected;
      if (!pv || typeof pv !== 'object') break;
      const container = pv as Record<string, unknown>;
      const val = container[p[p.length - 1]];
      const empty = val !== null && typeof val === 'object' && Object.keys(val).length === 0;
      const explicit = doc.sections.some((s) => samePath(s.path, p) && !removals.has(s.headerLine));
      if (depth < table.length && (!empty || explicit)) break;
      delete container[p[p.length - 1]];
    }
  }

  const eol = doc.eol;
  const out: string[] = [];
  insertions.get(-1)?.forEach((l) => out.push(l + eol));
  lines.forEach((line, i) => {
    const extra = insertions.get(i);
    if (!removals.has(i)) out.push(line.content + (extra && line.eol === '' ? eol : line.eol));
    else if (extra && line.eol === '') out.push(eol);
    extra?.forEach((ins, pos) =>
      out.push(
        ins + (pos === extra.length - 1 && line.eol === '' && i === lines.length - 1 ? '' : eol)
      )
    );
  });
  let text = out.join('');
  const appended: string[] = [];
  for (const p of pendingTables.values()) appended.push('', `[${p.path.join('.')}]`, ...p.keys);
  if (appended.length) {
    if (text.length && !text.endsWith('\n')) text += eol;
    text += appended.map((l) => l + eol).join('');
  }
  text = doc.bom + text;
  if (!deepEqual(parseToml(text), expected)) {
    throw new TomlEditError('修改后的 config.toml 与预期不一致，已放弃写入');
  }
  return { text, createdTables };
}
