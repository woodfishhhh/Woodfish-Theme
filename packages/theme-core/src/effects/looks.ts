export type PresetValues = Record<string, unknown>;

export type BuiltInPreset = {
  id: string;
  label: string;
  description: string;
  values: PresetValues;
};

export const PRESET_KEYS: string[] = (
  'overlay.hueShift overlay.lightnessDelta overlay.neutralChroma overlay.angle overlay.style ' +
  'syntaxGradient.enabled glow.enabled glow.intensity cursor.enabled cursor.animationDuration ' +
  'cursor.gradientStops cursor.borderRadius cursor.glow cursor.glowBlur cursor.glowOpacity ' +
  'glass.enabled glass.mode glass.blur glass.saturate glass.opacity glass.noise glass.borderRadius ' +
  'glass.targets glass.animations glass.reveal'
).split(' ');

const preset = (
  id: string,
  label: string,
  description: string,
  overrides: PresetValues = {}
): BuiltInPreset => ({
  id,
  label,
  description,
  values: { ...Object.fromEntries(PRESET_KEYS.map((k) => [k, null])), ...overrides },
});

export const BUILT_IN_PRESETS: BuiltInPreset[] = [
  preset('default', 'Woodfish 默认', '渐变 + 发光 + 彩色光标，恢复所有效果参数的默认值'),
  preset('soft', '柔和护眼', '更小的色相偏移与更弱的发光，适合长时间写代码', {
    'overlay.hueShift': 12,
    'overlay.lightnessDelta': 0.04,
    'glow.intensity': 0.55,
    'cursor.animationDuration': 14,
    'cursor.glowOpacity': 0.4,
  }),
  preset('neon', '霓虹全开', '加粗 + 1.6 倍的大光晕、更快的光标，加上毛玻璃与 Reveal 光效', {
    'overlay.style': 'classic',
    'overlay.hueShift': 36,
    'overlay.lightnessDelta': 0.09,
    'glow.intensity': 1.6,
    'cursor.animationDuration': 5,
    'glass.enabled': true,
    'glass.reveal': true,
  }),
  preset(
    'classic',
    '怀旧（5.x）',
    '回到 5.x 的样子：代码加粗、和文字同色的大光晕，渐变和彩虹光标照旧',
    { 'overlay.style': 'classic' }
  ),
  preset('glass', '毛玻璃', '保留默认代码效果，并为菜单、悬浮提示、命令面板等开启亚克力毛玻璃', {
    'glass.enabled': true,
    'glass.mode': 'acrylic',
  }),
  preset('focus', '专注模式', '只保留彩色光标，代码颜色交给当前主题', {
    'syntaxGradient.enabled': false,
    'glow.enabled': false,
  }),
  preset('performance', '性能优先', '保留渐变，关闭发光、光标尾迹和毛玻璃，适合低配电脑或高刷屏', {
    'glow.enabled': false,
    'cursor.glow': false,
    'glass.enabled': false,
  }),
];
