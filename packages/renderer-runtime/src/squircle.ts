export const SQUIRCLE_K = 1.78;
export const SQUIRCLE_MIN_SCALE = 1;
export const SQUIRCLE_MAX_SCALE = 2.4;

export const SQUIRCLE_SHAPES = ['squircle', 'soft', 'strong', 'extreme'] as const;
export type SquircleShape = (typeof SQUIRCLE_SHAPES)[number];

export interface SquircleCssOptions {
  scale?: number;
  shape?: string;
}

export interface HostCornerCssOptions extends SquircleCssOptions {
  extraCss?: string;
}

const SHAPE_META: Readonly<Record<SquircleShape, readonly [number, string]>> = {
  squircle: [2, 'squircle'],
  soft: [1.6, 'superellipse(1.6)'],
  strong: [2.4, 'superellipse(2.4)'],
  extreme: [3, 'superellipse(3)'],
};

export function normalizeSquircleScale(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(SQUIRCLE_MAX_SCALE, Math.max(SQUIRCLE_MIN_SCALE, value))
    : SQUIRCLE_K;
}

export function normalizeSquircleShape(value: unknown): SquircleShape {
  return typeof value === 'string' && value in SHAPE_META ? (value as SquircleShape) : 'squircle';
}

export function squircleExponent(shape?: string): number {
  return SHAPE_META[normalizeSquircleShape(shape)][0];
}

export function squircleShapeValue(shape?: string): string {
  return SHAPE_META[normalizeSquircleShape(shape)][1];
}

export function scaleCornerRadius(px: number): number {
  return px >= 5 && px < 100 ? px * SQUIRCLE_K : px;
}

const RADIUS_DECL =
  /(?<![\w-])border-radius:\s*(inherit|(?:\d+(?:\.\d+)?|\.\d+)(?:px|%)|var\(--[\w-]+(?:,\s*(?:\d+(?:\.\d+)?|\.\d+)px)?\))\s*(!important)?;/g;
const cornerCache = new Map<string, string>();
const CORNER_CACHE_LIMIT = 128;

export function prepareCornerRadii(css: string): string {
  if (!css.includes('border-radius')) return css;
  const cached = cornerCache.get(css);
  if (cached !== undefined) return cached;
  const out = css.replace(
    RADIUS_DECL,
    (original: string, radius: string, important: string | undefined) => {
      const priority = important ? ' !important' : '';
      const px = parseFloat(radius);
      const round = px >= 100 || radius.endsWith('%');
      if (!round && Number.isFinite(px) && scaleCornerRadius(px) === px) return original;
      const shape =
        radius === 'inherit' ? 'inherit' : round ? 'round' : 'var(--squircle-shape, round)';
      const value =
        round || radius === 'inherit' ? radius : `calc(${radius} * var(--squircle-k, 1))`;
      return `border-radius: ${value}${priority}; corner-shape: ${shape}${priority};`;
    }
  );
  if (cornerCache.size >= CORNER_CACHE_LIMIT) cornerCache.clear();
  cornerCache.set(css, out);
  return out;
}

export function buildSquircleCss(nativeCorners = '', options: SquircleCssOptions = {}): string {
  const scale = normalizeSquircleScale(options.scale);
  const [exponent, shape] = SHAPE_META[normalizeSquircleShape(options.shape)];
  return `@supports (corner-shape: squircle) {
  :root { --squircle-shape: ${shape}; --squircle-exponent: ${exponent}; --squircle-k: ${scale}; }
${nativeCorners}
}`;
}

const ROUND_STYLE_ATTRS = [
  '0px',
  '1px',
  '2px',
  '3px',
  '4px',
  '50%',
  '100%',
  '999px',
  '9999px',
  '10000px',
].flatMap((r) => [`[style*="border-radius:${r}"]`, `[style*="border-radius: ${r}"]`]);

export function buildHostCornerCss(
  scope: string,
  tokens: readonly string[],
  roundSelectors: string,
  options: HostCornerCssOptions = {}
): string {
  const lines = [
    `${scope} {`,
    ...tokens.map((n) => `  --woodfish-original${n}: var(${n});`),
    '}',
    `${scope} > * {`,
    ...tokens.map((n) => `  ${n}: ${scaleNativeLength(`var(--woodfish-original${n})`)};`),
    '}',
    `:where(${scope}, ${scope} *), :where(${scope} *)::before, :where(${scope} *)::after { corner-shape: var(--squircle-shape, round); }`,
    `${[roundSelectors, ...ROUND_STYLE_ATTRS].join(', ')} { --woodfish-native-shape: round; --squircle-shape: round; --squircle-exponent: 1; --squircle-k: 1; corner-shape: round; }`,
  ];
  if (options.extraCss) lines.push(options.extraCss);
  return buildSquircleCss(lines.join('\n'), options);
}

export function eligible(length: string): string {
  return `(1 - max(0, sign(5px - ${length}))) * max(0, sign(100px - ${length}))`;
}

export function scaleNativeLength(length: string): string {
  return `calc(${length} * (1 + (var(--squircle-k, 1) - 1) * ${eligible(length)}))`;
}
