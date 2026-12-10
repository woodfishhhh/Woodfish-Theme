type RecordValue = Record<string, unknown>;
type Clock = (date: Date) => string;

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

async function readPackageHeader(file: Blob): Promise<
  | {
      bytes: Uint8Array<ArrayBuffer>;
      entries: { name: string; field: number; start: number; length: number }[];
    }
  | undefined
> {
  let size = Math.min(file.size, 64 * 1024);
  for (;;) {
    const buffer = await file.slice(0, size).arrayBuffer();
    const view = new DataView(buffer);
    const decoder = new TextDecoder();
    const data = new Uint8Array(buffer);
    let offset = 0;
    const uint = (): number => {
      const value = view.getUint32(offset, true);
      offset += 4;
      return value;
    };
    const string = (): string => {
      const length = uint();
      if (length > buffer.byteLength - offset) throw new RangeError('Incomplete scene header');
      const value = decoder.decode(data.subarray(offset, offset + length));
      offset += length;
      return value;
    };
    try {
      if (!/^PKGV\d{4}$/.test(string())) return;
      const entries = [];
      const count = uint();
      if (count > 100_000) return;
      for (let i = 0; i < count; i++) {
        const name = string();
        const field = offset;
        entries.push({ name, field, start: uint(), length: uint() });
      }
      return { bytes: data.subarray(0, offset), entries };
    } catch (error) {
      if (!(error instanceof RangeError) || size === file.size) throw error;
      size = Math.min(file.size, size * 2);
    }
  }
}

export async function prepareWorkshopClock(
  file: Blob,
  project: RecordValue
): Promise<{ file: Blob; project: RecordValue; values?: (date: Date) => Record<string, string> }> {
  const original = { file, project };
  try {
    const header = await readPackageHeader(file);
    if (!header) return original;
    const { bytes, entries } = header;
    const offset = bytes.byteLength;
    const entry = entries.find(({ name }) => name === 'scene.json');
    if (!entry || entries.some(({ start, length }) => offset + start + length > file.size))
      return original;
    const start = offset + entry.start;
    const end = start + entry.length;
    const scene = JSON.parse(await file.slice(start, end).text()) as {
      objects?: RecordValue[];
    };
    const general = record(project.general);
    const props = { ...record(general.properties) };
    const clocks = new Map<string, Clock>();
    for (const layer of scene.objects ?? []) {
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
  } catch {
    return original;
  }
}
