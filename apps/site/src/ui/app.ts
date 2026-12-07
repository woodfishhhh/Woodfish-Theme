import {
  WOODFISH_PALETTES,
  WoodfishPalette,
  contrastRatio,
  parseCssColor,
} from '@woodfish/theme-core';
import {
  SQUIRCLE_SHAPES,
  SquircleShape,
  TextGradientEngine,
  createStyleManager,
  formatCssNumber,
  formatGradientStops,
  startTextGradientEngine,
} from '@woodfish/renderer-runtime';
import caiyunUrl from '@woodfish/caiyun-webp';
import { SiteCopy, getCopy } from '../i18n/copy';
import {
  BUILTIN_PRESET_SLUGS,
  CompareMode,
  CustomThemeDraft,
  DEFAULT_LAB_STATE,
  HOST_IDS,
  HostId,
  InstallHostId,
  LabState,
  RevealStyle,
  TrailStyle,
  WorkbenchTab,
  normalizeHexColor,
  normalizeLabState,
} from '../state/labState';
import { decodeUrlState, encodeUrlState } from '../state/urlState';
import { getHostSetupConfigs } from '../theme/hostConfigs';
import {
  ActiveThemeSummary,
  SAMPLE_VSCODE_JSON_DARK_MODERN,
  SAMPLE_VSCODE_JSON_SOLARIZED,
  computeThemeSummary,
  parseVscodeThemeJson,
  resolveCursorStops,
} from '../theme/themeJson';
import { buildUserCss } from '../theme/userCss';
import { StageCanvasEffects } from '../stage/canvasEffects';
import { buildStageOverlayCss, getCodexStreamText, renderHostStage } from '../stage/renderStage';
import { renderSquircleComparator } from './squirclePreview';

function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function flashButton(btn: HTMLButtonElement, label: string, original: string): void {
  btn.textContent = label;
  btn.classList.add('is-copied');
  window.setTimeout(() => {
    btn.textContent = original;
    btn.classList.remove('is-copied');
  }, 1500);
}

export class WoodfishLabApp {
  private root: HTMLElement;
  private state: LabState;
  private activeWorkbenchTab: WorkbenchTab = 'effects';
  private activeInstallHost: InstallHostId = 'vscode';
  private jsonDraftText = SAMPLE_VSCODE_JSON_DARK_MODERN;
  private jsonStatusMessage = '';
  private jsonStatusKind: 'ok' | 'error' | '' = '';

  private styleManager = createStyleManager({ idPrefix: 'woodfish-site-' });
  private gradientEngine: TextGradientEngine | null = null;
  private canvasEffects: StageCanvasEffects | null = null;
  private reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  private softBgCache = new Map<number, string>();
  private softBgSource: HTMLImageElement | null = null;
  private urlSyncTimer: number | null = null;

  private stageViewportEl: HTMLElement | null = null;
  private stageCanvasEl: HTMLCanvasElement | null = null;
  private userCssCodeEl: HTMLElement | null = null;
  private oklchListEl: HTMLElement | null = null;
  private installSnippetEl: HTMLElement | null = null;
  private installSummaryEl: HTMLElement | null = null;
  private installCmdLabelEl: HTMLElement | null = null;
  private installDocsLinkEl: HTMLAnchorElement | null = null;
  private squirclePreviewEl: HTMLElement | null = null;
  private themeChipsRootEl: HTMLElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.state = decodeUrlState(window.location.search);
    this.loadBackgroundImage();
    this.renderShell();
    this.startGradientEngine();
    this.applyAll(true);

    this.reducedMotionQuery.addEventListener('change', () => {
      this.syncCanvasOptions();
    });
    window.addEventListener('popstate', () => {
      this.state = decodeUrlState(window.location.search);
      this.renderShell();
      this.startGradientEngine();
      this.applyAll(true);
    });
  }

  private loadBackgroundImage(): void {
    const img = new Image();
    img.decoding = 'async';
    img.src = caiyunUrl;
    img.onload = (): void => {
      this.softBgSource = img;
      this.updateSoftBackground(this.state.bgBlur);
    };
  }

  /**
   * Produces a static blurred data URL for frosted panels so streaming areas never incur
   * live per-frame `backdrop-filter` recomputation.
   */
  private updateSoftBackground(blurPx: number): void {
    const key = Math.round(blurPx / 4) * 4;
    const cached = this.softBgCache.get(key);
    if (cached) {
      document.documentElement.style.setProperty('--stage-bg-soft', `url("${cached}")`);
      return;
    }
    const src = this.softBgSource;
    if (!src || src.naturalWidth === 0) return;
    try {
      const canvas = document.createElement('canvas');
      const w = 640;
      const h = Math.max(1, Math.round((src.naturalHeight / src.naturalWidth) * w));
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d');
      if (!g) return;
      if (key > 0) g.filter = `blur(${Math.max(2, Math.round(key * 0.5))}px)`;
      g.drawImage(src, -16, -16, w + 32, h + 32);
      const url = canvas.toDataURL('image/webp', 0.72);
      this.softBgCache.set(key, url);
      document.documentElement.style.setProperty('--stage-bg-soft', `url("${url}")`);
    } catch {
      document.documentElement.style.setProperty('--stage-bg-soft', `url("${caiyunUrl}")`);
    }
  }

  private setState(
    patch: Partial<LabState>,
    options?: { rebuildShell?: boolean; rerenderStage?: boolean }
  ): void {
    const prevHost = this.state.host;
    const prevCompare = this.state.compare;
    const prevLang = this.state.lang;
    const prevTheme = this.state.theme;
    const prevReveal = this.state.revealStyle;

    this.state = normalizeLabState({ ...this.state, ...patch });
    this.scheduleUrlSync();

    if (options?.rebuildShell || this.state.lang !== prevLang) {
      this.renderShell();
      this.startGradientEngine();
      this.applyAll(true);
      return;
    }

    const stageChanged =
      options?.rerenderStage ||
      this.state.host !== prevHost ||
      this.state.compare !== prevCompare ||
      this.state.theme !== prevTheme ||
      this.state.revealStyle !== prevReveal ||
      patch.custom !== undefined;

    this.applyAll(stageChanged);
  }

  private scheduleUrlSync(): void {
    if (this.urlSyncTimer !== null) {
      window.clearTimeout(this.urlSyncTimer);
    }
    this.urlSyncTimer = window.setTimeout(() => {
      this.urlSyncTimer = null;
      this.syncUrl();
    }, 120);
  }

  private syncUrl(): void {
    if (this.urlSyncTimer !== null) {
      window.clearTimeout(this.urlSyncTimer);
      this.urlSyncTimer = null;
    }
    const query = encodeUrlState(this.state);
    const nextUrl = `${window.location.pathname}?${query}${window.location.hash}`;
    try {
      window.history.replaceState(null, '', nextUrl);
    } catch {
      // Ignore in restricted iframe/sandbox contexts.
    }
  }

  private startGradientEngine(): void {
    if (this.gradientEngine) {
      this.gradientEngine.dispose();
      this.gradientEngine = null;
    }
    this.gradientEngine = startTextGradientEngine({
      tokenSelector: '.wf-code-after .wf-code-token',
      rootSelector: '.wf-code-after',
      params: {
        hueShift: this.state.hueShift,
        lightnessDelta: this.state.lightnessDelta,
        neutralChroma: this.state.neutralChroma,
      },
      gradientContext: () => {
        const summary = computeThemeSummary(this.state);
        return {
          background: summary.palette.ui.bg,
          foreground: summary.palette.ui.fg,
          preset: summary.preset,
        };
      },
      accentVariables: ['--site-accent', '--site-accent-2'],
      themeAttributes: ['data-woodfish-theme'],
      themeSignature: () => {
        const s = computeThemeSummary(this.state);
        return `${s.palette.slug}|${s.palette.ui.bg}|${s.palette.ui.fg}|${s.palette.tokens.keyword}|${s.palette.tokens.function}|${s.palette.tokens.string}|${s.palette.tokens.type}`;
      },
      observeDocument: false,
      pollIntervalMs: 0,
    });
  }

  private syncCanvasOptions(): void {
    if (!this.canvasEffects) return;
    const summary = computeThemeSummary(this.state);
    const stops = resolveCursorStops(summary.palette, this.state.trailFollowTheme);
    this.canvasEffects.updateOptions({
      caretWidth: this.state.caretWidth,
      trailLength: this.state.trailLength,
      trailStyle: this.state.trailStyle,
      trailColor: this.state.trailFollowTheme ? summary.palette.ui.accent : '#FFFFFF',
      particleColors: stops,
      particlesEnabled: this.state.particles,
      revealStyle: this.state.revealStyle,
      cursorGradient: `linear-gradient(180deg, ${stops.join(', ')})`,
      reducedMotion: this.reducedMotionQuery.matches,
    });
  }

  private applyThemeVariables(palette: WoodfishPalette): void {
    const doc = document.documentElement;
    doc.dataset.woodfishTheme = palette.slug;
    doc.dataset.themeMode = palette.type;
    doc.dataset.embed = this.state.embed ? '1' : '0';
    doc.lang = this.state.lang === 'zh' ? 'zh-CN' : 'en';

    const accentParsed = parseCssColor(palette.ui.accent);
    const accentFg =
      accentParsed && contrastRatio(accentParsed, { r: 16, g: 20, b: 30 }) >= 4.5
        ? '#10141E'
        : '#FFFFFF';

    doc.style.setProperty('--site-bg', palette.ui.bg);
    doc.style.setProperty('--site-bg-alt', palette.ui.bgAlt);
    doc.style.setProperty('--site-bg-deep', palette.ui.bgDeep);
    doc.style.setProperty('--site-bg-widget', palette.ui.bgWidget);
    doc.style.setProperty('--site-fg', palette.ui.fg);
    doc.style.setProperty('--site-fg-muted', palette.ui.fgMuted);
    doc.style.setProperty('--site-fg-subtle', palette.ui.fgSubtle);
    doc.style.setProperty('--site-line-highlight', palette.ui.lineHighlight);
    doc.style.setProperty('--site-accent', palette.ui.accent);
    doc.style.setProperty('--site-accent-2', palette.ui.accent2);
    doc.style.setProperty('--site-accent-fg', accentFg);
    doc.style.setProperty('--site-tab-gradient', palette.meta.tabBorderGradient);
    doc.style.setProperty('--site-badge-gradient', palette.meta.activityBadgeGradient);
    doc.style.setProperty('--stage-bg-image', `url("${caiyunUrl}")`);
    doc.style.setProperty('--stage-bg-mask', `${formatCssNumber(this.state.bgMask * 100)}%`);
    doc.style.setProperty('--stage-bg-saturate', `${this.state.bgSaturate}%`);
    doc.style.setProperty(
      '--stage-bg-veil',
      `${formatCssNumber((1 - (this.state.bg ? this.state.bgOpacity : 0)) * 100)}%`
    );
    doc.style.setProperty(
      '--wf-radius-scale',
      this.state.squircle ? String(this.state.squircleScale) : '1'
    );
    doc.style.setProperty('--wf-ring-face', palette.type === 'light' ? '#FFFFFF' : '#10142A');
    doc.style.setProperty(
      '--wf-ring-stops',
      palette.type === 'light'
        ? '#e5432f, #ee7a1a, #e3a600, #1fa463, #109fa2, #3b6cf0, #7a52f0, #e5432f'
        : '#ff5f4e, #ff9b3d, #ffd25e, #4fd18b, #38c6c8, #5b8cff, #9b7bff, #ff5f4e'
    );
  }

  private applyAll(rerenderStage: boolean): void {
    const copy = getCopy(this.state.lang);
    const summary = computeThemeSummary(this.state);
    this.applyThemeVariables(summary.palette);
    this.updateSoftBackground(this.state.bgBlur);

    // Inject live renderer-runtime CSS (gradients, glow, squircle)
    this.styleManager.upsert('overlay', buildStageOverlayCss(this.state, summary.palette));

    if (rerenderStage && this.stageViewportEl) {
      const handles = renderHostStage(
        this.stageViewportEl,
        this.state,
        summary,
        copy,
        (x, y, h) => {
          this.canvasEffects?.emitCaret('vscode', x, y, h, true, false);
        }
      );

      if (this.stageViewportEl) {
        const afterRoots = this.stageViewportEl.querySelectorAll('.wf-code-after');
        afterRoots.forEach((node) => this.gradientEngine?.observeRoot(node));
      }

      if (this.canvasEffects) {
        this.syncCanvasOptions();
        if (handles.streamHost && handles.streamTextNode && handles.streamCursorEl) {
          this.canvasEffects.bindStream(
            handles.streamHost,
            handles.streamTextNode,
            handles.streamCursorEl,
            getCodexStreamText(this.state.lang),
            (paused) => {
              if (handles.streamPauseBtn) {
                handles.streamPauseBtn.textContent = paused ? copy.streamResume : copy.streamPause;
              }
            }
          );
          handles.streamReplayBtn?.addEventListener('click', () => {
            this.canvasEffects?.replayStream();
          });
          handles.streamPauseBtn?.addEventListener('click', () => {
            this.canvasEffects?.toggleStreamPause();
          });
        } else {
          this.canvasEffects.bindStream(null, null, null, '');
        }
      }
    } else {
      this.syncCanvasOptions();
      // Keep caret width synced without full DOM rebuild
      const caret = this.stageViewportEl?.querySelector<HTMLElement>('.wf-rainbow-caret');
      if (caret) {
        caret.style.width = `${this.state.caretWidth}px`;
        const stops = resolveCursorStops(summary.palette, this.state.trailFollowTheme);
        caret.style.backgroundImage = `linear-gradient(180deg, ${stops.join(', ')})`;
      }
    }

    // Run real text gradient engine update
    this.gradientEngine?.update({
      hueShift: this.state.hueShift,
      lightnessDelta: this.state.lightnessDelta,
      neutralChroma: this.state.neutralChroma,
    });
    this.gradientEngine?.refresh();

    // Update live outputs (user.css, OKLCH metrics, squircle preview, host configs, active chips)
    if (this.userCssCodeEl) {
      this.userCssCodeEl.textContent = buildUserCss(this.state, summary.palette);
    }
    if (this.squirclePreviewEl) {
      renderSquircleComparator(this.squirclePreviewEl, {
        enabled: this.state.squircle,
        scale: this.state.squircleScale,
        shape: this.state.squircleShape,
        roundLabel: copy.squircleRoundLabel,
        smoothLabel: copy.squircleSmoothLabel,
      });
    }
    this.renderOklchPanel(summary, copy);
    this.renderInstallSnippet(summary.palette, copy);
    this.syncActiveControls();
  }

  private syncActiveControls(): void {
    this.themeChipsRootEl
      ?.querySelectorAll<HTMLButtonElement>('[data-theme-slug]')
      .forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.themeSlug === this.state.theme);
      });
    this.root.querySelectorAll<HTMLButtonElement>('[data-host-btn]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.hostBtn === this.state.host);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-compare-btn]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.compareBtn === this.state.compare);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-quick-toggle]').forEach((btn) => {
      const key = btn.dataset.quickToggle as 'gradient' | 'glow' | 'squircle' | 'bg';
      btn.classList.toggle('is-active', Boolean(this.state[key]));
      btn.setAttribute('aria-pressed', String(Boolean(this.state[key])));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-wb-tab]').forEach((btn) => {
      const tab = btn.dataset.wbTab as WorkbenchTab;
      btn.classList.toggle('is-active', tab === this.activeWorkbenchTab);
    });
    this.root.querySelectorAll<HTMLElement>('[data-wb-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.wbPanel !== this.activeWorkbenchTab;
    });
  }

  private renderOklchPanel(summary: ActiveThemeSummary, copy: SiteCopy): void {
    if (!this.oklchListEl) return;
    this.oklchListEl.innerHTML = '';

    const kpiRow = document.createElement('div');
    kpiRow.className = 'oklch-kpis';
    kpiRow.innerHTML = `
      <div class="kpi-box wf-sq-target">
        <span class="kpi-label">${copy.fgContrastLabel}</span>
        <strong class="kpi-val">${summary.fgContrast.toFixed(2)}:1</strong>
      </div>
      <div class="kpi-box wf-sq-target">
        <span class="kpi-label">${copy.anchorHueLabel}</span>
        <strong class="kpi-val">${Math.round(summary.anchorHue)}deg</strong>
      </div>
      <div class="kpi-box wf-sq-target">
        <span class="kpi-label">${copy.engineModeLabel}</span>
        <strong class="kpi-val">${summary.isHandTuned ? copy.handTunedBadge : copy.oklchDerivedBadge}</strong>
      </div>
    `;
    this.oklchListEl.appendChild(kpiRow);

    const list = document.createElement('div');
    list.className = 'token-metric-list';
    for (const metric of summary.tokenMetrics) {
      const row = document.createElement('div');
      row.className = 'token-metric-row wf-sq-target';

      const gradBar = `linear-gradient(90deg, ${formatGradientStops(metric.gradient.stops)})`;
      row.innerHTML = `
        <div class="tm-head">
          <span class="tm-swatch" style="background:${metric.baseHex}"></span>
          <span class="tm-role">${metric.label}</span>
          <code class="tm-hex">${metric.baseHex}</code>
          <span class="tm-wcag tm-wcag--${metric.wcag.toLowerCase()}">${metric.contrast.toFixed(1)}:1 · ${metric.wcag}</span>
        </div>
        <div class="tm-gradient-bar" style="background:${gradBar}"></div>
        <div class="tm-oklch">
          <span>OKLCH L ${metric.oklch.l.toFixed(2)} · C ${metric.oklch.c.toFixed(3)} · H ${Math.round(metric.oklch.h)}deg</span>
          <span>${metric.gradient.stops.length} stops${metric.gradient.preset ? ' · preset' : ''}</span>
        </div>
      `;
      list.appendChild(row);
    }
    this.oklchListEl.appendChild(list);
  }

  private renderInstallSnippet(palette: WoodfishPalette, copy: SiteCopy): void {
    const configs = getHostSetupConfigs(this.state, palette, this.state.lang);
    const active = configs.find((c) => c.id === this.activeInstallHost) ?? configs[0];
    if (this.installSummaryEl) this.installSummaryEl.textContent = active.summary;
    if (this.installCmdLabelEl) this.installCmdLabelEl.textContent = active.commandLabel;
    if (this.installSnippetEl) this.installSnippetEl.textContent = active.snippet;
    if (this.installDocsLinkEl) {
      this.installDocsLinkEl.href = active.docsUrl;
      this.installDocsLinkEl.textContent = copy.openDocsBtn;
    }
    this.root.querySelectorAll<HTMLButtonElement>('[data-install-host]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.installHost === active.id);
    });
  }

  private makeRangeControl(options: {
    id: string;
    label: string;
    min: number;
    max: number;
    step: number;
    value: number;
    format: (v: number) => string;
    onChange: (v: number) => void;
  }): HTMLElement {
    const row = document.createElement('label');
    row.className = 'ctrl-row';
    row.htmlFor = options.id;

    const head = document.createElement('div');
    head.className = 'ctrl-head';
    const name = document.createElement('span');
    name.textContent = options.label;
    const output = document.createElement('output');
    output.textContent = options.format(options.value);
    head.append(name, output);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = options.id;
    input.min = String(options.min);
    input.max = String(options.max);
    input.step = String(options.step);
    input.value = String(options.value);
    input.addEventListener('input', () => {
      const val = Number(input.value);
      output.textContent = options.format(val);
      options.onChange(val);
    });

    row.append(head, input);
    return row;
  }

  private makeToggleControl(
    id: string,
    label: string,
    checked: boolean,
    onChange: (next: boolean) => void
  ): HTMLElement {
    const row = document.createElement('label');
    row.className = 'toggle-row';
    row.htmlFor = id;

    const span = document.createElement('span');
    span.textContent = label;

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));

    row.append(span, input);
    return row;
  }

  private buildEffectsTab(copy: SiteCopy): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'wb-panel';
    panel.dataset.wbPanel = 'effects';
    panel.hidden = this.activeWorkbenchTab !== 'effects';

    // Section 1: Gradient & Glow
    const secGrad = document.createElement('section');
    secGrad.className = 'wb-section';
    secGrad.innerHTML = `<h3>${copy.secGradientGlow}</h3><p class="wb-hint">${copy.presetNote}</p>`;
    secGrad.append(
      this.makeRangeControl({
        id: 'ctrl-glow-intensity',
        label: copy.lblGlowIntensity,
        min: 0.1,
        max: 3,
        step: 0.05,
        value: this.state.glowIntensity,
        format: (v) => `${v.toFixed(2)}x`,
        onChange: (v) => this.setState({ glowIntensity: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-angle',
        label: copy.lblAngle,
        min: 0,
        max: 360,
        step: 5,
        value: this.state.angle,
        format: (v) => `${Math.round(v)}deg`,
        onChange: (v) => this.setState({ angle: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-hue-shift',
        label: copy.lblHueShift,
        min: 0,
        max: 180,
        step: 2,
        value: this.state.hueShift,
        format: (v) => `${Math.round(v)}deg`,
        onChange: (v) => this.setState({ hueShift: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-lightness-delta',
        label: copy.lblLightnessDelta,
        min: 0,
        max: 0.5,
        step: 0.01,
        value: this.state.lightnessDelta,
        format: (v) => v.toFixed(2),
        onChange: (v) => this.setState({ lightnessDelta: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-neutral-chroma',
        label: copy.lblNeutralChroma,
        min: 0,
        max: 0.4,
        step: 0.005,
        value: this.state.neutralChroma,
        format: (v) => v.toFixed(3),
        onChange: (v) => this.setState({ neutralChroma: v }),
      })
    );

    // Section 2: Squircle
    const secSq = document.createElement('section');
    secSq.className = 'wb-section';
    secSq.innerHTML = `<h3>${copy.secSquircle}</h3>`;
    const sqPreview = document.createElement('div');
    sqPreview.className = 'squircle-comparator';
    this.squirclePreviewEl = sqPreview;

    const shapeRow = document.createElement('div');
    shapeRow.className = 'seg-row';
    const shapeLabels: Record<SquircleShape, string> = {
      soft: copy.shapeSoft,
      squircle: copy.shapeSquircle,
      strong: copy.shapeStrong,
      extreme: copy.shapeExtreme,
    };
    for (const shape of SQUIRCLE_SHAPES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn wf-sq-target${this.state.squircleShape === shape ? ' is-active' : ''}`;
      btn.textContent = shapeLabels[shape];
      btn.addEventListener('click', () => {
        shapeRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.setState({ squircle: true, squircleShape: shape });
      });
      shapeRow.appendChild(btn);
    }

    secSq.append(
      sqPreview,
      this.makeRangeControl({
        id: 'ctrl-sq-scale',
        label: copy.lblSquircleScale,
        min: 1,
        max: 2.4,
        step: 0.02,
        value: this.state.squircleScale,
        format: (v) => `${v.toFixed(2)}x`,
        onChange: (v) => this.setState({ squircleScale: v }),
      }),
      shapeRow
    );

    // Section 3: Background
    const secBg = document.createElement('section');
    secBg.className = 'wb-section';
    secBg.innerHTML = `<h3>${copy.secBackground}</h3>`;
    secBg.append(
      this.makeRangeControl({
        id: 'ctrl-bg-opacity',
        label: copy.lblBgOpacity,
        min: 0,
        max: 0.6,
        step: 0.01,
        value: this.state.bgOpacity,
        format: (v) => `${Math.round(v * 100)}%`,
        onChange: (v) => this.setState({ bgOpacity: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-bg-mask',
        label: copy.lblBgMask,
        min: 0.1,
        max: 0.95,
        step: 0.05,
        value: this.state.bgMask,
        format: (v) => `${Math.round(v * 100)}%`,
        onChange: (v) => this.setState({ bgMask: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-bg-blur',
        label: copy.lblBgBlur,
        min: 0,
        max: 40,
        step: 2,
        value: this.state.bgBlur,
        format: (v) => `${Math.round(v)}px`,
        onChange: (v) => this.setState({ bgBlur: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-bg-saturate',
        label: copy.lblBgSaturate,
        min: 100,
        max: 250,
        step: 5,
        value: this.state.bgSaturate,
        format: (v) => `${Math.round(v)}%`,
        onChange: (v) => this.setState({ bgSaturate: v }),
      })
    );

    // Section 4: Caret & Stream
    const secCaret = document.createElement('section');
    secCaret.className = 'wb-section';
    secCaret.innerHTML = `<h3>${copy.secCaretStream}</h3>`;

    const trailStyleRow = document.createElement('div');
    trailStyleRow.className = 'seg-row';
    const trailPairs: Array<readonly [TrailStyle, string]> = [
      ['block', copy.trailBlock],
      ['line', copy.trailLine],
    ];
    for (const [val, lbl] of trailPairs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn wf-sq-target${this.state.trailStyle === val ? ' is-active' : ''}`;
      btn.textContent = lbl;
      btn.addEventListener('click', () => {
        trailStyleRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.setState({ trailStyle: val });
      });
      trailStyleRow.appendChild(btn);
    }

    const revealRow = document.createElement('div');
    revealRow.className = 'seg-row';
    const revealPairs: Array<readonly [RevealStyle, string]> = [
      ['fade', copy.revealFade],
      ['blur', copy.revealBlur],
      ['glow', copy.revealGlow],
    ];
    for (const [val, lbl] of revealPairs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn wf-sq-target${this.state.revealStyle === val ? ' is-active' : ''}`;
      btn.textContent = lbl;
      btn.addEventListener('click', () => {
        revealRow.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.setState({ revealStyle: val });
      });
      revealRow.appendChild(btn);
    }

    secCaret.append(
      this.makeRangeControl({
        id: 'ctrl-caret-width',
        label: copy.lblCaretWidth,
        min: 1,
        max: 16,
        step: 1,
        value: this.state.caretWidth,
        format: (v) => `${Math.round(v)}px`,
        onChange: (v) => this.setState({ caretWidth: v }),
      }),
      this.makeRangeControl({
        id: 'ctrl-trail-length',
        label: copy.lblTrailLength,
        min: 2,
        max: 40,
        step: 1,
        value: this.state.trailLength,
        format: (v) => `${Math.round(v)}`,
        onChange: (v) => this.setState({ trailLength: v }),
      }),
      trailStyleRow,
      revealRow,
      this.makeToggleControl(
        'ctrl-trail-follow',
        copy.lblTrailFollow,
        this.state.trailFollowTheme,
        (checked) => this.setState({ trailFollowTheme: checked })
      ),
      this.makeToggleControl('ctrl-particles', copy.lblParticles, this.state.particles, (checked) =>
        this.setState({ particles: checked })
      )
    );

    // Section 5: Live user.css
    const secCss = document.createElement('section');
    secCss.className = 'wb-section';
    const cssHead = document.createElement('div');
    cssHead.className = 'wb-section-head';
    const cssTitle = document.createElement('h3');
    cssTitle.textContent = copy.secUserCss;
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mini-btn is-primary wf-sq-target';
    copyBtn.textContent = copy.copyCssBtn;
    copyBtn.addEventListener('click', () => {
      const code = this.userCssCodeEl?.textContent ?? '';
      void copyText(code).then((ok) => {
        if (ok) flashButton(copyBtn, copy.copied, copy.copyCssBtn);
      });
    });
    cssHead.append(cssTitle, copyBtn);

    const cssHint = document.createElement('p');
    cssHint.className = 'wb-hint';
    cssHint.textContent = copy.userCssHint;

    const pre = document.createElement('pre');
    pre.className = 'code-output wf-sq-target';
    const codeEl = document.createElement('code');
    this.userCssCodeEl = codeEl;
    pre.appendChild(codeEl);

    secCss.append(cssHead, cssHint, pre);

    panel.append(secGrad, secSq, secBg, secCaret, secCss);
    return panel;
  }

  private buildOklchTab(copy: SiteCopy): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'wb-panel';
    panel.dataset.wbPanel = 'oklch';
    panel.hidden = this.activeWorkbenchTab !== 'oklch';

    const intro = document.createElement('p');
    intro.className = 'wb-hint';
    intro.textContent = copy.oklchIntro;

    const listRoot = document.createElement('div');
    listRoot.className = 'oklch-root';
    this.oklchListEl = listRoot;

    panel.append(intro, listRoot);
    return panel;
  }

  private buildCustomTab(copy: SiteCopy): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'wb-panel';
    panel.dataset.wbPanel = 'custom';
    panel.hidden = this.activeWorkbenchTab !== 'custom';

    const intro = document.createElement('p');
    intro.className = 'wb-hint';
    intro.textContent = copy.customIntro;

    const pickersTitle = document.createElement('h3');
    pickersTitle.textContent = copy.customPickersTitle;

    const pickerGrid = document.createElement('div');
    pickerGrid.className = 'picker-grid';

    const pickerSpecs: Array<readonly [keyof Omit<CustomThemeDraft, 'name'>, string]> = [
      ['bg', copy.pickerBg],
      ['fg', copy.pickerFg],
      ['accent', copy.pickerAccent],
      ['keyword', copy.pickerKeyword],
      ['func', copy.pickerFunc],
      ['string', copy.pickerString],
      ['type', copy.pickerType],
      ['comment', copy.pickerComment],
    ];

    for (const [key, label] of pickerSpecs) {
      const cell = document.createElement('label');
      cell.className = 'picker-cell wf-sq-target';

      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.value = this.state.custom[key];
      colorInput.setAttribute('aria-label', label);

      const meta = document.createElement('div');
      meta.className = 'picker-meta';
      const title = document.createElement('span');
      title.textContent = label;
      const hex = document.createElement('code');
      hex.textContent = this.state.custom[key];
      meta.append(title, hex);

      colorInput.addEventListener('input', () => {
        const nextHex = normalizeHexColor(colorInput.value, this.state.custom[key]);
        hex.textContent = nextHex;
        this.setState({
          theme: 'custom',
          custom: { ...this.state.custom, [key]: nextHex },
        });
      });

      cell.append(colorInput, meta);
      pickerGrid.appendChild(cell);
    }

    const jsonSection = document.createElement('section');
    jsonSection.className = 'wb-section';
    const jsonTitle = document.createElement('h3');
    jsonTitle.textContent = copy.customJsonTitle;

    const presetBtns = document.createElement('div');
    presetBtns.className = 'json-actions';

    const textarea = document.createElement('textarea');
    textarea.className = 'json-textarea wf-sq-target';
    textarea.rows = 10;
    textarea.spellcheck = false;
    textarea.placeholder = copy.customJsonPlaceholder;
    textarea.value = this.jsonDraftText;
    textarea.addEventListener('input', () => {
      this.jsonDraftText = textarea.value;
    });

    const status = document.createElement('div');
    status.className = `json-status${this.jsonStatusKind ? ` is-${this.jsonStatusKind}` : ''}`;
    status.textContent = this.jsonStatusMessage;

    const applyJson = (raw: string): void => {
      this.jsonDraftText = raw;
      textarea.value = raw;
      const res = parseVscodeThemeJson(raw, this.state.custom);
      if (!res.ok) {
        this.jsonStatusKind = 'error';
        if (res.errorCode === 'empty') this.jsonStatusMessage = copy.jsonErrorEmpty;
        else if (res.errorCode === 'too-large') this.jsonStatusMessage = copy.jsonErrorLarge;
        else if (res.errorCode === 'invalid-json' || res.errorCode === 'not-object') {
          this.jsonStatusMessage = copy.jsonErrorInvalid;
        } else {
          this.jsonStatusMessage = copy.jsonErrorNoColors;
        }
        status.className = 'json-status is-error';
        status.textContent = this.jsonStatusMessage;
        return;
      }
      this.jsonStatusKind = 'ok';
      this.jsonStatusMessage = copy.jsonApplied(res.extractedCount);
      status.className = 'json-status is-ok';
      status.textContent = this.jsonStatusMessage;
      this.setState({ theme: 'custom', custom: res.draft }, { rebuildShell: true });
    };

    const btnApply = document.createElement('button');
    btnApply.type = 'button';
    btnApply.className = 'mini-btn is-primary wf-sq-target';
    btnApply.textContent = copy.applyJsonBtn;
    btnApply.addEventListener('click', () => applyJson(textarea.value));

    const btnDarkModern = document.createElement('button');
    btnDarkModern.type = 'button';
    btnDarkModern.className = 'mini-btn wf-sq-target';
    btnDarkModern.textContent = copy.loadDarkModernBtn;
    btnDarkModern.addEventListener('click', () => applyJson(SAMPLE_VSCODE_JSON_DARK_MODERN));

    const btnSolarized = document.createElement('button');
    btnSolarized.type = 'button';
    btnSolarized.className = 'mini-btn wf-sq-target';
    btnSolarized.textContent = copy.loadSolarizedBtn;
    btnSolarized.addEventListener('click', () => applyJson(SAMPLE_VSCODE_JSON_SOLARIZED));

    presetBtns.append(btnApply, btnDarkModern, btnSolarized);
    jsonSection.append(jsonTitle, textarea, presetBtns, status);

    panel.append(intro, pickersTitle, pickerGrid, jsonSection);
    return panel;
  }

  private renderShell(): void {
    const copy = getCopy(this.state.lang);
    if (this.canvasEffects) {
      this.canvasEffects.dispose();
      this.canvasEffects = null;
    }

    this.root.innerHTML = '';

    // Ambient theme background layer (no live backdrop-filter)
    const ambient = document.createElement('div');
    ambient.className = 'site-ambient';
    ambient.setAttribute('aria-hidden', 'true');
    this.root.appendChild(ambient);

    const shell = document.createElement('div');
    shell.className = `site-shell${this.state.embed ? ' is-embed' : ''}`;

    // Header (hidden in ?embed=1)
    if (!this.state.embed) {
      const header = document.createElement('header');
      header.className = 'site-header';

      const brand = document.createElement('div');
      brand.className = 'brand';
      brand.innerHTML = `
        <svg class="brand-mark" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
          <defs>
            <linearGradient id="wf-logo-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#EACD61"/>
              <stop offset="50%" stop-color="#EA618E"/>
              <stop offset="100%" stop-color="#69C3FF"/>
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="24" height="24" rx="7" fill="url(#wf-logo-g)" opacity="0.18" stroke="url(#wf-logo-g)" stroke-width="1.6"/>
          <path d="M7.5 14.5C9.5 10.5 13 9.5 16.5 12C18.5 13.4 20 12.2 21 10.8C20.2 14.8 18.8 17.5 15.2 18.2C11.6 18.9 9 17 7.5 14.5Z" fill="url(#wf-logo-g)"/>
        </svg>
        <div class="brand-text">
          <strong>Woodfish Theme</strong>
          <span>${copy.brandSub}</span>
        </div>
      `;

      const actions = document.createElement('div');
      actions.className = 'header-actions';

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'hdr-btn is-primary wf-sq-target';
      shareBtn.textContent = copy.shareBtn;
      shareBtn.addEventListener('click', () => {
        this.syncUrl();
        void copyText(window.location.href).then((ok) => {
          if (ok) flashButton(shareBtn, copy.shareCopied, copy.shareBtn);
        });
      });

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'hdr-btn wf-sq-target';
      resetBtn.textContent = copy.resetBtn;
      resetBtn.addEventListener('click', () => {
        this.setState(
          { ...DEFAULT_LAB_STATE, lang: this.state.lang, embed: this.state.embed },
          { rebuildShell: true }
        );
      });

      const langBtn = document.createElement('button');
      langBtn.type = 'button';
      langBtn.className = 'hdr-btn wf-sq-target';
      langBtn.textContent = copy.langToggle;
      langBtn.addEventListener('click', () => {
        this.setState({ lang: this.state.lang === 'zh' ? 'en' : 'zh' }, { rebuildShell: true });
      });

      const ghLink = document.createElement('a');
      ghLink.className = 'hdr-btn wf-sq-target';
      ghLink.href = 'https://github.com/woodfishhhh/Woodfish-Theme';
      ghLink.target = '_blank';
      ghLink.rel = 'noopener noreferrer';
      ghLink.textContent = copy.githubLabel;

      actions.append(shareBtn, resetBtn, langBtn, ghLink);
      header.append(brand, actions);
      shell.appendChild(header);

      const hero = document.createElement('section');
      hero.className = 'hero-band';
      hero.innerHTML = `<h1>${copy.heroTitle}</h1><p>${copy.heroDesc}</p>`;
      shell.appendChild(hero);
    }

    // Theme Palette Rail (15 built-in + Custom)
    const rail = document.createElement('section');
    rail.className = 'theme-rail';
    this.themeChipsRootEl = rail;

    const signaturePalettes = WOODFISH_PALETTES.filter((p) => BUILTIN_PRESET_SLUGS.has(p.slug));
    const popularPalettes = WOODFISH_PALETTES.filter((p) => !BUILTIN_PRESET_SLUGS.has(p.slug));

    const makeThemeGroup = (
      title: string,
      items: readonly WoodfishPalette[],
      includeCustom = false
    ): HTMLElement => {
      const group = document.createElement('div');
      group.className = 'theme-group';
      const lbl = document.createElement('span');
      lbl.className = 'theme-group-label';
      lbl.textContent = title;
      const list = document.createElement('div');
      list.className = 'theme-chip-list';

      for (const p of items) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `theme-chip wf-sq-target${this.state.theme === p.slug ? ' is-active' : ''}`;
        chip.dataset.themeSlug = p.slug;
        chip.innerHTML = `
          <span class="chip-dots" aria-hidden="true">
            <i style="background:${p.ui.bg};border-color:${p.ui.border}"></i>
            <i style="background:${p.tokens.keyword}"></i>
            <i style="background:${p.tokens.function}"></i>
            <i style="background:${p.tokens.string}"></i>
          </span>
          <span class="chip-name">${p.label.replace(/^Woodfish /, '')}</span>
          <span class="chip-tone">${p.type === 'light' ? 'L' : 'D'}</span>
        `;
        chip.addEventListener('click', () => {
          this.setState({ theme: p.slug });
        });
        list.appendChild(chip);
      }

      if (includeCustom) {
        const customBtn = document.createElement('button');
        customBtn.type = 'button';
        customBtn.className = `theme-chip is-custom wf-sq-target${this.state.theme === 'custom' ? ' is-active' : ''}`;
        customBtn.dataset.themeSlug = 'custom';
        customBtn.innerHTML = `
          <span class="chip-dots" aria-hidden="true">
            <i style="background:${this.state.custom.bg}"></i>
            <i style="background:${this.state.custom.accent}"></i>
          </span>
          <span class="chip-name">${copy.customThemeLabel}</span>
        `;
        customBtn.addEventListener('click', () => {
          this.activeWorkbenchTab = 'custom';
          this.setState({ theme: 'custom' });
        });
        list.appendChild(customBtn);
      }

      group.append(lbl, list);
      return group;
    };

    rail.append(
      makeThemeGroup(copy.groupSignature, signaturePalettes, true),
      makeThemeGroup(copy.groupPopular, popularPalettes)
    );
    shell.appendChild(rail);

    // Main Lab Workspace: Stage + Workbench
    const workspace = document.createElement('main');
    workspace.className = 'lab-workspace';

    // Stage Column
    const stageCol = document.createElement('section');
    stageCol.className = 'stage-column';

    const stageToolbar = document.createElement('div');
    stageToolbar.className = 'stage-toolbar';

    const hostSwitcher = document.createElement('div');
    hostSwitcher.className = 'seg-group';
    const hostLabels: Record<HostId, string> = {
      vscode: copy.hostVscode,
      codex: copy.hostCodex,
      neovim: copy.hostNeovim,
      terminal: copy.hostTerminal,
    };
    for (const h of HOST_IDS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-pill wf-sq-target${this.state.host === h ? ' is-active' : ''}`;
      btn.dataset.hostBtn = h;
      btn.textContent = hostLabels[h];
      btn.addEventListener('click', () => this.setState({ host: h }));
      hostSwitcher.appendChild(btn);
    }

    const compareGroup = document.createElement('div');
    compareGroup.className = 'seg-group';
    const compareItems: Array<readonly [CompareMode, string]> = [
      ['after', copy.compareAfter],
      ['split', copy.compareSplit],
      ['before', copy.compareBefore],
    ];
    for (const [mode, lbl] of compareItems) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-pill wf-sq-target${this.state.compare === mode ? ' is-active' : ''}`;
      btn.dataset.compareBtn = mode;
      btn.textContent = lbl;
      btn.addEventListener('click', () => this.setState({ compare: mode }));
      compareGroup.appendChild(btn);
    }

    const quickToggles = document.createElement('div');
    quickToggles.className = 'quick-toggles';
    const quickItems: Array<readonly ['gradient' | 'glow' | 'squircle' | 'bg', string]> = [
      ['gradient', copy.toggleGradient],
      ['glow', copy.toggleGlow],
      ['squircle', copy.toggleSquircle],
      ['bg', copy.toggleBg],
    ];
    for (const [key, lbl] of quickItems) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quick-pill wf-sq-target${this.state[key] ? ' is-active' : ''}`;
      btn.dataset.quickToggle = key;
      btn.setAttribute('aria-pressed', String(this.state[key]));
      btn.textContent = lbl;
      btn.addEventListener('click', () => {
        this.setState({ [key]: !this.state[key] });
      });
      quickToggles.appendChild(btn);
    }

    stageToolbar.append(hostSwitcher, compareGroup, quickToggles);

    const stageShell = document.createElement('div');
    stageShell.className = 'stage-shell';

    const stageBg = document.createElement('div');
    stageBg.className = 'stage-bg-layer';
    stageBg.setAttribute('aria-hidden', 'true');

    const viewport = document.createElement('div');
    viewport.className = 'stage-viewport';
    this.stageViewportEl = viewport;

    const fxCanvas = document.createElement('canvas');
    fxCanvas.className = 'stage-fx-canvas';
    fxCanvas.setAttribute('aria-hidden', 'true');
    this.stageCanvasEl = fxCanvas;

    stageShell.append(stageBg, viewport, fxCanvas);
    stageCol.append(stageToolbar, stageShell);

    // Workbench Column
    const workbench = document.createElement('aside');
    workbench.className = 'workbench-card stage-card wf-sq-target';

    const wbTabs = document.createElement('div');
    wbTabs.className = 'wb-tabs';
    const tabItems: Array<readonly [WorkbenchTab, string]> = [
      ['effects', copy.tabEffects],
      ['oklch', copy.tabOklch],
      ['custom', copy.tabCustom],
    ];
    for (const [tabId, lbl] of tabItems) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `wb-tab wf-sq-target${this.activeWorkbenchTab === tabId ? ' is-active' : ''}`;
      btn.dataset.wbTab = tabId;
      btn.textContent = lbl;
      btn.addEventListener('click', () => {
        this.activeWorkbenchTab = tabId;
        this.syncActiveControls();
      });
      wbTabs.appendChild(btn);
    }

    const wbBody = document.createElement('div');
    wbBody.className = 'wb-body';
    wbBody.append(this.buildEffectsTab(copy), this.buildOklchTab(copy), this.buildCustomTab(copy));

    workbench.append(wbTabs, wbBody);
    workspace.append(stageCol, workbench);
    shell.appendChild(workspace);

    // 7-Host Setup Generator (hidden in ?embed=1)
    if (!this.state.embed) {
      const installSection = document.createElement('section');
      installSection.className = 'install-section stage-card wf-sq-target';

      const installHead = document.createElement('div');
      installHead.className = 'install-head';
      installHead.innerHTML = `<h2>${copy.installSectionTitle}</h2><p>${copy.installSectionDesc}</p>`;

      const summary = computeThemeSummary(this.state);
      const configs = getHostSetupConfigs(this.state, summary.palette, this.state.lang);

      const hostTabs = document.createElement('div');
      hostTabs.className = 'install-tabs';
      for (const cfg of configs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `install-tab wf-sq-target${cfg.id === this.activeInstallHost ? ' is-active' : ''}`;
        btn.dataset.installHost = cfg.id;
        btn.innerHTML = `<span>${cfg.name}</span><small>${cfg.badge}</small>`;
        btn.addEventListener('click', () => {
          this.activeInstallHost = cfg.id;
          this.renderInstallSnippet(
            computeThemeSummary(this.state).palette,
            getCopy(this.state.lang)
          );
        });
        hostTabs.appendChild(btn);
      }

      const installMeta = document.createElement('div');
      installMeta.className = 'install-meta';
      const summaryP = document.createElement('p');
      this.installSummaryEl = summaryP;
      const metaActions = document.createElement('div');
      metaActions.className = 'install-meta-actions';
      const cmdLabel = document.createElement('span');
      cmdLabel.className = 'install-cmd-label';
      this.installCmdLabelEl = cmdLabel;

      const copySnippetBtn = document.createElement('button');
      copySnippetBtn.type = 'button';
      copySnippetBtn.className = 'mini-btn is-primary wf-sq-target';
      copySnippetBtn.textContent = copy.copySnippetBtn;
      copySnippetBtn.addEventListener('click', () => {
        const code = this.installSnippetEl?.textContent ?? '';
        void copyText(code).then((ok) => {
          if (ok) flashButton(copySnippetBtn, copy.copied, copy.copySnippetBtn);
        });
      });

      const docsLink = document.createElement('a');
      docsLink.className = 'mini-btn wf-sq-target';
      docsLink.target = '_blank';
      docsLink.rel = 'noopener noreferrer';
      docsLink.textContent = copy.openDocsBtn;
      this.installDocsLinkEl = docsLink;

      metaActions.append(cmdLabel, copySnippetBtn, docsLink);
      installMeta.append(summaryP, metaActions);

      const snippetPre = document.createElement('pre');
      snippetPre.className = 'code-output install-code wf-sq-target';
      const snippetCode = document.createElement('code');
      this.installSnippetEl = snippetCode;
      snippetPre.appendChild(snippetCode);

      installSection.append(installHead, hostTabs, installMeta, snippetPre);
      shell.appendChild(installSection);

      const footer = document.createElement('footer');
      footer.className = 'site-footer';
      footer.textContent = copy.footerNote;
      shell.appendChild(footer);
    }

    this.root.appendChild(shell);

    // Mount shared canvas engine
    if (this.stageCanvasEl) {
      const summary = computeThemeSummary(this.state);
      const stops = resolveCursorStops(summary.palette, this.state.trailFollowTheme);
      this.canvasEffects = new StageCanvasEffects(this.stageCanvasEl, {
        caretWidth: this.state.caretWidth,
        trailLength: this.state.trailLength,
        trailStyle: this.state.trailStyle,
        trailColor: this.state.trailFollowTheme ? summary.palette.ui.accent : '#FFFFFF',
        particleColors: stops,
        particlesEnabled: this.state.particles,
        revealStyle: this.state.revealStyle,
        cursorGradient: `linear-gradient(180deg, ${stops.join(', ')})`,
        reducedMotion: this.reducedMotionQuery.matches,
      });
    }
  }
}
