# 流光边框 `thread-ring`

Codex 和 dsh 侧栏选中的会话，照抄 Bifrost 控制台「创建 Key」按钮（`.ui-button--bridge`，经 Bifrost 作者同意照抄）：

- 1.5px 透明边框里用 `border-box` 画七色 `conic-gradient` 光谱环，`@property` 角度 3.2 秒转一圈；
- `::after` 是里面干净的面（圆角 8.5px），悬停换成更亮一档；
- `::before` 是向外扩 6px 的静态三段径向渐变柔光晕（避免每帧 `filter: blur(14px)` GPU 合成开销），默认 0.5 浓度，悬停 0.85 并上浮 1px；
- 没选中但在运行的会话用弱化版（光晕 0.2、不上浮）；
- 窗口在后台时停转，“减少动态”或开启流畅模式时停转并收起外光晕。

圆角：宿主定义了 `--squircle-k` 和 `--squircle-shape` 时（dsh）画成连续曲率的“苹果圆角”，半径乘 `--squircle-k`，里面的面同心缩进边框宽度；Codex 没有定义这两个变量，仍是 Bifrost 原样的正圆角。

七色默认用 Bifrost 的两套（深色 `#ff5f4e … #9b7bff`，浅色 `#e5432f … #7a52f0`），里面的面也是 Bifrost 的（深色 `#10142a`，浅色白色）。`followTheme` 打开后改用当前主题的颜色和底色。

替换了之前在 `docs/playground/tab-indicator.html` 里选的 #8 旋转流光边框。

## 参数

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| `followTheme` | 关 | 用主题配色代替 Bifrost 七色 |
| `turnSeconds` | 3.2 s | 转一圈的时间 |
| `border` | 1.5 px | 光谱环粗细 |
| `radius` | 10 px | 圆角（面的圆角 = 圆角 − 粗细） |
| `halo` / `hoverHalo` / `runningHalo` | 0.5 / 0.85 / 0.2 | 光晕浓度：选中、悬停、运行中 |
| `lift` | 开 | 悬停上浮 1px |

## 想改哪里

- 七色：`BANDS`；里面的面：`FACE`。
- 光晕大小与配色：`::before` 的 `inset: -6px` 和 `--woodfish-thread-ring-halo-bg`。
- 运行中的样子：`${running}:not(${active})::before`。
