# 更新日志
本文件记录了 Woodfish Theme 项目的所有重要更改。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，
并且本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

> 说明：
> 从 4.x 开始，Woodfish Theme 进入 integrated runtime 时代，主路径是内置 workbench 注入。
> 旧版本 (3.x 及更早) 的记录保留历史事实，其中出现的 Custom CSS / 外部 Loader 相关描述仅代表当时实现。

## [8.7.2] - 2026-12-26

### 新增 / Added

- **JetBrains 插件集成 Neovide 风格光标拖尾特效（[#56](https://github.com/woodfishhhh/Woodfish-Theme/pull/56)，感谢 [@yyyyolo7a79-sketch](https://github.com/yyyyolo7a79-sketch)）**：
  - 新增默认关闭的 **Neovide 光标拖尾**子设置页（**设置 → 工具 → Woodfish Theme → Neovide 光标拖尾**，带实时预览）及配套切换/打开动作。
  - 支持弹簧拉伸（Spring）与残影（Afterimage）双模型、跟随主题强调色、多层贴合辉光、标签页可见性联动，以及单编辑器内存级 `DelegateColorScheme` 原生光标隐藏守卫；开启时自动暂停原有丝带拖尾，保留打字粒子。

### 修复 / Fixes

- **修复 Windows Codex 桌面端 `26.1218.6710.0` 调试端口兼容与启动诊断**：
  - **主窗口路由查询参数兼容**：将 CLI `isMainWindowTarget()` 与渲染端 `isCodexMainWindow()` 统一改为标准 `URL` 解析，放行 `app://-/index.html` 的查询参数与 `#hash`（解决 `26.1218.6710.0` 启动早期停留于 `?restoreLastRoute=1` 约 5.3–5.6 秒导致严格全等匹配超时失败的问题），同时继续排除 `?initialRoute=` 悬浮副窗；`TESTED_CODEX_VERSIONS` 补录 `26.1218.6710.0`。
  - **单实例全进程清零**：Windows `inspect()` 记录全部匹配的 `ChatGPT.exe` PID，`stop()` 优先结束主进程树并去重清理残余匹配 PID，`waitForExit()` 等待 `processCount === 0` 并留 300ms 释放单实例锁，`stopCodex()` 同步清理孤儿实例。
  - **显式回环绑定、提权中转留痕与超时诊断**：`buildLaunchWrapper()` 显式补加 `--remote-debugging-address=127.0.0.1`；提权 `relay-*.ps1` 捕获异常写入 `.err` 文件，清理前扫除超过 5 分钟的残留临时脚本并将本次清理延时由 20s 延至 60s；`startCodexWithPort()` 超时不再吞错，区分「进程未启动」「端口已响应但未匹配主窗口（附目标摘要）」「已启动未带端口」「已带端口未响应」并附提权错误提示，仍保留 `woodfish codex theme apply` 备选说明。
- **English Summary**: Integrated an opt-in Neovide-style caret trail for JetBrains IDEs with spring-stretch and afterimage models, accent color sync, layered glow, live preview settings, and per-editor native caret hiding ([#56](https://github.com/woodfishhhh/Woodfish-Theme/pull/56)). Fixed Windows Codex `26.1218.6710.0` CDP launch compatibility by parsing `app://-/index.html` via `URL` in both CLI and renderer (allowing query/hash such as `?restoreLastRoute=1` while still excluding `?initialRoute=` overlays), terminating all matching `ChatGPT.exe` PIDs and waiting for `processCount === 0` plus a 300ms lock-release grace, adding explicit `--remote-debugging-address=127.0.0.1`, logging elevated relay failures, and reporting actionable timeout diagnostics.

## [8.7.1] - 2026-12-21

### 修复 / Fixes

- **修复 JetBrains IDE 冷启动 EDT 服务初始化重入死锁并补齐刷新卸载守卫（[#57](https://github.com/woodfishhhh/Woodfish-Theme/pull/57)，Refs [#55](https://github.com/woodfishhhh/Woodfish-Theme/issues/55)）**：
  - **影响范围**：`v8.6.0` 与 `v8.7.0` 均受影响（两者 JetBrains Java 代码完全一致）。在 CLion、Rider、PyCharm 等 IDE 已保存 `woodfish-theme.xml` 且启动时恢复编辑器标签页的场景下，冷启动可能卡死在 `BlockingCoroutine` 自等待且窗口无响应；通过禁用插件或删除 `woodfish-theme.xml` 可临时绕开，无需重装 IDE。
  - **根因与修复**：此前 `WoodfishEditorManager.editorCreated()` 先订阅 `WoodfishSettingsListener.TOPIC`，随后在 EDT 上同步触发 `syncAppearance()` → `WoodfishSettings.getInstance()`；`WoodfishSettings.loadState()` 在服务初始化协程完成前同步广播 `settingsChanged`，监听方在同一个 EDT 上再次重入 `WoodfishSettings.getInstance()` 形成自死锁。现已在 `WoodfishSettings` 中区分首次冷启动 `loadState()`（不再广播，配合 `noStateLoaded()` / `initializeComponent()`）与运行时重载（合并延迟至 `invokeLater`），并将 `WoodfishEditorManager` 改为无锁 `Startup` 与带代际号卸载守卫的 `RefreshScheduler`；同时为 `WoodfishSettings`、`WoodfishStatusWidget` 与 `EffectPreview` 补齐缓存快照与 `Disposable` 卸载守卫，并新增 8 条防重入与卸载守卫回归测试。
- **English Summary**: Fixed a JetBrains IDE (CLion, Rider, PyCharm, etc.) cold-start EDT service-initialization reentrant deadlock and added generation-based refresh/unload guards ([#57](https://github.com/woodfishhhh/Woodfish-Theme/pull/57), Refs [#55](https://github.com/woodfishhhh/Woodfish-Theme/issues/55)). Both `v8.6.0` and `v8.7.0` are affected (identical JetBrains Java code). When `woodfish-theme.xml` existed and the IDE restored editor tabs on startup, `WoodfishEditorManager.editorCreated()` subscribed to `WoodfishSettingsListener.TOPIC` and synchronously called `syncAppearance()` → `WoodfishSettings.getInstance()`, whose `loadState()` synchronously broadcast back into the same listener and re-entered `getInstance()` on the same EDT. `WoodfishSettings` now skips broadcasting during initial cold-start `loadState()` (using `noStateLoaded()` / `initializeComponent()`), coalesces runtime reloads onto `invokeLater`, and implements `Disposable`; `WoodfishEditorManager` switches to lock-free `Startup` plus a generation-guarded `RefreshScheduler`; `WoodfishStatusWidget` and `EffectPreview` use cached snapshots and disposed-guarded `invokeLater` updates, backed by 8 new regression tests.

## [8.7.0] - 2026-12-13

### 新增 / Added

- **Gemini Dark / Light 原创双配色、本地渐进字体适配与 Win10 滚动性能优化**：
  - **两套 Gemini 原创主题（全 7 宿主同步上线）**：新增 **Woodfish Gemini Dark**（`#131314` / `#1E1F20` / `#282A2C`，`#8AB4F8` / `#C58AF9`）与 **Woodfish Gemini Light**（`#FFFFFF` / `#F0F4F9` / `#E9EEF6`，`#0B57D0` / `#7B42BC`）原创调色板及手调渐变预设，完整覆盖 VS Code、Codex、dsh、JetBrains、Neovim、Terminal 与在线演示站并全量通过 WCAG 2.1 对比度门禁。
  - **本地渐进字体适配（零远程字体请求）**：在 Codex 与 dsh 新增字体预设（`auto` / `gemini` / `system`），`auto` 会在选中 Gemini 主题时自动匹配本地 `Google Sans` / `Inter` / `HarmonyOS Sans SC` / `PingFang SC` / `Microsoft YaHei UI` 与 `JetBrains Mono` / `Cascadia Code` / `Consolas`，不发起任何外部网络请求。
  - **Win10 滚动性能优化与一键流畅模式**：将固定背景层提升至独立合成层，移除滚动容器中的 `background-attachment: fixed`、`mask-image` 与逐帧 `filter: blur(14px)` 静态化重绘陷阱，移除破坏 `position: fixed` 弹出层的容器 `contain: layout style`，并新增保留配色、字体与苹果圆角（squircle）的一键「流畅模式」（Performance）及「仅标题」彩虹字范围。
- **Codex 桌面端支持 Wallpaper Engine 工坊壁纸与启动防闪窗（[#52](https://github.com/woodfishhhh/Woodfish-Theme/pull/52)、[#53](https://github.com/woodfishhhh/Woodfish-Theme/pull/53)，感谢 [@xuqixuan0212](https://github.com/xuqixuan0212)）**：
  - **本地工坊图片、视频与场景壁纸**：支持在 Codex 中可选接入本地 Wallpaper Engine 工坊图片、视频与基于 WebWallGL 按需加载的 3D/Shader 场景壁纸，带分页列表、窗口失焦时保持末帧并释放 WebGL 上下文，以及场景包校验与异常自动回退。
  - **消除启动 CMD 闪窗**：优化 Windows 下 `woodfish codex launch` 等启动路径的子进程创建方式，消除启动过程中的命令行闪烁，并保持重启后视频暂停偏好生效。

### 修复 / Fixes

- **修复 VS Code 开启通用叠层与背景毛玻璃后顶部菜单栏下拉被裁剪的问题（[#54](https://github.com/woodfishhhh/Woodfish-Theme/issues/54)）**：此前直接将 `backdrop-filter` 挂在工作台区域容器（`.part.titlebar`、`.part.activitybar`、`.part.sidebar` 等）上，使其成为 `position: fixed` 的包含块与层叠上下文，导致 `overflow: hidden` 将 `.menubar-menu-items-holder` 等弹出菜单裁剪在 35px 标题栏内；现将工作台半透明毛玻璃背景迁移至负层级 `::before` 伪元素并移除容器级 `isolation: isolate`，彻底解决菜单下拉裁剪问题，同时在诊断输出中补齐 `squircleCorners`、`background` 与 `effects` 状态。
- **English Summary**: Added **Woodfish Gemini Dark** and **Woodfish Gemini Light** original palettes and hand-tuned gradient presets across all 7 hosts (VS Code, Codex, dsh, JetBrains, Neovim, Terminal, and Site) with full WCAG 2.1 contrast verification; added zero-network local progressive typography presets (`auto` / `gemini` / `system`) in Codex and dsh; optimized Windows 10 scroll rendering (compositor-promoted fixed background, removal of `background-attachment: fixed`, scroll-container `mask-image`, per-frame blur traps, and fixed-popup-breaking `contain: layout style`) alongside a one-click **Performance** mode that preserves palettes, typography, and squircle corners; added opt-in local Wallpaper Engine Workshop image, video, and on-demand WebWallGL scene wallpapers for Codex desktop plus Windows CMD launch flash suppression ([#52](https://github.com/woodfishhhh/Woodfish-Theme/pull/52), [#53](https://github.com/woodfishhhh/Woodfish-Theme/pull/53), thanks to [@xuqixuan0212](https://github.com/xuqixuan0212)); and fixed VS Code menu bar dropdowns being clipped inside the 35px titlebar when frosted background glass is enabled by moving `backdrop-filter` to negative-z `::before` pseudo-elements without host `isolation: isolate` ([#54](https://github.com/woodfishhhh/Woodfish-Theme/issues/54)).

## [8.6.0] - 2026-12-09

### 新增 / Added

- **Codex 桌面端本地视频背景（[#50](https://github.com/woodfishhhh/Woodfish-Theme/pull/50)，感谢 [@xuqixuan0212](https://github.com/xuqixuan0212)）**：
  - **多格式导入与平滑共存**：支持在 Codex 设置面板（**设置 → 外观 → Woodfish**「上传图片或视频…」或拖拽导入）及 CLI（`woodfish codex background set <file>`）导入本地 MP4、WebM、MOV、MKV 视频作为窗口背景（最大 216 MiB），与既有图片背景及《彩云》预设自然共存。
  - **磁盘流式引用与按需缩略图**：复用既有 CDP 磁盘文件流式引用机制（不开启本地端口、不将大视频 base64 塞入内存），导入时按块流式校验体积上限与内容哈希，并按需懒加载首帧静态 WebP 缩略图。
  - **失焦自动暂停与可选开关**：默认开启「失焦/隐藏自动暂停」（`pauseVideoWhenUnfocused`）以节省 GPU 与功耗；新增可选设置开关控制窗口失焦时是否继续播放（附重启生效与后台功耗提示），Chromium 后台渲染抑制参数仅在启用有效视频背景且关闭失焦暂停时才附带。
  - **异常自动回退与 Windows 稳定性加固**：内置播放卡死（1 秒就绪看门狗 + 5 秒无新帧检测）及 GPU 进程崩溃计数上升时自动回退到默认静态《彩云》，切换或删除正在播放的视频前先卸载视频源释放 Windows 文件句柄，并补齐大 EXIF JPG 兼容与背景索引文件锁陈旧票据回收保护。
- **English Summary**: Added local video backgrounds for the Codex desktop app ([#50](https://github.com/woodfishhhh/Woodfish-Theme/pull/50), thanks to [@xuqixuan0212](https://github.com/xuqixuan0212)), supporting local MP4, WebM, MOV, and MKV files up to 216 MiB from the Codex settings panel or `woodfish codex background set <file>` alongside existing image backgrounds; uses disk-backed CDP file references without opening a local server or buffering large base64 video payloads in memory, streaming chunked size validation, and lazy first-frame WebP thumbnails; enables automatic pause when unfocused or hidden (`pauseVideoWhenUnfocused`) by default to reduce GPU and power usage with an optional toggle (with restart and background-power notice, attaching Chromium background-throttling flags only when an active video background is paired with unfocused pause disabled); includes automatic fallback to 《彩云》 on playback stall or GPU crashes, ordered Windows file-handle release before switching or deleting videos, large-EXIF JPEG compatibility, and stale background-index lock recovery.

## [8.5.2] - 2026-12-09

### 修复 / Fixes

- **PowerShell `ConstrainedLanguage` 受限语言模式完整兼容修复**：在设置 `[Console]::OutputEncoding` 前守卫检测 `$ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage'`；用内置 cmdlet（`Split-Path`、`ConvertTo-Json`、`Get-ItemProperty`）、纯 ASCII `whoami.exe /user /fo csv /nh` SID、`schtasks.exe /Create /XML`（含 `/Create` 与 `/Run` 的真实退出码与 stderr 校验，以及 `readAutostart` / `removeAutostart` 的 `schtasks.exe` 兜底）和 `Set-Content -Encoding UTF8` 临时文件回传（移除无效会话内 `chcp 65001` 兜底，消除 CP936/OEM 代码页下的中文路径乱码），全面替代在受限模式下被阻断的非核心 `.NET`、COM（`WScript.Shell` / `Schedule.Service`）与 `ScheduledTasks` 模块自动加载调用，并同步覆盖 `@woodfish/cli`、VS Code 扩展（`codexCli.ts`）与 AI 安装文档（`docs/agent-install.md`），解决受限策略 Windows 环境下 Codex 安装器、特效注入与登录后自动恢复中途退出的问题。
- **纯字节标准 `MS-SHLLINK`（`.lnk`）快捷方式生成器**：在 `buildWindowsShortcutBytes` 中移除 `WScript.Shell` COM 依赖，直接生成包含标准 `IDList`（含 `0xBEEF0004` UTF-16LE 长名扩展块）与 `LinkInfo`（`LinkInfoHeaderSize = 0x24` 含 Unicode 路径、不带 `HasExpString`）的标准 `.lnk` 字节流，将裸 `cmd.exe` 解析为 `System32\cmd.exe`；经真实 `Shell.Application.GetLink`（`IShellLinkW`）在英文 CP1252、中文 CP936 与 UTF-8 环境下验证 ASCII、空格、中文路径与 `%` 字面量 100% 精确读回。
- **English Summary**: Added full compatibility for PowerShell `ConstrainedLanguage` mode across `@woodfish/cli`, the VS Code extension (`codexCli.ts`), and `docs/agent-install.md` by guarding `[Console]::OutputEncoding` behind `LanguageMode -eq 'FullLanguage'`, replacing blocked non-core `.NET`, COM (`WScript.Shell`, `Schedule.Service`), and `ScheduledTasks` autoload calls with built-in cmdlets, ASCII `whoami.exe /user` SID resolution, `schtasks.exe` XML task import/query/delete with real exit-code and stderr diagnostics, and UTF-8 temporary-file output transfer (eliminating invalid `chcp 65001` fallback and CP936/OEM Chinese path corruption); also implemented a zero-COM pure-byte standard `MS-SHLLINK` (`.lnk`) builder (`IDList` with `0xBEEF0004` UTF-16LE blocks + `0x24` `LinkInfo`) verified losslessly across CP1252, CP936, and UTF-8 locales via `Shell.Application.GetLink` (`IShellLinkW`).

## [8.5.1] - 2026-12-08

### 修复 / Fixes

- **Windows 复用旧 PID 导致 Codex 守护进程误判存活并退出的根因修复（[#49](https://github.com/woodfishhhh/Woodfish-Theme/issues/49)）**：此前 `codex-daemon.json` 与 `codex-state.json` 仅通过 `process.kill(pid, 0)` 判断进程存活，Windows 重启或异常退出后旧 PID 被无关进程复用时，自启动守护进程会误判已运行而直接退出。现新增跨平台进程身份核验（Windows 采用零模块 .NET `System.Management.ManagementObjectSearcher` WMI 探针、15 秒冷启动超时与 `tasklist.exe` 兜底，零 `wmic.exe` 依赖；Linux 零子进程读取 `/proc/<pid>/cmdline`；macOS/POSIX 使用 `ps` 解析可执行路径与命令行），严格核验 Woodfish 独立可执行文件、Node/tsx 与 Electron（`ELECTRON_RUN_AS_NODE=1`）宿主进程，排除外壳进程（`conhost.exe` / `cmd.exe`）、短生命周期子命令与无关进程。
- **启动自动恢复、原子写入重试与停止侧防误杀**：启动路径遇到已退出、PID 复用或损坏的旧状态文件时自动清理并恢复，同时为 `writeFileAtomic` 的 `fs.renameSync` 增加针对 `EPERM` / `EBUSY` / `EACCES` 瞬态文件锁的有界退避重试；停止路径（`stopDaemon` / `stopWatcher`）严格实施防误杀保护，仅终止已通过身份核验的 Woodfish 守护/监听进程，绝不向复用的无关 PID 发送终止信号。
- **VS Code 扩展侧 Codex 守护进程恢复逻辑同步**：`apps/vscode-extension` 中的 `restartCodexDaemonIfStopped` 同步升级为零模块 .NET WMI 进程身份核验与 `tasklist.exe` 兜底规则（含对 Kiro 等编辑器的宿主可执行名识别及 `CommandLineToArgvW` 含单引号路径解析），保持 CLI 与扩展侧判定一致。
- **核心色彩数学、渲染缓存与不变式加固**：优化 OKLCH 色域边界映射（Halley 收敛与 `gamutCusp` 边界保护）、有界隔离缓存及各宿主构建/渲染热路径性能，补充跨宿主属性测试与 `docs/invariants.md` 回归基线，并新增在线 OKLCH 配色与效果交互演示站（`apps/site`）。
- **English Summary**: Fixed Windows PID reuse causing the Codex autostart daemon to misidentify an unrelated process as a live daemon and exit ([#49](https://github.com/woodfishhhh/Woodfish-Theme/issues/49)) by introducing cross-platform process identity verification (zero-module .NET WMI probe with 15s cold-start timeout, `tasklist.exe` fallback, and zero `wmic.exe` dependency on Windows; `/proc` on Linux; `ps` on macOS/POSIX); added automatic recovery from stale/reused/corrupted state files, bounded retry on transient Windows rename locks in `writeFileAtomic`, strict stop-side protection against killing unverified/reused PIDs, and synced the same verification logic into the VS Code extension's `restartCodexDaemonIfStopped`; also included OKLCH gamut/cache hardening, cross-host property-based invariant coverage, and the interactive OKLCH & effects playground site.

## [8.5.0] - 2026-12-06

### 改进与修复 / Improvements & Fixes

- **全主题 WCAG 2.1 无障碍对比度校准与回归门禁**：校准原创配色（Woodfish Light / Black / Neon）中的低对比度次级文本（`fgSubtle`）、告警/成功状态色、终端 ANSI 色板与搜索高亮背景，在保留原有色相风格的前提下使正文、次级文本、诊断色、按钮、选区、搜索匹配与终端输出均满足 WCAG 2.1 对比度要求；`port-palettes` 推导的 `fgMuted` / `fgSubtle` 现会在任意界面底色低于 4.5:1 / 3.0:1 时自动向主前景色最小步长提亮/加深，不改动上游主题原始 JSON 文件；`@woodfish/theme-core` 的 `validatePalette` 与各端单元测试同步升级为完整 WCAG 回归门禁。
- **VS Code 主题生成对比度修复**：修复暗色原创主题下 `statusBarItem.errorForeground` 硬编码 `#FFFFFF` 导致亮红底色对比度不足（2.97:1–3.21:1 → 6.03:1–6.20:1）的问题；将非激活/失焦标签、面包屑、面板非激活标题与输入框占位符切换为 `fgMuted`（>= 4.5:1），表单控件边框（`input.border` / `panelInput.border` / `dropdown.border` / `checkbox.border`）提升至 >= 3.0:1，补齐 `editor.foldPlaceholderForeground`（同步修复 VS Code 与 JetBrains 折叠代码占位符可读性），并按选中行底色自动择优匹配列表/补全高亮强调色。
- **Neovim 搜索匹配、状态栏与插件高亮对比度修复**：新增纯 Lua WCAG 对比度择优器 `pick_contrast`，修复 `Search` 此前以 `ui.bg` 作为前景色绘制在 `findMatch` 上导致 15 套主题搜索高亮几乎不可见（1.34:1–3.21:1 → >= 4.5:1）的问题，同步保障 `IncSearch` / `CurSearch` / `PmenuSel` / `Telescope*Title` / `lualine` 模式徽标 >= 4.5:1；将 `TabLine` 提升为 `fgMuted`、`DiffText` 改为 `ui.fg` 加粗，并补齐 `LspInlayHint`、`TelescopeSelection`、`TelescopeMatching`、`BlinkCmpMenuSelection` 与 `DiagnosticFloating*` 高亮组。
- **Codex 与 `dsh-web` 浮层、控件与键盘焦点态修复**：修复 `dsh-web` 浅色模式下深色浮层（toast / hovercard）直接使用深色状态文字（1.12:1–2.30:1）、`--dsw-alias-label-dimmed` 对比度过低以及亮色状态胶囊底色偏浓的问题；新增按 `ui.error` 独立计算高对比前景的 `--woodfish-dsh-on-error` 用于背景删除按钮悬停态，修复 Codex 与 `dsh-web` 开关开启态白色滑块在亮黄/亮青强调色上对比度不足（1.49:1–2.52:1 → 跟随 `accentFg`）、微调 Codex 用户气泡与强调底色混合比例，并为两端设置面板中缺失的按钮、切换项、下拉框与颜色控件补齐统一的 `:focus-visible` 键盘焦点环。
- **English Summary**: Calibrated WCAG 2.1 contrast across original palettes (Light/Black/Neon) and derived muted/subtle text in all 12 ported palettes without modifying upstream theme JSONs; fixed VS Code `statusBarItem.errorForeground`, inactive/unfocused tab/breadcrumb/panel/placeholder text, form borders (including `panelInput.border`), `editor.foldPlaceholderForeground`, and list/suggest highlight contrast; fixed Neovim invisible `Search` highlights, `IncSearch`/`CurSearch`/Telescope/`lualine` badge contrast, `TabLine`/`DiffText`, and missing inlay/picker/diagnostic-float groups; fixed `dsh-web` light-mode dark hovercard/toast state contrast, dimmed labels, light state pills, dedicated `--woodfish-dsh-on-error` foreground for error hover controls, Codex/dsh switch-thumb & primary-button contrast on bright accents, and missing `:focus-visible` outlines across settings controls; expanded automated WCAG contrast regression tests across theme-core and host adapters.

## [8.4.1] - 2026-12-06

### 修复 / Fixes

- **VS Code `watchMonaco` 分屏光标拖尾防飞线、画布裁切与失焦停轮询**：上报光标事件时附带当前编辑器 `owner` 与基于 `.overflow-guard` 的 `clip` 矩形，防止分屏 / Diff 切换拉出跨屏飞线或拖尾溢出到侧栏与相邻分屏；编辑器切换瞬间同步调用 `hide()` 并清空 `typed` / `lastKey`，消除 250ms 窗口内切窗误发打字粒子；窗口隐藏（`document.hidden`）或失焦（`blur`）时停止每 1500ms 的效果配置空转轮询，恢复可见与聚焦后单次恢复调度且避免多重 timer 并发。
- **Codex `startDiffDecorator` 延迟挂载 `shadowRoot` 有界退避补染**：对已连接 DOM 但 `shadowRoot` 尚未挂载的 `<diffs-container>` 维护有界 `pendingHosts` 集合，结合 `customElements.whenDefined('diffs-container')` 与有界指数退避复扫自动补齐样式与渐变引擎挂载，全部完成、断连、达上限或 `dispose()` 时立即清零停表，保持高频聊天流式更新零全页 diff 扫描。
- **Neovim 浅/深色切换同步 `vim.o.background`、规范 `colors_name` 与 `TelescopeNormal` 透明一致**：切换配色时同步设置 `vim.o.background` 为对应调色板的 `dark` / `light`，避免内置未覆写高亮组及 `lazy.nvim` / `noice.nvim` / `trouble.nvim` / `mini.nvim` 配色反转；将 `vim.g.colors_name` 规范化为 `woodfish-<slug>`，修复短名 `load("dark")` 后调用 `setup()` 无法命中重载的问题；`TelescopeNormal` 透传 `transparent` 配置不再硬编码 `false`。
- **`dsh-web` `ColorParamControl` 键盘 `Enter` / `Escape` 交互与失焦立即落盘**：将色值草稿、聚焦初始快照、输入预览与提交/回滚逻辑抽离为纯状态机，支持 `Enter` 立即落盘并失焦、`Escape` 完整回滚到聚焦初始值并退出，并修复合法色值防抖更新 `props.value` 后失焦误跳过立即落盘导致的 180ms 丢值窗口。
- **English Summary**: Fixed VS Code split-editor `watchMonaco` caret trail cross-pane streaks, `.overflow-guard` canvas clipping, spurious cross-editor typing particles, and idle background polling when blurred or hidden; fixed Codex `startDiffDecorator` missing lazily attached `shadowRoot` via bounded `pendingHosts`, `customElements.whenDefined`, and bounded exponential backoff without regressing streaming performance; fixed Neovim `vim.o.background` sync on dark/light switch, canonical `woodfish-<slug>` `colors_name` after short-name `load()`, and `TelescopeNormal` transparency; extracted a pure state machine for `dsh-web` `ColorParamControl` with immediate `Enter` commit, `Escape` rollback to focus snapshot, and immediate persistence on blur.

## [8.4.0] - 2026-12-05

### 改进

- **苹果平滑圆角（Squircle）全宿主参数对齐与曲率修复**：Codex 设置页（`Woodfish 外观`）与配置结构（`CodexSquircleView`）现与 dsh 对齐，完整支持圆角倍率（`scale`）、曲率形状（`shape`：`soft` / `squircle` / `strong` / `extreme`）与硬编码圆角扫描（`scanHardcoded`）三项参数，同时保持对旧版布尔配置的向后兼容。共享 `squircle` 模块新增输出 `--squircle-exponent`，修复 `nativeCorners` 在面对 `var()`、`rem`、`em`、`calc()` 圆角时曲率被锁死在 `superellipse(2)` 以及遍历跨域样式表时抛出 `SecurityError` 的问题；同时修复 `dsh-web` 设置页颜色文本输入框编辑草稿时的回写冲突与 Codex 聚焦开关状态同步。
- **渲染器生命周期减负与后台休眠门控**：`TextGradientEngine` 移除无过滤的 `document.body` 全子树监听（Shadow-only Diff 引擎不再挂载文档级观察器），改为 `requestAnimationFrame` 合批发现与跳过已观测子树，并在窗口隐藏（`document.hidden`）时暂停主题轮询、切回前台立即同步。Codex 与 `dsh-web` 的流式检测轮询接入页面可见性门控；缩窄 `diffs` 与 `settingsPanel` 的 DOM 观察作用域以避开高频聊天、输入框与侧栏变更，并在主题与代码渐变参数未变化时跳过冗余的 `codeEngine.refresh()`。
- **Windows Codex Daemon 零子进程快路径与 CDP 轻量增量热更新**：Windows `codex daemon` 稳态改走纯 Node 零子进程快路径，彻底消除此前每 2 秒拉起 PowerShell / WMI 进程造成的开销，空闲时延长至 15 秒并辅以 `fs.watch` 唤醒；补齐 Windows 文件锁安全的日志轮转与优雅退出清理。CDP 热更新改为通过轻量增量 `controller.update` 通道同步参数与样式，消除自写配置回声、并发 revision 覆盖以及拖动滑块时的 300ms 回弹竞态。

## [8.3.1] - 2026-12-05

### 修复

- **回复正文彩虹下彩色 emoji 保留原色且消除长聊天滚动卡顿（Codex / dsh）**：开启「回复正文彩虹」后，`background-clip: text` 原先会把助手正文里的彩色 emoji 压成单色剪影。现在通过 CSS Custom Highlight API（`::highlight(woodfish-rainbow-emoji)`）为 `\p{RGI_Emoji}` 范围恢复原生彩色字形，无需拆字或改写 DOM；监听范围严格限定在聊天容器内，彻底避开 `document.body` 全页监听，手动连续上下翻长聊天期间保持零归属检查、零遍历与零 Range 重建，滚动停稳约 220ms 后再在空闲时基于 `StaticRange` 与 `WeakMap` 缓存处理可见回复并回收离屏节点，同时支持流式输出自动跟滚、超长回复裁切与关闭开关清理（内置 `rainbow-text` 效果升级至 v5，支持 `--woodfish-rainbow-text-emoji-color` 变量覆盖）。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#46](https://github.com/woodfishhhh/Woodfish-Theme/issues/46) 里细致的复现、定位与长聊天滚动性能对照数据。
- **Codex 与普通 Chat 启用窗口背景图时清除输入框下方深灰条**：启用窗口背景图（含默认《彩云》、自定义图片与渐变）且系统未开启减少透明度时，将包含 `[data-thread-scroll-footer]` 的直接父容器上的 `::before` / `::after` 装饰层背景改为透明，消除横贯聊天底部的深灰接缝；输入框自身底色、边界与关闭壁纸时的原始表现保持不变。此前在 `effects/user.css` 中为此添加过临时兼容规则的用户，更新到 8.3.1 后可将其删除。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#47](https://github.com/woodfishhhh/Woodfish-Theme/issues/47) 里的精准定位与验证方案。

## [8.3.0] - 2026-11-26

### 新增

- **DeepSeek Harness（dsh）官方原生插件**：以官方双端原生插件 `woodfish-dsh-plugin` 替换原有的浏览器用户脚本，支持 `dsh web` 与 `dsh desktop`（需 `dsh 0.2.2+`）。安装、状态查询与卸载统一由 `woodfish dsh install/status/uninstall` 管理，启动后在原生「设置 → Woodfish」面板中可以切换 15 套深浅色主题、上传自定义背景图、编辑 `user.css`，并实时调节全部 12 项视觉与动效参数（彩虹回复字、吐字光标、光标拖尾、打字粒子、代码与 Diff 渐变、浮层毛玻璃等）。原先未跟随主题的改动文件卡片、悬浮卡片、toast 操作、开关滑块、轨迹视图、用量图表、JSON 树、空状态插图、引导页与思考块渐隐现已全部接入主题配色。
- **苹果平滑圆角（Squircle）**：VS Code、Codex 与 dsh 统一升级为连续曲率圆角（默认开启，可分别关闭恢复原有圆角）。按钮、卡片、代码块、菜单、弹窗与侧栏流光边框改为更平滑的曲率过渡，小于 5px 的圆角、头像、徽标与胶囊控件保持原有形状；dsh 支持在设置面板中调节圆角倍率与曲率形状，不支持 `corner-shape` 的环境保留原来的圆角。
- **JetBrains 插件效果与设置对齐 VS Code**：共用 OKLCH 色彩算法与渐变逻辑，五套原创主题采用手调色标和各自角度，其余颜色按 VS Code 算法自动推导，正文彩虹与中日韩字形按编辑器字符位置绘制。在「设置 → 工具 → Woodfish Theme」中新增彩虹光标、光标拖尾、打字粒子、《彩云》与本地编辑器背景、苹果圆角、弹层透色，以及七套内置预设与自定义预设保存，顶部预览随参数实时更新。插件已上架 [JetBrains 插件市场](https://plugins.jetbrains.com/plugin/36347-woodfish-theme)，可直接在 IDE 市场搜索安装。

### 修复

- **Codex 与「你的 Dot」窗口背景被遮挡**：开启窗口背景后，普通聊天的 `[data-app-shell-surface-backing]`、`body` 以及 Dot 的 `.messaging-root.messaging-embedded`、`.thread-pane` 底板原先是不透明的，盖住了底层的《彩云》或自选图片。现在背景启用时会让这些底板透出背景图，普通聊天和 Dot 都能正常显示背景。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#44](https://github.com/woodfishhhh/Woodfish-Theme/issues/44) 里细致的排查与定位。
- **Codex「你的 Dot」用户气泡配色与内联代码不可见**：Dot 的用户消息复用了助手消息标记并使用独立配色变量，导致用户气泡停留在默认蓝色且文字误套了助手彩虹渐变；Dot 里的内联代码自带不透明底色，在开启「回复正文彩虹」时盖住了文字。现在 Dot 用户气泡改为跟随当前 Woodfish 主题的用户消息配色与实色文字，内联代码改用与普通聊天一致的半透明胶囊底色，深浅色模式下都能清晰辨认。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#45](https://github.com/woodfishhhh/Woodfish-Theme/issues/45) 里详细的定位与修法建议。
- **Codex「你的 Dot」单行输入框光标被裁掉**：Codex 给单行输入框的每个直接子元素加了 `overflow: hidden`，把宽度为 0 的光标层连同光标一起裁掉，而原生光标已设为透明，导致插入点什么都看不见。光标层现在自带 `overflow: visible`，范围继续由 `clip-path` 限制在可见文字区域内，吐字光标和拖尾一并修复。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#42](https://github.com/woodfishhhh/Woodfish-Theme/issues/42) 里定位问题并提供修法（[#43](https://github.com/woodfishhhh/Woodfish-Theme/pull/43)）。
- **有序列表序号可见性**：开启「回复正文彩虹」时，Codex 与 dsh 中有序列表的序号不再随正文一起变透明。
- 此前为上述 Codex / Dot 问题在 `effects/user.css` 中自行添加过兼容规则的用户，更新到 8.3.0 后可将其删除。

## [8.2.3] - 2026-11-22

### 修复

- Codex 已有对话里的空多行输入框聚焦时，输入光标和拖尾覆盖层不再撑出纵向滚动条，长草稿仍可滚到底，光标也照常跟随。之前为此在 `effects/user.css` 里加过的规则，更新后可以删掉。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#41](https://github.com/woodfishhhh/Woodfish-Theme/issues/41) 里定位问题并提供修法。

## [8.2.2] - 2026-11-22

### 修复

- Codex 新对话的输入框开着窗口背景时，四角不再露出一层矩形底色（失焦后也一样）：背景现在画在 Codex 自己画圆角的那一层，单行、多行都沿 Codex 的圆角收边。
- Codex 已有对话里点击输入框也能看到「输入框光晕」了：光晕原来画在直角的内层、被外层的圆角和滚动裁剪切掉，现在画在带圆角的外层，沿圆角完整显示（单行输入框的光晕也不再是直角），输入框原有的滚动和裁剪不变。之前为这两处在 `effects/user.css` 里自己加过规则的，更新以后可以删掉。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#40](https://github.com/woodfishhhh/Woodfish-Theme/issues/40) 里细致的定位和修法建议。

## [8.2.1] - 2026-11-21

### 修复

- Codex 的提示框和「查看变更」卡片现在会像遮住文字一样遮住重叠的输入光标、吐字光标和拖尾；移开提示后不用重新打字。感谢 [@siwangchenfu](https://github.com/siwangchenfu) 在 [#37](https://github.com/woodfishhhh/Woodfish-Theme/issues/37) 补充复现步骤和修法建议。

## [8.2.0] - 2026-11-21

### 新增

- [JetBrains 插件](https://github.com/woodfishhhh/Woodfish-Theme/blob/v8.2.0/apps/jetbrains/README.zh-CN.md)：15 套主题在 IntelliJ IDEA、PyCharm、WebStorm、GoLand、CLion 等 2024.2 及以后的 JetBrains 系列 IDE 里作为界面主题加编辑器配色方案提供，另带可选的渐变与发光。代码、控制台和终端的 16 色 ANSI、diff、行号区竖条、inlay 提示、折叠后的文字都按 VS Code 主题取色；在 IntelliJ IDEA 和 PyCharm 里与 VS Code 逐 token 比对，4156 个 token 中 3344 个颜色一致，其余 812 个是 JetBrains 对这类内容只有一个属性（比如关键字、类声明与引用），详见[对照表](https://github.com/woodfishhhh/Woodfish-Theme/blob/v8.2.0/docs/hosts/jetbrains-colors.md)。渐变与发光随插件一起安装。安装：从 GitHub Release 下载 `woodfish-theme-jetbrains-8.2.0.zip`，在 IDE 里打开设置 → 插件 → 齿轮 → 从磁盘安装插件，选这个 zip，再到设置 → 外观与行为 → 外观里选 Woodfish 主题。
- [Neovim 配色](https://github.com/woodfishhhh/Woodfish-Theme/blob/v8.2.0/apps/neovim/README.md)：15 套主题作为 Neovim 配色方案提供，仓库是 [woodfish.nvim](https://github.com/woodfishhhh/woodfish.nvim)。语法颜色和字体样式按 VS Code 给 TypeScript / JavaScript / TSX / Python / Lua / Go / Rust / JSON / Markdown 的实际结果量出来，只定义带语言后缀的高亮组；另含 Treesitter、LSP、诊断、diff / git、telescope、nvim-cmp、blink.cmp、gitsigns、neo-tree、nvim-tree、which-key、indent-blankline 和 lualine。JavaScript、JSX、TSX 各有自己的统计样例（含组件、JSX 标签和属性），15 套主题在这三种语言上的颜色一致率平均达到 86.1%。

## [8.1.5] - 2026-11-21

### 新增

- [终端配色包](https://github.com/woodfishhhh/Woodfish-Theme/blob/v8.1.5/apps/terminal/README.md)：Ghostty、Windows Terminal、bat、Yazi、Starship、lsd 和 zsh-syntax-highlighting 现在可以使用与编辑器一致的 Woodfish 配色。

### 修复

- Codex 26.1117：开启毛玻璃后，侧栏的项目和聊天悬浮卡会在对应行旁边打开，不再跳到窗口左上角。鼠标可以从项目行移入卡片，点击「编辑项目」（[#38](https://github.com/woodfishhhh/Woodfish-Theme/issues/38)）。

## [8.1.4] - 2026-11-20

### 改进

- [文档索引](https://github.com/woodfishhhh/Woodfish-Theme/blob/v8.1.4/docs/README.md)按 VS Code、Codex 桌面端和 dsh 网页版整理了使用说明；安装包内容和安装方式不因目录调整而改变。

### 修复

- VS Code：滚动编辑器时，固定在顶部的代码行也会保留正文的渐变和发光（[#35](https://github.com/woodfishhhh/Woodfish-Theme/issues/35)、[#36](https://github.com/woodfishhhh/Woodfish-Theme/pull/36)）。
- Codex：滚动长草稿或回复时，输入光标、吐字光标和拖尾只出现在可见文字处。切换对话后，上一段回复的吐字光标不会出现在新对话里；切回窗口时，输入光标会立即恢复，无需再敲一个字（[#37](https://github.com/woodfishhhh/Woodfish-Theme/issues/37)）。
- Codex：开启毛玻璃后，悬浮卡仍会贴着触发它的控件打开（[#38](https://github.com/woodfishhhh/Woodfish-Theme/issues/38)）。

## [8.1.3] - 2026-11-19

### 修复

- 用 OpenAI 官方离线 MSIX 安装的 Windows Codex 现在也能启用 Woodfish。不支持的安装方式会说明原因：ChatGPT Classic 不含 Codex 工作区；网页版、PWA 和 Codex CLI 没有 Woodfish 所需的 Windows 桌面版应用包身份。

### 文档

- README 补充了 JetBrains 版的安装入口。

## [8.1.2] - 2026-11-19

### 修复

- Linux 上用系统包管理器装的 VS Code（装在 `/usr/share/code` 等 root 目录）启用叠层时报“没有权限写入”：错误提示里多了「授权并修复」，输入系统密码后 Woodfish 通过 `pkexec` 把 `resources/app/out` 和 `product.json` 改归当前用户，然后自动重新注入（[#34](https://github.com/woodfishhhh/Woodfish-Theme/issues/34)）

### 文档

- 给 Codex 装 Woodfish 可以交给 AI 了：把 README 里的一句话发给你正在用的 AI（Codex、Claude Code、Cursor……），它照 [docs/agent-install.md](https://github.com/woodfishhhh/Woodfish-Theme/blob/main/docs/agent-install.md) 的步骤装好并让效果一直生效；调试端口的风险说明只能由你本人同意，重启 Codex 前也会先问你。README 的「Codex 桌面端」一节改成新手版：三步自己装、装好后在哪换主题、怎么让 AI 改效果、怎么停用和卸载；进阶命令留在 Woodfish 桌面工具的 README

### 修改

- 「设置背景图片」里《彩云》的说明改成“Woodfish 自带”

## [8.1.1] - 2026-11-14

### 移除

- 去掉鼠标拖尾（Codex 与 VS Code），它对写代码没有帮助。设置 `woodfishTheme.mouseTrail.*` 和效果 `mouse-trail` 一起删除；文字光标的拖尾 `caret-trail` 不变
- 升级后，效果文件夹（`%APPDATA%\Woodfish\effects`）里没改过的 `mouse-trail` 会自动删除；改过的保留下来，当作你自己的效果，日志里会说明

## [8.1.0] - 2026-11-14

### 怀旧（5.x）

- 新增代码效果风格“怀旧”（#31）：在设置里把“代码效果风格”（`woodfishTheme.overlay.style`）选成 `classic`，或运行「选择效果预设」选「怀旧（5.x）」。代码加粗，发光回到 5.x 那圈和文字同色的大光晕，强弱仍由 `woodfishTheme.glow.intensity` 调。5.x 的特调渐变和彩虹光标 7.2.0 起就已经回来了。浅色主题上发光仍是亮色光晕，不会变成灰影
- 「霓虹全开」改用这圈大光晕：它调的渐变参数只影响自动推导的颜色，在内置主题上只是把贴字的柔和发光放大 1.6 倍，几乎看不出变化

### 修复

- 毛玻璃开着时，二级菜单被一级菜单裁掉或盖住（#32，感谢 @Cralemon）：菜单的毛玻璃改画在单独的一层上，不再裁切子菜单；VS Code 1.146 自带菜单毛玻璃时保留它的底色，Woodfish 只加强模糊和颗粒
- 卸载扩展时，用它「为 Codex 启用 Woodfish」开的部分一起撤下：Codex 里的效果、登录任务、开始菜单的“Woodfish Codex”。`%APPDATA%\Woodfish\effects` 里 Woodfish 放进去的效果文件也删掉，你自己写过或改过的保留；`settings.json` 不会被改动（#29）
- `woodfish` 命令行把登录任务换成 exe 或 Node 运行时，会删掉旧的 `woodfish.cmd`，扩展不再把这个任务当成自己的去重启或卸载

### 致谢

- 感谢 @Cralemon 的 PR #32（二级菜单的修复）

## [8.0.0] - 2026-11-14

Codex 桌面端支持和独立的 `woodfish` 命令行工具一起正式发布，所以是大版本。同日发出的 7.4.0 是这批改动的预发布，内容相同。

### Codex 桌面端

- 新增命令「为 Codex 启用 Woodfish」「为 Codex 停用 Woodfish」「从 Codex 卸载 Woodfish」（仅 Windows）：扩展自带 Woodfish 的 Codex 工具，借编辑器自带的运行时运行，不用另装 Node.js。第一次启用先在对话框里说明调试端口的风险，Codex 正在运行时会先问再重启；启用后登录 Windows 也会自动恢复，提示里可以顺手在开始菜单加一个直接带效果启动的“Woodfish Codex”
- 同一个 Codex 工具也发布在 GitHub Release：单文件 `woodfish.exe`（不用装任何东西）和 `woodfish.js`（有 Node.js 22+ 时用），效果相同、版本号与扩展一致；npm 包 `woodfish` 即将上线
- 不改动用户原来的 Codex 快捷方式。开了自动恢复后，用原来的快捷方式打开的 Codex 在启动后 1～2 秒内就被带端口重启（原来要 3～5 秒），赶在它的窗口出现之前（Codex 自己要 7 秒左右才出窗口），所以看不到闪一下，只比平时晚两三秒出窗口
- 修复正在带端口启动的 Codex 可能被后台进程当成“没有端口”而再重启一次

### 工程

- 安装包瘦身约 12%：默认背景《彩云》重新编码（2560px WebP，肉眼无差别），图标重新压缩，工作台渲染脚本去掉空白
- 去掉打包体积上限，打包时改为列出安装包里各文件的占比
- 安装包里多了 Codex 工具 `out/woodfish.js`（压缩后约 410 KB）。它和 Codex++ 用户脚本共用一份《彩云》，比直接打包小约 180 KB

## [7.4.0] - 2026-11-14

8.0.0 的预发布，改动相同，见上。

## [7.3.0] - 2026-11-14

### 主题

- 新增 10 套热门主题（均为 MIT 许可，原样收录上游文件）：One Dark Pro、Tokyo Night、Catppuccin Mocha / Latte、Nord、GitHub Dark / Light、Night Owl、Ayu Mirage、Gruvbox Dark，名字前带 `Woodfish`。渐变和发光顺着各自配色自动生成，强调色、标签页边框与光标颜色取自主题自己的色板
- 主题文件按 VS Code 的方式解析（允许注释和尾逗号），发布前检查覆盖每一套贡献的主题

### 窗口背景

- 新增窗口背景（`woodfishTheme.background.*`，默认关闭）：窗口底下铺一张图片，编辑器透出背景，侧边栏和面板用毛玻璃叠在上面。默认图片是《彩云》，用命令「设置背景图片」换成自己的图片；透明度、模糊和遮罩都能调

### 效果插件

- 效果改成插件：每个效果是 `%APPDATA%\Woodfish\effects`（macOS 在 `~/Library/Application Support/Woodfish/effects`）里的一个文件夹，`effect.js` 就是实现，可以直接改、新建，也可以让 AI 照文件夹里的 `AGENTS.md` 改。改了文件或设置自动刷新，也可以运行「刷新效果」（`Ctrl+Alt+R`），不用重新加载窗口；新增「打开效果文件夹」命令
- 自带三个效果，默认关闭：鼠标拖尾 `woodfishTheme.mouseTrail.*`、光标拖尾 `woodfishTheme.caretTrail.*`（都照 VS Code Animations 插件画单色带子，长度 12）、打字粒子 `woodfishTheme.typingParticles.*`（主题色光点，不震动）
- 新增 `user.css`：效果文件夹里的这个文件最后加载、优先级最高，Woodfish 升级不会覆盖它。每个效果参数都是一个 CSS 变量，例如 `:root { --woodfish-caret-trail-color: #ff4d4f; }` 一行就把光标拖尾换成红色，画布上画的拖尾和粒子也跟着变。全部变量、默认值和例子见效果文件夹的 `README.md`
- 同一个效果文件夹也给 Woodfish 的 Codex 桌面端效果用，改一次两边都变

## [7.2.0] - 2026-11-03

### 彩色字体

- 找回 Woodfish Dark 的特调渐变：5.x 手写的那套颜色（属性黄→粉、标签青→蓝、字符串荧光绿、声明紫→品红、普通文字马卡龙彩虹等）在 7.0 改用自动推导后丢失，现在原样恢复
- Woodfish Dracula / Black / Neon / Light 也有了按同一手法调的特调渐变
- 其他主题（以及特调表里没有的颜色）改用按特调规律重写的算法：从文字原色出发，沿色环往前转到更鲜艳的终点；普通文字是一条淡彩虹；注释保持低调；每个色标在背景上都不比原色难读
- 修复长名字、长段落（Markdown 最明显）的渐变每 50 个字就断开重来：Monaco 会把长 token 拆成几段，现在这几段共用一条连贯的渐变
- 修复浅色主题的发光像一圈深色阴影：浅色背景上改用同色相的亮色光晕
- `彩色字体` 下几项参数的默认值随新算法调整：色环转角 `32`、明暗 `0.12`、彩虹浓淡 `0.075`、方向 `45°`。这几项只影响自动推导的渐变

### 工程

- 依赖管理改用 pnpm

## [7.1.0] - 2026-10-29

### 更改

- 🧭 **设置页重新整理** - 34 项设置按“开关 / 彩色字体 / 发光字体 / 彩色光标 / 毛玻璃 / 透明窗口（实验） / 高级”分组，所有效果开关集中在最上面；自定义 CSS、校验和与自定义预设收进“高级”。
- ✍️ **说明改成大白话** - 每项设置只用一两句话讲清楚作用、默认值和范围，去掉 OKLCH、pseudo-element 等术语；所有下拉选项都带中文说明，设置里可以直接点链接打开效果预设和光标配色。

设置项的键名没有变化，已有的 `settings.json` 和自定义预设无需修改。

### 工程

- 仓库改为 npm workspaces monorepo：扩展迁入 `apps/vscode-extension`，扩展 ID、命令、配置键与卸载行为不变
- 新增共享包 `@woodfish/theme-core`，统一提供 OKLCH 颜色计算、渐变推导、原创调色板与效果参数；扩展设置、主题生成器和 workbench 渲染脚本都改为使用它，效果与之前一致
- workbench 渲染脚本改用 TypeScript 编写，构建时内联共享核心；VSIX 仍是单独可安装的自包含包

## [7.0.0] - 2026-10-27

### 新功能

- 支持 Cursor、Kiro、Windsurf / Devin、Trae、VSCodium 等 VS Code 衍生编辑器，在 Cursor 3.27 与 VSCodium 1.143 中实测注入、渐变、发光、光标与毛玻璃；提示信息显示当前编辑器名称
- 重新加入毛玻璃：菜单、悬浮提示、补全列表、命令面板、通知、查找框等 12 类浮层，可选 `blur` 或 SVG 亚克力质感，带 Reveal 光效与入场动画；底色取自当前主题，VS Code 1.143 起与原生毛玻璃协同，并遵循“降低透明度”
- 新增系统级透明窗口（实验）：macOS vibrancy、Windows 11 亚克力 / 云母 / 标签式云母
- 新增 `Woodfish Black`（纯黑）、`Woodfish Neon`（赛博朋克）、`Woodfish Light`（浅色，#16）三套主题，由生成脚本统一产出并校验对比度
- 新增 6 套效果预设与“保存为预设”，新增 8 套彩色光标配色与自定义颜色
- 新增“生成 Woodfish 诊断信息”“打开 Woodfish 设置”命令；功能菜单按分组重排
- 新增首次安装引导（欢迎页 Walkthrough）
- 状态栏新增 `F` 标记表示毛玻璃已开启

### 修复

- 卸载扩展后自动还原 `workbench.html`、校验和与系统级窗口钩子，不再残留光标和发光（#29、#11、#9、#5）
- 声明 `extensionKind: ui`，修复 Remote SSH / WSL / 容器中“找不到 workbench.html”的问题
- 写入失败时按系统给出中文处理办法，覆盖 macOS“App 管理”与从终端启动、AppTranslocation、Windows Program Files、Linux Snap / Flatpak 等情况
- 注入后同步 `product.json` 校验和，避免“安装似乎损坏”提示；仍出现时说明需完全退出编辑器
- 区分“重新加载窗口”和“完全退出重开”两类提示，需要重启进程的改动（系统级窗口）明确要求完全退出（#14）
- 修复“彻底停用”与后台同步并发时注入被重新写回的问题
- 修复系统级窗口钩子文件丢失后启动时不会自动补装的问题
- 光标、标签栏动画同时遵循 `workbench.reduceMotion`
- 渐变与发光都关闭时，运行时不再处理代码 token
- 其他扩展用行内装饰设置的文字颜色（如 Minecraft Color Highlighter）不再被渐变覆盖（#15）
- 修复 JetBrains Mono、Cascadia 等字体的斜体与连字在渐变下被裁切的问题

### 工程

- 发布脚本支持同时发布到 Open VSX（令牌从环境变量 `OVSX_PAT` 读取）
- 扩展入口改为 esbuild 打包，VSIX 约 130 KB；开发时写入的本机安装记录不会再被打包
- 集成测试适配 VS Code 1.110 起的目录调整

## [6.0.0-beta.1] - 2026-07-31

- 将 Woodfish 从内置主题专用特效改为默认开启的通用叠层，切换到任意 VS Code 颜色主题后仍继续工作
- 运行时直接读取 Monaco token 的计算颜色并生成具体 sRGB 渐变，不再依赖固定 `mtk` 编号或 CSS 相对色语法
- 默认使用色相 `±24°` 与 `ΔL ±0.060`；新增色相、明度、低色度补色、渐变方向和叠层总开关设置
- 为白色、灰色等低色度 token 自动提取当前主题强调色，补齐原本缺失的渐变与发光；标点使用较弱光晕
- 增加逐帧批处理、编辑器范围观察、主题变化检测和断开编辑器清理，控制通用叠层的运行时开销
- 将 `Woodfish Dark` 与 `Woodfish Dracula` 恢复为未注入语法调色的上游原版基底，并补齐各自许可证与来源声明
- 运行时 payload 哈希升级为同时覆盖 CSS、bootstrap 与 schema，设置关闭状态可持久化

- 将 README 预览资源移出 VSIX、改用显式远程链接，并增加必需文件、源文件体积与最终 VSIX 体积门禁
- 缓存扩展内置运行时资源，避免每次配置同步重复读取静态 CSS 和主题元数据
- 加强自定义 CSS 清洗，拒绝通过注释或 CSS 转义混淆的外部资源和样式边界注入
- 统一跨平台 LF 行尾，并让发布脚本在 Marketplace 发布失败时返回失败状态
- 在现有主版本范围内更新发布、Lint、格式化与测试工具，并将 VS Code 类型固定到最低兼容版本

## [5.2.0] - 2026-07-30

- 新增 `Woodfish Dracula` 内置主题，并将主题运行时重构为 `bearded / dracula / shared` 资源结构
- 开启主题时恢复最近一次选择的内置 Woodfish 主题
- 彩色光标尾迹默认关闭 GPU blur，同时保留透明度与显式 blur 配置
- 运行时写入改为校验后的原子替换，并记录备份哈希、VS Code 版本与路径；修复和彻底停用会优先恢复可信备份
- 自定义 CSS、颜色与数值配置增加边界校验，工作区不受信任时限制可注入配置，并为动画效果补充 reduced-motion 降级
- 启动与后台同步失败会写入输出通道并提示用户，避免未处理的异步错误
- 新增真实 VS Code 扩展宿主集成测试、持续集成与 VSIX 内容校验，发布流程不再删除本地构建产物
- 完善 Dracula 视觉层级：修正语法渐变映射、收紧文字发光、增加主题光标默认值，并补齐标签动效与工作台对比度
- 移除活动标签关键帧中无效的 `!important` 声明，确保动画定义符合 CSS Animations 规范
- 正式版本地打包产物更新为 `woodfish-theme-5.2.0.vsix`

## [5.1.6] - 2026-04-11

- 修复扩展市场简介图片无法显示的问题，统一 README 相对图片所依赖的 GitHub 仓库元数据
- 新增 Marketplace 元数据回归测试，防止 `repository / bugs / homepage` 再次指向错误仓库
- 正式版本地打包产物更新为 `woodfish-theme-5.1.6.vsix`

## [5.1.5] - 2026-04-10

- 改用 `transform` 驱动彩色光标流光层，修复 Chromium 场景下 `background-position` 看起来挂着动画却不实际流动的问题
- 将光标样式文件重命名为 `cursor-core.css` 与 `cursor-glow.css`，让主体层与尾迹层职责更清晰
- 预发布本地打包产物更新为 `woodfish-theme-5.1.5.vsix`

## [5.1.4] - 2026-04-10

- 修复彩色光标 `bp-animation` 关键帧里的 `background-position` 无法动画的问题，恢复完整的赤橙黄绿青蓝紫流光效果
- 新增回归测试，确保运行时 payload 里的光标关键帧保持可动画，不会再退化成只停在红橙段
- 预发布本地打包产物为 `woodfish-theme-5.1.4.vsix`

## [5.1.3] - 2026-04-08

- 修复 VS Code 升级后仍沿用旧 `workbench.html.woodfish-backup` 路径，导致启用或修复注入时报 `ENOENT` 的问题
- 新增回归测试，确保持久化的旧备份路径失效时会自动回退到当前 VS Code 版本目录
- 新的本地打包产物为 `woodfish-theme-5.1.3.vsix`

## [5.1.2] - 2026-04-07

- 清理已确认无引用的旧遗物文件，包括旧入口 shim、旧 Bash 发布脚本、无用版本检查代码与过时图片说明
- 将占位测试整理为仓库清理回归测试，并补强对旧架构文案回潮的保护
- 更新贡献指南与 AI 协作文档，使其完全对齐当前 integrated runtime 主线
- 新的本地打包产物为 `woodfish-theme-5.1.2.vsix`

## [5.1.1] - 2026-04-07

- 修正扩展市场插件描述，统一为当前稳定版的一体化 Woodfish 主题表述
- 修复彻底停用或移除注入后状态栏仍短暂显示 `Woodfish on` 的问题
- 新的本地打包产物为 `woodfish-theme-5.1.1.vsix`

## [5.1.0] - 2026-04-07

- 设置面板瘦身，移除误导性的 runtime / preset 配置项
- 状态栏与右下角菜单改为显示真实运行态 `on / paused / off`
- 启用与修复流程支持接管已知旧版 Woodfish payload
- 清理旧拼装时代残留 CSS 文件，正式版本地打包产物为 `woodfish-theme-5.1.0.vsix`

## [5.0.2] - 2026-04-07

- 右下角 `Woodfish` 状态栏菜单改为显示全部主要指令，包括开启/关闭主题、特效开关、修复注入、彻底停用和 `Reload Window`
- 新的本地打包产物为 `woodfish-theme-5.0.2.vsix`

## [5.0.1] - 2026-04-07

- 修复 `woodfishTheme.runtime.enabled` 与 `woodfishTheme.glow.enabled` 在部分会话里无法写入用户设置的问题
- 预发布渠道对应新的修复版打包产物 `woodfish-theme-5.0.1.vsix`

## [5.0.0] - 2026-04-06

- 一体化 runtime 默认启用，首次切换到 `Woodfish Dark` 后即可走内置注入主路径
- 修复 fresh 安装时 glow 默认链路，彩色字体 / 发光字体 / 彩色光标可按默认值一起生效
- 保留旧命令兼容，同时统一对外语义为一体化 runtime
- 发布脚本支持按 VS Code Marketplace 预发布渠道发版

完整历史见 [CHANGELOG.md](https://github.com/woodfishhhh/Woodfish-Theme/blob/HEAD/CHANGELOG.md)。
## [4.0.0] - 2026-02-21

### 更改

- 🧱 **架构完全重构** - 扩展入口改为编排层，命令、配置、服务、UI 全部模块化拆分（`commands/`、`config/`、`services/`、`ui/`）。
- 🧩 **CSS 注入服务化** - 注入、清理、路径选择逻辑拆分为独立服务模块，降低耦合并提升可维护性。
- 🎛️ **状态同步重构** - 新增集中式 feature state 控制器，统一管理配置读取、状态栏更新和命令执行状态。
- 🧪 **迁移准备阶段** - 为后续 integrated runtime 主线铺设运行时注入、配置同步和 workbench 修复能力。

### 移除

- ❌ **透明/毛玻璃 UI 功能** - 移除 `toggleGlassEffect` 命令、`woodfishTheme.enableGlassEffect` 配置项和对应样式入口。
- ❌ **玻璃样式构建入口** - 删除 `index-with-glass.css`，并从组合样式 `index-all.css` 中移除透明样式导入。
- ❌ **旧版 lib 结构** - 删除旧 `src/lib/*` 实现，统一迁移至新的分层目录。

### 修复

- 🧹 **历史残留清理兼容性** - 保留对旧 `transparent-ui.css` 导入残留的清理匹配，确保升级后自动清理旧配置。
- ✅ **构建与测试验证** - TypeScript 编译通过，Jest 单进程测试通过。

## [3.5.0] - 2025-12-25

### 更改

- 🏗️ **TypeScript 重构** - 扩展逻辑迁移为 `src/` → `out/` 的 TS 构建产物，并以编译结果作为运行入口
- 📁 **主题结构调整** - 主题资源统一整理到 `themes/Bearded Theme/`，并同步修正扩展贡献点路径
- 🧰 **工具链调整** - 移除 ESLint，统一使用 Prettier 进行格式化与校验
- 📝 **文档与注释** - 同步更新中英文 README，并补全核心模块的工程级 TSDoc

### 修复

- ⚡ **命令激活可靠性** - 为所有命令补齐 `onCommand:*` 激活事件，避免仅依赖启动完成后激活
- 🧹 **CSS 注入清理更安全** - 收紧 imports 匹配规则，降低误删用户其他自定义 CSS 注入项的风险
- 🔗 **URI 解析更稳健** - 清理 imports 时使用 `vscode.Uri` 解析 `file:///` 路径，避免因编码差异误判
- 📦 **打包兼容性** - 对齐 `@types/vscode` 与 `engines.vscode`，确保 `vsce package` 可通过校验

### 计划中

- 更多主题变体
- 自定义颜色选择器
- 主题预设管理

## [3.4.0] - 2025-09-18

### 新增

- 🛑 **彻底停用功能** - 新增"彻底停用 Woodfish 主题"命令
- 🧹 **完全清理机制** - 强制去除新版和旧版的发光特效以及彩色光标等所有配置
- 🔧 **兼容性增强** - 确保与各种版本的主题配置完全兼容，彻底清理所有相关设置

### 新增命令

- `Woodfish Theme: 彻底停用 Woodfish 主题` - 强制清理所有主题效果和配置

### 改进

- 🔄 完善主题卸载机制，确保彻底清理所有相关配置
- ✨ 优化用户体验，提供完整的停用选项
- 🐛 改进错误处理和状态反馈机制
- 📝 增强文档说明和使用指南

## [3.3.0] - 2025-08-28

### 重要说明

- 🔄 **版本回档** - 此版本包含 3.1.0 的稳定代码，回档发布以提供更稳定的用户体验
- 📦 **稳定版本** - 移除了 3.2.x 版本中的实验性功能，恢复到经过验证的 3.1.0 功能集
- 🛠️ **兼容性优化** - 确保与各种 VSCode 版本的最佳兼容性

### 功能特性

- 🎛️ **独立效果控制** - 毛玻璃效果独立开关
- 🌈 **彩色光标开关** - 一键切换彩色光标效果
- ⚙️ **智能配置管理** - 自动管理 Custom CSS 配置

## [3.1.0] - 2025-08-27

### 新增

- 🎛️ **独立效果控制** - 新增"开启/关闭毛玻璃效果"命令，可独立控制透明 UI 效果
- 🌈 **彩色光标开关** - 新增"开启/关闭彩色光标"命令，一键切换彩色光标效果
- ⚙️ **智能配置管理** - 彩色光标开关自动管理 Custom CSS 配置，无需手动操作
- 🏗️ **模块化架构优化** - 完善模块化设计，各效果完全独立可控

### 新增命令

- `Woodfish Theme: 开启/关闭毛玻璃效果` - 切换透明 UI 和毛玻璃效果
- `Woodfish Theme: 开启/关闭彩色光标` - 切换彩色光标效果

### 新增配置项

- `woodfishTheme.enableGlassEffect`: 控制毛玻璃效果开关（默认开启）
- `woodfishTheme.enableRainbowCursor`: 控制彩色光标效果开关（默认关闭）

### 改进

- 🔧 完善配置监听机制，实时响应效果开关
- ✨ 优化用户体验，提供清晰的状态反馈
- 🐛 改进错误处理和降级方案
- 📝 增强文档说明和使用指南

## [3.0.0] - 2025-08-22

### 新增

- 🌈 **彩色光标自动配置功能** - 新增"启动彩色光标自动配置"命令
- 🔧 **智能依赖管理** - 自动检测并安装 Custom CSS and JS Loader 扩展
- 📦 **多种安装方式** - 支持脚本自动安装和手动安装两种方式
- 🎯 **完整配置流程** - 自动配置彩色光标 CSS 设置并引导用户启用
- 💻 **跨平台支持** - 兼容 Windows、macOS 和 Linux 系统

### 修复

- 🐛 修复了彩色光标配置中的依赖扩展安装问题
- 🔧 完善了错误处理和用户提示机制
- ✨ 优化了扩展安装流程的用户体验

### 改进

- 📝 更新了彩色光标设置指南文档
- 🎨 增强了命令执行的反馈机制
- 🔄 改进了扩展依赖的检测逻辑

## [2.3.0] - 2024-12-19

### 新增

- 🚀 版本更新到 2.3.0
- 📦 准备发布到 GitHub 和 VSCode 市场
- ✨ 优化了发布流程和脚本

### 改进

- 🔧 完善了自动化发布工具
- 📝 更新了项目文档
- 🎯 提升了整体稳定性

## [2.1.1] - 2024-12-19

### 新增

- 💫 为悬浮提示添加了毛玻璃背景效果，提升视觉体验
- 🎨 半透明深色背景替代刺眼的白色背景
- ✨ 添加了 backdrop-filter 模糊效果和饱和度增强

### 修复

- 🐛 修复了悬浮菜单位置偏移问题，确保正确显示在鼠标附近
- 🔧 基于稳定的 2.1.0 版本进行优化，保持所有原有特效

### 改进

- 🎯 优化了悬浮提示的视觉效果，既美观又实用
- 💡 保持了彩虹光标、发光文字等所有特色功能
- 🔄 兼容 WebKit 内核浏览器（Chrome/Edge）

## [2.1.0] - 2024-12-19

### 新增

- ✨ 添加了颜色主题支持，现在可以在 VSCode 主题列表中直接选择 "Woodfish Dark"
- 🎨 修复了主题配置问题，确保主题能正确显示在 VSCode 中
- 📝 更新了主题文件名称，从 "BeardedTheme Arc" 改为 "Woodfish Dark"

### 修复

- 🐛 修复了 package.json 中缺少 themes 配置导致主题不显示的问题
- 🔧 修正了主题文件中的名称不匹配问题

### 更改

- 📦 版本号从 2.0.1 升级到 2.1.0
- 🔄 现在支持两种使用方式：作为颜色主题和作为 UI 自定义主题

## [1.0.0] - 2024-01-01

### 新增

- 🎨 初始版本发布
- 🌙 Woodfish Dark 深色主题
- ☀️ Woodfish Light 浅色主题
- ✨ 渐变样式支持，提供现代化视觉体验
- 🔧 自定义 CSS 样式配置功能
- 🔄 VSCode 更新后自动重新应用主题
- 📱 支持多种 VSCode 版本和 Cursor IDE
- 🎯 优化的语法高亮配色
- 🚀 轻量级设计，不影响编辑器性能
- 📝 完整的项目文档和贡献指南
- 🐛 完善的 Issue 模板和 PR 模板
- ⚡ 响应式设计和无障碍支持

### 技术特性

- 原创代码实现，完全规避版权风险
- 符合 VSCode 扩展开发最佳实践
- MIT 开源许可证
- 完整的 TypeScript 类型支持
- 自动化构建和打包流程

### 支持的功能

- 主题启用/禁用命令
- 自定义样式配置
- 版本兼容性检查
- 错误处理和用户提示
- 多平台支持（Windows、macOS、Linux）

---

## 版本说明

### 版本号格式

- **主版本号**：不兼容的 API 修改
- **次版本号**：向下兼容的功能性新增
- **修订号**：向下兼容的问题修正

### 更新类型说明

- **新增**：新功能
- **更改**：对现有功能的变更
- **弃用**：不再推荐使用的功能
- **移除**：已删除的功能
- **修复**：问题修复
- **安全**：安全相关的修复
