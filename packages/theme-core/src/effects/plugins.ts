import { isValidCssColor } from '../color/validate';

export const EFFECT_HOSTS = ['codex', 'vscode', 'dsh'] as const;
export type EffectHost = (typeof EFFECT_HOSTS)[number];
export type EffectParamType = 'number' | 'boolean' | 'select' | 'color';

export interface EffectParamOption {
  value: string;
  label: string;
}

export interface EffectParamSpec {
  type: EffectParamType;
  default: number | boolean | string;
  label: string;
  description: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: EffectParamOption[];
}

export interface EffectManifest {
  name: string;
  description: string;
  version: number;
  hosts: EffectHost[];
  enabled: boolean;
  order: number;
  params: Record<string, EffectParamSpec>;
  core?: string;
}

export type EffectValues = { enabled: boolean } & Record<string, number | boolean | string>;

const EFFECT_ID = /^[a-z][a-z0-9-]{0,39}$/;
const PARAM_KEY = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const CSS_NUMBER = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i;

export function isEffectId(value: unknown): value is string {
  return typeof value === 'string' && EFFECT_ID.test(value);
}

export class EffectManifestError extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, fallback: string): string =>
  typeof v === 'string' ? v.slice(0, 400) : fallback;
const finite = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

function readOptions(value: unknown, key: string): EffectParamOption[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new EffectManifestError(`参数 ${key} 是 select，需要 options`);
  }
  return value.slice(0, 24).map((opt) => {
    if (typeof opt === 'string') return { value: opt, label: opt };
    const entry = (opt ?? {}) as Record<string, unknown>;
    if (typeof entry.value !== 'string') {
      throw new EffectManifestError(`参数 ${key} 的 options 每项需要 value`);
    }
    return { value: entry.value, label: text(entry.label, entry.value) };
  });
}

function readParam(key: string, raw: unknown): EffectParamSpec {
  if (raw === null || typeof raw !== 'object') {
    throw new EffectManifestError(`参数 ${key} 应该是一个对象`);
  }
  const spec = raw as Record<string, unknown>;
  const base = { label: text(spec.label, key), description: text(spec.description, '') };
  if (spec.type === 'number') {
    const min = finite(spec.min);
    const max = finite(spec.max);
    const fallback = finite(spec.default);
    if (min === undefined || max === undefined || fallback === undefined || min > max) {
      throw new EffectManifestError(`参数 ${key} 是 number，需要 default、min、max（min ≤ max）`);
    }
    const step = finite(spec.step);
    return {
      ...base,
      type: 'number',
      default: Math.min(max, Math.max(min, fallback)),
      min,
      max,
      ...(step !== undefined && step > 0 ? { step } : {}),
      ...(typeof spec.unit === 'string' && /^[a-z%]{0,4}$/.test(spec.unit)
        ? { unit: spec.unit }
        : {}),
    };
  }
  if (spec.type === 'boolean') return { ...base, type: 'boolean', default: spec.default === true };
  if (spec.type === 'select') {
    const options = readOptions(spec.options, key);
    const fallback = options.some((o) => o.value === spec.default)
      ? (spec.default as string)
      : options[0].value;
    return { ...base, type: 'select', default: fallback, options };
  }
  if (spec.type === 'color') {
    if (typeof spec.default !== 'string' || !isValidCssColor(spec.default)) {
      throw new EffectManifestError(`参数 ${key} 是 color，default 需要是 #rrggbb 这类颜色`);
    }
    return { ...base, type: 'color', default: spec.default };
  }
  throw new EffectManifestError(`参数 ${key} 的 type 只能是 number / boolean / select / color`);
}

export function normalizeEffectManifest(raw: unknown): EffectManifest {
  if (!isRecord(raw)) throw new EffectManifestError('effect.json 应该是一个 JSON 对象');
  const hosts = Array.isArray(raw.hosts)
    ? EFFECT_HOSTS.filter((h) => (raw.hosts as unknown[]).includes(h))
    : [...EFFECT_HOSTS];
  const rawParams = raw.params ?? {};
  if (!isRecord(rawParams)) throw new EffectManifestError('params 应该是一个对象');
  const params: Record<string, EffectParamSpec> = {};
  for (const [key, spec] of Object.entries(rawParams).slice(0, 40)) {
    if (!PARAM_KEY.test(key) || key === 'enabled') {
      throw new EffectManifestError(
        `参数名 ${key} 无效（字母开头，只用字母和数字，不能叫 enabled）`
      );
    }
    params[key] = readParam(key, spec);
  }
  return {
    name: text(raw.name, '未命名效果'),
    description: text(raw.description, ''),
    version: Math.max(1, Math.floor(finite(raw.version) ?? 1)),
    hosts,
    enabled: raw.enabled !== false,
    order: finite(raw.order) ?? 100,
    params,
    ...(typeof raw.core === 'string' && EFFECT_ID.test(raw.core) ? { core: raw.core } : {}),
  };
}

function normalizeValue(spec: EffectParamSpec, value: unknown): number | boolean | string {
  switch (spec.type) {
    case 'number': {
      const n = finite(value);
      return n === undefined ? spec.default : Math.min(spec.max ?? n, Math.max(spec.min ?? n, n));
    }
    case 'boolean':
      return typeof value === 'boolean' ? value : spec.default;
    case 'select':
      return typeof value === 'string' && spec.options?.some((o) => o.value === value)
        ? value
        : spec.default;
    case 'color':
      return typeof value === 'string' && isValidCssColor(value) ? value : spec.default;
  }
}

export function normalizeEffectValues(manifest: EffectManifest, raw: unknown): EffectValues {
  const input = isRecord(raw) ? raw : {};
  const values: EffectValues = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : manifest.enabled,
  };
  for (const [key, spec] of Object.entries(manifest.params)) {
    values[key] = normalizeValue(spec, input[key]);
  }
  return values;
}

export function defaultEffectValues(manifest: EffectManifest): EffectValues {
  return normalizeEffectValues(manifest, {});
}

export function patchEffectValues(
  manifest: EffectManifest,
  values: EffectValues,
  patch: unknown
): EffectValues {
  return normalizeEffectValues(manifest, isRecord(patch) ? { ...values, ...patch } : values);
}

export function effectCssVariable(id: string, key: string): string {
  return `--woodfish-${id}-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

export function effectCssVariables(
  id: string,
  manifest: EffectManifest,
  values: EffectValues
): string[] {
  const out: string[] = [];
  for (const [key, spec] of Object.entries(manifest.params)) {
    const name = effectCssVariable(id, key);
    const v = values[key];
    if (spec.type === 'boolean') out.push(`${name}: ${v ? 1 : 0};`);
    else if (spec.type === 'number') out.push(`${name}: ${String(v)}${spec.unit ?? ''};`);
    else if (typeof v === 'string' && (spec.type === 'color' || /^[a-z0-9-]+$/i.test(v))) {
      out.push(`${name}: ${v};`);
    }
  }
  return out;
}

function valueFromCss(spec: EffectParamSpec, raw: string): number | boolean | string | undefined {
  switch (spec.type) {
    case 'number': {
      const m = CSS_NUMBER.exec(raw);
      if (!m) return undefined;
      const unit = m[2].toLowerCase();
      const num = Number(m[1]);
      if (unit === 'ms' && spec.unit === 's') return normalizeValue(spec, num / 1000);
      if (unit === 's' && spec.unit === 'ms') return normalizeValue(spec, num * 1000);
      return unit === '' || unit === spec.unit ? normalizeValue(spec, num) : undefined;
    }
    case 'boolean':
      return raw === '1' || raw === 'true'
        ? true
        : raw === '0' || raw === 'false'
          ? false
          : undefined;
    case 'color':
      return isValidCssColor(raw) ? raw : undefined;
    case 'select':
      return spec.options?.some((o) => o.value === raw) ? raw : undefined;
  }
}

export function effectValuesFromCss(
  id: string,
  manifest: EffectManifest,
  read: (name: string) => string
): Record<string, number | boolean | string> {
  const values: Record<string, number | boolean | string> = {};
  for (const [key, spec] of Object.entries(manifest.params)) {
    const raw = read(effectCssVariable(id, key)).trim();
    const v = raw ? valueFromCss(spec, raw) : undefined;
    if (v !== undefined) values[key] = v;
  }
  return values;
}
