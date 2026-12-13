/*
 * 流光边框：侧栏选中的会话照抄 Bifrost 控制台「创建 Key」按钮（.ui-button--bridge，
 * 经 Bifrost 作者同意照抄）。
 *
 * - 1.5px 透明边框里用 border-box 画七色 conic-gradient 光谱环，@property 角度 3.2 秒转一圈；
 * - ::after 是里面干净的面（圆角 8.5px），悬停换成更亮一档；
 * - ::before 是同一个光谱环向外扩 5px、模糊 14px、0.5 浓度的柔光晕，悬停 0.85 并上浮 1px；
 * - 运行中（没选中）的会话用弱化版：光晕更淡、不上浮；
 * - 窗口在后台时停转，系统“减少动态”时不转。
 */
module.exports = function threadRing(ctx) {
  /* Bifrost "bridge at night" (dark) and "bridge at dawn" (light) tokens. */
  const BANDS = {
    dark: ['#ff5f4e', '#ff9b3d', '#ffd25e', '#4fd18b', '#38c6c8', '#5b8cff', '#9b7bff'],
    light: ['#e5432f', '#ee7a1a', '#e3a600', '#1fa463', '#109fa2', '#3b6cf0', '#7a52f0'],
  };
  const FACE = {
    dark: { rest: '#10142a', hover: '#171c36' },
    light: { rest: '#ffffff', hover: '#eef0f7' },
  };

  function colors() {
    const theme = ctx.theme();
    if (ctx.params.followTheme) {
      return {
        bands: theme.stops,
        rest: theme.background,
        hover: `color-mix(in oklab, ${theme.background} 92%, ${theme.foreground})`,
      };
    }
    return { bands: BANDS[theme.mode], ...FACE[theme.mode] };
  }

  function restyle() {
    const p = ctx.params;
    const row = ctx.selectors.threadRow;
    const active = ctx.selectors.activeThread;
    const running = ctx.selectors.runningThread;
    const { bands, rest, hover } = colors();
    const ring = `conic-gradient(from var(--woodfish-ring-angle), var(--woodfish-thread-ring-stops, ${[...bands, bands[0]].join(', ')}))`;
    const glowA = bands[0] || '#5b8cff';
    const glowB = bands[Math.floor(bands.length / 2)] || '#38c6c8';
    const glowC = bands[bands.length - 1] || '#9b7bff';
    const haloBg = `radial-gradient(ellipse 65% 95% at 18% 50%, color-mix(in oklab, ${glowA} 52%, transparent), transparent 72%), radial-gradient(ellipse 60% 95% at 52% 50%, color-mix(in oklab, ${glowB} 44%, transparent), transparent 74%), radial-gradient(ellipse 65% 95% at 84% 50%, color-mix(in oklab, ${glowC} 52%, transparent), transparent 72%)`;
    const lit = `${active}, ${running}`;
    const pseudo = (part) => `${active}::${part}, ${running}::${part}`;
    // Continuous ("Apple") corners where the host asks for them (dsh): it sets --squircle-shape
    // and --squircle-k, the radius scale that makes a squircle as round as the iOS corner.
    // Elsewhere both fall back to the plain circular corner at the given radius.
    const radius = `calc(${p.radius}px * var(--squircle-k, 1))`;
    const shape = 'corner-shape: var(--squircle-shape, round);';
    ctx.style(`
@property --woodfish-ring-angle {
  syntax: "<angle>";
  inherits: false;
  initial-value: 0deg;
}
@keyframes woodfish-ring-flow {
  to { --woodfish-ring-angle: 360deg; }
}
${row} {
  border-radius: ${radius} !important;
  ${shape}
}
${lit} {
  --woodfish-ring: ${ring};
  position: relative;
  isolation: isolate;
  contain: layout style;
  border: ${p.border}px solid transparent !important;
  background: var(--woodfish-ring) border-box !important;
  animation: woodfish-ring-flow ${p.turnSeconds}s linear infinite;
  transition: transform 160ms ease;
}
${pseudo('after')} {
  content: "";
  position: absolute;
  z-index: -1;
  inset: 0;
  /* Concentric with the ring: the outer radius less the border. */
  border-radius: max(0px, ${radius} - ${p.border}px);
  ${shape}
  background: var(--woodfish-thread-ring-face, ${rest});
  transition: background 160ms ease;
  pointer-events: none;
}
${pseudo('before')} {
  content: "";
  position: absolute;
  z-index: -1;
  inset: -6px;
  border-radius: inherit;
  corner-shape: inherit;
  background: var(--woodfish-thread-ring-halo-bg, ${haloBg});
  opacity: ${p.halo};
  transition: opacity 200ms ease;
  pointer-events: none;
}
${running}:not(${active})::before {
  opacity: ${p.runningHalo};
}
${active}:hover {
  ${p.lift ? 'transform: translateY(-1px);' : ''}
}
${active}:hover::after {
  background: var(--woodfish-thread-ring-face-hover, ${hover});
}
${active}:hover::before {
  opacity: ${p.hoverHalo};
}
:root[data-woodfish-paused] :is(${lit}),
:root[data-woodfish-paused] :is(${lit})::before {
  animation-play-state: paused;
}
:root[data-woodfish-perf="performance"] :is(${lit}) {
  animation: none !important;
  transition: none !important;
}
:root[data-woodfish-perf="performance"] :is(${lit})::before {
  opacity: 0 !important;
  display: none !important;
}
:root[data-reduced-motion="true"] :is(${lit}),
:root[data-reduced-motion="true"] :is(${lit})::before {
  animation: none;
}
@media (prefers-reduced-motion: reduce) {
  ${lit}, ${pseudo('before')} { animation: none; }
}`);
  }

  ctx.onTheme(restyle);
  restyle();
  return { update: restyle };
};
