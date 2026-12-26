# Codex 桌面端适配说明

使用方法见 [apps/cli/README.md](../../apps/cli/README.md)。本文记录实测结论，供维护适配器时参考。

实测环境：Windows 11，商店版 `OpenAI.Codex` 26.1013.3656.0（应用版本 26.1013.31256），实测日期 2026-10-28，2026-11-13 复测。

## 原生悬浮卡的定位（#38）

官方 `OpenAI.Codex` 26.1117.3838.0 x64 离线包中，`webview/assets/async/136061.090860cc8e.js` 有两条渲染路径：一条把 `popover` 和透传的角色放在外层，直接子卡面带 `data-anchor-positioning="native"` 和 `data-placement`；另一条把这些属性放在同一元素。`0011cf82f3ca.css` 将外层设为零尺寸、固定在原点，右侧卡面用 `position-area: inline-end span-block-end` 加间距定位。8.1.4 把 `native` 节点的子元素当成卡面，漏掉了仍匹配对话框角色的外层。

在无头 Chromium 的双层复现页上，触发行是 `(60, 492, 262, 30)`。相同的 acrylic 参数下，卡面从 `(2, 0)` 回到 `(324, 492)`，鼠标能从行内横移并点击卡面按钮。外层的滤镜和动画均为 `none`，卡面保留 `url("#woodfish-acrylic") saturate(1.5)`；Radix 外层则保留宿主自己的定位 `transform`，Woodfish 不覆盖它。这是离线包静态核对与浏览器复现，不是对应版本的桌面实测。

## 2026-11-13 复测

版本没变（仍是 26.1013.3656.0），选择器和注入全部有效（`doctor` 无问题）。这次“效果没了”的根源不在 Woodfish：

| 现象 | 根源与处理 |
| --- | --- |
| Codex 启动即弹“无法加载 ChatGPT 配置 / No such file or directory (os error 2)”，没有任何渲染进程，CDP 目标列表为空 | `[desktop] runCodexInWindowsSubsystemForLinux = true` 时 agent 在 WSL 里读 `~/.codex/config.toml`，而 CC Switch 4.0.27 把 `model_catalog_json` 写成 Windows 绝对路径，WSL 里找不到。改成裸文件名 `'cc-switch-model-catalog.json'`（Codex 按配置目录解析相对路径，Windows 原生的 Codex CLI 和 WSL 里的都能读）。CC Switch 4.0.29 起在 WSL 模式下自己就写裸文件名（上游 2026-11-10 的修复），旧版切换供应商会写回绝对路径 |
| 从管理员终端（Orca 的终端就是）运行 `launch` 直接报错 | 旧代码一律拒绝。实测管理员身份下 `Invoke-CommandInDesktopPackage` 时好时坏（Chromium 会经 explorer 降权重启自己，加上 `--do-not-de-elevate`，有时根本起不来）。现在管理员身份下改为写一个转发批处理，交给 `explorer.exe` 以桌面的普通权限运行，Codex 始终以普通权限、带端口启动 |
| 截图里效果“没生效”、渐变迟迟不出现 | Codex 窗口被挡住时 Chromium 会把 `requestAnimationFrame` 拖到几秒一次，`PrintWindow` 拿到的是旧帧，渐变引擎按帧上色也会停。截图前先把 Codex 切到前台（`SetForegroundWindow` 受前台锁限制，常常无效，用 UI 自动化切换），这不是用户可见的问题 |

另外新增的界面定位点：

- 运行中的会话：侧栏行内出现 `motion-safe:animate-spin` 的转圈（Tailwind 工具类，不是哈希类名），用 `:has(.motion-safe\:animate-spin)` 识别；出错是 `text-danger` 图标，未读是强调色圆点（Codex 自己用 `--app-color-accent-blue` 画，换主题自动跟随）。
- 侧栏行：高 30px、宽约 212px、圆角 12.5px，文字距行左缘 8px，行左边到滚动容器左缘有 8px 空隙。选中效果先由负责人在 `docs/playground/tab-indicator.html` 里挑了 #8 旋转流光边框，2026-11-14 改为照抄 Bifrost「创建 Key」按钮（见下面“效果插件”一节，效果 `thread-ring`）。以后其他效果也用同样的 playground 让负责人挑（吐字效果见 `docs/playground/streaming-text.html`）。
- 右侧面板的标签页：`[data-app-shell-tab-controller] [role="tab"][aria-selected="true"]`（`role=tablist` 本身是 `sr-only` 的辅助节点）。
- “思考中”的扫光是 CSS module 类（`_cadencedShimmer*`），按规则不碰；运行状态由侧栏流光边框转得更快来表达。
- 菜单（Radix）没有入场动画，`data-state="open"` 可用来做淡入。

## 效果插件（2026-11-14 实测）

Codex 里的效果全部改成插件（`%APPDATA%\Woodfish\effects\<名字>\`，见 `apps/cli/README.md` 和效果文件夹里的 `AGENTS.md`）。在负责人本机的 Codex（26.1013.3656.0）上实测：

| 项目 | 结论 |
| --- | --- |
| 侧栏选中会话 | 照抄 Bifrost「创建 Key」按钮（`.ui-button--bridge` 小号：外圈 10px、面 8.5px）。行本身 `isolation: isolate`，`::after` 面和 `::before` 光晕都是 `z-index: -1`，压在行的背景（光谱环）上、行内文字下。行和直接祖先都没有 `overflow: hidden`，5px + 14px 模糊的光晕能透出来；侧栏滚动容器是 `contain: layout paint`，靠左右边缘的光晕会被裁掉一点。运行中（未选中）的会话光晕降到 0.2。截图：[整窗](codex-screenshots/effects-thread-ring-bifrost.jpg)、[放大](codex-screenshots/effects-thread-ring-bifrost-zoom.jpg) |
| 输入框光标 | ProseMirror 的原生光标设成 `caret-color: transparent`，在 Selection 的位置画一根 6px 的光标，长相和 VS Code 里 Woodfish 的光标一样（900% 高的渐变往上滑）。截图：[打字和粒子](codex-screenshots/effects-codex-composer-typing.jpg)、[按 Home 时的拖尾](codex-screenshots/effects-codex-caret-trail.jpg) |
| 流式回复 = AI 在打字 | 每 400ms 看一次“当前会话在运行、最后一条回复在最后一条用户消息之后”，找到就只对那条回复挂 MutationObserver，每帧最多算一次末尾位置（`Range.getClientRects`），发插入事件和来源为 ai 的光标事件；回复写完发 `streamEnd`。效果都不改回复的 DOM。截图：[吐字中的光标、拖尾、淡入和粒子](codex-screenshots/effects-codex-streaming.jpg) |
| 拖尾 | 光标拖尾照 Animations 画单色白带子（长度 12）。负责人只要文字光标的拖尾，鼠标拖尾 `mouse-trail` 在 8.1.1 从 Codex 和 VS Code 整个删掉（升级时没改过的副本自动删除）。截图：[按 End 时扫过整行的光标拖尾](codex-screenshots/effects-codex-caret-trail-sweep.jpg)、[打字时的光标拖尾和粒子](codex-screenshots/effects-codex-typing-trail.jpg)（带子的头盖在光标上，停下后收拢、露出彩虹光标） |
| user.css | 效果文件夹里的 `user.css` 挂在 `<body>` 里（排在宿主和 Woodfish 所有 `<head>` 样式后面，不用 `!important` 就赢）。每个参数是 `--woodfish-<效果>-<参数>`，效果宿主每次挂样式、换主题、`user.css` 变化时读 `:root` 的计算值，合法的值盖在 `params.json` 上再交给效果（`ctx.params`、核心效果的引擎），所以画布上的拖尾、粒子不用改代码。光谱环、光标、回复正文的渐变色是额外变量（`--woodfish-thread-ring-stops` 等）。变量清单在效果文件夹的 `README.md`（`packages/effects/scripts/css-variables.js` 按 `effect.json` 生成）。保存后约 1 秒生效；设置页「Woodfish 外观」里「打开 user.css」（监视进程用 `explorer.exe` 打开，负责人机器上是 VS Code）和「恢复默认」走 `__woodfishCodexReload` binding 的 `open-user-css` / `reset-user-css`。截图：[写一行改拖尾颜色前后](codex-screenshots/effects-codex-user-css-trail-color.jpg)、[设置页入口](codex-screenshots/effects-settings-user-css.jpg) |
| AI 换行 | 一开始光标拖尾在换行时往回扫过整行，一大块白色盖住新字；现在来源为 ai 时换行直接从下一行开头重开（你自己的光标仍照 Animations 原样扫） |
| 设置页 | 设置 → 外观里“Woodfish 外观”一节：17 套主题、按 `effect.json` 生成的效果开关和参数、背景图片、「刷新效果」「全部恢复默认」。改动先在页面上预览，300ms 后经 `__woodfishCodexSaveSettings` 交给监视进程写进 `params.json`，监视进程看到文件变化再重新注入（同一份数据，改文件和改页面互相可见）。截图：[外观页](codex-screenshots/effects-settings-page.jpg)、[参数展开](codex-screenshots/effects-settings-params.jpg) |
| 刷新 | 保存效果文件后约 250ms 重新注入（监视进程 `fs.watch` 效果文件夹）。「刷新效果」、Ctrl+Alt+R 走新的 binding `__woodfishCodexReload`，`woodfish reload` 写 `effects/.reload`；三者都让页面重启全部效果（包括失败过的）。页面上的效果报错经 `__woodfishCodexLog` 写进监视进程日志 |
| 性能 | 真实流式回复里 5 秒窗口：流式相关效果开着，帧间隔平均 4.72ms、p95 8.4ms、最长 20.9ms；关掉 4.68 / 8.4 / 16.7ms；两边都没有 long task |
| 让 Codex 改效果 | 在负责人的 Codex 里新开聊天说“Woodfish 打字时迸出来的粒子，帮我改成金色的，再稍微大一点。效果文件夹在 %APPDATA%\Woodfish\effects。”用时 2 分 18 秒：读 `AGENTS.md` → 读 `typing-particles` 的 README、`effect.json`、`effect.js` → 新建 `params.json`（`colors: single`、`color: #FFD700`、`size: 2.8`）→ 跑 `codex effects` 看状态、`reload` 刷新，没碰 `effect.js`。约 40 秒花在找 `woodfish` 命令（不在 PATH 里，最后用了 `%LOCALAPPDATA%\Woodfish\woodfish.js`），所以 `AGENTS.md` 补了这条路径。没试过不告诉它文件夹位置的说法。截图：[改完后打字](codex-screenshots/effects-ai-demo-gold-particles.jpg) |

截图要点：Codex 窗口被挡住时 Chromium 把它标成 `hidden`（效果也会暂停），`PrintWindow` 拿到的是很久以前的帧——这次第一张截图里还是旧的 #8 光环。先用 UI 自动化把窗口切到前台（窗口标题是 `ChatGPT`），或者直接用 CDP 的 `Page.captureScreenshot` 截页面内容（背景开着时没有透明区域，不会出现白底）。拖尾要在鼠标还在动时截，而且 `clip` 的 `scale` 只能是 1：别的倍率会让页面按另一个倍率重画，效果画布被清空，截出来没有拖尾（粒子还在飞所以照样能截到）。CDP 发 Ctrl+, 打不开设置，要点头像菜单里的“设置”。

2026-11-14 下午又踩到的：Codex 关窗后缩在托盘里（托盘图标叫 “ChatGPT”），这时 `Page.captureScreenshot` 一直不返回，`Page.startScreencast` 一帧都没有，`Page.bringToFront` 也叫不出窗口；要点托盘图标。从托盘出来后渲染区可能卡在 752×114，把窗口最大化（或改一下大小）才恢复。光标拖尾在高刷屏上几十毫秒就收拢，按 Home / End 让光标跳过整行，同时连续调 `Page.captureScreenshot`（带 `clip`，约 20 ms 一张），再从里面挑带子扫到一半的那张。截完把窗口还原、关回托盘，输入框里的测试文字清掉。

VS Code 一侧在 1.144 的测试版里实测：工作台的 CSP 带 `require-trusted-types-for 'script'`，但 `import()` 全局存储里的 `effects.mjs` 可以用；编辑器用 EditContext（`.native-edit-context`），没有 `input` 事件，所以靠 keydown 加光标元素 `top/left` 的变化合成插入事件。改 VS Code 设置后不用重新加载窗口，下一次打字粒子就换了颜色和数量。截图：[打字](codex-screenshots/effects-vscode-typing.jpg)、[热刷新后](codex-screenshots/effects-vscode-hot-reload.jpg)。

## 光标只画在看得见的地方（2026-11-20 实测，#37）

在本机 Codex 26.1013.3656.0 上，两个同时输出的会话里复现并验证：

- **Codex 会把最近打开过的会话留在页面里**：每个是一个 `[data-codex-history-swipe-page]`，不在屏幕上的 `display: none`，过一阵才卸掉，在 DOM 里可能排在当前会话后面。以前按整页 DOM 顺序取“最后一条回复”，会挂到藏起来的会话上：正在输出的会话没有吐字光标；切到那个会话时，滚动触发的重新定位把吐字光标放到它早已写完的最后一条回复上（约 0.3 秒后被 400ms 轮询清掉）。现在只在有尺寸的那个 `[data-app-action-timeline-scroll]` 里找；侧栏 `data-app-action-sidebar-thread-active` 一变就立即重查；回复所在页被藏起时光标立即隐藏、藏着时写的字不再补报；新字出来之前，重新定位不显示光标。
- **输入框盖住回复的地方**：`[data-thread-scroll-footer]`（`absolute; bottom: 0`，`z-index: 20`，`pointer-events: none`）和里面的不透明底条从输入框上沿开始，横跨整个对话区。回复的可见范围 = 视口与各层裁剪祖先（`overflow` 不是 `visible`，按轴；有 `overflow: clip/visible` 的祖先纵向跨 −2600～8700px）的交集，再在底条上沿截断；锚点再用 `elementFromPoint` 查一次，被菜单等盖住也算看不见。看不见时不发插入事件、光标事件 `visible: false`；看得见时事件带 `clip`，光标和拖尾按它裁剪。
- **草稿长了输入框有动画**：编辑区滚动容器 `min-height` 过渡 0.3s、外层 `height` 0.22s，输入后立刻量会把新行算在可见范围外，之后没有任何事件。打字监听因此还观察编辑区滚动容器的尺寸变化（`ResizeObserver`），量到的是动画结束后的位置。
- **单行输入框（「你的 Dot」）给每个直接子元素加了 `overflow: hidden`**（`*:overflow-hidden`，同一串类还有 `*:h-full!`、`*:min-h-0!`、`*:flex-1`）：Woodfish 的光标层是挂在编辑区旁边的零宽兄弟，被它裁得一干二净，而原生光标已设为透明，插入点处什么都没有（#42）。光标层的 inline 样式自带 `overflow:visible`，范围仍由 `clip-path` 限制；多行输入框没有这条类，所以只有单行出问题。验证：Codex 26.1120.5083.0 上账号没有 Dot 的使用权（输入框不可编辑），把对话输入框外层换成 Dot 的单行类串来复现，修复前光标条被裁掉、修复后在文字中间可见并跟随；多行草稿的 `scrollHeight` 仍等于编辑区高度，滚出可见范围的光标仍被隐藏。
- 修复前后对比（同一窗口）：多行草稿滚动后输入框光标画在回复正文上 → 不再出现；回复滚到输入框后面时输入框里多出吐字光标和白色拖尾 → 吐字光标在越过输入框上沿时隐藏，26 次光标事件中压在输入框上的 0 次；从输出中的会话切到已写完的会话，最后一条回复上冒出吐字光标 → 不再出现，切到另一个输出中的会话时光标落在它自己的回复末尾。

## 窗口背景（2026-11-13 实测）

| 项目 | 结论 |
| --- | --- |
| 图片怎么进页面 | CSP 是 `img-src 'self' app: blob: data: https:`，但 `connect-src` 没有 `data:`，所以页面不能 `fetch` data URL。做法：监视进程把图片 base64 交给页面，页面用 `atob` 解成 `Blob`、`URL.createObjectURL` 得到 `blob:` 地址写进 CSS 变量。注入脚本只带图片编号，改设置不会重传整张图；CDP overlay 产物不内嵌图片（约 190 KB），Codex++ 用户脚本内嵌《彩云》（约 500 KB） |
| binding 刷新后会丢 | `Runtime.addBinding` 注册的函数在 `location.reload()` 后**不在了**（设置用的 `__woodfishCodexSaveSettings` 也一样，之前没发现）。监视进程现在每次 `Page.loadEventFired` 都重新注册，页面端发请求前最多等 10 秒 binding 出现 |
| 哪些元素要清掉底色 | 背景开启且未降低透明度时清掉 `body`、`main.bg-surface`、`[data-app-shell-main-surface]`、`[data-app-shell-surface-backing]`、Dot 的 `.messaging-root.messaging-embedded` 与 `.thread-pane`，以及设置等页面的容器 `[data-codex-history-swipe-page] > .electron\:bg-surface`。侧栏 `[data-sidebar-navigation-root]` 原本是 65% 表面色，改成 35% 毛玻璃 |
| 内容会滚到下面的地方 | 顶部渐隐 `[data-app-shell-main-content-top-fade] > [aria-hidden="true"]`、输入框后方底条 `[data-thread-scroll-footer] > .bg-surface.pointer-events-none` 和它上面的 `.from-surface` 渐隐。为避免滚动容器内出现 `background-attachment: fixed` 与 `mask-image` 触发 Windows 10 主线程重绘（`kHasBackgroundAttachmentFixedObjects`），背景层 `body::before` 提升为独立 GPU 合成层（`position: fixed; contain: strict; transform: translateZ(0)`），对话滚动容器加上 `contain: layout style`，顶/底部渐隐与底条改用轻量半透明主题渐变遮罩，侧栏和输入框模糊副本使用 `background-attachment: scroll`。Codex 26.1120+ 改在 `[data-thread-scroll-footer]` 的直接父容器上用 `::before`（渐隐）和 `::after`（实底 `var(--color-surface)`）铺底条，开启背景且未降低透明度时将这两个伪元素的 `background` 清为透明（排除 `body` 以保护背景图层），输入框表面本身保持不变（#47） |
| Win10 滚动优化与流畅模式 | 默认渲染层已移除全页 `background-attachment: fixed`、将 `thread-ring` 外光晕从逐帧 `filter: blur(14px)` 改为无滤镜静态径向渐变、`rainbow-text` 支持 `scope: headings`（仅标题）并紧缩输入框聚焦阴影半径；外观面板与 CLI（`--set performanceMode=performance`）额外提供一键「流畅模式」，保留配色、字体与苹果圆角，同时自动关闭全屏透明叠加、正文彩虹重绘、代码发光、流光动画与浮层 `backdrop-filter`，不改写用户各效果文件夹的 `params.json` |
| 输入框 | Codex 自己有 `--composer-layout-surface-background` / `--composer-layout-surface-backdrop-filter` 两个变量（变体 `default` / `opaque`）。Woodfish 把两者清空，改画背景的模糊副本加 35% 主题色 |
| 拖入图片 | 只在设置 → 外观页打开时拦截（捕获阶段，且只拦图片文件），不影响平时把图片拖进输入框当附件 |
| 性能：不用实时 backdrop-filter | 第一版给侧栏、输入框和底条用 `backdrop-filter: blur(10px)`。滚动没有差别，但**流式输出时帧时间约翻倍**（4 秒一段交替测：开 10.9 / 11.5 / 20.6 ms，关 6.7 / 7.5 / 11.9 ms）：侧栏里运行中的指示条、输入框的光标动画、滚到输入框下面的新文字，每一帧都逼它重算。背景本身是静止的，所以改成**预先模糊的静态副本**：页面拿到图片后用 canvas 生成一张 640px 的模糊副本（`--woodfish-background-image-soft`），侧栏和输入框画副本加 35% 主题色和 10% 亮度层，全程没有 `backdrop-filter`。等待模型思考时（指示条和光标在动）开 / 关都是 4.2–4.5 ms，没有差别 |
| 性能：实测 | 32000px 的长会话，每帧滚 30px：前 12000px 背景开 7.5 / 8.5 ms、关 6.5 / 7.0 ms，p95 都是 16.7 ms。流式输出（3.5 秒一段交替）：开 8.4 / 7.3 / 9.5 ms，关 7.6 / 6.8 / 5.0 ms；把底条和输入框换成纯色不更快（8.5 / 9.8 / 12.6 ms），剩下的 1–4 ms 是“对话区透明、底下有图”本身的代价，都在 60 Hz 的帧预算内。显示器是高刷屏，帧间隔基准约 4 ms |

截图（窗口切到前台后用 `PrintWindow` 截取）：[深色，关闭背景](codex-screenshots/background-before-dark.jpg)、[深色，默认《彩云》](codex-screenshots/background-after-dark.jpg)、[浅色](codex-screenshots/background-after-light.jpg)、[设置页的背景区](codex-screenshots/background-panel.jpg)。和负责人 VS Code 的观感对比：VS Code 里是 shalldie.background 把图以 15% 盖在**整个界面上面**（深色用 `screen` 混合，文字也被染上一层）；这里图在**底下**，同样 15% 的浓度，文字和代码块不被覆盖，侧栏多了一层磨砂。

### 本地视频背景（#50）

| 项目 | 实现与机制 |
| --- | --- |
| 支持格式与上限 | 支持 MP4、WebM、MOV、MKV，体积上限 **216 MiB**（`CODEX_BACKGROUND_VIDEO_MAX_MB = 216`，即 `216 × 1024 × 1024` 字节）。`apps/chatgpt-app/src/backgroundVideo.ts` 校验 EBML DocType（`webm` / `matroska`）与 ISO BMFF / QuickTime box 结构及 `ftyp` 品牌（含 `av01`、`hev1`、`hvc1`、`qt  ` 等），明确拒绝动态 WebP |
| 磁盘流式引用与存储 | 导入时由 `saveBackgroundVideo` 按块流式校验大小与 SHA-256，在 `%APPDATA%\Woodfish\backgrounds\` 落盘（12 位哈希命名，最多 30 个素材，索引由 `backgroundIndexLock` 并发协调）。播放与面板预览不经 base64 CDP binding 传视频字节，而是通过 `__woodfishCodexBackground` 交换素材编号后，由监视进程用 `DOM.setFileInputFiles` 将磁盘文件路径直接注入隐藏 `<input type="file">`，页面侧以 `URL.createObjectURL` 驱动隐藏 `<video>` 静音循环播放；首帧缩略图按需截取 240px 静态 WebP 缓存在 `<id>.thumb.webp` |
| 视频壁纸失焦时暂停 | `pauseVideoWhenUnfocused` 默认开启：失焦或隐藏时定格并暂停视频，恢复焦点后从原进度继续。修改设置后需完全退出并重新启动 Codex 才会生效；关闭时 Woodfish 启动 Codex 会带上禁用窗口遮挡节流的参数，无论是否启用背景、选了哪种壁纸。当前进程始终沿用启动时的模式。前台播放不定时抓帧。 |
| 异常回退与句柄释放 | 前台播放就绪（`ready`）后启动 1s 看门狗（避免大视频首帧解码超过 5 秒误触发回退），连续 5 秒无新渲染帧、`error`/`ended` 事件或 `SystemInfo.getInfo` GPU 进程崩溃计数上升均自动回退到默认静态《彩云》，解码失败时仅在前台弹出非阻断右下角 `<dialog>`；切换或删除正在播放的视频前先卸载 `<video>` `src` 释放 Windows 文件句柄，磁盘删除与落盘重命名均通过 `retryFileLock` / `maxRetries` 重试 |

### Wallpaper Engine Workshop

工坊壁纸沿用现有背景区：默认最多显示一行，展开后每页最多显示四行。

| 项目 | 边界 |
| --- | --- |
| 明确启用后才发现 | 仅 Windows；用户在外观面板明确开启 `workshopEnabled: true` 后，才自动发现 Steam 并扫描已下载的 Workshop。默认 `false`，不做 Steam 探测、Workshop 扫描或媒体读取 |
| 扫描与预览 | Steam 注册表查询与本地库扫描异步执行；目录按批检查，不访问 UNC 路径。面板按需加载预览，最多并发请求 3 张工坊缩略图 |
| 图片与视频校验 | 图片仅接受通过校验的 JPG、PNG、静态 WebP；视频沿用 MP4、WebM、MOV、MKV 格式校验。不支持 Web 或 Application 壁纸 |
| 原文件与失效回退 | 只读引用 Steam 原文件，不复制到 Woodfish 素材库，也不删除 Steam 原文件；文件消失时临时回退默认背景，保留已存选择，不将回退结果写回设置 |
| 视频体积与性能 | Workshop 视频从磁盘流式引用，不设 Workshop 文件大小上限；上节手动导入的 **216 MiB** 上限保持不变。容器格式通过校验不保证可解码，播放能力与开销取决于宿主编解码器、视频编码和分辨率 |

#### 可选 Scene 渲染器

在仓库安装依赖后，运行 `pnpm --filter ./apps/cli codex:scene:build`。将生成的 `apps/cli/out/woodfish-scene-engine.js` 放入 `%APPDATA%\Woodfish`（或自定义的 `WOODFISH_DATA_DIR`），再重启 Woodfish 守护进程。渲染器不随主包分发。未安装渲染器时，工坊只显示图片和视频；安装后也要手动启用工坊，才会列出本地 Scene。 渲染器文件上限为 4 MiB；如果提示版本不兼容，请用当前源码重新构建。

选中场景且窗口在前台时才加载本地渲染器和场景包。失焦或最小化时，若已有画面则保留最后一帧，再销毁实例并释放 WebGL 上下文；回到前台后，新的场景画面可显示时才移除定格。切走场景或关闭工坊会一并清除定格。场景始终遵循这套规则，不受「视频壁纸失焦时暂停」开关影响。场景不执行工坊脚本，只传递鼠标位置，不传点击。场景包上限为 256 MiB，其中包头最多 4 MiB、场景 JSON 最多 16 MiB；超过限制时回退到默认背景，不影响工坊视频。

## 一直生效：自动恢复

`woodfish codex autostart on` 注册计划任务 `\Woodfish\Woodfish Codex`：当前用户登录时触发、`Interactive` + `Limited`（普通权限，管理员终端里注册也一样）、不限运行时长，动作是 `conhost.exe --headless <运行时> codex daemon`（`--headless` 让控制台程序完全没有窗口）。任务跑的是 CLI 在 `%LOCALAPPDATA%\Woodfish` 的私有副本，三种装法各不相同：npm / 仓库是 `node.exe woodfish.js`，单文件是复制过去的 `woodfish.exe`，VS Code 扩展是 `cmd.exe /d /c woodfish.cmd`（批处理里 `chcp 65001`、`set ELECTRON_RUN_AS_NODE=1` 再调 `Code.exe woodfish.js`，计划任务和快捷方式都设不了环境变量）。移动仓库、清 npx 缓存、更新扩展、删掉下载的 exe 都不影响它；再运行一次 `autostart on` 换成新副本（运行中的 exe 不能覆盖，先改名成 `.old`，下次删掉）。

常驻进程的判断：

- Codex 没在运行：每 2 秒 `tasklist` 一次，同时**监视 Codex 的数据文件夹** `%LOCALAPPDATA%\Packages\<family>\LocalCache\Roaming\Codex`（Codex 的 Electron 配置在 `%APPDATA%\Codex`，商店把它重定向到这里）。Codex 启动后约 0.3 秒就写 `web\Codex\lockfile`，监视立刻把常驻进程叫醒，不用等下一次轮询。Codex 运行时它一直在写这里，所以只在 Codex 关着时监视。文件夹不存在或监视失败时退回轮询。
- 带着活的调试端口：直接注入，等 Codex 关闭连接后继续巡视；`launch` 起的监视进程已在服务这个端口时不重复注入。
- **带着端口参数、但端口还没响应、且启动不到 45 秒**：是 `launch` 或开始菜单“Woodfish Codex”正在带端口启动，等它（以前会被当成“没有端口”再重启一次）。
- 没有端口、且启动不到 90 秒（用户刚从开始菜单、任务栏或开机自启打开）：结束它（直接 `taskkill /T /F`，不经 PowerShell）并带随机端口重新启动。每个进程只处理一次。
- 没有端口、但已经运行一段时间：不打断，下次启动时生效。
- 安装位置只在常驻进程启动时和“有 ChatGPT.exe 但对不上已知安装”时重新 `Get-AppxPackage`，商店更新换了目录也能跟上；管理员判断只问一次。

### 原快捷方式打开时的实测（2026-11-14，本机）

用 `Get-Process` 每 50 ms 记一次 Codex 进程和可见窗口，从点开 Codex（`explorer shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App`，等同开始菜单）算起：

| 情形 | 发现并结束 Codex | 带效果的窗口出现 |
| --- | --- | --- |
| 原版 Codex（没有 Woodfish） | — | 7.4 / 8.6 秒（两次） |
| 改进前的常驻进程 | 启动后 3.5 秒发现，4.7 秒结束 | 16.3 秒 |
| 现在：node / 编辑器运行时 / 单文件 exe | 启动后约 1.4 秒发现，2.2～2.3 秒结束 | 10.7 / 11.5 秒 |
| 开始菜单“Woodfish Codex”（直接带端口启动） | — | 约 9.5 秒 |

结论：常驻进程从不改用户的快捷方式；它结束 Codex 时 Codex 还没出窗口（Codex 自己要 7 秒左右），所以用户看不到“闪一下”，只是窗口比原版晚 2～4 秒。慢得多的机器上 Codex 出窗口更晚，余量更大；如果 Codex 将来启动快到 2 秒内出窗口，才会重新看到一次闪烁。想完全省掉这次重启就用“Woodfish Codex”入口。

`autostart off` 停止常驻进程、删除任务和空的 `\Woodfish\` 文件夹；`uninstall` 也会做这一步，并删掉“Woodfish Codex”开始菜单项。日志在 `%LOCALAPPDATA%\Woodfish\codex-daemon.log`（超过 1 MB 重新开始）。用 `taskkill /F` 结束常驻进程算任务失败，计划任务会在一分钟后把它拉起来（RestartCount 3）。常驻状态文件 `codex-daemon.json` 与监视状态文件 `codex-state.json` 在判活和停止前都会通过原生进程查询（Windows 用免模块 .NET `System.Management.ManagementObjectSearcher` 查询 `Win32_Process`，不依赖 `wmic.exe` 或 `CimCmdlets` 模块加载，失败时降级 `tasklist.exe`）核验命令行身份：仅确认属于 Woodfish 对应角色才视作运行中或发送终止信号，遇到 Windows PID 复用、跨用户/高权限进程或损坏状态文件时会自动忽略并安全清理，既不死锁也不误杀无关进程。

### 编辑器运行时与单文件 exe 的坑

- **不要用 `-EncodedCommand` 调 PowerShell**：单文件 `woodfish.exe`（没有签名）起的 `powershell -EncodedCommand` 会被 Windows Defender 扣住 30 秒以上（同一脚本用 `-Command` 或 `-File` 0.6 秒，node.exe 起的 `-EncodedCommand` 也是 0.6 秒）；从测试版 VS Code 起的也出现过。直接执行和管理员终端的 `explorer` 中转都通过 `-File` 执行临时 `.ps1`（UTF-8 带 BOM，Windows PowerShell 5.1 才认中文），用完删除。
- **兼容 PowerShell `ConstrainedLanguage` 模式**：`prepareScript` 与所有内嵌 PowerShell 脚本（`windows.ts`、`processIdentity.ts`、`codexCli.ts`）均在设置 `[Console]::OutputEncoding`、调用非核心 .NET（`[Environment]`、`[Security.Principal.WindowsIdentity]`、`[Convert]::ToBase64String`、`[Console]::WriteLine`、`[pscustomobject]`、`[IO.Path]`、`[ManagementDateTimeConverter]`）与 COM（`WScript.Shell`、`Schedule.Service`）或 `ScheduledTasks` 模块前检测 `$ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage'`；在 `ConstrainedLanguage` 下不调用无效的 `chcp 65001`，而是通过 `Set-Content -Encoding UTF8` 临时文件回传结构化输出（免疫 CP936/OEM 代码页乱码），并自动降级为内建 cmdlet（`Split-Path`、`ConvertTo-Json`、`Get-ItemProperty`）、`whoami.exe` SID、`schtasks.exe /Create /XML`（`readAutostart` / `removeAutostart` 亦走 `schtasks.exe`）与包含标准 `IDList` + `LinkInfo` 的纯字节 MS-SHLLINK `.lnk` 生成。
- **`ELECTRON_RUN_AS_NODE` 不能往下传**：VS Code 扩展用 `Code.exe` + `ELECTRON_RUN_AS_NODE=1` 跑 CLI。CLI 一启动就从环境里删掉它（否则经它打开的 Electron 程序，比如用 VS Code 打开 `user.css`，会以 Node 方式启动、打不开窗口），只在启动自己的监视进程时加回去。Codex 自己的 RunAsNode fuse 是关的，不受影响。
- **VS Code 更新会结束常驻进程**：VS Code 的 inno-updater 会等安装目录里的 `Code.exe` 进程 30 秒，然后 `TerminateProcess`（退出码 0，计划任务不会重启它）。扩展激活时看到 `woodfish.cmd` 在、常驻进程不在，就 `schtasks /Run` 一次。监视进程被结束时效果仍留在页面里，常驻进程回来后重新接管。
- 单文件 exe 是 Node 22 的 single executable application：`process.argv[1]` 也是 exe 本身、`require.main === module` 成立，所以 `cliPath` 为空、自启命令不带脚本。文件属性里显示的是 Node.js 的名字和版本，没有代码签名，下载后第一次运行可能出现 SmartScreen 提示。

## 安装形态

- 2026-11-19 核对 [OpenAI 部署文档](https://learn.chatgpt.com/codex/enterprise/windows-deployment)：官网安装器和 `winget install 9PLM9XGG6VKS -s msstore` 都通过商店安装；企业可在不打开商店的情况下部署官方离线 MSIX。Microsoft 目录中 `9PLM9XGG6VKS` 对应 `OpenAI.Codex_2p2nqsd0c76g0`，`9NT1R1C2HH7J` 是独立的 ChatGPT Classic（`OpenAI.ChatGPT-Desktop`），不是适配目标。
- 本机商店包 `26.1013.3656.0` 和官方离线 x64、Arm64 包 `26.1111.2228.0` 的清单具有相同身份、发布者、`App` 启动入口和 `app\ChatGPT.exe`；离线包也包含 `app/resources/app.asar`。按当前用户注册信息取安装目录（默认 `C:\Program Files\WindowsApps\...`，不假定盘符），Electron 数据目录同为 `%LOCALAPPDATA%\Packages\OpenAI.Codex_2p2nqsd0c76g0\LocalCache\Roaming\Codex`。离线包结论来自清单和包内容，未安装或带调试端口实启。
- 运行时是 OpenAI 的 owl（Chromium 155.0.8059.80），里面承载 Electron 42 打包的应用 `openai-codex-electron`。
- Electron fuse 中，asar 完整性校验和 OnlyLoadAppFromAsar 已开启，RunAsNode、NODE_OPTIONS、`--inspect` 已关闭。**Woodfish 从不修改应用文件。**
- 应用只允许单实例运行。正式版禁用 DevTools，主进程代码里也没有远程调试相关逻辑，但 Chromium 自身的 `--remote-debugging-port` 开关有效。

## 实测结论

| 项目 | 结论 |
| --- | --- |
| 关闭窗口 | `CloseMainWindow` 只会把窗口缩到托盘，全部进程继续运行。要重启只能结束进程树（`taskkill /T /F`），需先征得用户同意 |
| 后台任务 | `~/.codex/packages/app-server-daemon/.../codex.exe` 是独立进程，界面进程重启时它不受影响 |
| 带端口启动 | `Invoke-CommandInDesktopPackage -PackageFamilyName <family> -AppId App -Command conhost.exe -Args '--headless cmd.exe /d /c "<wrapper.cmd>"' -PreventBreakaway` 让包内批处理不弹控制台；wrapper 内用 `start "" /b "<ChatGPT.exe>" --remote-debugging-port=P --remote-debugging-address=127.0.0.1 --remote-allow-origins=http://127.0.0.1:P`。**不需要开发者模式** |
| 端口绑定 | 只监听 `127.0.0.1:P`，属于主进程 |
| `DevToolsActivePort` | **Codex 不写这个文件**，包目录里那份是旧文件，不能用来判断端口。改为按主进程查监听端口，再用 `/json/version` 确认 |
| CDP 目标 | 主窗口为 `type=page`、`app://-/index.html`（允许如 `?restoreLastRoute=1` 等查询参数或 `#hash`，排除 `?initialRoute=`）。实测 26.1218.6710.0（Chromium 159.0.8154.113，Electron Fuses `010011001` 未变）启动早期 `/json/list` 短暂为空，随后以 `app://-/index.html?restoreLastRoute=1` 停留约 5.3–5.6s 再收敛到裸 `app://-/index.html`，仅监听 IPv4 `127.0.0.1`。另有 `?initialRoute=/avatar-overlay`、`detached-window.html`、webview（`chatgpt.com`、`codex-sandbox://...`）和 iframe，全部跳过 |
| Origin | Node 22 自带的 WebSocket 能在 `--remote-allow-origins` 限制下正常连接 |
| 注入脚本的生命周期 | `Page.addScriptToEvaluateOnNewDocument` **随注册它的 CDP 会话结束而失效**：会话还连着时刷新页面能看到标记，会话关闭后再刷新就没有了。所以需要常驻的监视进程 |
| 刷新页面 | `Page.reload` / `location.reload()` 安全，界面几秒内恢复 |
| `config.toml` 生效时机 | Codex 重启后 5 秒内生效，前提是同时写入 `accentSource = "custom"`（见下一节）。Codex 运行期间也会自行改写这个文件（如 `service_tier`、模型计数），所以只能按键修改 |
| CDP binding | `Runtime.addBinding` 注册的函数被页面调用时，即使没有 `Runtime.enable` 也会收到 `Runtime.bindingCalled`，监视进程因此不必接收页面的控制台输出 |

## 原生配色：设置来源

Codex 界面的外观设置确实保存在 Windows 的 `~/.codex/config.toml`，重启后生效（启动后 5 秒内）。之前改了不生效，是因为缺少 **`accentSource = "custom"`**：缺了这个键，Codex 会把强调色当作 ChatGPT 账号同步的颜色，用账号颜色替换掉。在 Codex 设置页里手动改一次强调色，它自己就会写入 `accent` 和 `accentSource = "custom"`。Woodfish 的原生配色因此总是同时写这两个键。

深色和浅色各有一张表（`appearanceDarkChromeTheme` / `appearanceLightChromeTheme`），互不影响；`desktop.appearanceTheme`（`system` / `light` / `dark`）决定当前使用哪一张。深色表同样需要 `accentSource = "custom"`：缺了它，实测深色主题会显示账号同步的颜色（本机是绿色 `#53b559`）。

截图验证深色效果时不要用 CDP 的 `Page.captureScreenshot`：Codex 的侧栏和窗口外框是半透明的，会透出 Windows 11 的 Mica 材质，CDP 截图会把这些透明区域画成白色。用 `PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT)` 截取窗口本身即可，结果与屏幕上合成后的像素一致，而且窗口被其他程序挡住时也能截。窗口最小化时要先不激活地还原（`ShowWindow(SW_SHOWNOACTIVATE)`），等两秒左右让 Chromium 重绘。

（排查过程中确认过：界面不读 WSL 里的 `~/.codex/config.toml`；`desktop.sansFontSize` 这个键名不对，所以那次对照实验没有参考价值。）

app-server 接口本身可用：守护进程监听 `~/.codex/app-server-control/app-server-control.sock`，协议是 Unix 套接字上的 WebSocket，每帧一条 JSON-RPC 消息（不带 `"jsonrpc"` 字段），先发 `initialize`（`clientInfo.name` 和 `version` 必填），再发 `initialized`。Windows 上 Node 不能直接连 AF_UNIX，需要通过 `codex stdio-to-uds <socket>` 中转。写入后不会通知其他客户端。

## 主题交换格式

外观设置页的“复制主题”按钮会通过 Codex 自己的进程间通信写入剪贴板（不经过 `navigator.clipboard`），内容是：

```text
codex-theme-v1:{"codeThemeId":"codex","theme":{"accent":"#53b559","accentSource":"chatgpt","contrast":60,"fonts":{"code":null,"ui":null},"ink":"#ffffff","opaqueWindows":false,"semanticColors":{"diffAdded":"#40c977","diffRemoved":"#fa423e","skill":"#ad7bf9"},"surface":"#181818"},"variant":"dark"}
```

`theme` 就是 `config.toml` 里的 chrome theme 表，“导入主题”接受同样的字符串。深色代码主题只有“ChatGPT”（id 为 `codex`）和“Codex 主题”两个可选，所以 Woodfish 的语法配色只能靠注入。

## 渲染端结构

- **主题变量**：全部定义在 `@layer theme` 中，包括应用根据设置在运行时生成的那个 `<style>`。由于不分层的样式优先于任何分层样式，Woodfish 注入一个**不带 layer 的 `<style>`** 就能覆盖它们，不需要 `!important`。
- **变量层级**：
  - `--app-color-*`：由设置生成，例如 `--app-color-text-accent`、`--app-color-background-surface`。
  - `--color-*`：语义变量，例如 `--color-text`、`--color-surface-elevated`。
  - `--color-token-*`：旧版变量。
  - `--color-codex-syntax-{keyword,string,comment,variable,name,literal,attribute,error}`：代码语法色。
- **根节点属性**：
  - `data-theme="light|dark"`（另有 `--theme-variant`）
  - `data-codex-os=win32`、`data-codex-window-type=electron`、`data-codex-window-chrome=application-menu`、`data-reduced-motion`
  - 字体变量写在 `<html>` / `<body>` 的内联 style 上（如 `--font-ui-family`、`--font-code-size`）
- **代码块**：`[data-code-block=true][data-markdown-copy=code-block]` → `[data-code-block-source=true]` → `code` → `span`。语法高亮使用 **highlight.js 类名**（`.hljs-keyword` 等），颜色来自 `--color-codex-syntax-*`。纯文本代码块只有一个不带类名的 `span`。
- **助手回复**：`[data-markdown-text-style=assistant-message]`（CSS module 类名 `_MarkdownRoot_*`）、`[data-local-conversation-final-assistant=true]`。Codex++ 文档里提到的 `data-message-author-role` 和 `data-testid="conversation-turn"` 在这个版本中**不存在**。
- **diff**：使用自定义元素 `<diffs-container>`，内容在**开放的 Shadow Root** 里：`pre[data-diff] > code[data-code] > div[data-content] > div[data-line]`，每个 token 是一个 `<span style="color:#…">`（Shiki 输出，颜色写在行内）。页面样式进不了 Shadow Root，CSS 变量可以：背景、增删色通过 `--diffs-*`、`--codex-diffs-*`、`--color-codex-diff-*` 变量跟随配色。Woodfish 在每个 Shadow Root 里放一份 token 样式，并把 Shadow Root 交给渐变引擎。查看器只在可见时渲染，窗口最小化时里面只有一个占位元素。
  - token 颜色来自 Codex 的“代码主题”设置，不是 `--color-codex-syntax-*`。实测深色默认主题（ChatGPT）：关键字 `#F67576`、类型与函数 `#B06DFF`、变量 `#FA994C`、常量与数字 `#6DCBF4`、字符串 `#85DF7B`、注释和标点 `#999999`、正文 `#FCFCFC`；浅色的 `vscode-plus` 就是 VS Code Light+ 的颜色。Woodfish 按这张表把颜色换成配色里对应的角色（`renderer/diffs.ts`），表里没有的颜色保持原色，只加渐变。
- **主强调色**：Codex 实际使用的主强调色是 `--app-color-accent-blue`（不论名字），配置里的 `accent` 会写到这里；`--app-color-icon-accent`、`--app-color-background-accent-*` 由它派生。发送按钮用 `--color-background-composer-primary`。
- **运行时主题**：Codex 按 chrome theme 在运行时生成一个内联 `<style>`（同样在 `@layer theme` 中），为 `[data-theme="dark"]` / `[data-theme="light"]` 各定义一百多个变量：表面阶梯（`elevated-*`、`control-opaque`、`panel`、`composer-action-bar`）、用户气泡（`--color-background-user-message`）、选区（`--color-background-text-selection`）、发送按钮、`--codex-base-*` 等。`accentSource = "chatgpt"` 时，深色的用户气泡和选区会用账号强调色（本机是绿色 `#2c6732`）。Woodfish 注入的配色按深浅模式覆盖这整套变量，并把终端的 `--color-codex-terminal-ansi-*` 换成配色自带的 16 色。
- **灰阶**：少数控件仍使用 Codex 由 chrome theme 生成的 `--gray-*` 灰阶，只有原生配色（`config.toml`）会让 Codex 重新生成它。
- **窗口外框**：标题栏和左侧导航栏完全透明，直接露出 Mica；侧栏是 65% 的表面色叠在 Mica 上（`color-mix(var(--color-surface) 65%, transparent)`）。使用 Woodfish 配色时，`body` 叠一层 78% 的 `bgDeep`，让外框和页面同色，同时保留一点 Mica 的质感。
- **设置页**：外观页的模式单选框是 `input[type=radio][name="appearance-theme"]`，`name` 不随语言变化，Woodfish 用它识别外观页，并把自己的设置区插在“视觉风格”一节之后。设置页的节、卡片、行都由 Tailwind 工具类组成，没有稳定的 `data-*`，所以设置区在挂载时复制现有元素的类名。原生开关开启时是 `bg-chart-blue`，关闭时是 `bg-text/10`。
- **其他**：
  - 输入框：`[data-codex-composer-root]`，内部是 ProseMirror（`[contenteditable=true]`）。输入框由外层根节点（带 `data-composer-surface-variant`、`data-composer-radius-variant`、`data-composer-utility-bar-variant` 的 `ComposerLayoutRoot`）和内层 `[data-composer-body]` 组成，半径变量 `--composer-border-radius` 定义在根节点上。画背景和圆角的是哪一层看页面：对话里是根节点（圆角、背景、阴影都在它身上，长草稿时还有 `overflow: auto`，内层是直角）；新对话（`data-composer-utility-bar-variant="home"`）里根节点是直角、没有底色，圆角和底色都在内层 `[data-composer-body]`（多行跟 `--composer-border-radius`，单行是 `--radius-full`）。Woodfish 的窗口背景和聚焦光晕都挂在画圆角的那一层（`CODEX_SELECTORS.composerSurface` / `composerFill`），圆角跟着 Codex 走；光晕画在内层会被对话里根节点的 `overflow` 裁掉（#40）
  - 纯文本代码块按行拆成多个不带类名的 `span`
  - 侧栏：`[data-app-action-sidebar-thread-row]`，当前会话带 `[data-app-action-sidebar-thread-active="true"]`
  - 整体框架：`nav[data-app-navigation-rail]`、`[data-app-shell-main-surface]`、`[data-app-shell-titlebar="true"]`、`[data-app-action-timeline-scroll]`
- **CSP**：`style-src 'self' 'unsafe-inline'`，允许注入 `<style>`。`script-src` 只允许 `'self'` 和一个哈希，但通过 CDP 执行脚本不受影响。`font-src 'self' data:` 意味着不能加载远程字体。

## 官方主题设置

`~/.codex/config.toml` 中的 `[desktop.appearanceLightChromeTheme]` / `[desktop.appearanceDarkChromeTheme]`，校验规则来自应用代码：

```text
accent, ink, surface             必须是 #rrggbb
accentSource                     可选，"chatgpt" 或 "custom"
contrast                         0–100 的整数
opaqueWindows                    布尔值；false 时 Windows 11 使用 Mica
fonts.{ui,code}                  字符串或 null；content/uiFace/codeFace/contentFace 可选
semanticColors.{diffAdded,diffRemoved,skill}   必须是 #rrggbb，三项都必需
```

这个文件同时保存用户的其他 Codex 设置，两个主题表也不相邻（本机分别在第 299 行和第 400 行，子表分散）。因此 Woodfish 只按键修改、先备份，并且能按原字节还原。

## 安全说明

调试端口开启期间，本机任何进程都能通过它在 Codex 中执行代码，包括访问已登录的会话。Woodfish 的做法：
- 每次使用随机端口，只绑定本机，并用 `--remote-allow-origins` 限制来源；
- 首次注入前说明风险，并记录用户同意；
- 原生配色模式从不开端口；
- `stop-inject` 之后提示用户重启 Codex 来关闭端口。

## 与 Codex++ 共存

- Codex++（AGPL-3.0）默认使用固定端口 9229，并通过 `Runtime.evaluate` 加载 `%APPDATA%\Codex++\user_scripts\*.js`。
- Woodfish 不使用它的任何代码。
- 两者同时启用时，用户脚本优先，CDP 注入会主动退让。

## 苹果圆角

在设置 → 外观 → Woodfish 外观切换「苹果圆角（Squircle corners）」。默认开启，CLI 使用效果目录 `squircle-corners/params.json` 的 `enabled`，胶囊按钮保持圆弧。

Codex 26.1120.5083.0（Chromium 158）实测，多行输入框从普通圆角 22px 切换为 squircle 39.16px。

| 开启 | 关闭 |
| --- | --- |
| ![开启苹果圆角](codex-screenshots/squircle-on.png) | ![关闭苹果圆角](codex-screenshots/squircle-off.png) |

桌面应用的原生圆角沿用 Tailwind 的 `--radius-*` 和组件本地别名（包括 `--button-radius`）。在 Codex 26.1120.5083.0 中，模式按钮从 8px 变为 14.24px，菜单从 16px 变为 28.48px，项目弹窗从 20px 变为 35.6px，外观卡片从 10px 变为 17.8px。发送按钮和通知开关轨道均保持 9999px 的圆弧。百分比、满圆令牌、头像、徽标、开关及小于 5px 的半径属于排除项。

| 场景 | 开启 | 关闭 |
| --- | --- | --- |
| 首页模式按钮 | ![首页模式按钮开启](codex-screenshots/native-compose-button-on.png) | ![首页模式按钮关闭](codex-screenshots/native-compose-button-off.png) |
| 模式菜单 | ![模式菜单开启](codex-screenshots/native-mode-menu-on.png) | ![模式菜单关闭](codex-screenshots/native-mode-menu-off.png) |
| 工作位置菜单 | ![工作位置菜单开启](codex-screenshots/native-location-on.png) | ![工作位置菜单关闭](codex-screenshots/native-location-off.png) |
| 权限菜单 | ![权限菜单开启](codex-screenshots/native-permission-on.png) | ![权限菜单关闭](codex-screenshots/native-permission-off.png) |
| 项目弹窗 | ![项目弹窗开启](codex-screenshots/native-project-on.png) | ![项目弹窗关闭](codex-screenshots/native-project-off.png) |
| 外观设置主题卡片 | ![外观设置主题卡片开启](codex-screenshots/native-appearance-card-on.png) | ![外观设置主题卡片关闭](codex-screenshots/native-appearance-card-off.png) |
| 设置侧栏当前项 | ![设置侧栏当前项开启](codex-screenshots/native-settings-nav-on.png) | ![设置侧栏当前项关闭](codex-screenshots/native-settings-nav-off.png) |
| 通知设置开关 | ![通知设置开关开启](codex-screenshots/native-notification-switch-on.png) | ![通知设置开关关闭](codex-screenshots/native-notification-switch-off.png) |
| 圆形发送按钮 | ![圆形发送按钮开启](codex-screenshots/native-round-send-on.png) | ![圆形发送按钮关闭](codex-screenshots/native-round-send-off.png) |
