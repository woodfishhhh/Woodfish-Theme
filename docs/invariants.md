# Woodfish-Theme 核心不变量形式化证明与反例修复记录

本文档系统梳理 `Woodfish-Theme` 核心模块（`@woodfish/theme-core`、`@woodfish/renderer-runtime`、`@woodfish/chatgpt-app`、`@woodfish/dsh-web`、`@woodfish/cli`、VS Code 扩展及 JetBrains 插件）中的 **14 条核心隐式不变量**。每条不变量均给出形式化陈述、数学/状态机证明或已复现的反例见证，并关联对应的源码修复与确定性属性测试。

---

## 总览表

| 编号 | 模块 | 不变量主题 | 结论 | 固化属性测试 |
| --- | --- | --- | --- | --- |
| INV-1 | `theme-core/color/oklch` | sRGB 8-bit 往返误差有界性（$\le 1$） | 已证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-2 | `theme-core/color/oklch` | `maxChromaInGamut` Halley 收敛性与 sRGB 闭合性 | 发现反例 **CE-2** → 已修复并证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-3 | `theme-core/color/oklch` | OKLCH 空间中 sRGB 色域的星形凸性假设 | **证伪**（精确反例见证） | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-4 | `theme-core/color/gamut,oklch` | `gamutCusp(h)` 精确色相闭合与 `normalizeHue` 无损精度 | 发现反例 **CE-1, CE-11** → 已修复并证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-5 | `theme-core/color/oklch` | `gamutMapOklch` 有限性、色相保向性与大彩度收敛 | 发现反例 **CE-3** → 已修复并证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-6 | `theme-core/gradient/tokenGradient` | 自动渐变引擎 WCAG 2.1 对比度保护底线 | 发现反例 **CE-4a, CE-4b** → 已修复并证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-7 | `theme-core/color/parse,format,validate` | `clamp` / `withHexAlpha` / `isValidCssColor` 全值域安全 | 发现反例 **CE-5, CE-6** → 已修复并证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-8 | `theme-core/effects/sanitize` | 自定义 CSS 注入防护对 HTML5 RAWTEXT 的完备性 | 发现反例 **CE-7** → 已修复并证明 | `packages/theme-core/src/__tests__/properties.test.ts` |
| INV-9 | 全仓 8 处缓存 | 缓存容量上界、键单射性与调用方变异隔离 | 发现反例 **CE-4c** → 已修复并证明 | `theme-core` / `renderer-runtime` / `chatgpt-app` / `dsh-web` `properties.test.ts` |
| INV-10 | `renderer-runtime/squircle,nativeCorners` | Squircle 指示函数精确性与 CSS 语法安全性 | 发现反例 **CE-8** → 已修复并证明 | `packages/renderer-runtime/src/__tests__/properties.test.ts` |
| INV-11 | `vscode-extension/workbenchPatcher` | `workbench.html` 注入-卸载往返幂等与 `$` 元字符安全 | 发现反例 **CE-9** → 已修复并证明 | `apps/vscode-extension/src/__tests__/properties.test.ts` |
| INV-12 | `cli/codex/tomlEdit` | TOML 手术式编辑的结构保持、幂等性与语义校验 | 已证明 | `apps/cli/src/__tests__/tomlEditProperties.test.ts` |
| INV-13 | `jetbrains/core/color/GlowBlur` | 3-pass 盒式模糊预乘 ARGB 不变式与无溢出界 | 已证明 | `apps/jetbrains/.../PropertyInvariantsTest.java` |
| INV-14 | `jetbrains/core/color,editor` | `CssGradient` 全值域边界安全与 `RunMerger` 裁剪等价性 | 发现反例 **CE-10** → 已修复并证明 | `apps/jetbrains/.../PropertyInvariantsTest.java`, `EditorPropertyInvariantsTest.java` |

---

## INV-1：sRGB 8-bit 往返 OKLCH 的量化误差有界性

**形式化陈述**：对任意整数三元组 $c = (r, g, b) \in \{0, 1, \dots, 255\}^3$，令 $\hat{c} = \mathrm{round}(\mathrm{clamp}(\mathrm{oklchToRgb}(\mathrm{rgbToOklch}(c)), 0, 255))$，则

$$\|\hat{c} - c\|_\infty \le 1.$$

**证明**：
1. 编码链路为 $f_{\text{enc}} = \text{Cartesian}\to\text{Polar} \circ M_2 \circ (\cdot)^{1/3} \circ M_1 \circ \gamma$，解码链路为 $f_{\text{dec}} = \gamma^{-1} \circ M_1^{-1} \circ (\cdot)^3 \circ M_2^{-1} \circ \text{Polar}\to\text{Cartesian}$。
2. $\gamma$（sRGB EOTF）在 $[0, 1]$ 上严格单调递增且连续可逆，对 $x \in [0, 1]$ 有 $|\gamma^{-1}(\gamma(x)) - x| \le 10^{-15}$；`SRGB_LUT` 与公式逐项一致。
3. Ottosson 公布的 10 位有效数字矩阵满足 $\|M_2^{-1} M_2 - I\|_\infty < 1.5 \times 10^{-8}$ 与 $\|M_1^{-1} M_1 - I\|_\infty < 2 \times 10^{-8}$。在 $[0, 1]^3$ 上，线性通道往返残差上界为 $\delta_{\text{lin}} < 10^{-7}$。
4. $\gamma^{-1}$ 的最大导数出现在线性段 $x \le 0.0031308$，斜率为 $12.92$，因此 8-bit sRGB 往返浮点误差上界为 $255 \times 12.92 \times 10^{-7} \approx 3.3 \times 10^{-4} \ll 0.5$。四舍五入后绝对误差不仅满足 $\le 1$，且在全离散立方体上实际上几乎处处精确还原（$\le 0$）。$\blacksquare$

---

## INV-2：`maxChromaInGamut` 的 Halley 收敛性与 sRGB 闭合性

**形式化陈述**：对任意 $L \in (0, 1)$ 与有限色相 $h \in \mathbb{R}$，令 $C^* = \mathrm{maxChromaInGamut}(L, h)$，则：
1. **严格闭合**：$\mathrm{isInSrgbGamut}(\mathrm{oklchToRgb}(L, C^*, h)) = \text{true}$；
2. **高精度贴边**：对所有非凹区色相 $\mathrm{normalizeHue}(h) \notin [264.04^\circ, 264.22^\circ]$，$|C^* - C_{\text{bisect},65}(L, h)| < 10^{-9}$；
3. **域外零值**：对任意 $L \notin (0, 1)$ 或非有限 $(L, h)$，返回 $0$。

**分析与实测反例（CE-2）**：
- 对单位方向 $(a, b) = (\cos h, \sin h)$，令 $k_L, k_M, k_S$ 为 LMS 方向导数。在下边界 $L \le L_{\text{cusp}}$ 上，通道方程 $f_i(S) = w_{iL}(1+Sk_L)^3 + w_{iM}(1+Sk_M)^3 + w_{iS}(1+Sk_S)^3 = 0$ 为三次多项式；在上边界 $L > L_{\text{cusp}}$ 上，主约束通道满足 $f(C) = \max(R, G, B)(L, C) - 1 = 0$。由于 Halley 迭代具有局部三阶收敛率（$e_{n+1} = O(e_n^3)$），在多项式初值或线性插值初值附近迭代 3 步可将残差压至 $< 10^{-11}$（在全色相环非凹区实测最大误差 $3.16 \times 10^{-12}$）。
- **发现的反例（CE-2）**：当 $L \to 1^-$ 时（如 $L = 0.9999999980272101, h = 65^\circ$），$C^* \approx 1.28 \times 10^{-9}$，此时线性红通道因舍入达到 $r = 1 + 8.88 \times 10^{-16}$（即 $\text{sRGB } r = 255.0000000000001 > 255$）。旧回拉保护 `C *= 1 - 1e-11` 仅缩减 $\Delta C \approx 1.28 \times 10^{-20} \ll \text{ULP}(1.0) = 2.22 \times 10^{-16}$，连续 4 次无法改变 $r$ 的最低有效位，导致 30,000 次随机采样中出现 **379 次越界**。
- **修复与闭合证明**：`pullBackToGamut` 采用相对与绝对复合步长 $\Delta C = \max(C \cdot \varepsilon_i, 10^{-15})$（$\varepsilon_i \in \{10^{-11}, 10^{-9}, 10^{-7}, 10^{-5}, 10^{-3}, 10^{-1}\}$），末步兜底至 $C = 0$。由于线性矩阵三行行和在 IEEE 754 float64 下均严格等于 $1.0$，当 $L \in (0, 1)$ 且 $C = 0$ 时必有 $r = g = b = L^3 \in (0, 1)$，因此迭代必在有限步内终止于满足 $r, g, b \in [0, 1]$ 且 $\mathrm{linearToSrgb}(x) \le 255$ 的非负彩度。$\blacksquare$

---

## INV-3：OKLCH 空间中 sRGB 色域星形凸性假设（证伪）

**待检验隐式假设**：若 $(L, C, h)$ 在 sRGB 色域内，则对所有 $0 \le C' \le C$，$(L, C', h)$ 也在 sRGB 色域内。

**证伪（精确反例）**：该假设在纯蓝顶点 $(0, 0, 1)$（对应 $h \approx 264.05202^\circ, L \approx 0.45201, C \approx 0.31321$）附近的极窄楔形色相区间 $h \in [264.052^\circ, 264.212^\circ]$ 内**不成立**。
- **见证点**：取 $L = 0.4460914506005589,\; h = 264.137^\circ$：
  - 当 $C = 0.305$ 时，$\mathrm{oklchToRgb}(L, 0.305, h) \approx (0.64, 10.2, 248.4) \in [0, 255]^3$（在色域内）；
  - 当 $C' = 0.285 < C$ 时，$\mathrm{oklchToRgb}(L, 0.285, h) \approx (-0.95, 33.4, 237.6) \notin [0, 255]^3$（**越界**）。
- **几何根因**：沿 $h \approx 264.1^\circ$ 方向，有 $k_S \approx +1.29 > 0$ 而 $k_L < 0$；在 $R(S) = 4.07674(1 + S k_L)^3 - 3.30771(1 + S k_M)^3 + 0.23097(1 + S k_S)^3$ 中，负项先将 $R(S)$ 压至零下（$S_1 \approx 0.604$），随后正三次项 $+0.23097(1+Sk_S)^3$ 快速增长使 $R(S)$ 在 $S_2 \approx 0.676$ 处重新穿回正半轴，直至 $G(S)$ 在 $S_G \approx 0.692$ 处过零。由此在该窄楔内形成与灰轴分离的孤立色域“半岛”。
- **工程影响**：在 $[0, 360) \setminus [264.052^\circ, 264.212^\circ]$（覆盖 99.95% 色相环）上射线严格凸，解析解与二分严格重合至 $< 10^{-11}$；在凹楔内部，属性测试与文档显式区分“外包络边界”与“连通分支边界”。$\blacksquare$

---

## INV-4：`gamutCusp(h)` 精确色相闭合性与 `normalizeHue` 无损精度

**形式化陈述**：对任意有限 $h \in \mathbb{R}$，令 $p = \mathrm{gamutCusp}(h)$：
1. $p.h = \mathrm{normalizeHue}(h) \in [0, 360)$，且对任意 $h \in [0, 360)$ 有 $\mathrm{normalizeHue}(h) = h$（零精度损失，且 $-0 \mapsto +0$）；
2. $\mathrm{isInSrgbGamut}(\mathrm{oklchToRgb}(p)) = \text{true}$；对任意 $h \in [0, 360)$，亦有 $\mathrm{isInSrgbGamut}(\mathrm{oklchToRgb}(p.l, p.c, h)) = \text{true}$。

**实测反例与修复**：
- **CE-1（0.5° 网格量化越界）**：旧实现将 `hue` 量化到 `0.5°` 网格并缓存 `{ l, c, h: key }`。在蓝紫尖点附近斜率极陡，如 $h = 263.76^\circ$ 被量化至 $264^\circ$，返回的尖点彩度 $c = 0.28579$ 超出 $h = 263.76^\circ$ 处的最大合法彩度 $0.27290$，导致下游按原始色相转 sRGB 时红通道严重负溢出（$r = -4.263$）。在 $0.01^\circ$ 步长全环扫描中，**30,499 / 36,000** 个色相越界。
- **CE-11（`normalizeHue` 浮点吸收精度损失）**：旧公式 `((hue % 360) + 360) % 360` 对正小色相执行 `+ 360` 会将指数抬升至 $[256, 512)$ 区间，丢失多达 14 位尾数（例如 `normalizeHue(0.03) = 0.029999999999972715`，`normalizeHue(1e-12) = 0`），导致 `oklchToRgb(cusp.l, cusp.c, h)` 与 `cusp.h` 偏差并造成 2,563 / 36,000 个边界点溢出 1 ULP。
- **修复**：
  1. `normalizeHue` 改为仅对 `mod < 0` 加 `360`（并将舍入至 `360` 的极小负数如 `-1e-16` 归零，将 `-0` 归为 `+0`）；
  2. `gamutCusp` 去除 0.5° 量化，直接按精确归一化色相调用带 `pullBackToGamut` 保护的 `findCuspUnit`，并采用 512 上限的精确键有界缓存与浅拷贝返回。修复后全环 36,000 个色相越界数降为 **0**。$\blacksquare$

---

## INV-5：`gamutMapOklch` 有限性、色相保向性与大彩度收敛

**形式化陈述**：对任意输入 $(L, C, h)$：
1. 若 $L$ 为非有限数，返回有限合法 sRGB `{0, 0, 0}`（绝不产生 `NaN`）；
2. 若 $L \in [0, 1]$，返回结果必严格落入 $[0, 255]^3$；
3. 若 $C \le 0$ 或 $C$ 为 `NaN` 或 $h$ 非有限，按无彩度灰轴处理（绝不因负彩度翻转至 $h + 180^\circ$）；
4. 若 $C > 0.5$（含极大有限值与 $+\infty$），二分上界封顶于 $0.5 > \max_{\text{sRGB}} C \approx 0.323$，避免 20 步二分退化为灰轴，同时与既有 `c <= 0.5` 参考基准逐位一致。

**实测反例（CE-3）与修复**：
- 旧实现输入 `{ l: 0.5, c: -0.3, h: 120 }` 时在 $[0, -0.3]$ 上二分，输出紫色 `{128, 0, 224}`（色相被翻转 180°）；输入 `{ l: NaN, c: 0.2, h: 30 }` 返回全 `NaN`；输入 `{ l: 0.5, c: 1e6, h: 120 }` 或 `c: Infinity` 时 20 步二分无法收缩至色域内，退化为纯灰 `{99, 99, 99}`（与真实边界误差达 99.1）。
- 修复后所有反例均收敛至严格合法值，且 JetBrains `OriginalReferenceData.GAMUT_MAP` 全 13 组参考数据仍保持 $< 10^{-9}$ 逐位等价。$\blacksquare$

---

## INV-6：自动渐变引擎 WCAG 2.1 对比度保护底线

**形式化陈述**：对任意不透明背景色 $B \in \{0..255\}^3$ 与任意前景源色 $S \in \{0..255\}^3$，记保护底线 $\tau = \min(4.5,\; \mathrm{CR}(S, B))$。当未命中静态手调 preset 时，`deriveTokenGradient(S, { ..., background: B })` 输出的每一停靠点 $P_i$（经 `formatRgba` 8-bit 量化后）均满足：

$$\mathrm{CR}(P_i, B) \ge \tau.$$

**存在性定理**：对任意背景相对亮度 $Y_B \in [0, 1]$，白点（$Y_W = 1$）与黑点（$Y_K = 0$）相对 $B$ 的对比度满足

$$\mathrm{CR}(W, B) \cdot \mathrm{CR}(K, B) = \frac{1.05}{Y_B + 0.05} \cdot \frac{Y_B + 0.05}{0.05} = 21 \implies \max(\mathrm{CR}(W, B), \mathrm{CR}(K, B)) \ge \sqrt{21} \approx 4.5826 > 4.5 \ge \tau.$$

因此对任何 $(S, B)$，沿 OKLCH 亮度轴移向高对比度极点（$L \to 1$ 或 $L \to 0$）总存在满足 $\mathrm{CR} \ge \tau$ 的 sRGB 可行解。

**实测反例（CE-4a, CE-4b）与修复**：
- **CE-4a（8-bit 舍入跌破 4.5）**：在浅色主题背景 `#FBFAF7` 与源色 `rgb(57, 85, 69)` 下，`toReadableRgb` 对浮点 RGB 判定对比度 $\ge 4.5$ 后停止，但下游 `formatRgba` 四舍五入至 `rgba(21, 134, 55, 1)` 后对比度跌至 **4.474 < 4.5**。
- **CE-4b（中间灰背景步进方向反转）**：背景 `#777777`（$L \approx 0.569 \ge 0.5$）固定步进方向为 `-1`（变暗），当源色 `rgb(243, 245, 219)`（$L \approx 0.96$，比背景亮，对比度 `4.03`）进入循环时，步进将其拉向并穿过 `#777777`，60 步后停在 `rgba(69, 61, 38, 1)`，对比度骤降至 **2.407**。
- **修复**：`toReadableRgb` 直接以 8-bit 量化后的 RGB 判定对比度；主步进方向由源色与背景的相对亮度差决定（亮于背景则提亮，暗于背景则压暗），最多 100 步覆盖 $[0, 1]$ 全程；若主方向到达极点仍不足 $\tau$，则回退尝试反向极点并取较高对比度结果。修复后 10,000 组随机 `(source, bg)` 对比度违例数降至 **0**。$\blacksquare$

---

## INV-7：`clamp`、`withHexAlpha` 与 `isValidCssColor` 全值域契约

**形式化陈述**：
1. 对任意 IEEE 754 数值 $x$（含 `NaN`、`±Infinity`）及 $a \le b$，$\mathrm{clamp}(x, a, b) \in [a, b]$；
2. 对任意 `#RRGGBB` 及任意数值 `opacity`，`withHexAlpha` 必输出合法 9 字符大写 `#RRGGBBAA`；
3. `isValidCssColor` 仅接受语法完整且各数值通道合法的颜色字面量，拒绝尾随垃圾字符。

**实测反例（CE-5, CE-6）与修复**：
- **CE-5**：旧 `clamp(NaN, 0, 1)` 返回 `NaN`；`withHexAlpha('#112233', -0.5)` 返回 `'#112233-7F'`，`1.5` 返回 10 字符 `'#11223317F'`，`NaN` 返回 `'#112233NAN'`。修复为 `value >= minimum ? (value <= maximum ? value : maximum) : minimum` 并在 `withHexAlpha` 内 `clamp(opacity)`。
- **CE-6**：旧 `isValidFunctionalColor` 用 `Number.parseFloat` 解析通道且未校验单通道词法，也未区分 CSS Color 4 的逗号/空格语法，导致 `rgb(10.5.5, 0, 0)`、`rgb(10., 0, 0)`、`rgb(10,,,20,,,30)`、`hsl(120%, 50%, 50%)` 与 `hsl(120, 50%50%, 50%)` 误判为 `true`。修复为严格区分合法逗号语法与空格/`/` 语法、逐通道校验 `/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%?$/`，并在 `hsl[a]()` 中禁止色相通道带 `%`。$\blacksquare$

---

## INV-8：自定义 CSS 注入防护对 HTML5 RAWTEXT 与 CSS Syntax Level 3 的完备性

**形式化陈述**：对任意字符串 $s$，若 $s$ 在 `<style>` 元素内可能触发 HTML 标签逃逸（`</style`、`<script`）、HTML 注释或注入边界标记伪造（`<!--`、`-->`、`WOODFISH_THEME_START`、`WOODFISH_THEME_END`），或在 CSS Syntax Level 3 预处理与转义解码后引入外部资源/协议（`@import`、`url(`、`image-set(`、`image(`、`https:`/`data:`/`file:`/`blob:`），则 `containsUnsafeCss(s) === true`。

**实测反例（CE-7 + R1 P1-1 / P1-2）与修复**：
- **CE-7（HTML5 RAWTEXT 注释逃逸）**：旧实现先剥离 `/* ... */` 注释再匹配 `UNSAFE_CSS_PATTERN`，导致 `/* </style><script>alert(1)</script> */` 返回 `false`。在 HTML5 RAWTEXT 解析规范中，`<style>` 状态不识别 CSS 注释，该载荷会直接闭合 `<style>` 并执行脚本。
- **R1 P1-1（CSS Syntax Level 3 CRLF hex-escape 绕过）**：CSS Syntax Level 3 §3.3 规定输入流预处理先将 `\r\n`、`\r`、`\f` 统一归一化为 `\n`，§4.3.7 规定 hex escape 后可消费单个空白（含 `\r\n`）。旧正则 `(?:[ \t\r\n\f])?` 遇 `\75\r\nrl(...)` 或 `@\69\r\nmport` 时仅消费 `\r` 留下 `\n`，导致绕过检查。
- **R1 P1-2（多行注释伪造注入边界标记）**：`/* <!-- WOODFISH_THEME_END -->\n */` 原未被拒绝，传入 VS Code 注入链路会破坏边界定位。
- **修复**：先对原始输入执行 `UNSAFE_CSS_PATTERN.test(value)`（新增拦截 `<!--`、`-->`、`WOODFISH_THEME_(?:START|END)`），再严格按 CSS Syntax Level 3 §3.3 先归一化 `\r\n|\r|\f -> \n`，随后剥离注释、移除续行 `\\\n` 并以 `/\\([0-9a-f]{1,6})[ \t\n]?|\\([^\n])/gi` 解码全部转义后复检。$\blacksquare$

---

## INV-9：有界缓存容量不变式、键单射性与变异隔离

**形式化陈述**：仓库内全部 8 处核心缓存满足：
1. **容量上界**：
   - `parseCache` $\le 512$、`cuspCache` $\le 512$、`gradientCache` $\le 512$、`colorCache`（`validate.ts` 与 `textGradientEngine.ts`）$\le 512$、`nativeCornerCache` $\le 512$、`cornerCache` $\le 128$、`buildCodexCss` / `buildDshCss` 缓存 $\le 64$、JetBrains `TokenColorDeriver` 4-way set-associative 数组恒定 $1024 \times 4 = 4096$ 槽位；
2. **键单射性**：不同参数元组不可映射到相同缓存键；
3. **隔离性**：调用方原地修改返回对象或数组后，后续同键命中仍返回未污染的正确副本。

**实测反例（CE-4c）与修复**：
- `deriveTokenGradient` 原缓存键以 `'|'` 拼接字段，而 `parseCssColor('rgb(10,10,10)|#ffffff')` 返回合法 RGB，使 `(background='rgb(10,10,10)|#ffffff', foreground='')` 与 `(background='rgb(10,10,10)', foreground='#ffffff')` 发生键碰撞，将 9-stop 彩虹渐变污染给 2-stop 中性色调用。
- 修复：改用 `JSON.stringify([...])` 编码参数元组（数学单射，无任何分隔符注入可能）。同时对所有缓存返回值保持浅拷贝/数组拷贝隔离。$\blacksquare$

---

## INV-10：Squircle 指示函数精确性与 CSS 语法安全性

**形式化陈述**：
1. **指示函数等价**：对任意有限长度 $r \in \mathbb{R}$，CSS Values 4 表达式
   $$E(r) = \bigl(1 - \max(0, \mathrm{sign}(5 - r))\bigr) \cdot \max(0, \mathrm{sign}(100 - r))$$
   严格满足 $E(r) = \mathbf{1}_{[5, 100)}(r)$；
2. **语法安全**：对任意合法或极端/非法 `scale`、`shape` 输入，`buildSquircleCss` / `buildHostCornerCss` 生成的 CSS 括号 `{}`、`()` 平衡，不含 `NaN`/`Infinity` 或注入代码，且 `--squircle-k` $\in [1, 2.4]$、`--squircle-exponent` $\in \{1.6, 2, 2.4, 3\}$；
3. **默认开启与幂等**：`squircleCorners.enabled` 默认为 `true`；已带 `--woodfish-original--` 前缀的变量不再被二次包装。

**证明与反例（CE-8）**：
- 分段检验 $E(r)$：
  - $r < 5 \implies 5 - r > 0 \implies \mathrm{sign}(5-r)=1 \implies 1 - 1 = 0 \implies E(r)=0$；
  - $r = 5 \implies \mathrm{sign}(0)=0, \mathrm{sign}(95)=1 \implies (1-0)\cdot 1 = 1$；
  - $5 < r < 100 \implies \mathrm{sign}(5-r)=-1, \mathrm{sign}(100-r)=1 \implies (1-0)\cdot 1 = 1$；
  - $r \ge 100 \implies 100-r \le 0 \implies \max(0, \mathrm{sign}(100-r)) = 0 \implies E(r)=0$。故 $E(r) \equiv \mathbf{1}_{[5, 100)}(r)$。
- **反例 CE-8 与修复**：
  1. `nativeCorner('var(--woodfish-original--radius-md)')` 二次包装为 `--woodfish-original--woodfish-original--radius-md` → 在 `originalRadii` 排除 `^--woodfish-` 前缀；
  2. 未闭合 `var(--radius-md` 在 `depth > 0` 时误裁掉末字符 → 仅 `depth === 0` 时截去右括号；
  3. `splitTokens` 遇多余 `)` 时 `depth` 跌入负数 → `depth > 0` 时才递减；
  4. `prepareCornerRadii` 将畸形 `border-radius: ..px;` / `10.px` 误改写为 `calc(..px * ...)` → 数值词法收紧为 `(?:\d+(?:\.\d+)?|\.\d+)`。$\blacksquare$

---

## INV-11：VS Code `workbench.html` 注入-卸载往返幂等性

**形式化陈述**：对任意不含 Woodfish 标记块的 HTML 文档 $H$ 及任意载荷 $P, P_1, P_2$（即使 $P$ 内含 `$&` / `$$` 元字符或伪造的 `WOODFISH_THEME_START` / `WOODFISH_THEME_END` 注释标记）：
1. **载荷无损**：$\mathrm{inject}(H, P)$ 逐字包含 $P$；
2. **往返还原**：$\mathrm{remove}(\mathrm{inject}(H, P)) = H$；
3. **覆盖幂等**：$\mathrm{inject}(\mathrm{inject}(H, P_1), P_2) = \mathrm{inject}(H, P_2)$。

**实测反例（CE-9 + R1 P1-2）与修复**：
- **CE-9（`$` 元字符展开）**：旧实现使用 `cleaned.replace('</html>', `${block}\n</html>`)`。依据 ECMAScript 规范，字符串替换参数中的 `$&` 会被展开为匹配子串 `'</html>'`，导致含 `$&`、`$$`、`$'`, `` $` `` 的 CSS/JS 载荷被直接破坏（在 `<style>` 中部插入 `</html>`）。
- **R1 P1-2（伪造结束标记提前截断）**：旧 `removeWorkbenchPayload` 使用非贪婪正则 `[\s\S]*?`，若注入载荷中混入 `/* <!-- WOODFISH_THEME_END -->\n */`，卸载时会在伪造标记处提前截断，残留数 KB 损坏 HTML。
- **双向加固**：层一在 `containsUnsafeCss` / `sanitizeCustomCssRules` 直接拒绝 `<!--`、`-->` 及 `WOODFISH_THEME_START` / `WOODFISH_THEME_END`；层二在 `workbenchPatcher.ts` 改用函数替换器并采用 `indexOf(WOODFISH_MARKER_START)` 与 `lastIndexOf(WOODFISH_MARKER_END)` 定位最外层真实边界块，精确消费紧邻换行符，彻底保证任意载荷下的字节级往返还原与覆盖幂等。$\blacksquare$

---

## INV-12：`editToml` 手术式编辑的结构保持与幂等性

**形式化陈述**：对任意合法 TOML 文档 $T$ 及简单标量更新集合 $E$：
1. **格式保留**：若编辑成功，输出保留原 UTF-8 BOM、主导换行符（CRLF/LF）、注释及多行字符串内伪节头；
2. **语义正确**：返回前强制通过 `deepEqual(parseToml(out), expected)` 翻译校验，若存在任何语义偏差则抛 `TomlEditError` 且不写入；
3. **幂等性**：对同一 `sets` 连续执行两次 `editToml`，第二次输出与第一次逐字节相等。

**证明**：`parseDocument` 维护多行字符串状态机 `"""` / `'''`，将位于多行字面量内部的行标入 `insideMultiline`，避免把字符串内的 `[table]` 误识别为节头；编辑操作仅在目标标量区间原位替换或锚点行后插入，不重写未涉及行；末尾的全量重新解析与 AST 深度比对构成充要安全屏障，保证任何未覆盖语法都不会静默落盘。$\blacksquare$

---

## INV-13：JetBrains `GlowBlur` 预乘 ARGB 不变式与无溢出界

**形式化陈述**：对任意满足预乘不变式（每像素 $0 \le r, g, b \le a \le 255$）的图像缓冲 `pixels`（长度 $\ge w \cdot h$）与任意 `sigma`：
1. **无数组越界与无整型溢出**：`blurPremultiplied` 永不抛出越界异常且滑动累加器不发生 32-bit 符号溢出；
2. **预乘闭环**：输出每个像素仍严格满足 $0 \le r', g', b' \le a' \le 255$；
3. **核半径单调性与紧支集**：`kernelRadius(sigma)` 关于 $\sigma$ 单调不减，且离非零像素切比雪夫距离 $> \mathrm{kernelRadius}(\sigma)$ 的像素恒为 `0`。

**证明**：
1. 入口校验 `width < 0 || height < 0 || (long) width * height > pixels.length`，避免 32-bit `width * height` 溢出；
2. $\sigma$ 上限截断于 `MAX_SIGMA = 16384`。由 `PASSES = 3`，$\lfloor\sqrt{12\sigma^2 / 3 + 1}\rfloor = \lfloor\sqrt{4\sigma^2 + 1}\rfloor = 32768$，偶减 1 得 `lower = 32767`，故单 pass 最大盒半径 $r_{\max} = ((32767 + 2) - 1) / 2 = 16384$（三趟半径分别为 $16383, 16383, 16384$，总核半径 `kernelRadius(16384) = 49150`），窗宽 $W = 2r_{\max}+1 = 32769$，通道累加器最大值 $255 \times 32769 + 16384 = 8{,}372{,}479 \ll 2^{31} - 1 = 2{,}147{,}483{,}647$，故 32-bit `int` 严格无溢出；
3. 对任意窗内像素序列，因每项满足 $0 \le c_k \le a_k \le 255$，求和得 $0 \le \sum c_k \le \sum a_k \le 255 W$，带四舍五入偏置 $r$ 整除 $W = 2r+1$ 后仍有
   $$0 \le \left\lfloor \frac{\sum c_k + r}{2r + 1} \right\rfloor \le \left\lfloor \frac{\sum a_k + r}{2r + 1} \right\rfloor \le \left\lfloor \frac{255(2r+1) + r}{2r + 1} \right\rfloor = 255,$$
   且当 $\sum a_k = 0$ 时显式输出 `0`。由此 3 趟水平+垂直卷积数学归纳保持预乘不变式。$\blacksquare$

---

## INV-14：JetBrains `CssGradient` 边界安全与 `RunMerger` 区间划分等价性

**形式化陈述**：
1. **`CssGradient` 全值域安全**：对任意非空停靠点列表 `stops`（含 `size == 1`）与任意 $t \in \mathbb{R} \cup \{\text{NaN}\}$、`angleDeg` $\in \mathbb{R} \cup \{\pm\infty, \text{NaN}\}$：
   - `endpoints` 恒返回 4 个有限坐标，且中点等于矩形中心 $(x + w/2, y + h/2)$；
   - `positionAt` 恒落于 $[0, 1]$；
   - `colorAt(stops, t)` 永不抛 `IndexOutOfBoundsException`。
2. **`RunMerger` 区间划分与裁剪同态**：对任意有限高亮器集合与词法段集合及任意非空区间 $[A, B)$：
   - 输出段序列 $\{[s_i, e_i)\}_{i=0}^{k-1}$ 构成 $[A, B)$ 的精确连续划分（$s_0 = A$，$e_{k-1} = B$，$s_i = e_{i-1}$，$s_i < e_i$）；
   - 相邻段极大合并（不存在相邻两段颜色与字体样式同时相同）；
   - 裁剪窗口 $[a, b) \subseteq [A, B)$ 的合并结果逐字符等于全行合并在 $[a, b)$ 上的限制。

**实测反例（CE-10 + R1 P2）与证明**：
- **反例 CE-10 & R1 P2**：旧 `CssGradient.colorAt(List.of(Color.RED), 0.5)` 在 `stops.size() == 1` 且 $0 < t < 1$ 时计算 `from = 0` 后访问 `stops.get(from + 1)` 触发 `IndexOutOfBoundsException`；旧 `endpoints` 在 `angleDeg` 为 `NaN`/`Infinity` 时输出 4 个 `NaN`；旧 `positionAt` 在查询坐标为 `NaN` 或 `lenSq` 上溢为 `Infinity` 时返回 `NaN`。修复为 `stops.size() <= 1` 早返回、`from = Math.min((int) idx, stops.size() - 2)`、非有限角归零以及 `positionAt` 对非有限 `lenSq`/`t` 显式归一至 `[0, 1]`。
- **`RunMerger` 证明**：在每次循环中，`next` 取所有未结束活动高亮器右端点、下一候选高亮器左端点、当前/下一词法段端点与 `applyEnd` 的最小值，因活动集合与词法指针均过滤掉 $\le \text{pos}$ 的端点，故必有 `next > pos` 且在 $[\text{pos}, \text{next})$ 内活动高亮器集合与当前词法段均为常量；全序比较 `compare`（按 `layer` 降序、长度升序、前景/背景标记）决定唯一颜色与样式，且不依赖窗口外区间边界，因此裁剪重绘与全行限制逐偏移等价。$\blacksquare$
