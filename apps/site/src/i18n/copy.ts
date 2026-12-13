import { Lang } from '../state/labState';

export interface SiteCopy {
  brandSub: string;
  heroTitle: string;
  heroDesc: string;
  shareBtn: string;
  shareCopied: string;
  resetBtn: string;
  langToggle: string;
  githubLabel: string;
  groupSignature: string;
  groupPopular: string;
  customThemeLabel: string;
  handTunedBadge: string;
  oklchDerivedBadge: string;
  hostVscode: string;
  hostCodex: string;
  hostNeovim: string;
  hostTerminal: string;
  compareAfter: string;
  compareSplit: string;
  compareBefore: string;
  beforeLabel: string;
  afterLabel: string;
  toggleGradient: string;
  toggleGlow: string;
  toggleSquircle: string;
  toggleBg: string;
  tabEffects: string;
  tabOklch: string;
  tabCustom: string;
  secGradientGlow: string;
  secSquircle: string;
  secBackground: string;
  secCaretStream: string;
  secUserCss: string;
  lblGlowIntensity: string;
  lblAngle: string;
  lblHueShift: string;
  lblLightnessDelta: string;
  lblNeutralChroma: string;
  lblSquircleScale: string;
  lblSquircleShape: string;
  shapeSquircle: string;
  shapeSoft: string;
  shapeStrong: string;
  shapeExtreme: string;
  squircleRoundLabel: string;
  squircleSmoothLabel: string;
  lblBgOpacity: string;
  lblBgMask: string;
  lblBgBlur: string;
  lblBgSaturate: string;
  lblCaretWidth: string;
  lblTrailLength: string;
  lblTrailStyle: string;
  trailBlock: string;
  trailLine: string;
  lblTrailFollow: string;
  lblRevealStyle: string;
  revealFade: string;
  revealBlur: string;
  revealGlow: string;
  lblParticles: string;
  copyCssBtn: string;
  copied: string;
  userCssHint: string;
  oklchIntro: string;
  fgContrastLabel: string;
  anchorHueLabel: string;
  engineModeLabel: string;
  customIntro: string;
  customPickersTitle: string;
  customJsonTitle: string;
  customJsonPlaceholder: string;
  applyJsonBtn: string;
  loadDarkModernBtn: string;
  loadSolarizedBtn: string;
  jsonApplied: (count: number) => string;
  jsonErrorEmpty: string;
  jsonErrorLarge: string;
  jsonErrorInvalid: string;
  jsonErrorNoColors: string;
  streamReplay: string;
  streamPause: string;
  streamResume: string;
  streamLiveHint: string;
  installSectionTitle: string;
  installSectionDesc: string;
  copySnippetBtn: string;
  openDocsBtn: string;
  presetNote: string;
  footerNote: string;
  pickerBg: string;
  pickerFg: string;
  pickerAccent: string;
  pickerKeyword: string;
  pickerFunc: string;
  pickerString: string;
  pickerType: string;
  pickerComment: string;
}

const ZH: SiteCopy = {
  brandSub: 'OKLCH 配色与特效实验室',
  heroTitle: '实时 OKLCH 渐变语法、发光、苹果圆角与流式特效',
  heroDesc:
    '直接由 @woodfish/theme-core 与 @woodfish/renderer-runtime 实时驱动：切换 17 套主题（含 Gemini 深浅双色）或粘贴任意 VS Code 主题 JSON，调节参数并一键导出 user.css 与多宿主配置。',
  shareBtn: '复制分享链接',
  shareCopied: '链接已复制',
  resetBtn: '恢复默认',
  langToggle: 'EN',
  githubLabel: 'GitHub',
  groupSignature: '7 套手调内置主题',
  groupPopular: '10 套收录热门主题',
  customThemeLabel: '自定义主题',
  handTunedBadge: '手调预设',
  oklchDerivedBadge: 'OKLCH 实时推演',
  hostVscode: 'VS Code',
  hostCodex: 'Codex AI 流式',
  hostNeovim: 'Neovim',
  hostTerminal: 'Terminal',
  compareAfter: '开启渐变发光',
  compareSplit: '左右对比',
  compareBefore: '原生平色',
  beforeLabel: '原生平色（关闭叠层）',
  afterLabel: 'Woodfish 渐变与发光',
  toggleGradient: '渐变',
  toggleGlow: '发光',
  toggleSquircle: '苹果圆角',
  toggleBg: '彩云背景',
  tabEffects: '特效调参',
  tabOklch: 'OKLCH / WCAG',
  tabCustom: '自定义主题',
  secGradientGlow: '渐变语法与发光',
  secSquircle: '苹果平滑圆角（Squircle）',
  secBackground: '毛玻璃窗口背景',
  secCaretStream: '彩虹光标、拖尾与流式吐字',
  secUserCss: 'user.css 实时变量片段',
  lblGlowIntensity: '发光强度',
  lblAngle: '渐变角度',
  lblHueShift: '色相偏移',
  lblLightnessDelta: '亮度变化',
  lblNeutralChroma: '中性色彩度',
  lblSquircleScale: '圆角倍率',
  lblSquircleShape: '曲率形状',
  shapeSquircle: '标准（2.0）',
  shapeSoft: '柔和（1.6）',
  shapeStrong: '强平滑（2.4）',
  shapeExtreme: '超平滑（3.0）',
  squircleRoundLabel: '原生圆角',
  squircleSmoothLabel: '苹果圆角',
  lblBgOpacity: '背景通透度',
  lblBgMask: '面板遮罩',
  lblBgBlur: '背景模糊',
  lblBgSaturate: '饱和度',
  lblCaretWidth: '光标宽度',
  lblTrailLength: '拖尾长度',
  lblTrailStyle: '拖尾样式',
  trailBlock: '实心带',
  trailLine: '四细线',
  lblTrailFollow: '拖尾跟随主题色',
  lblRevealStyle: '吐字显影',
  revealFade: '柔和淡入',
  revealBlur: '清晰聚焦',
  revealGlow: '微光浮现',
  lblParticles: '打字与吐字粒子',
  copyCssBtn: '复制 user.css',
  copied: '已复制',
  userCssHint: '粘贴至 %APPDATA%\\Woodfish\\effects\\user.css 保存即可热刷新生效。',
  oklchIntro: '每个语法角色实时计算 OKLCH 坐标、渐变停靠点与相对编辑区背景的 WCAG 对比度。',
  fgContrastLabel: '正文对比度',
  anchorHueLabel: '推导主色相',
  engineModeLabel: '梯度模式',
  customIntro: '拖动实时拾色器或粘贴任意 VS Code 主题 JSON / JSONC，引擎立即推演 OKLCH 渐变。',
  customPickersTitle: '实时色板拾取',
  customJsonTitle: '粘贴 VS Code 主题 JSON / JSONC',
  customJsonPlaceholder:
    '粘贴含 colors / tokenColors 的 VS Code 主题 JSON（支持 // 与 /* */ 注释）',
  applyJsonBtn: '解析并应用',
  loadDarkModernBtn: '载入 Dark Modern',
  loadSolarizedBtn: '载入 Solarized Light',
  jsonApplied: (count: number) => `已解析 ${count} 项配色并通过 OKLCH 引擎实时推演。`,
  jsonErrorEmpty: '请先输入或载入主题 JSON。',
  jsonErrorLarge: '输入超出 512 KB 上限，请精简后重试。',
  jsonErrorInvalid: 'JSON 语法无法解析，请检查括号与引号。',
  jsonErrorNoColors: '未检测到有效的颜色字段（colors / tokenColors）。',
  streamReplay: '重播吐字',
  streamPause: '暂停',
  streamResume: '继续',
  streamLiveHint: '零逐字 DOM 节点：直接追加文本节点并在共用画布绘制拖尾与粒子',
  installSectionTitle: '7 宿主一键安装与配置生成',
  installSectionDesc: '已自动填入当前选中主题与特效参数，选择你的工具直接复制使用。',
  copySnippetBtn: '复制配置',
  openDocsBtn: '查看文档',
  presetNote: '提示：7 套内置主题自带手调渐变，色相/亮度滑块用于非手调角色与其余主题。',
  footerNote: 'Woodfish Theme · 纯前端零后端驱动 · MIT + GPL-3.0',
  pickerBg: '背景色',
  pickerFg: '前景色',
  pickerAccent: '强调色',
  pickerKeyword: '关键字',
  pickerFunc: '函数',
  pickerString: '字符串',
  pickerType: '类型',
  pickerComment: '注释',
};

const EN: SiteCopy = {
  brandSub: 'OKLCH Palette & Effects Lab',
  heroTitle: 'Live OKLCH Syntax Gradients, Glow, Squircle Corners & Streaming Effects',
  heroDesc:
    'Driven directly by @woodfish/theme-core and @woodfish/renderer-runtime: switch all 17 palettes (including Gemini Dark/Light) or paste any VS Code theme JSON, tune every effect live, and copy user.css or host setup snippets.',
  shareBtn: 'Copy Share Link',
  shareCopied: 'Link Copied',
  resetBtn: 'Reset',
  langToggle: '中文',
  githubLabel: 'GitHub',
  groupSignature: '7 Hand-Tuned Built-In Themes',
  groupPopular: '10 Bundled Popular Themes',
  customThemeLabel: 'Custom Theme',
  handTunedBadge: 'Hand-Tuned Preset',
  oklchDerivedBadge: 'Live OKLCH Derivation',
  hostVscode: 'VS Code',
  hostCodex: 'Codex AI Stream',
  hostNeovim: 'Neovim',
  hostTerminal: 'Terminal',
  compareAfter: 'Gradient + Glow',
  compareSplit: 'Split Compare',
  compareBefore: 'Flat Native',
  beforeLabel: 'Native Flat Colors (Overlay Off)',
  afterLabel: 'Woodfish Gradient & Glow',
  toggleGradient: 'Gradient',
  toggleGlow: 'Glow',
  toggleSquircle: 'Squircle',
  toggleBg: 'Background',
  tabEffects: 'Effects',
  tabOklch: 'OKLCH / WCAG',
  tabCustom: 'Custom JSON',
  secGradientGlow: 'Syntax Gradient & Glow',
  secSquircle: 'Continuous Squircle Corners',
  secBackground: 'Frosted Window Background',
  secCaretStream: 'Rainbow Caret, Trail & Stream Reveal',
  secUserCss: 'Live user.css Variables',
  lblGlowIntensity: 'Glow Intensity',
  lblAngle: 'Gradient Angle',
  lblHueShift: 'Hue Shift',
  lblLightnessDelta: 'Lightness Delta',
  lblNeutralChroma: 'Neutral Chroma',
  lblSquircleScale: 'Corner Scale',
  lblSquircleShape: 'Curvature Shape',
  shapeSquircle: 'Standard (2.0)',
  shapeSoft: 'Soft (1.6)',
  shapeStrong: 'Strong (2.4)',
  shapeExtreme: 'Extreme (3.0)',
  squircleRoundLabel: 'Native Round',
  squircleSmoothLabel: 'Apple Squircle',
  lblBgOpacity: 'Image Opacity',
  lblBgMask: 'Panel Mask',
  lblBgBlur: 'Backdrop Blur',
  lblBgSaturate: 'Saturation',
  lblCaretWidth: 'Caret Width',
  lblTrailLength: 'Trail Length',
  lblTrailStyle: 'Trail Style',
  trailBlock: 'Solid Ribbon',
  trailLine: 'Four Lines',
  lblTrailFollow: 'Follow Theme Accent',
  lblRevealStyle: 'Stream Reveal',
  revealFade: 'Soft Fade',
  revealBlur: 'Crisp Focus',
  revealGlow: 'Subtle Glow',
  lblParticles: 'Typing & Stream Particles',
  copyCssBtn: 'Copy user.css',
  copied: 'Copied',
  userCssHint: 'Save into %APPDATA%\\Woodfish\\effects\\user.css for automatic hot reload.',
  oklchIntro:
    'Live OKLCH coordinates, gradient stops, and WCAG contrast ratio against editor background.',
  fgContrastLabel: 'Body Contrast',
  anchorHueLabel: 'Anchor Hue',
  engineModeLabel: 'Derivation Mode',
  customIntro:
    'Pick custom colors or paste any VS Code theme JSON/JSONC to run the live OKLCH engine.',
  customPickersTitle: 'Live Color Pickers',
  customJsonTitle: 'Paste VS Code Theme JSON / JSONC',
  customJsonPlaceholder: 'Paste VS Code theme JSON with colors / tokenColors (JSONC supported)',
  applyJsonBtn: 'Parse & Apply',
  loadDarkModernBtn: 'Load Dark Modern',
  loadSolarizedBtn: 'Load Solarized Light',
  jsonApplied: (count: number) => `Parsed ${count} entries and derived live OKLCH gradients.`,
  jsonErrorEmpty: 'Paste or load a theme JSON first.',
  jsonErrorLarge: 'Input exceeds 512 KB limit.',
  jsonErrorInvalid: 'Unable to parse JSON syntax. Check brackets and quotes.',
  jsonErrorNoColors: 'No valid color entries found in colors or tokenColors.',
  streamReplay: 'Replay Stream',
  streamPause: 'Pause',
  streamResume: 'Resume',
  streamLiveHint:
    'Zero per-character DOM spans: appends directly to a text node with shared canvas trail & particles',
  installSectionTitle: '7-Host Setup & Config Generator',
  installSectionDesc:
    'Automatically synchronized with your active theme and effect parameters. Pick a host and copy.',
  copySnippetBtn: 'Copy Config',
  openDocsBtn: 'Docs',
  presetNote:
    'Note: The 7 built-in themes use hand-tuned stops; hue/lightness sliders affect derived tokens and other themes.',
  footerNote: 'Woodfish Theme · Zero-Backend Client Engine · MIT + GPL-3.0',
  pickerBg: 'Background',
  pickerFg: 'Foreground',
  pickerAccent: 'Accent',
  pickerKeyword: 'Keyword',
  pickerFunc: 'Function',
  pickerString: 'String',
  pickerType: 'Type',
  pickerComment: 'Comment',
};

export function getCopy(lang: Lang): SiteCopy {
  return lang === 'en' ? EN : ZH;
}
