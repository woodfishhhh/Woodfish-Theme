import { WoodfishPalette } from '@woodfish/theme-core';
import { formatCssNumber } from '@woodfish/renderer-runtime';
import { InstallHostId, LabState, Lang } from '../state/labState';

export interface HostSetupConfig {
  id: InstallHostId;
  name: string;
  badge: string;
  summary: string;
  commandLabel: string;
  snippet: string;
  docsUrl: string;
}

function buildWeztermLua(palette: WoodfishPalette): string {
  const normal = palette.ansi
    .slice(0, 8)
    .map((c) => `'${c}'`)
    .join(', ');
  const bright = palette.ansi
    .slice(8, 16)
    .map((c) => `'${c}'`)
    .join(', ');
  return [
    `-- WezTerm (${palette.label})`,
    'config.colors = {',
    `  foreground = '${palette.ui.fg}',`,
    `  background = '${palette.ui.bg}',`,
    `  cursor_bg = '${palette.ui.accent}',`,
    `  cursor_fg = '${palette.ui.accentFg}',`,
    `  selection_bg = '${palette.ui.selection}',`,
    `  ansi = { ${normal} },`,
    `  brights = { ${bright} },`,
    '}',
  ].join('\n');
}

export function getHostSetupConfigs(
  state: LabState,
  palette: WoodfishPalette,
  lang: Lang
): HostSetupConfig[] {
  const themeId = palette.slug === 'custom' ? 'woodfish-dark' : `woodfish-${palette.slug}`;
  const themeLabel = palette.slug === 'custom' ? 'Woodfish Dark' : palette.label;
  const zh = lang === 'zh';

  const vscodeSettings = JSON.stringify(
    {
      'workbench.colorTheme': themeLabel,
      'woodfishTheme.syntaxGradient.enabled': state.gradient,
      'woodfishTheme.glow.enabled': state.glow,
      'woodfishTheme.glow.intensity': state.glowIntensity,
      'woodfishTheme.overlay.angle': state.angle,
      'woodfishTheme.overlay.hueShift': state.hueShift,
      'woodfishTheme.overlay.lightnessDelta': state.lightnessDelta,
      'woodfishTheme.overlay.neutralChroma': state.neutralChroma,
      'woodfishTheme.squircleCorners.enabled': state.squircle,
      'woodfishTheme.background.enabled': state.bg,
      'woodfishTheme.background.opacity': state.bgOpacity,
      'woodfishTheme.background.mask': state.bgMask,
      'woodfishTheme.background.blur': state.bgBlur,
    },
    null,
    2
  );

  return [
    {
      id: 'vscode',
      name: 'VS Code',
      badge: 'Marketplace',
      summary: zh
        ? '安装扩展后在 settings.json 应用当前配色与特效参数，重载窗口即生效。'
        : 'Install from VS Code Marketplace, apply the active parameters in settings.json, and reload.',
      commandLabel: zh ? 'CLI 安装 + settings.json' : 'CLI install + settings.json',
      snippet: `code --install-extension zhongjun.woodfish-theme\n\n# settings.json\n${vscodeSettings}`,
      docsUrl: 'https://marketplace.visualstudio.com/items?itemName=zhongjun.woodfish-theme',
    },
    {
      id: 'cursor',
      name: 'Cursor',
      badge: 'Open VSX',
      summary: zh
        ? 'Cursor / Kiro / Windsurf / Trae / VSCodium 均通过 Open VSX 安装同一扩展。'
        : 'Cursor, Kiro, Windsurf, Trae and VSCodium share the same extension via Open VSX.',
      commandLabel: zh ? 'Cursor CLI 安装命令' : 'Cursor CLI install',
      snippet: `cursor --install-extension zhongjun.woodfish-theme\n\n# ${zh ? '或在扩展面板搜索 "Woodfish Theme" 并选择' : 'Or search "Woodfish Theme" in Extensions and pick'}: ${themeLabel}`,
      docsUrl: 'https://open-vsx.org/extension/zhongjun/woodfish-theme',
    },
    {
      id: 'jetbrains',
      name: 'JetBrains',
      badge: 'Plugin',
      summary: zh
        ? '支持 IntelliJ IDEA / PyCharm / WebStorm / GoLand / CLion（2024.2+），内置 15 套配色、语法渐变、发光与苹果圆角。'
        : 'Supports IntelliJ IDEA, PyCharm, WebStorm, GoLand and CLion (2024.2+) with all 15 palettes and overlays.',
      commandLabel: zh ? '插件市场与主题路径' : 'Marketplace & theme path',
      snippet: zh
        ? `设置 → 插件 → 市场 → 搜索 "Woodfish Theme" 安装\n设置 → 外观与行为 → 外观 → 主题选择 "${themeLabel}"\n\n# 插件市场页面\nhttps://plugins.jetbrains.com/plugin/36347-woodfish-theme`
        : `Settings -> Plugins -> Marketplace -> search "Woodfish Theme"\nSettings -> Appearance & Behavior -> Theme -> "${themeLabel}"\n\n# JetBrains Marketplace\nhttps://plugins.jetbrains.com/plugin/36347-woodfish-theme`,
      docsUrl: 'https://plugins.jetbrains.com/plugin/36347-woodfish-theme',
    },
    {
      id: 'neovim',
      name: 'Neovim',
      badge: 'woodfish.nvim',
      summary: zh
        ? '适用于 Neovim 0.12，涵盖 Treesitter、LSP 语义高亮、诊断、Diff 与主流插件主题。'
        : 'Verified on Neovim 0.12 with Treesitter, LSP semantic tokens, diagnostics, diff and lualine support.',
      commandLabel: 'lazy.nvim',
      snippet: `-- lazy.nvim\n{\n  "woodfishhhh/woodfish.nvim",\n  lazy = false,\n  priority = 1000,\n  config = function()\n    require("woodfish").setup({ transparent = ${state.bg ? 'true' : 'false'} })\n    vim.cmd.colorscheme("${themeId}")\n  end,\n}`,
      docsUrl: 'https://github.com/woodfishhhh/woodfish.nvim',
    },
    {
      id: 'codex',
      name: 'Codex CLI',
      badge: 'Desktop',
      summary: zh
        ? '为 Codex 桌面端开启彩虹回复字、流式吐字光标与拖尾、流光侧栏环、毛玻璃与《彩云》背景。'
        : 'Enables rainbow replies, streaming cursor & trail, thread ring, frosted panels and background in Codex Desktop.',
      commandLabel: zh ? 'CLI 启用与刷新命令' : 'CLI enable & reload',
      snippet: [
        '# Install & enable logon daemon',
        'npx woodfish codex autostart on',
        'npx woodfish codex launch',
        '',
        '# Reload after editing %APPDATA%\\Woodfish\\effects\\user.css',
        'npx woodfish reload',
        `# Active tuning: squircle=${formatCssNumber(state.squircleScale)} (${state.squircleShape}), trail=${state.trailLength}`,
      ].join('\n'),
      docsUrl: 'https://github.com/woodfishhhh/Woodfish-Theme/blob/main/docs/agent-install.md',
    },
    {
      id: 'dsh',
      name: 'dsh',
      badge: 'Native Plugin',
      summary: zh
        ? 'DeepSeek Harness（dsh 0.2.2+）官方双端原生插件，内置全部 15 套主题、73 项实时滑块与全局苹果圆角。'
        : 'Official dual-face Cordis native plugin for DeepSeek Harness (dsh 0.2.2+) with 15 palettes and live controls.',
      commandLabel: zh ? 'dsh 插件安装命令' : 'dsh plugin install',
      snippet: `# Via Woodfish CLI\nnpx woodfish dsh install\n\n# Or via dsh CLI (web profile)\ndsh plugin --profile web add woodfish-dsh-plugin`,
      docsUrl: 'https://github.com/woodfishhhh/Woodfish-Theme/blob/main/docs/hosts/dsh-web.md',
    },
    {
      id: 'terminal',
      name: 'Ghostty & WezTerm',
      badge: 'Terminal',
      summary: zh
        ? 'Ghostty 直接加载内置主题文件；WezTerm 可直接复制下方由当前色板生成的 16 色配置。'
        : 'Load the theme file directly in Ghostty, or paste the generated 16-color WezTerm table below.',
      commandLabel: zh ? 'Ghostty + WezTerm 配置' : 'Ghostty + WezTerm config',
      snippet: `# Ghostty (~/.config/ghostty/config)\ntheme = ${themeId}\n\n${buildWeztermLua(palette)}`,
      docsUrl: 'https://github.com/woodfishhhh/Woodfish-Theme/tree/main/apps/terminal',
    },
  ];
}
