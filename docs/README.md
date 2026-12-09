# 文档索引

- [8.5.2 更新说明](../CHANGELOG.md#852---2026-12-09)：完整兼容 PowerShell `ConstrainedLanguage` 受限语言模式（守卫 `[Console]::OutputEncoding`、以内置 cmdlet / `whoami.exe` / `schtasks.exe` / UTF-8 临时文件替代被阻断的 `.NET` 与 COM 调用），并实现不依赖 `WScript.Shell` 的纯字节标准 `MS-SHLLINK`（`.lnk`）快捷方式生成器。
- [8.5.1 更新说明](../CHANGELOG.md#851---2026-12-08)：修复 Windows 复用旧 PID 导致 Codex 守护进程误判存活并退出的根因（#49），引入零模块 .NET WMI 进程身份核验与 `tasklist.exe` 兜底、启动自动恢复、原子写入锁重试、停止侧防误杀保护及 VS Code 扩展同步。
- [8.5.0 更新说明](../CHANGELOG.md#850---2026-12-06)：全主题 WCAG 2.1 无障碍对比度校准与回归门禁，修复 VS Code 错误状态栏/非激活标签/表单边框/折叠占位符、Neovim 不可见 `Search` 与状态徽标对比度，以及 Codex / `dsh-web` 浮层状态色、开关滑块与键盘 `:focus-visible` 焦点环。
- [8.4.1 更新说明](../CHANGELOG.md#841---2026-12-06)：修复 VS Code 分屏光标拖尾防飞线/裁切与失焦停轮询、Codex `diffs-container` 延迟挂载 `shadowRoot` 补染、Neovim `vim.o.background` 同步 / `colors_name` 规范化 / `TelescopeNormal` 透明一致，以及 `dsh-web` 颜色输入框 `Enter` / `Escape` 交互与失焦立即落盘。
- [8.4.0 更新说明](../CHANGELOG.md#840---2026-12-05)：苹果圆角全宿主参数对齐与曲率修复、渲染器生命周期减负与后台休眠门控，以及 Windows Codex Daemon 零子进程快路径与 CDP 轻量增量热更新。
- [8.3.1 更新说明](../CHANGELOG.md#831---2026-12-05)：回复正文彩虹下通过 CSS Custom Highlight API 保留彩色 emoji 原色并消除长聊天滚动卡顿，以及 Codex / 普通 Chat 启用窗口背景图时清除输入框下方深灰条。
- [8.3.0 更新说明](../CHANGELOG.md#830---2026-11-26)：新增 dsh 官方原生插件与全套设置、全端苹果圆角、JetBrains 效果与设置对齐 VS Code，以及 Codex 与 Dot 的背景和样式修复。
- [8.2.3 更新说明](../CHANGELOG.md#823---2026-11-22)：Codex 已有对话里的空输入框不再被输入光标和拖尾撑出滚动条。
- [8.2.2 更新说明](../CHANGELOG.md#822---2026-11-22)：Codex 新对话的输入框不再露出直角，已有对话里的输入框光晕不再被裁掉。
- [8.2.1 更新说明](../CHANGELOG.md#821---2026-11-21)：Codex 的提示框和卡片不再被输入光标、吐字光标和拖尾盖住。
- [8.2.0 更新说明](../CHANGELOG.md#820---2026-11-21)：新增 JetBrains 全家桶主题（15 套配色和发光、渐变特效）和 Neovim 配色。
- [8.1.5 更新说明](../CHANGELOG.md#815---2026-11-21)：七款终端工具的配色，以及 Codex 26.1117 开启毛玻璃时的侧栏悬浮卡定位修复。
- [仓库结构](./ARCHITECTURE.md)：共享核心、宿主应用和构建边界。
- [故障排查](./TROUBLESHOOTING.md)：VS Code 扩展的常见问题。
- [安装提示](./agent-install.md)：给 AI 使用的 Codex 安装流程。
- [宿主适配](./hosts/README.md)：VS Code、ChatGPT/Codex 和 dsh Web 的实测说明。
- [本地开发](./CONTRIBUTING.md)：贡献、检查和提交约定。
- [内部文档](./internal/README.md)：计划、反馈和宣传片制作记录。
