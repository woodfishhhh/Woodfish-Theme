import { PaletteTokenRole, WoodfishPalette, deriveTokenGradient } from '@woodfish/theme-core';
import {
  PAINTED_TOKEN_SELECTOR,
  TOKEN_MARKER_ATTRIBUTE,
  buildGlowDeclarations,
  buildGradientDeclarations,
  buildLightGlowDeclarations,
  buildPunctuationGlowDeclarations,
  buildSquircleCss,
  formatCssNumber,
  formatGradientStops,
} from '@woodfish/renderer-runtime';
import { SiteCopy } from '../i18n/copy';
import { LabState } from '../state/labState';
import { ActiveThemeSummary, resolveCursorStops } from '../theme/themeJson';
import { CODEX_SNIPPET_LINES, CODEX_STREAM_TEXT, CodeLine, SAMPLE_CODE_LINES } from './sampleCode';

const TOKEN_SELECTOR = '.wf-code-after .wf-code-token';

/** Escapes HTML special characters for safe interpolation when plain text is rendered. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildStageOverlayCss(state: LabState, palette: WoodfishPalette): string {
  const parts: string[] = [];
  const effectiveGradient = state.gradient && state.compare !== 'before';
  const effectiveGlow = state.glow && state.compare !== 'before';

  parts.push(`:root { --woodfish-overlay-angle: ${formatCssNumber(state.angle)}deg; }`);

  if (effectiveGradient) {
    parts.push(
      `${TOKEN_SELECTOR}${PAINTED_TOKEN_SELECTOR} {\n${buildGradientDeclarations('--woodfish-overlay-angle').join('\n')}\n}`
    );
  }

  if (effectiveGlow) {
    const glowDecls =
      palette.type === 'light'
        ? buildLightGlowDeclarations(state.glowIntensity)
        : buildGlowDeclarations(state.glowIntensity);
    parts.push(`${TOKEN_SELECTOR}${PAINTED_TOKEN_SELECTOR} {\n${glowDecls.join('\n')}\n}`);
    parts.push(
      `${TOKEN_SELECTOR}${PAINTED_TOKEN_SELECTOR}[data-wf-punct="true"] {\n${buildPunctuationGlowDeclarations(state.glowIntensity).join('\n')}\n}`
    );
  }

  if (state.squircle) {
    parts.push(
      buildSquircleCss(
        `  .stage-shell, .stage-card, .wf-sq-target {\n    corner-shape: var(--squircle-shape, round);\n  }`,
        { scale: state.squircleScale, shape: state.squircleShape }
      )
    );
  }

  return parts.join('\n\n');
}

function tokenColor(palette: WoodfishPalette, role: PaletteTokenRole | 'plain'): string {
  if (role === 'plain') return palette.ui.fg;
  return palette.tokens[role];
}

function createCodeLinesEl(
  lines: readonly CodeLine[],
  palette: WoodfishPalette,
  interactiveLineClick?: (lineIndex: number, lineEl: HTMLElement) => void
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'wf-code-lines';

  lines.forEach((line, idx) => {
    const row = document.createElement('div');
    row.className = 'wf-code-row';
    row.dataset.lineIndex = String(idx);
    if (idx === 10) row.classList.add('is-active-line');

    const gutter = document.createElement('span');
    gutter.className = 'wf-gutter';
    gutter.textContent = String(idx + 1);

    const content = document.createElement('span');
    content.className = 'wf-line-content';

    if (line.length === 0 || (line.length === 1 && line[0].text === '')) {
      const nbsp = document.createElement('span');
      nbsp.textContent = '\u00A0';
      content.appendChild(nbsp);
    } else {
      for (const span of line) {
        const el = document.createElement('span');
        el.textContent = span.text;
        el.style.color = tokenColor(palette, span.role);
        if (span.role === 'comment') el.classList.add('wf-italic');
        if (span.role !== 'plain' && span.text.trim().length > 0) {
          el.className = `wf-code-token${span.role === 'comment' ? ' wf-italic' : ''}`;
          if (span.role === 'punctuation' || span.role === 'operator') {
            el.dataset.wfPunct = 'true';
          }
        }
        content.appendChild(el);
      }
    }

    row.append(gutter, content);
    if (interactiveLineClick) {
      row.addEventListener('click', () => interactiveLineClick(idx, row));
    }
    wrap.appendChild(row);
  });

  return wrap;
}

export interface RenderedStageHandles {
  caretEl: HTMLElement | null;
  streamHost: HTMLElement | null;
  streamTextNode: Text | null;
  streamCursorEl: HTMLElement | null;
  streamReplayBtn: HTMLButtonElement | null;
  streamPauseBtn: HTMLButtonElement | null;
  vscodeLineClickTarget?: (lineIdx: number, row: HTMLElement) => void;
}

function buildBodyRainbowGradient(summary: ActiveThemeSummary, state: LabState): string {
  const { palette, preset, anchorHue } = summary;
  const derived = deriveTokenGradient(palette.ui.fg, {
    anchorHue,
    hueShift: state.hueShift,
    lightnessDelta: state.lightnessDelta,
    neutralChroma: state.neutralChroma,
    punctuation: false,
    background: palette.ui.bg,
    foreground: palette.ui.fg,
    preset,
  });
  if (!derived || derived.stops.length < 2) {
    return `linear-gradient(135deg, ${palette.ui.fg}, ${palette.ui.accent})`;
  }
  const angle = derived.angle ?? 135;
  return `linear-gradient(${angle}deg, ${formatGradientStops(derived.stops)})`;
}

function renderVscodeStage(
  root: HTMLElement,
  state: LabState,
  summary: ActiveThemeSummary,
  copy: SiteCopy,
  onCaretMove: (clientX: number, clientY: number, height: number) => void
): RenderedStageHandles {
  const { palette } = summary;
  const cursorStops = resolveCursorStops(palette, state.trailFollowTheme);
  const cursorGrad = `linear-gradient(180deg, ${cursorStops.join(', ')})`;

  const frame = document.createElement('div');
  frame.className = 'host-vscode';

  // Title bar
  const titlebar = document.createElement('div');
  titlebar.className = 'vscode-titlebar';
  titlebar.innerHTML =
    '<div class="win-dots"><span></span><span></span><span></span></div>' +
    `<div class="win-title">themeEngine.ts — Woodfish-Theme</div>` +
    `<div class="win-badge">${summary.isHandTuned ? copy.handTunedBadge : copy.oklchDerivedBadge}</div>`;

  // Body: sidebar + editor
  const body = document.createElement('div');
  body.className = 'vscode-body';

  const sidebar = document.createElement('aside');
  sidebar.className = 'vscode-sidebar wf-frosted-panel';
  sidebar.innerHTML = `
    <div class="sidebar-head">EXPLORER</div>
    <div class="tree-item is-dir">packages/theme-core</div>
    <div class="tree-item is-active wf-sq-target">themeEngine.ts</div>
    <div class="tree-item">tokenGradient.ts</div>
    <div class="tree-item">oklch.ts</div>
    <div class="tree-item">squircle.ts</div>
    <div class="sidebar-metric">
      <span>WCAG</span>
      <strong>${summary.fgContrast.toFixed(1)}:1</strong>
    </div>
  `;

  const editor = document.createElement('div');
  editor.className = 'vscode-editor';

  const tabBar = document.createElement('div');
  tabBar.className = 'vscode-tabs';
  tabBar.innerHTML = `
    <div class="vscode-tab is-active">
      <span>themeEngine.ts</span>
      <span class="vscode-tab-indicator"></span>
    </div>
    <div class="vscode-tab">user.css</div>
  `;

  const editorArea = document.createElement('div');
  editorArea.className = `vscode-code-area${state.compare === 'split' ? ' is-split' : ''}`;

  let caretEl: HTMLElement | null = null;
  let statusCursorEl: HTMLElement | null = null;
  let initialActiveRow: HTMLElement | null = null;

  const placeCaretAtRow = (row: HTMLElement, emitTrail: boolean): void => {
    if (!caretEl) return;
    const allRows = editorArea.querySelectorAll('.wf-code-row');
    allRows.forEach((r) => r.classList.remove('is-active-line'));
    row.classList.add('is-active-line');

    const content = row.querySelector<HTMLElement>('.wf-line-content');
    const pane = caretEl.parentElement;
    if (!content || !pane) return;
    const contentRect = content.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    if (paneRect.width <= 0 || contentRect.height <= 0) return;

    const targetX = Math.max(
      36,
      Math.min(contentRect.right - paneRect.left + 2, paneRect.width - 14)
    );
    const targetY = contentRect.top - paneRect.top;
    const h = Math.max(18, contentRect.height);

    caretEl.style.transition = emitTrail ? '' : 'none';
    caretEl.style.height = `${h}px`;
    caretEl.style.transform = `translate3d(${targetX.toFixed(1)}px, ${targetY.toFixed(1)}px, 0)`;
    caretEl.style.opacity = '1';

    if (statusCursorEl) {
      const lineNum = Number(row.dataset.lineIndex ?? '10') + 1;
      const colNum = (content.textContent?.length ?? 0) + 1;
      statusCursorEl.textContent = `Ln ${lineNum}, Col ${colNum}`;
    }

    if (emitTrail) {
      onCaretMove(paneRect.left + targetX, contentRect.top, h);
    }
  };

  if (state.compare === 'split') {
    const beforePane = document.createElement('div');
    beforePane.className = 'compare-pane wf-code-before';
    const beforeHead = document.createElement('div');
    beforeHead.className = 'compare-label';
    beforeHead.textContent = copy.beforeLabel;
    beforePane.append(beforeHead, createCodeLinesEl(SAMPLE_CODE_LINES.slice(0, 14), palette));

    const afterPane = document.createElement('div');
    afterPane.className = 'compare-pane wf-code-after';
    const afterHead = document.createElement('div');
    afterHead.className = 'compare-label is-accent';
    afterHead.textContent = copy.afterLabel;
    afterPane.append(afterHead, createCodeLinesEl(SAMPLE_CODE_LINES.slice(0, 14), palette));

    editorArea.append(beforePane, afterPane);
  } else {
    const singlePane = document.createElement('div');
    singlePane.className = `single-code-pane ${state.compare === 'before' ? 'wf-code-before' : 'wf-code-after'}`;

    const codeLines = createCodeLinesEl(SAMPLE_CODE_LINES, palette, (_idx, row) => {
      placeCaretAtRow(row, true);
    });
    initialActiveRow = codeLines.querySelector<HTMLElement>('.wf-code-row.is-active-line');

    caretEl = document.createElement('div');
    caretEl.className = 'wf-rainbow-caret';
    caretEl.style.width = `${state.caretWidth}px`;
    caretEl.style.backgroundImage = cursorGrad;
    caretEl.style.opacity = '0';
    caretEl.style.height = '20px';

    // Compact frosted completion card (hover / IntelliSense preview)
    const suggest = document.createElement('div');
    suggest.className = 'vscode-suggest wf-frosted-panel wf-sq-target';
    suggest.innerHTML = `
      <div class="suggest-row is-selected">
        <span class="suggest-kind">fn</span>
        <span class="suggest-name">deriveTokenGradient</span>
        <span class="suggest-detail">OKLCH</span>
      </div>
      <div class="suggest-row">
        <span class="suggest-kind">fn</span>
        <span class="suggest-name">paletteContrast</span>
        <span class="suggest-detail">WCAG</span>
      </div>
    `;

    singlePane.append(codeLines, caretEl, suggest);
    editorArea.appendChild(singlePane);
  }

  // Status bar (external palette.label set via textContent, never innerHTML)
  const flags = [state.gradient ? 'A' : '', state.glow ? 'G' : '', 'C', state.bg ? 'F' : '']
    .filter(Boolean)
    .join(' ');
  const statusbar = document.createElement('div');
  statusbar.className = 'vscode-statusbar';

  const statusLeft = document.createElement('div');
  statusLeft.className = 'status-left';
  const statusPill = document.createElement('span');
  statusPill.className = 'status-pill';
  statusPill.textContent = palette.label;
  const statusLang = document.createElement('span');
  statusLang.textContent = 'TypeScript';
  const statusEnc = document.createElement('span');
  statusEnc.textContent = 'UTF-8';
  statusLeft.append(statusPill, statusLang, statusEnc);

  const statusRight = document.createElement('div');
  statusRight.className = 'status-right';
  const initialActiveCol =
    (SAMPLE_CODE_LINES[10]?.reduce((sum, span) => sum + span.text.length, 0) ?? 0) + 1;
  const statusPos = document.createElement('span');
  statusPos.textContent = `Ln 11, Col ${initialActiveCol}`;
  statusCursorEl = statusPos;
  const statusWf = document.createElement('span');
  statusWf.className = 'status-woodfish';
  statusWf.textContent = `Woodfish ${state.compare === 'before' ? 'off' : 'on'} · ${flags}`;
  statusRight.append(statusPos, statusWf);

  statusbar.append(statusLeft, statusRight);

  editor.append(tabBar, editorArea);
  body.append(sidebar, editor);
  frame.append(titlebar, body, statusbar);
  root.appendChild(frame);

  if (initialActiveRow && caretEl) {
    const activeRow = initialActiveRow;
    requestAnimationFrame(() => {
      if (activeRow.isConnected) {
        placeCaretAtRow(activeRow, false);
      }
    });
  }

  return {
    caretEl,
    streamHost: null,
    streamTextNode: null,
    streamCursorEl: null,
    streamReplayBtn: null,
    streamPauseBtn: null,
  };
}

function renderCodexStage(
  root: HTMLElement,
  state: LabState,
  summary: ActiveThemeSummary,
  copy: SiteCopy
): RenderedStageHandles {
  const { palette } = summary;
  const bodyRainbow = buildBodyRainbowGradient(summary, state);

  const frame = document.createElement('div');
  frame.className = 'host-codex';
  frame.style.setProperty('--wf-body-gradient', bodyRainbow);

  const sidebar = document.createElement('aside');
  sidebar.className = 'codex-sidebar wf-frosted-panel';
  sidebar.innerHTML = `
    <div class="codex-brand">Codex</div>
    <div class="codex-thread is-active wf-sq-target">
      <span class="thread-title">OKLCH Token Engine</span>
      <span class="thread-meta">active</span>
    </div>
    <div class="codex-thread is-running wf-sq-target">
      <span class="thread-title">Squircle Corner Audit</span>
      <span class="thread-meta">running</span>
    </div>
    <div class="codex-thread wf-sq-target">
      <span class="thread-title">dsh Native Plugin</span>
      <span class="thread-meta">idle</span>
    </div>
  `;

  const main = document.createElement('div');
  main.className = 'codex-main';

  const topbar = document.createElement('div');
  topbar.className = 'codex-topbar';

  const topTitle = document.createElement('span');
  topTitle.className = 'codex-top-title';
  topTitle.textContent = `${palette.label} · ${copy.hostCodex}`;

  const controls = document.createElement('div');
  controls.className = 'codex-stream-controls';

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'mini-btn wf-sq-target';
  pauseBtn.textContent = copy.streamPause;

  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.className = 'mini-btn wf-sq-target';
  replayBtn.textContent = copy.streamReplay;

  controls.append(pauseBtn, replayBtn);
  topbar.append(topTitle, controls);

  const thread = document.createElement('div');
  thread.className = 'codex-messages';

  const userMsg = document.createElement('div');
  userMsg.className = 'codex-user-msg wf-sq-target';
  userMsg.textContent =
    state.lang === 'zh'
      ? '同步当前 OKLCH 渐变与苹果圆角参数，并输出 user.css 片段。'
      : 'Sync the active OKLCH gradient and squircle parameters and output user.css.';

  const replyWrap = document.createElement('div');
  replyWrap.className = `codex-reply reveal-${state.revealStyle}`;

  const replyTextBox = document.createElement('div');
  replyTextBox.className = `codex-reply-text${state.compare === 'before' ? ' is-flat' : ''}`;

  const p = document.createElement('p');
  const textNode = document.createTextNode('');
  p.appendChild(textNode);

  const streamCursor = document.createElement('div');
  streamCursor.className = 'wf-stream-cursor';
  streamCursor.setAttribute('aria-hidden', 'true');

  replyTextBox.append(p, streamCursor);

  const codeCard = document.createElement('div');
  codeCard.className = `codex-code-card wf-sq-target ${state.compare === 'before' ? 'wf-code-before' : 'wf-code-after'}`;
  const codeHead = document.createElement('div');
  codeHead.className = 'codex-code-head';
  codeHead.textContent = 'user.css';
  codeCard.append(codeHead, createCodeLinesEl(CODEX_SNIPPET_LINES, palette));

  const streamHint = document.createElement('div');
  streamHint.className = 'codex-stream-hint';
  streamHint.textContent = copy.streamLiveHint;

  replyWrap.append(replyTextBox, codeCard, streamHint);

  const composer = document.createElement('div');
  composer.className = 'codex-composer wf-frosted-panel wf-sq-target';
  composer.innerHTML = `
    <span class="composer-placeholder">${
      state.lang === 'zh'
        ? '在 user.css 中调整 --woodfish-* 变量即可热刷新...'
        : 'Tune --woodfish-* variables in user.css for instant hot reload...'
    }</span>
    <span class="composer-send wf-sq-target">${state.lang === 'zh' ? '发送' : 'Send'}</span>
  `;

  thread.append(userMsg, replyWrap);
  main.append(topbar, thread, composer);
  frame.append(sidebar, main);
  root.appendChild(frame);

  return {
    caretEl: null,
    streamHost: replyTextBox,
    streamTextNode: textNode,
    streamCursorEl: streamCursor,
    streamReplayBtn: replayBtn,
    streamPauseBtn: pauseBtn,
  };
}

function renderNeovimStage(
  root: HTMLElement,
  state: LabState,
  summary: ActiveThemeSummary
): RenderedStageHandles {
  const { palette } = summary;
  const schemeSlug = palette.slug === 'custom' ? 'woodfish-dark' : `woodfish-${palette.slug}`;

  const frame = document.createElement('div');
  frame.className = 'host-neovim';

  const bufferline = document.createElement('div');
  bufferline.className = 'nvim-bufferline';
  bufferline.innerHTML = `
    <span class="nvim-buf is-active">themeEngine.ts [+]</span>
    <span class="nvim-buf">init.lua</span>
    <span class="nvim-buf-right">:colorscheme ${schemeSlug}</span>
  `;

  const editor = document.createElement('div');
  editor.className = `nvim-editor ${state.compare === 'before' ? 'wf-code-before' : 'wf-code-after'}`;
  editor.appendChild(createCodeLinesEl(SAMPLE_CODE_LINES, palette));

  const diagLine = document.createElement('div');
  diagLine.className = 'nvim-diag-virtual';
  diagLine.innerHTML = `<span style="color:${palette.ui.info}">INFO</span> WCAG ${summary.fgContrast.toFixed(1)}:1 · Treesitter + LSP semantic groups active`;
  editor.appendChild(diagLine);

  const lualine = document.createElement('div');
  lualine.className = 'nvim-lualine';
  lualine.innerHTML = `
    <span class="lua-mode">NORMAL</span>
    <span class="lua-branch">main</span>
    <span class="lua-file">packages/theme-core/src/themeEngine.ts</span>
    <span class="lua-right">typescript · utf-8 · 11:24</span>
  `;

  const cmdline = document.createElement('div');
  cmdline.className = 'nvim-cmdline';
  cmdline.textContent = `-- woodfish.nvim · 0.12 · ${palette.label}`;

  frame.append(bufferline, editor, lualine, cmdline);
  root.appendChild(frame);

  return {
    caretEl: null,
    streamHost: null,
    streamTextNode: null,
    streamCursorEl: null,
    streamReplayBtn: null,
    streamPauseBtn: null,
  };
}

function renderTerminalStage(root: HTMLElement, summary: ActiveThemeSummary): RenderedStageHandles {
  const { palette } = summary;
  const a = palette.ansi;
  const schemeSlug = palette.slug === 'custom' ? 'woodfish-dark' : `woodfish-${palette.slug}`;

  const frame = document.createElement('div');
  frame.className = 'host-terminal';

  const header = document.createElement('div');
  header.className = 'term-header';
  header.innerHTML = `
    <div class="win-dots"><span></span><span></span><span></span></div>
    <div class="win-title">Ghostty · ${schemeSlug}</div>
    <div class="win-badge">ANSI 16</div>
  `;

  const body = document.createElement('div');
  body.className = 'term-body';
  body.innerHTML = `
    <div class="term-line"><span style="color:${a[6]}">~/woodfish-theme</span><span style="color:${a[5]}"> on </span><span style="color:${a[2]}">main</span><span style="color:${palette.ui.accent}"> &gt; </span><span>lsd -la packages/</span></div>
    <div class="term-grid">
      <span style="color:${a[4]}">drwxr-xr-x</span>
      <span style="color:${a[3]}">4.0 KB</span>
      <span style="color:${a[6]}">theme-core/</span>
      <span style="color:${palette.ui.fgMuted}">OKLCH math &amp; 15 palettes</span>
      <span style="color:${a[4]}">drwxr-xr-x</span>
      <span style="color:${a[3]}">4.0 KB</span>
      <span style="color:${a[6]}">renderer-runtime/</span>
      <span style="color:${palette.ui.fgMuted}">gradient engine &amp; squircle</span>
      <span style="color:${a[2]}">-rw-r--r--</span>
      <span style="color:${a[3]}">1.8 KB</span>
      <span style="color:${a[10]}">user.css</span>
      <span style="color:${palette.ui.fgMuted}">live CSS variable overrides</span>
    </div>
    <div class="term-line"><span style="color:${a[6]}">~/woodfish-theme</span><span style="color:${palette.ui.accent}"> &gt; </span><span>woodfish status</span></div>
    <div class="term-status-out">
      <div><span style="color:${a[2]}">OK</span> palette=<span class="term-palette-label"></span> (${palette.type})</div>
      <div><span style="color:${a[4]}">INFO</span> foreground contrast=${summary.fgContrast.toFixed(2)}:1 · anchorHue=${Math.round(summary.anchorHue)}deg</div>
      <div><span style="color:${a[3]}">WARN</span> terminal palette uses 24-bit ANSI without shaders</div>
    </div>
  `;
  const termPaletteLabel = body.querySelector<HTMLElement>('.term-palette-label');
  if (termPaletteLabel) {
    termPaletteLabel.textContent = palette.label;
  }

  const ansiStrip = document.createElement('div');
  ansiStrip.className = 'term-ansi-strip';
  palette.ansi.forEach((hex, idx) => {
    const cell = document.createElement('div');
    cell.className = 'ansi-cell wf-sq-target';
    cell.style.backgroundColor = hex;
    cell.title = `ANSI ${idx}: ${hex}`;
    const num = document.createElement('span');
    num.textContent = String(idx);
    cell.appendChild(num);
    ansiStrip.appendChild(cell);
  });

  body.appendChild(ansiStrip);
  frame.append(header, body);
  root.appendChild(frame);

  return {
    caretEl: null,
    streamHost: null,
    streamTextNode: null,
    streamCursorEl: null,
    streamReplayBtn: null,
    streamPauseBtn: null,
  };
}

/**
 * Renders the currently selected host viewport into `root`.
 */
export function renderHostStage(
  root: HTMLElement,
  state: LabState,
  summary: ActiveThemeSummary,
  copy: SiteCopy,
  onCaretMove: (clientX: number, clientY: number, height: number) => void
): RenderedStageHandles {
  root.innerHTML = '';
  // Clear stale engine token attributes before mount
  root.removeAttribute(TOKEN_MARKER_ATTRIBUTE);

  if (state.host === 'codex') {
    return renderCodexStage(root, state, summary, copy);
  }
  if (state.host === 'neovim') {
    return renderNeovimStage(root, state, summary);
  }
  if (state.host === 'terminal') {
    return renderTerminalStage(root, summary);
  }
  return renderVscodeStage(root, state, summary, copy, onCaretMove);
}

export function getCodexStreamText(lang: LabState['lang']): string {
  return CODEX_STREAM_TEXT[lang];
}
