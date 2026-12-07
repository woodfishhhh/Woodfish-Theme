import { RevealStyle, TrailStyle } from '../state/labState';

interface TrailPoint {
  x: number;
  y: number;
}

interface TrailChain {
  head: TrailPoint;
  points: TrailPoint[];
  width: number;
  height: number;
  lineY: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface CanvasEffectOptions {
  caretWidth: number;
  trailLength: number;
  trailStyle: TrailStyle;
  trailColor: string;
  particleColors: readonly string[];
  particlesEnabled: boolean;
  revealStyle: RevealStyle;
  cursorGradient: string;
  reducedMotion: boolean;
}

/**
 * Shared canvas effect runner (caret trail + typing/stream particles) plus zero-per-char-DOM
 * streaming text controller. Stops its requestAnimationFrame loop immediately when idle or hidden.
 */
export class StageCanvasEffects {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private trails = new Map<string, TrailChain>();
  private particles: Particle[] = [];
  private options: CanvasEffectOptions;
  private rafId = 0;
  private lastFrameMs = 0;
  private disposed = false;

  private streamHost: HTMLElement | null = null;
  private streamTextNode: Text | null = null;
  private streamCursorEl: HTMLElement | null = null;
  private streamFullText = '';
  private streamIndex = 0;
  private streamPaused = false;
  private streamCarry = 0;
  private streamPauseHoldMs = 0;
  private streamCharRate = 38;
  private particleCooldownMs = 0;
  private onStreamStateChange: ((paused: boolean) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, options: CanvasEffectOptions) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = { ...options };
    this.resize();
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  public updateOptions(next: CanvasEffectOptions): void {
    this.options = { ...next };
    if (this.streamCursorEl) {
      this.streamCursorEl.style.width = `${this.options.caretWidth}px`;
      this.streamCursorEl.style.backgroundImage = this.options.cursorGradient;
    }
    if (this.options.reducedMotion) {
      this.particles = [];
      this.trails.clear();
      this.clearCanvas();
      if (this.streamTextNode && this.streamFullText) {
        this.streamIndex = this.streamFullText.length;
        this.streamTextNode.data = this.streamFullText;
        this.hideStreamCursor();
      }
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  public bindStream(
    host: HTMLElement | null,
    textNode: Text | null,
    cursorEl: HTMLElement | null,
    fullText: string,
    onStateChange?: (paused: boolean) => void
  ): void {
    this.streamHost = host;
    this.streamTextNode = textNode;
    this.streamCursorEl = cursorEl;
    this.streamFullText = fullText;
    this.onStreamStateChange = onStateChange ?? null;
    if (cursorEl) {
      cursorEl.style.width = `${this.options.caretWidth}px`;
      cursorEl.style.backgroundImage = this.options.cursorGradient;
    }
    if (!host || !textNode) {
      this.trails.delete('stream');
      return;
    }
    if (this.options.reducedMotion) {
      this.streamIndex = fullText.length;
      textNode.data = fullText;
      this.hideStreamCursor();
      return;
    }
    this.replayStream();
  }

  public replayStream(): void {
    if (!this.streamTextNode) return;
    this.streamIndex = 0;
    this.streamCarry = 0;
    this.streamPauseHoldMs = 0;
    this.streamPaused = false;
    this.streamTextNode.data = '';
    this.trails.delete('stream');
    this.onStreamStateChange?.(false);
    this.wake();
  }

  public toggleStreamPause(): boolean {
    this.streamPaused = !this.streamPaused;
    this.onStreamStateChange?.(this.streamPaused);
    if (!this.streamPaused) this.wake();
    return this.streamPaused;
  }

  public isStreamPaused(): boolean {
    return this.streamPaused;
  }

  /**
   * Emits a caret jump (e.g. clicking inside the VS Code stage or streaming text advance),
   * updating the ribbon trail and optionally spawning particles.
   */
  public emitCaret(
    channel: string,
    clientX: number,
    clientY: number,
    height: number,
    spawnParticles = false,
    breakOnLineWrap = false
  ): void {
    if (this.options.reducedMotion || this.disposed) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = clientX - rect.left + this.options.caretWidth / 2;
    const y = clientY - rect.top;
    const length = Math.max(2, Math.round(this.options.trailLength));

    let chain = this.trails.get(channel);
    const wrapped =
      breakOnLineWrap && chain !== undefined && Math.abs(y - chain.lineY) > height * 0.55;
    if (!chain || chain.points.length !== length || wrapped) {
      chain = {
        head: { x, y },
        points: Array.from({ length }, () => ({ x, y })),
        width: this.options.caretWidth,
        height,
        lineY: y,
      };
      this.trails.set(channel, chain);
    } else {
      chain.head.x = x;
      chain.head.y = y;
      chain.width = this.options.caretWidth;
      chain.height = height;
      chain.lineY = y;
    }

    if (spawnParticles && this.options.particlesEnabled) {
      this.spawnBurst(x, y + height * 0.45);
    }
    this.wake();
  }

  public clearChannel(channel: string): void {
    this.trails.delete(channel);
  }

  public dispose(): void {
    this.disposed = true;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.trails.clear();
    this.particles = [];
    this.clearCanvas();
  }

  private onVisibilityChange = (): void => {
    if (this.disposed || document.hidden || this.options.reducedMotion) return;
    const hasStream =
      this.streamHost !== null &&
      this.streamHost.isConnected &&
      this.streamTextNode !== null &&
      !this.streamPaused;
    if (hasStream || this.trails.size > 0 || this.particles.length > 0) {
      this.wake();
    }
  };

  private spawnBurst(x: number, y: number): void {
    const colors =
      this.options.particleColors.length > 0 ? this.options.particleColors : ['#EACD61'];
    const count = 6;
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= 96) this.particles.shift();
      const spread = (150 * Math.PI) / 180;
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * spread;
      const speed = 70 + Math.random() * 120;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.24,
        size: 1.6 + Math.random() * 1.4,
        color: colors[i % colors.length],
      });
    }
  }

  private wake(): void {
    if (this.rafId || this.disposed) return;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private hideStreamCursor(): void {
    if (this.streamCursorEl) {
      this.streamCursorEl.style.opacity = '0';
    }
  }

  private stepStream(dtMs: number): boolean {
    if (
      this.options.reducedMotion ||
      this.streamPaused ||
      !this.streamHost ||
      !this.streamTextNode ||
      !this.streamHost.isConnected
    ) {
      return false;
    }
    if (this.streamIndex >= this.streamFullText.length) {
      this.streamPauseHoldMs += dtMs;
      if (this.streamPauseHoldMs >= 2600) {
        this.streamIndex = 0;
        this.streamCarry = 0;
        this.streamPauseHoldMs = 0;
        this.streamTextNode.data = '';
        this.trails.delete('stream');
      }
      return true;
    }

    this.streamCarry += (dtMs / 1000) * this.streamCharRate;
    const stepChars = Math.floor(this.streamCarry);
    if (stepChars > 0) {
      this.streamCarry -= stepChars;
      const nextIdx = Math.min(this.streamFullText.length, this.streamIndex + stepChars);
      this.streamTextNode.data = this.streamFullText.slice(0, nextIdx);
      this.streamIndex = nextIdx;
      this.particleCooldownMs -= dtMs;
      this.positionStreamCursor(this.particleCooldownMs <= 0);
      if (this.particleCooldownMs <= 0) {
        this.particleCooldownMs = 110;
      }
      if (this.streamIndex >= this.streamFullText.length) {
        this.trails.delete('stream');
        this.hideStreamCursor();
      }
    }
    return true;
  }

  private positionStreamCursor(allowParticles: boolean): void {
    if (!this.streamTextNode || !this.streamHost || !this.streamCursorEl) return;
    const len = this.streamTextNode.data.length;
    if (len === 0) return;

    const range = document.createRange();
    range.setStart(this.streamTextNode, Math.max(0, len - 1));
    range.setEnd(this.streamTextNode, len);
    const glyphRect = range.getBoundingClientRect();
    const hostRect = this.streamHost.getBoundingClientRect();
    if (glyphRect.width === 0 && glyphRect.height === 0) return;

    const x = glyphRect.right - hostRect.left + 1;
    const y = glyphRect.top - hostRect.top;
    const h = Math.max(16, glyphRect.height);

    this.streamCursorEl.style.opacity = '1';
    this.streamCursorEl.style.height = `${h}px`;
    this.streamCursorEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;

    this.emitCaret('stream', glyphRect.right + 1, glyphRect.top, h, allowParticles, true);
  }

  private stepTrail(chain: TrailChain): boolean {
    let x = chain.head.x;
    let y = chain.head.y;
    let moving = false;
    for (let i = 0; i < chain.points.length; i += 1) {
      const next = chain.points[i + 1] ?? chain.points[0];
      const pt = chain.points[i];
      if (Math.abs(pt.x - x) > 0.08 || Math.abs(pt.y - y) > 0.08) {
        moving = true;
      }
      pt.x = x;
      pt.y = y;
      x += 0.42 * (next.x - pt.x);
      y += 0.35 * (next.y - pt.y);
    }
    return moving;
  }

  private drawTrail(g: CanvasRenderingContext2D, chain: TrailChain): void {
    const { points, width, height } = chain;
    g.save();
    g.globalAlpha = 0.88;
    g.fillStyle = this.options.trailColor;
    g.strokeStyle = this.options.trailColor;
    g.lineJoin = 'round';
    if (this.options.trailStyle === 'line') {
      const line = Math.max(1, Math.min(width, height) * 0.25);
      const gap = (height - line) / 3;
      g.lineWidth = line;
      g.beginPath();
      for (let strand = 0; strand <= 3; strand += 1) {
        points.forEach((pt, idx) => {
          const py = pt.y + strand * gap + line / 2;
          if (idx === 0) g.moveTo(pt.x, py);
          else g.lineTo(pt.x, py);
        });
      }
      g.stroke();
      g.restore();
      return;
    }

    g.beginPath();
    points.forEach((pt, idx) => {
      if (idx === 0) g.moveTo(pt.x, pt.y);
      else g.lineTo(pt.x, pt.y);
    });
    for (let i = points.length - 1; i >= 0; i -= 1) {
      g.lineTo(points[i].x, points[i].y + height);
    }
    g.closePath();
    g.fill();
    g.restore();
  }

  private stepAndDrawParticles(g: CanvasRenderingContext2D, dtSec: number): boolean {
    if (this.particles.length === 0) return false;
    const alive: Particle[] = [];
    for (const p of this.particles) {
      p.life += dtSec;
      if (p.life >= p.maxLife) continue;
      p.vy += 420 * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      g.save();
      g.globalAlpha = alpha;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      g.fill();
      g.restore();
      alive.push(p);
    }
    this.particles = alive;
    return alive.length > 0;
  }

  private clearCanvas(): void {
    if (!this.ctx) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private tick = (now: number): void => {
    this.rafId = 0;
    if (this.disposed || document.hidden) {
      return;
    }

    const dtMs = Math.min(48, Math.max(1, now - this.lastFrameMs));
    this.lastFrameMs = now;
    this.resize();

    const streamActive = this.stepStream(dtMs);
    this.clearCanvas();

    let needsMoreFrames = streamActive;
    if (this.ctx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      for (const chain of this.trails.values()) {
        const moving = this.stepTrail(chain);
        if (moving) {
          this.drawTrail(this.ctx, chain);
          needsMoreFrames = true;
        }
      }

      if (this.stepAndDrawParticles(this.ctx, dtMs / 1000)) {
        needsMoreFrames = true;
      }
    }

    if (needsMoreFrames && !this.options.reducedMotion) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };
}
