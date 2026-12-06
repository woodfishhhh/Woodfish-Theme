import { GradientPreset, PresetGradient, matchGradientPreset } from '../gradient/presets';

const makeGradient = (angle: number, stops: string): PresetGradient =>
  Object.freeze({ angle, stops: Object.freeze(stops.split(' ')) });

const PASTEL_RAINBOW = makeGradient(
  135,
  '#ffc1e0 #ffd5c6 #fff6c5 #e0ffc1 #bdffff #c3e1ff #d7c4ff #ffc0ff #ffc8e5'
);
const LIGHT_RAINBOW = makeGradient(
  135,
  '#a3214f #a8430f #806400 #3f7a12 #0a7a66 #16639f #5a3fb8 #8f2c9a #a3214f'
);

function buildPreset(
  slug: string,
  background: string,
  foreground: string,
  pairs: readonly (readonly [string, string])[],
  fgRainbow: PresetGradient = PASTEL_RAINBOW
): GradientPreset {
  const tokens: Record<string, PresetGradient> = { [foreground]: fgRainbow };
  for (const [key, stops] of pairs) tokens[key] = makeGradient(45, stops);
  return { slug, background, foreground, tokens };
}

/** Hand-tuned gradients of every built-in theme (Woodfish Dark keeps the 5.x Bearded tuning). */
export const GRADIENT_PRESETS: readonly GradientPreset[] = /* @__PURE__ */ Object.freeze([
  buildPreset('dark', '#1C2433', '#D0D7E4', [
    ['#EACD61', '#eacd61 #ea618e'],
    ['#69C3FF', '#00d4ff #1a94ff'],
    ['#3CEC85', '#00ff04 #00ff99'],
    ['#B78AFF', '#b78aff #f644ff'],
    ['#FF955C', '#ff9900 #eaff00'],
    ['#22ECDB', '#22ecdb #00bbff'],
    ['#FF738A', '#ff738a #ff7349'],
  ]),
  buildPreset('dracula', '#282A36', '#F8F8F2', [
    ['#FF79C6', '#ff79c6 #cc6dff'],
    ['#50FA7B', '#50fa7b #00ffb3'],
    ['#8BE9FD', '#8be9fd #3daeff'],
    ['#F1FA8C', '#f1fa8c #b4ff5c'],
    ['#BD93F9', '#bd93f9 #f650ff'],
    ['#FFB86C', '#ffb86c #ffe14d'],
  ]),
  buildPreset('black', '#000000', '#E6E6E6', [
    ['#EA618E', '#ea618e #ff8a4c'],
    ['#EACD61', '#eacd61 #ea618e'],
    ['#B78AFF', '#b78aff #f644ff'],
    ['#22ECDB', '#22ecdb #00bbff'],
    ['#3CEC85', '#00ff04 #00ff99'],
    ['#61AFEA', '#00d4ff #1a94ff'],
    ['#FF9E64', '#ff9900 #eaff00'],
    ['#D9C9A3', '#d9c9a3 #ffbf73'],
    ['#C79BFF', '#c79bff #ff7ae0'],
    ['#F28AAA', '#f28aaa #ff9f7a'],
    ['#7EE0D4', '#7ee0d4 #5cb8ff'],
  ]),
  buildPreset('neon', '#0D0B1E', '#E8E3FF', [
    ['#FF2E97', '#ff2e97 #ff6a3d'],
    ['#B967FF', '#b967ff #ff3df2'],
    ['#00E5FF', '#00e5ff #7b70ff'],
    ['#01FFC3', '#01ffc3 #00f0ff'],
    ['#B8FF5A', '#b8ff5a #28ff9a'],
    ['#FF9E3D', '#ff9e3d #ffe63d'],
    ['#FFE66D', '#ffe66d #ff5ca8'],
    ['#8EC5FF', '#8ec5ff #b07dff'],
    ['#FF6AD5', '#ff6ad5 #ff5470'],
    ['#7DF9FF', '#7df9ff #4dafff'],
  ]),
  buildPreset(
    'light',
    '#FBFAF7',
    '#24292F',
    [
      ['#B4235A', '#b4235a #c43a12'],
      ['#7B3FC4', '#7b3fc4 #b0249e'],
      ['#1F5FBF', '#1f5fbf #5b3fd6'],
      ['#0B7568', '#0b7568 #0a6aa8'],
      ['#3B7A1C', '#3b7a1c #0b7a4a'],
      ['#A04F00', '#a04f00 #c0331a'],
      ['#8A6200', '#8a6200 #6a7400'],
      ['#2B3A67', '#2b3a67 #3b2a8a'],
      ['#0A6A8A', '#0a6a8a #1f4fc4'],
      ['#9B2F94', '#9b2f94 #c0265a'],
      ['#5F4BB6', '#5f4bb6 #8f2fb8'],
    ],
    LIGHT_RAINBOW
  ),
]);

/** The preset of a palette slug, or `null` for themes without one. */
export function findGradientPreset(slug: string | null | undefined): GradientPreset | null {
  return GRADIENT_PRESETS.find((preset) => preset.slug === slug) ?? null;
}

/** The built-in theme with this editor background and foreground, if any. */
export function detectGradientPreset(
  background: string,
  foreground: string
): GradientPreset | null {
  return matchGradientPreset(GRADIENT_PRESETS, background, foreground);
}
