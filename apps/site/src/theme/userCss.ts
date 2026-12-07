import { WoodfishPalette, containsUnsafeCss } from '@woodfish/theme-core';
import { formatCssNumber } from '@woodfish/renderer-runtime';
import { LabState, normalizeHexColor, normalizeLabState } from '../state/labState';

/**
 * Generates a safe, copy-ready `user.css` snippet using official `--woodfish-<effect>-<param>`
 * custom properties. Guaranteed to pass `@woodfish/theme-core`'s `containsUnsafeCss` guard.
 */
export function buildUserCss(inputState: LabState, palette: WoodfishPalette): string {
  const state = normalizeLabState(inputState);
  const trailColor = state.trailFollowTheme
    ? normalizeHexColor(palette.ui.accent, '#FFFFFF')
    : '#FFFFFF';

  const lines: string[] = [
    ':root {',
    '  /* Code gradient & glow */',
    `  --woodfish-code-gradient-angle: ${formatCssNumber(state.angle)}deg;`,
    `  --woodfish-code-gradient-hue-shift: ${formatCssNumber(state.hueShift)};`,
    `  --woodfish-code-gradient-lightness-delta: ${formatCssNumber(state.lightnessDelta)};`,
    `  --woodfish-code-gradient-neutral-chroma: ${formatCssNumber(state.neutralChroma)};`,
    `  --woodfish-code-gradient-glow: ${state.glow ? 1 : 0};`,
    `  --woodfish-code-gradient-glow-intensity: ${formatCssNumber(state.glowIntensity)};`,
    '',
    '  /* Continuous squircle corners */',
    `  --woodfish-squircle-corners-scale: ${formatCssNumber(state.squircle ? state.squircleScale : 1)};`,
    `  --woodfish-squircle-corners-shape: ${state.squircleShape};`,
    '',
    '  /* Frosted window background */',
    `  --woodfish-background-opacity: ${formatCssNumber(state.bg ? state.bgOpacity : 0)};`,
    `  --woodfish-background-mask: ${formatCssNumber(state.bgMask)};`,
    `  --woodfish-background-blur: ${formatCssNumber(state.bgBlur)}px;`,
    `  --woodfish-background-saturate: ${formatCssNumber(state.bgSaturate)}%;`,
    '',
    '  /* Rainbow caret, trail & AI stream reveal */',
    `  --woodfish-caret-width: ${formatCssNumber(state.caretWidth)}px;`,
    `  --woodfish-caret-trail-length: ${formatCssNumber(state.trailLength)};`,
    `  --woodfish-caret-trail-style: ${state.trailStyle};`,
    `  --woodfish-caret-trail-color: ${trailColor};`,
    `  --woodfish-caret-trail-follow-theme: ${state.trailFollowTheme ? 1 : 0};`,
    `  --woodfish-stream-cursor-width: ${formatCssNumber(state.caretWidth)}px;`,
    `  --woodfish-text-reveal-style: ${state.revealStyle};`,
    state.particles
      ? '  --woodfish-typing-particles-count: 8;'
      : '  /* typing-particles disabled: toggle off in host settings (min count is 1) */',
    '}',
  ];

  const css = lines.join('\n');
  if (containsUnsafeCss(css)) {
    throw new Error('Generated user.css unexpectedly triggered unsafe CSS guard');
  }
  return css;
}
