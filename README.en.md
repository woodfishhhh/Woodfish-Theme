# Woodfish Theme

> English | [中文](README.md)

[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/zhongjun.woodfish-theme?label=Marketplace&color=69C3FF)](https://marketplace.visualstudio.com/items?itemName=zhongjun.woodfish-theme)
[![Open VSX](https://img.shields.io/open-vsx/v/zhongjun/woodfish-theme?label=Open%20VSX&color=C160EF)](https://open-vsx.org/extension/zhongjun/woodfish-theme)
[![License](https://img.shields.io/badge/license-MIT%20%2B%20GPL--3.0-green.svg)](apps/vscode-extension/THIRD_PARTY_NOTICES.md)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.74.0-blue.svg)](https://code.visualstudio.com/)

![Woodfish Dark: gradient syntax and glow](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/hero.png)

Woodfish Theme adds gradients and glow to code, plus a rainbow cursor and frosted glass. Its seven bundled themes (including Gemini Dark and Gemini Light) each come with hand-tuned gradients; on any other color theme the gradients are derived by the same rules. It works in VS Code, Cursor, Kiro, Windsurf, Trae and VSCodium.

Every picture on this page is rendered by the extension's own code: the code pictures by [render-readme-images.js](apps/vscode-extension/scripts/render-readme-images.js), the effect gallery and the popular themes by [render-readme-effects.js](apps/vscode-extension/scripts/promo/render-readme-effects.js) (the promo video's frame-by-frame renderer; animations are WebP). Only the Codex settings page is a real screenshot.

> The extension UI is in Chinese. Command names below are given in Chinese with an English gloss.

## Preview

**Woodfish Dark**: Bearded Theme Arc colors with the hand-written 5.x gradients.

![Woodfish Dark](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/theme-dark.png)

**Woodfish Dracula**: the official Dracula colors, keywords running pink into purple.

![Woodfish Dracula](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/theme-dracula.png)

**Woodfish Black**: pure black for OLED screens.

![Woodfish Black](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/theme-black.png)

**Woodfish Neon**: neon on deep purple.

![Woodfish Neon](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/theme-neon.png)

**Woodfish Light**: warm white; gradients go deeper and the glow is a light tint of each hue.

![Woodfish Light](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/theme-light.png)

**Woodfish Gemini Dark**: soft layered dark surfaces (`#131314` / `#1E1F20` / `#282A2C`) paired with restrained blue-violet accents (`#8AB4F8` / `#C58AF9`) and WCAG-verified contrast; automatically links to the local progressive sans & monospace font stack in Codex and dsh.

**Woodfish Gemini Light**: crisp white and misty blue-grey surfaces (`#FFFFFF` / `#F0F4F9` / `#E9EEF6`) with accessible Gemini blue-violet accents (`#0B57D0` / `#7B42BC`), paired with the same local progressive typography stack.

**Any other theme**: VS Code's own Dark Modern as it ships (left) and with Woodfish (right).

| Dark Modern | With Woodfish |
|---|---|
| ![Dark Modern](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/any-theme-before.png) | ![Dark Modern with Woodfish](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/any-theme-after.png) |

**Glow**, off and on:

| Gradient only | Gradient + glow |
|---|---|
| ![Glow off](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/glow-off.png) | ![Glow on](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/glow-on.png) |

**Rainbow cursor**: its colors cycle; these are six moments of one cycle.

<img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/cursor.png" width="40%" alt="Six moments of the rainbow cursor's color cycle">

**Frosted glass** on the suggest list (opacity 0.5, 14px blur):

![Frosted glass](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/glass.png)

## Effects at a glance

One focused picture per effect; moving effects are short animations. In the Codex desktop app the effects are on once Woodfish is installed (see [Codex desktop app](#codex-desktop-app); one sentence lets your AI install it); **Settings → Appearance → Woodfish 外观** toggles each one and exposes all of its parameters. To change only a color, size or speed, add one CSS variable to `user.css` in the effects folder (`%APPDATA%\Woodfish\effects`); the folder's `README.md` lists every variable.

<table>
  <tr>
    <td width="48%"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-rainbow-reply.webp" alt="Assistant replies in Codex drawn in a rainbow gradient"></td>
    <td><b>Rainbow replies</b> · Codex<br>The assistant's reply text is a rainbow gradient tuned to the current theme. Pure CSS, so streaming and very long threads cost no extra frame time.<br><sub>Effect <code>rainbow-text</code>; strength and angle: <code>--woodfish-rainbow-text-strength</code>, <code>--woodfish-rainbow-text-angle</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-stream.webp" alt="A rainbow cursor, a trail and sparks at the end of a streaming reply"></td>
    <td><b>Streaming cursor, trail and fade-in</b> · Codex<br>While the AI writes, a rainbow cursor leads the text with a band trailing behind it, new characters fade in and a few sparks fly. Your typing and the AI's streaming trigger the same effects.<br><sub>Effects <code>stream-cursor</code>, <code>caret-trail</code>, <code>text-reveal</code>; e.g. <code>--woodfish-caret-trail-color: #ff4d4f;</code>, <code>--woodfish-text-reveal-style: blur;</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-thread-ring.webp" alt="The selected sidebar thread wears a turning seven-color ring"></td>
    <td><b>Selected-thread ring</b> · Codex<br>The selected thread in the sidebar wears a slowly turning seven-color ring with a soft halo; running threads glow more faintly.<br><sub>Effect <code>thread-ring</code>; seconds per turn and halo: <code>--woodfish-thread-ring-turn-seconds</code>, <code>--woodfish-thread-ring-halo</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-glass.webp" alt="The composer's slash menu is frosted glass over the rainbow reply"></td>
    <td><b>Frosted menus</b> · Codex<br>Menus, the <code>/</code> command list and dialogs are frosted glass that fades in, with the content behind them showing through. For VS Code see <a href="#preview">Preview</a>.<br><sub>Effect <code>glass</code>; blur and opacity: <code>--woodfish-glass-blur</code>, <code>--woodfish-glass-opacity</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-background-off.webp" alt="Codex without a background"><br><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-background-on.webp" alt="Codex with 《彩云》 under the window"></td>
    <td><b>Window background 《彩云》</b> · Codex and VS Code<br>A picture or local video under the whole window, with a frosted sidebar and composer; text stays crisp (top: off, bottom: on). The default is 《彩云》; use your own image, or in the Codex desktop app import a local MP4, WebM, MOV, or MKV video up to 216 MiB—streamed via disk file references, looped muted, and paused automatically when the window loses focus or is hidden to save power (configurable in settings).<br><sub>Codex: upload in Settings → Appearance → Woodfish, or <code>woodfish codex background set &lt;picture-or-video&gt;</code>; VS Code: run 设置背景图片 (set background picture). Strength: <code>--woodfish-background-opacity</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-caret-trail.webp" alt="Home and End make the rainbow caret drag a band across the line"></td>
    <td><b>Composer caret and caret trail</b> · Codex<br>The composer gets the same 6px rainbow caret as VS Code; whenever the caret jumps (Home, End, a click) it drags a band behind it, drawn like the VS Code Animations extension.<br><sub>Effects <code>caret</code>, <code>caret-trail</code>; width, length, color: <code>--woodfish-caret-width</code>, <code>--woodfish-caret-trail-length</code>, <code>--woodfish-caret-trail-color</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-typing-particles.webp" alt="Theme-colored sparks while typing in the composer"></td>
    <td><b>Typing particles</b> · Codex and VS Code<br>Typing and AI streaming throw a burst of theme-colored sparks from the caret; no shake, no combo counter, and fast streams are rate-limited.<br><sub>Effect <code>typing-particles</code>; count, size, colors: <code>--woodfish-typing-particles-count</code>, <code>--woodfish-typing-particles-size</code>, <code>--woodfish-typing-particles-colors: rainbow;</code> (in VS Code: <code>woodfishTheme.typingParticles.*</code>)</sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-ask-codex.webp" alt="Asking Codex to make the typing particles gold; it writes three lines of user.css"></td>
    <td><b>Ask Codex to change an effect</b><br>The effects folder carries an <code>AGENTS.md</code> written for AIs. Tell Codex or Claude “make the typing particles gold and a bit bigger” and it finds the effect, changes variables in <code>user.css</code> first (parameters or code only when needed), and the change reloads by itself.<br><sub>The guide: <code>%APPDATA%\Woodfish\effects\AGENTS.md</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-user-css-gold.webp" alt="After the user.css change, typing throws bigger gold sparks"></td>
    <td><b>One line of <code>user.css</code></b><br>Every effect parameter is a CSS variable, <code>--woodfish-&lt;effect&gt;-&lt;param&gt;</code>. Put it in the effects folder's <code>user.css</code>: it applies a second or two after saving, survives upgrades, and canvas effects such as trails and particles follow it too. The picture shows the three lines from the row above.<br><sub>The Codex settings page has 打开 user.css (open) and 恢复默认 (reset); the variable list is in the effects folder's <code>README.md</code></sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-settings.webp" alt="Woodfish 外观 in Codex settings: theme cards and effect plugins"></td>
    <td><b>Woodfish 外观 in Codex settings</b><br>Settings → Appearance gains a section: pick a dark and a light theme (17 in total, one click recolors the whole window), switch font presets and Performance mode, one switch per effect, 参数 (parameters) for every slider and color picker, and 刷新效果 (reload effects) / 全部恢复默认 (reset all) at the top.<br><sub>This one is a real screenshot (Codex 26.1013, 2026-11-14)</sub></td>
  </tr>
  <tr>
    <td><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/vscode-effects.webp" alt="Caret trail and typing particles while typing in VS Code"></td>
    <td><b>The same effects in VS Code</b><br>The caret trail and typing particles exist in VS Code too, off by default. Both editors share one effects folder, so a change shows up in both.<br><sub>Turn on <code>woodfishTheme.caretTrail.enabled</code> and <code>woodfishTheme.typingParticles.enabled</code></sub></td>
  </tr>
</table>

## What's new in 7.2

- **Hand-tuned gradients are back**: `Woodfish Dark` restores the hand-written 5.x colors; `Dracula`, `Black`, `Neon` and `Light` are tuned the same way.
- **Better gradients on every other theme**: the derivation follows the same rules, with more vivid ends and a soft rainbow on plain text.
- **Long names and paragraphs no longer break**: VS Code shows a word longer than 50 characters as several pieces, and each piece used to get its own gradient, so colors restarted every 50 characters (most visible in Markdown). It is one gradient now:

  Before 7.2 the rainbow starts over at `and`:

  ![Before 7.2: the rainbow restarts at the 50th character](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/long-before.png)

  7.2, one rainbow across the line:

  ![7.2: one rainbow across the line](https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/long-after.png)

- **Light themes glow in a light color**: the glow used to be the dark text color, which looked like a shadow.

<details>
<summary><strong>What's new in 7.0</strong></summary>

- **Cursor, Kiro, Windsurf, Trae and VSCodium support**: install the same extension from their extension panel (Open VSX).
- **Frosted glass is back**: menus, hovers, suggestions, the command palette, notifications and 7 more surfaces, in a plain blur or an acrylic finish, with a Reveal highlight and entry animations. Cooperates with VS Code 1.143's native frosted glass.
- **System window transparency (experimental)**: macOS vibrancy, Windows 11 acrylic / mica.
- **Three new themes**: `Woodfish Black` (pure black), `Woodfish Neon` (neon) and `Woodfish Light`.
- **Presets and cursor palettes**: 6 built-in presets plus your own; 8 cursor palettes plus custom colors.
- **Uninstalling restores everything**: no more effects left behind after removing the extension.
- **Actionable errors and diagnostics**: write failures explain what to do on each OS; one command copies a diagnostics report for issues.
- **Getting-started walkthrough** on the Welcome page.

</details>

## Installation

- **VS Code**: install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=zhongjun.woodfish-theme).
- **Cursor, Kiro, Windsurf, Trae, VSCodium**: search for `Woodfish Theme` in the extension panel (served from [Open VSX](https://open-vsx.org/extension/zhongjun/woodfish-theme)).
- **Let your AI install it**: send it "Run `code --install-extension zhongjun.woodfish-theme` to install Woodfish Theme for me." (use `cursor` instead of `code` for Cursor, and so on).
- **VSIX**: download it from [GitHub Release 8.7.0](https://github.com/woodfishhhh/Woodfish-Theme/releases/tag/v8.7.0), then run `code --install-extension woodfish-theme-8.7.0.vsix` (use `cursor`, `kiro`, … for other editors).

Pick any color theme, then click **重新加载窗口** (Reload Window) when prompted. The overlay is on by default and never switches your color theme. Click `Woodfish ...` in the status bar for the feature menu.

## Supported editors and tools

| Editor | Based on VS Code | Install from | Tested |
|---|---|---|---|
| VS Code | 1.74+ | VS Code Marketplace | ✅ 1.143 |
| Cursor | 1.128 | Open VSX | ✅ 3.27 |
| VSCodium | 1.143 | Open VSX | ✅ 1.143 |
| Kiro | 1.131 | Open VSX | Package layout verified |
| Windsurf / Devin | 1.126 | Open VSX | Package layout verified |
| Trae / Trae CN | 1.107 | Open VSX | Package layout verified |
| Ghostty, Windows Terminal, bat, Yazi, Starship, lsd, zsh-syntax-highlighting | Independent of VS Code | [Terminal colors and setup](./apps/terminal/README.md) | Color schemes only |
| Neovim 0.12 | Independent of VS Code | [woodfish.nvim](https://github.com/woodfishhhh/woodfish.nvim) ([notes](./apps/neovim/README.md)) | 17 color schemes, loaded headless and compared with VS Code character by character |
| JetBrains IDEs (IntelliJ IDEA, PyCharm, WebStorm, GoLand, CLion and others, 2024.2+) | Independent of VS Code | [Marketplace](https://plugins.jetbrains.com/plugin/36347-woodfish-theme): Settings → Plugins → Marketplace, search for `Woodfish Theme` and install. Or download `woodfish-theme-jetbrains-8.7.0.zip` from the [GitHub Release](https://github.com/woodfishhhh/Woodfish-Theme/releases/tag/v8.7.0), open Settings → Plugins → the gear icon → Install Plugin from Disk…, pick the zip. Then choose a Woodfish theme under Settings → Appearance & Behavior → Appearance ([notes](./apps/jetbrains/README.md)) | 17 color schemes plus VS Code-aligned syntax gradients, glow, rainbow caret, input effects, editor backgrounds and rounded corners; compared with VS Code token by token in IntelliJ IDEA and PyCharm ([comparison](./docs/hosts/jetbrains-colors.md)) |

"Package layout verified" means the workbench path, CSP, checksums and main-process format in the editor's installer were checked and match the editors that were tested end to end. Remote SSH, WSL and dev containers work too, because Woodfish always runs on the local UI side.

## Effect layers and status bar

| Mark | Layer |
|---|---|
| `A` | Gradient syntax |
| `G` | Text glow |
| `C` | Rainbow cursor |
| `F` | Frosted glass |

`on` means the overlay is installed, `paused` means effects are enabled but the injected payload is missing (run **修复 Woodfish 注入** / Repair), and `off` means the overlay or every effect is disabled.

> [!IMPORTANT]
> Effects are applied by patching the editor's own `workbench.html`, so a window reload is needed after changes. Writes are validated and atomic, with hashed, version-aware backups. Editor updates overwrite the file; run **修复 Woodfish 注入** (Repair) if effects disappear.

## Commands

Search for `Woodfish` in the command palette:

| Command | Purpose |
|---|---|
| 打开 Woodfish 功能菜单 | Feature menu (also the status bar entry) |
| 开启 / 关闭 Woodfish 通用叠层 | Turn the whole overlay on / off |
| 开启/关闭 Woodfish 彩色字体 / 发光字体 | Toggle gradient syntax / glow |
| 开启/关闭彩色光标, 选择彩色光标配色 | Toggle the rainbow cursor, pick a palette |
| 开启/关闭 Woodfish 毛玻璃 | Toggle frosted glass |
| 开启/关闭系统级透明窗口（实验） | Toggle system window transparency |
| 设置背景图片 | Window background: your own picture, the default 《彩云》 or its gradient |
| 选择效果预设, 将当前效果保存为预设 | Apply / save presets |
| 刷新效果 (`Ctrl+Alt+R`), 打开效果文件夹 | Reload the effect plugins without reloading the window, open their folder |
| 修复 Woodfish 注入 | Repair after an editor update |
| 生成 Woodfish 诊断信息 | Copy a diagnostics report |
| 彻底停用 Woodfish 叠层 | Remove every injection, backup and hook |

## Configuration

All settings live under `woodfishTheme.`. In the Settings UI they are grouped into switches, colored text, glow, colored cursor, frosted glass, transparent window (experimental) and advanced, with every effect switch at the top:

```json
{
  "woodfishTheme.overlay.hueShift": 24,
  "woodfishTheme.overlay.lightnessDelta": 0.06,
  "woodfishTheme.glow.intensity": 0.8,
  "woodfishTheme.cursor.gradientStops": ["#ff2d95", "#ffd700", "#00ffff"],
  "woodfishTheme.glass.enabled": true,
  "woodfishTheme.glass.mode": "acrylic"
}
```

**Squircle corners** are on by default. To restore the original corners, turn off `woodfishTheme.squircleCorners.enabled` in VS Code, or toggle and tune scale, shape and hardcoded-radius scanning under **Woodfish Appearance** in Codex and **Settings → Woodfish** in DeepSeek Harness (dsh). Buttons, cards, menus and dialogs use smooth corners. Avatars, pill buttons and corners below 5px keep their original geometry.

### Effect plugins

A caret trail (drawn like the VS Code Animations extension: a single-color band, length 12) and typing particles (theme-colored sparks like Power Mode, no shake or combo counter) are pluggable effects under `woodfishTheme.caretTrail.*` and `woodfishTheme.typingParticles.*`, off by default. Each effect is a folder in `%APPDATA%\Woodfish\effects` (`~/Library/Application Support/Woodfish/effects` on macOS) whose `effect.js` you, or an AI following the folder's `AGENTS.md`, can edit; new folders become new effects. Changes reload by themselves, or run **刷新效果** (`Ctrl+Alt+R`) — no window reload. The Codex app uses the same folder. To change only colors, sizes or lengths, add a CSS variable to `user.css` in the same folder, e.g. `:root { --woodfish-caret-trail-color: #ff4d4f; }`; it loads last, wins over everything else and survives upgrades. The folder's `README.md` lists every variable.

## Troubleshooting

- **"Permission denied" on macOS**: if you started the editor from a terminal (`code .`, `cursor .`), macOS attributes the write to the terminal. Quit the editor completely, open it from the Dock and run Repair. Otherwise allow the editor under System Settings → Privacy & Security → App Management.
- **Windows**: for installs under `Program Files`, run the editor once as administrator, or use the user installer.
- **Linux**: Snap and Flatpak installs are read-only and cannot be patched; use the official `.deb`, `.rpm` or `.tar.gz`.
- **"Your installation appears to be corrupt"**: shown until the editor is fully quit after Woodfish changes `workbench.html`; reloading the window is not enough.
- **Reporting a bug**: run **生成 Woodfish 诊断信息** and paste the report into an [issue](https://github.com/woodfishhhh/Woodfish-Theme/issues).

To restore everything, uninstall the extension and fully restart the editor, or run **彻底停用 Woodfish 叠层** first for an immediate cleanup. If you turned Woodfish on for Codex from this extension, uninstalling it also removes the Codex effects, the logon task and the “Woodfish Codex” Start menu entry, The effect files Woodfish shipped into `%APPDATA%\Woodfish\effects` are deleted too; files you wrote or changed stay (and everything stays while the `woodfish` CLI is still installed). Codex appearance settings and uploaded background pictures remain in `%APPDATA%\Woodfish`; delete that folder if you don't need them. Your `settings.json` is never touched.

## Known limitations

- The minimap is drawn on a canvas and cannot receive gradients.
- Web editors and the remote server side cannot be patched.
- **JetBrains IDEs (including CLion)** have 17 Woodfish color themes along with VS Code-aligned syntax gradients, glow, a rainbow caret, caret trails, typing particles, editor backgrounds and rounded corners, available through the Marketplace and GitHub Releases. [Installation and settings](./apps/jetbrains/README.md)
- Visual Studio is not based on VS Code and is not supported.
- Screenshot extensions such as CodeSnap do not capture Woodfish effects.

## Codex desktop app

Woodfish can give the OpenAI Codex desktop app the same colors and effects: rainbow reply text, the streaming cursor and its trail, the ring around the selected thread, frosted glass, and the 《彩云》 or local video background (see [Effects at a glance](#effects-at-a-glance)).

On Windows 10 / 11, Woodfish supports the official **ChatGPT app with Codex** installed through the [Microsoft Store](https://apps.microsoft.com/detail/9PLM9XGG6VKS), the Windows installer on OpenAI's site, `winget install 9PLM9XGG6VKS -s msstore`, or the [official offline MSIX](https://learn.chatgpt.com/codex/enterprise/windows-deployment). ChatGPT Classic, browser/PWA versions, Codex CLI, and unpacked copies without MSIX registration are not supported.

**Let your AI install it**: send this sentence to the AI you use (Codex, Claude Code, Cursor, …). It installs Woodfish and keeps the effects on after Codex restarts, updates and reboots, and stops to ask you wherever a decision is yours (accepting the debugging-port risk, restarting Codex).

```text
Read https://github.com/woodfishhhh/Woodfish-Theme/blob/main/docs/agent-install.md and follow it to install Woodfish for my Codex app.
```

If the AI cannot open GitHub, use `https://cdn.jsdelivr.net/gh/woodfishhhh/Woodfish-Theme@main/docs/agent-install.md` instead.

**Install it yourself** in three steps:

1. Either:
   - **With VS Code**: install this extension, press `Ctrl+Shift+P` and run **Woodfish Theme: 为 Codex 启用 Woodfish** (turn on Woodfish for Codex).
   - **Without VS Code**: download `woodfish.exe` from the [GitHub Release](https://github.com/woodfishhhh/Woodfish-Theme/releases/latest) and double-click it. It is unsigned, so if Windows says "Windows protected your PC", click "More info", then "Run anyway".
2. Read the notice about the debugging port and accept it (type `yes` in the exe). If Codex is open, you are asked whether it may be restarted.
3. Codex opens again with the effects. When the exe finally asks whether to restore the effects after signing in to Windows, type `y` (the VS Code command turns this on by itself); from then on the effects come back after Codex restarts, app updates and reboots.

**Once installed**

<img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/codex-settings.webp" width="60%" alt="Woodfish 外观 in Codex's settings: dark and light theme cards and the effect plugins">

- **Themes, typography and performance preset**: Codex **Settings → Appearance → Woodfish 外观**. Click any of the 17 themes (including Gemini Dark and Gemini Light), choose a local progressive font preset (Follow theme / Gemini sans / Host default), or switch to one-click **Performance mode** for smooth scrolling on Windows 10 and integrated GPUs while keeping palettes, typography and squircle corners. Every effect also keeps its own switch and parameters.
- **Wallpaper Engine Workshop backgrounds**: Windows automatically discovers Steam and scans downloaded Workshop images and videos only after you explicitly enable the feature in the appearance panel (`workshopEnabled: true`). It defaults to `false`: no Steam probing, scanning, or Workshop media reads. Validated JPG, PNG and static WebP images and the existing MP4, WebM, MOV and MKV video formats are supported. Steam originals are referenced read-only, never copied or deleted; missing files temporarily fall back to the default without rewriting the saved selection. Workshop videos stream from disk with no file-size cap (manual imports remain limited to 216 MiB); decoding and performance depend on codecs and resolution. Scenes require a separately built local renderer. Web and Application wallpapers are not supported. See the [desktop tool guide](apps/cli/README.md) (Chinese).
- **Let an AI change an effect**: tell Codex or Claude "make the typing particles gold; the effects folder is %APPDATA%\Woodfish\effects". It follows the folder's `AGENTS.md`, which is written for AIs, and reloads the effect.
- **Turn off or uninstall**: in VS Code run **为 Codex 停用 Woodfish** (turn off) or **从 Codex 卸载 Woodfish** (uninstall). With the exe, open a terminal in the folder that holds `woodfish.exe`: `.\woodfish.exe codex autostart off`, then `.\woodfish.exe codex stop-inject` turns it off; `.\woodfish.exe codex uninstall` undoes everything. Restart Codex once afterwards to close the debugging port.
- **Your Codex stays yours**: Woodfish never modifies Codex's installation and never changes, replaces or deletes your Codex shortcuts in the Start menu, on the desktop or on the taskbar. A Codex opened from them is restarted with the effects before its window appears, so the window shows up two or three seconds later; to skip that, `woodfish codex shortcut` (also a button on VS Code's success message) adds a separate Start menu entry "Woodfish Codex" that starts it with the effects directly.

The native palette that opens no debugging port, the Codex++ user script, every command and the effect plugins in detail: [apps/cli/README.md](apps/cli/README.md) (Chinese).

DeepSeek Harness (`dsh 0.2.2+`, supporting both `dsh web` and `dsh desktop`) ships as an official native dual-face plugin (`woodfish-dsh-plugin`), with no browser extension required: all 17 dark/light themes (including Gemini Dark/Light with local progressive typography), one-click smooth scroll performance mode, custom background uploads, intrusive squircle corners, and all 12 effects (rainbow caret and trail, typing particles, streaming cursor and fade-in, rainbow reply text, selected-session ring, 《彩云》 window background with frosted panels, frosted menus, code and diff gradients), with every parameter and `user.css` editable live inside dsh's native **Settings → Woodfish** tab and persisted through dsh's native settings. Install with `woodfish dsh install` or `dsh plugin --profile web add woodfish-dsh-plugin`. See [docs/hosts/dsh-web.md](docs/hosts/dsh-web.md) (Chinese).

## Bundled popular themes

Besides the seven Woodfish themes, the extension ships ten popular MIT-licensed themes unmodified, labelled `Woodfish …`: One Dark Pro, Tokyo Night, Catppuccin Mocha and Latte, Nord, GitHub Dark and Light, Night Owl, Ayu Mirage and Gruvbox Dark. Their gradients and glow are derived from each theme's own colors. Sources and licenses are listed in [THIRD_PARTY_NOTICES](apps/vscode-extension/THIRD_PARTY_NOTICES.md).

<table>
  <tr>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-onedark.webp" alt="Woodfish One Dark Pro"><br><sub>Woodfish One Dark Pro</sub></td>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-tokyonight.webp" alt="Woodfish Tokyo Night"><br><sub>Woodfish Tokyo Night</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-catppuccin-mocha.webp" alt="Woodfish Catppuccin Mocha"><br><sub>Woodfish Catppuccin Mocha</sub></td>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-catppuccin-latte.webp" alt="Woodfish Catppuccin Latte"><br><sub>Woodfish Catppuccin Latte</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-nord.webp" alt="Woodfish Nord"><br><sub>Woodfish Nord</sub></td>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-github-dark.webp" alt="Woodfish GitHub Dark"><br><sub>Woodfish GitHub Dark</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-github-light.webp" alt="Woodfish GitHub Light"><br><sub>Woodfish GitHub Light</sub></td>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-nightowl.webp" alt="Woodfish Night Owl"><br><sub>Woodfish Night Owl</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-ayu-mirage.webp" alt="Woodfish Ayu Mirage"><br><sub>Woodfish Ayu Mirage</sub></td>
    <td width="50%" align="center"><img src="https://github.com/woodfishhhh/Woodfish-Theme/raw/v8.7.0/assets/readme/effects/theme-gruvbox-dark.webp" alt="Woodfish Gruvbox Dark"><br><sub>Woodfish Gruvbox Dark</sub></td>
  </tr>
</table>

## Development

```bash
pnpm install
pnpm verify
pnpm test:integration
pnpm package
```

The repository is a pnpm workspace monorepo; run the commands above from the root. The VS Code extension lives in `apps/vscode-extension/`, and the host-agnostic color math, gradient derivation, hand-tuned presets, palettes and effect parameters live in `packages/theme-core/` (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)). Themes are generated by `apps/vscode-extension/scripts/generate-themes.js`; the workbench renderer script is built from `apps/vscode-extension/browser/`, and injected CSS lives in `apps/vscode-extension/themes/shared/`. Publishing to Open VSX requires the `OVSX_PAT` environment variable.

### Project structure

- `apps/vscode-extension/`: the VS Code extension.
- `apps/chatgpt-app/`: the ChatGPT/Codex desktop adapter.
- `apps/dsh-web/`: the DeepSeek Harness official native dual-face plugin (`woodfish-dsh-plugin`).
- `apps/cli/`: the `woodfish` CLI, renderer builds, and release artifacts.
- `packages/theme-core/`, `packages/renderer-runtime/`, `packages/effects/`: host-agnostic shared code.
- New hosts belong in `apps/<host>/`, with the adapter and host entry kept together.

## Contributing

Contributions are always welcome: every PR gets read, and every contributor shows up in the picture below. See [CONTRIBUTING](docs/CONTRIBUTING.md) (in Chinese).

[![Contributors](https://contrib.rocks/image?repo=woodfishhhh/Woodfish-Theme)](https://github.com/woodfishhhh/Woodfish-Theme/graphs/contributors)

If you write code with an AI agent such as Claude Code or Codex, you may like [Obituary — the trash bin for AI agents](https://obituary.woodfish.site) ([GitHub](https://github.com/woodfishhhh/obituary)): the debug scripts, logs and screenshots an agent leaves behind expire on their own, and anything it deletes can be brought back for seven days, so your working tree stays clean before a PR. The easiest way to install it is to tell your agent: “Read https://obituary.woodfish.site/agent-install.md and follow it to install Obituary and connect it to yourself.” To install it yourself: Scoop on Windows (`scoop bucket add obituary https://github.com/woodfishhhh/scoop-bucket`, then `scoop install obituary`), Homebrew on macOS (`brew install --cask woodfishhhh/tap/obituary`); other ways are in its [install guide](https://github.com/woodfishhhh/obituary/blob/main/docs/install.en.md).

## License

Woodfish code is MIT. Bundled theme bases keep their upstream licenses; see [THIRD_PARTY_NOTICES.md](apps/vscode-extension/THIRD_PARTY_NOTICES.md).
