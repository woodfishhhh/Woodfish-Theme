type RecordValue = Record<string, unknown>;
type Clock = (date: Date) => string;
type PackageEntry = { name: string; field: number; start: number; length: number };

const HEADER_MAX_BYTES = 4 * 1024 * 1024;
const NAME_MAX_BYTES = 4096;
const SCENE_JSON_MAX_BYTES = 16 * 1024 * 1024;
const UINT32_MAX = 0xffffffff;
const SCENE_ENTRIES = ['scene.json', 'gifscene.json', 'scenes/scene.json', 'scenes/gifscene.json'];

export function readWorkshopSceneBytes(file: Blob, signal: AbortSignal): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const abort = (): void => reader.abort();
    signal.addEventListener('abort', abort, { once: true });
    reader.onloadend = (): void => signal.removeEventListener('abort', abort);
    reader.onload = (): void => resolve(reader.result as ArrayBuffer);
    reader.onerror = (): void => reject(new Error('无法读取场景包', { cause: reader.error }));
    reader.onabort = (): void => {
      const reason: unknown = signal.reason;
      reject(reason instanceof Error ? reason : new Error('场景读取已取消', { cause: reason }));
    };
    reader.readAsArrayBuffer(file);
  });
}

const record = (value: unknown): RecordValue =>
  value && typeof value === 'object' ? (value as RecordValue) : {};

function clockFor(text: RecordValue, props: RecordValue): Clock | undefined {
  const script = text.script;
  if (typeof script !== 'string') return;
  const options = record(text.scriptproperties);
  const option = (name: string): unknown => {
    const value = options[name];
    if (!value || typeof value !== 'object') return value;
    const binding = record(value);
    return typeof binding.user === 'string'
      ? (record(props[binding.user]).value ?? binding.value)
      : binding.value;
  };
  const separator = (name: string, fallback: string): string => {
    const value = option(name);
    return typeof value === 'string' ? value : fallback;
  };
  if (
    script.includes('getFullYear()') &&
    script.includes('getMonth()') &&
    script.includes('getDate()') &&
    'showYear' in options &&
    'showDate' in options
  ) {
    return (date) => {
      if (option('showDate') === true || option('showCD') === true) return '';
      const parts = [date.getMonth() + 1, date.getDate()].map((part) =>
        String(part).padStart(2, '0')
      );
      if (option('showYear') !== false) parts.unshift(String(date.getFullYear()));
      return parts.join(separator('delimiter', ':'));
    };
  }
  if (script.includes('getDay()') && script.includes('getMonth()') && 'showDay' in options) {
    return (date) => {
      if (option('showDay') === true) {
        const weekday = date.toLocaleDateString('en-US', {
          weekday: option('dayFormat') === '1' ? 'short' : 'long',
        });
        return weekday
          .toUpperCase()
          .split('')
          .join(option('alignVertical') === true ? '\n' : ' ');
      }
      const format = option('monthFormat');
      const month =
        format === '1'
          ? String(date.getMonth() + 1)
          : date
              .toLocaleDateString('en-US', { month: format === '3' ? 'long' : 'short' })
              .toUpperCase();
      return [date.getDate(), month, date.getFullYear()].join(
        option('useDelimiter') === true ? separator('addDelimiter', '/') : ' '
      );
    };
  }
  if (
    script.includes('getHours()') &&
    script.includes('getMinutes()') &&
    script.includes('use24hFormat')
  ) {
    return (date) => {
      const hours = option('use24hFormat') === false ? date.getHours() % 12 || 12 : date.getHours();
      const values = [hours, date.getMinutes()];
      if (option('showSeconds') === true) values.push(date.getSeconds());
      const clock = values
        .map((value) => String(value).padStart(2, '0'))
        .join(separator('delimiter', ':'));
      return script.includes('"-" + hours') ? `-${clock}-` : clock;
    };
  }
  return undefined;
}

async function readPackageHeader(
  file: Blob,
  signal: AbortSignal
): Promise<{ bytes: Uint8Array<ArrayBuffer>; entries: PackageEntry[] }> {
  const limit = Math.min(file.size, HEADER_MAX_BYTES);
  let size = Math.min(limit, 64 * 1024);
  for (;;) {
    const buffer = await readWorkshopSceneBytes(file.slice(0, size), signal);
    signal.throwIfAborted();
    const view = new DataView(buffer);
    const decoder = new TextDecoder();
    const data = new Uint8Array(buffer);
    let offset = 0;
    const uint = (): number => {
      const value = view.getUint32(offset, true);
      offset += 4;
      return value;
    };
    const string = (max: number): string => {
      const length = uint();
      if (!length || length > max) throw new Error('场景包文件名长度无效');
      if (length > buffer.byteLength - offset) throw new RangeError('Incomplete scene header');
      const value = decoder.decode(data.subarray(offset, offset + length));
      offset += length;
      return value;
    };
    try {
      if (!/^PKGV\d{4}$/.test(string(16))) throw new Error('场景包格式无效');
      const entries: PackageEntry[] = [];
      const count = uint();
      if (count > 100_000) throw new Error('场景包条目过多');
      for (let i = 0; i < count; i++) {
        const name = string(NAME_MAX_BYTES);
        const field = offset;
        entries.push({ name, field, start: uint(), length: uint() });
      }
      return { bytes: data.subarray(0, offset), entries };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      if (size === limit) throw new Error('场景包头不完整或超过 4 MiB');
      size = Math.min(limit, size * 2);
    }
  }
}

function checkRanges(entries: PackageEntry[], bodySize: number): void {
  let previousEnd = 0;
  for (const { start, length } of [...entries].sort(
    (a, b) => a.start - b.start || a.length - b.length
  )) {
    const end = start + length;
    if (end > bodySize || end > UINT32_MAX || (length > 0 && start < previousEnd))
      throw new Error('场景包条目越界或重叠');
    if (length > 0) previousEnd = end;
  }
}

export async function prepareWorkshopClock(
  file: Blob,
  project: RecordValue,
  signal: AbortSignal
): Promise<{ file: Blob; project: RecordValue; values?: (date: Date) => Record<string, string> }> {
  const original = { file, project };
  const { bytes, entries } = await readPackageHeader(file, signal);
  const offset = bytes.byteLength;
  checkRanges(entries, file.size - offset);

  const requested =
    typeof project.file === 'string' ? project.file.trim().replace(/^\.?\//, '') : '';
  const candidates =
    /\.json$/i.test(requested) && !/^preview\./i.test(requested)
      ? [requested, ...SCENE_ENTRIES]
      : SCENE_ENTRIES;
  // Bound any entry WebWallGL may pick, including the manifest's custom .json name.
  const sceneNames = new Set(candidates.map((name) => name.toLowerCase()));
  if (
    entries.some(
      ({ name, length }) => sceneNames.has(name.toLowerCase()) && length > SCENE_JSON_MAX_BYTES
    )
  )
    throw new Error('场景 JSON 超过 16 MiB');
  const entry = candidates
    .map((candidate) => entries.find(({ name }) => name === candidate))
    .find(Boolean);
  if (!entry) return original;
  const start = offset + entry.start;
  const end = start + entry.length;
  const content = await readWorkshopSceneBytes(file.slice(start, end), signal);
  signal.throwIfAborted();
  const scene = record(JSON.parse(new TextDecoder().decode(content)) as unknown);
  if (!Array.isArray(scene.objects)) return original;
  const general = record(project.general);
  const props = { ...record(general.properties) };
  const clocks = new Map<string, Clock>();
  for (const object of scene.objects as unknown[]) {
    const layer = record(object);
    const clock = clockFor(record(layer.text), props);
    if (!clock) continue;
    let key = `woodfishClock${clocks.size}`;
    while (key in props) key += '_';
    const value = clock(new Date());
    layer.text = { user: key, value };
    props[key] = { type: 'textinput', value };
    clocks.set(key, clock);
  }
  if (!clocks.size) return original;
  const json = new TextEncoder().encode(JSON.stringify(scene));
  const change = json.length - entry.length;
  if (json.length > SCENE_JSON_MAX_BYTES || file.size - offset + change > UINT32_MAX)
    return original;
  const updated = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  updated.setUint32(entry.field + 4, json.length, true);
  for (const other of entries) {
    if (other !== entry && other.start >= entry.start + entry.length) {
      updated.setUint32(other.field, other.start + change, true);
    }
  }
  return {
    // Leave the untouched assets disk-backed until WebWallGL reads the package.
    file: new Blob([bytes, file.slice(offset, start), json, file.slice(end)]),
    project: { ...project, general: { ...general, properties: props } },
    values: (date) => Object.fromEntries([...clocks].map(([key, clock]) => [key, clock(date)])),
  };
}
