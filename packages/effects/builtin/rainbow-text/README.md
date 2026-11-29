# 回复正文彩虹 `rainbow-text`

Codex 和 dsh 助手回复的段落、标题、列表和表格文字用渐变色（`background-clip: text`）。列表项的序号放进行内（`list-style-position: inside`），跟着正文一起上色。链接、代码和公式保留原色。

为避免彩色 emoji 在 `background-clip: text` 下变成单色渐变剪影，效果借助 CSS Custom Highlight API（`::highlight(woodfish-rainbow-emoji)`）为可见回复中的 `\p{RGI_Emoji}` 范围恢复原色，不拆字、不改动回复 DOM；滚动期间暂停扫描，停稳后仅在空闲时增量处理视口附近的回复，对未变化的文本节点直接复用既有范围。

颜色“主题渐变”时：Woodfish 的 5 套内置主题用手调的正文彩虹（`packages/theme-core/src/palettes/gradientPresets.ts`，宿主通过 `ctx.theme().reply` 给出），其他主题用主题光标色向正文色收拢（`strength`%）。

## 参数

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| `colors` | `theme` | `theme` 主题渐变，`rainbow` Woodfish 彩虹 |
| `strength` | 42% | 彩虹里颜色占多少，其余是正文色（越大越鲜艳、越难读） |
| `angle` | 135° | Woodfish 彩虹的方向 |

## 想改哪里

- 哪些文字上色：宿主的 `ctx.selectors.bodyText`（段落、标题、列表项、表格单元格）。
- 不上色的部分：`:is(a, code, pre, .katex, [data-code-block])` 以及 `[data-markdown-copy="inline-code"]`（Dot 行内代码）。
- 彩色 emoji 恢复高亮名：`::highlight(woodfish-rainbow-emoji)`（可通过 `--woodfish-rainbow-text-emoji-color` 自定义前景色，默认 `currentColor`；若外部自定义 CSS 对父元素设了 `color: transparent`，请显式指定非透明色）。
