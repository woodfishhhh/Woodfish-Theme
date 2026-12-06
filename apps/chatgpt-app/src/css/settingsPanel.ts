import { prepareCornerRadii } from '@woodfish/renderer-runtime';

const S = '[data-woodfish-codex-settings]';

export const SETTINGS_PANEL_CSS = `
${S} .woodfish-settings-fallback-section { display: flex; flex-direction: column; gap: 12px; }
${S} .woodfish-settings-fallback-title { font-weight: 500; color: var(--color-text); }
${S} .woodfish-settings-fallback-card { display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: 16px; overflow: hidden; background-color: var(--color-background-panel, transparent); }
${S} .woodfish-settings-fallback-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 16px; }
${S} .woodfish-settings-fallback-row + .woodfish-settings-fallback-row { border-top: 1px solid var(--color-border); }
${S} .woodfish-settings-label { font-size: 14px; font-weight: 500; color: var(--color-text); }
${S} .woodfish-settings-description, ${S} .woodfish-background-status { font-size: 12px; line-height: 16px; color: var(--color-text-secondary); }
${S} .woodfish-settings-gallery-row { flex-direction: column !important; align-items: stretch !important; gap: 12px !important; padding-top: 12px !important; padding-bottom: 14px !important; }
${S} .woodfish-settings-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 12px; }
${S} .woodfish-settings-tile { display: flex; flex-direction: column; gap: 6px; padding: 0; border: 0; background: none; color: var(--color-text-secondary); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
${S} .woodfish-settings-tile[aria-checked="true"] { color: var(--color-text); }
${S} .woodfish-settings-tile:focus-visible { outline: none; }
${S} .woodfish-settings-preview { display: flex; flex-direction: column; justify-content: center; gap: 6px; height: 56px; padding: 0 12px; border-radius: 10px; background-color: var(--woodfish-tile-bg); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--color-text) 12%, transparent); transition: box-shadow 0.15s ease; }
${S} .woodfish-settings-preview > span { display: block; height: 4px; border-radius: 2px; }
${S} .woodfish-settings-tile:hover .woodfish-settings-preview { box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--color-text) 30%, transparent); }
${S} .woodfish-settings-tile[aria-checked="true"] .woodfish-settings-preview, ${S} .woodfish-settings-tile:focus-visible .woodfish-settings-preview { box-shadow: 0 0 0 2px var(--color-ring, #339cff); }
${S} .woodfish-settings-switch { display: inline-flex; align-items: center; padding: 0; border: 0; border-radius: 999px; background: none; cursor: pointer; }
${S} .woodfish-settings-switch:focus-visible { outline: 2px solid var(--color-ring, #339cff); outline-offset: 2px; }
${S} .woodfish-settings-switch-track { position: relative; display: inline-flex; align-items: center; width: 32px; height: 20px; border-radius: 999px; background-color: color-mix(in oklab, var(--color-text) 10%, transparent); transition: background-color 0.2s ease; }
${S} .woodfish-settings-switch[aria-checked="true"] .woodfish-settings-switch-track { background-color: var(--color-chart-blue, var(--color-ring, #339cff)); }
${S} .woodfish-settings-switch-thumb { width: 16px; height: 16px; border-radius: 999px; background-color: var(--color-control-thumb-on-accent, #ffffff); box-shadow: 0 1px 2px rgb(0 0 0 / 25%); transform: translateX(2px); transition: transform 0.2s ease; }
${S} .woodfish-settings-switch[aria-checked="true"] .woodfish-settings-switch-thumb { background-color: var(--app-color-text-on-accent, var(--color-control-thumb-on-accent, #ffffff)); transform: translateX(14px); }
${S} .woodfish-settings-footnote { padding: 8px 4px 0; font-size: 12px; line-height: 16px; color: var(--color-text-tertiary, var(--color-text-secondary)); }
${S} .woodfish-background-card, ${S} .woodfish-effects-card { margin-top: 12px; }
${S} .woodfish-background-thumb { background-color: var(--color-surface); background-size: cover; background-position: center; }
${S} .woodfish-background-plus { align-items: center; font-size: 22px; color: var(--color-text-secondary); background-color: color-mix(in oklab, var(--color-text) 5%, transparent); }
${S} .woodfish-background-tile-wrap { position: relative; display: flex; }
${S} .woodfish-background-tile-wrap > .woodfish-settings-tile { flex: 1; min-width: 0; }
${S} .woodfish-background-remove { position: absolute; top: 4px; right: 4px; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 999px; font: inherit; font-size: 14px; line-height: 20px; color: #ffffff; background-color: rgb(0 0 0 / 68%); opacity: 0; cursor: pointer; transition: opacity 0.15s ease; }
${S} .woodfish-background-tile-wrap:hover .woodfish-background-remove, ${S} .woodfish-background-remove:focus-visible { opacity: 1; }
${S} .woodfish-background-slider, ${S} .woodfish-effect-actions, ${S} .woodfish-effect-slider, ${S} .woodfish-effect-color { display: flex; align-items: center; gap: 10px; }
${S} .woodfish-background-range { -webkit-appearance: none; appearance: none; width: 160px; height: 4px; margin: 0; border-radius: 999px; background-color: color-mix(in oklab, var(--color-text) 16%, transparent); cursor: pointer; }
${S} .woodfish-background-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; border-radius: 999px; background-color: var(--color-chart-blue, var(--color-ring, #339cff)); box-shadow: 0 1px 3px rgb(0 0 0 / 35%); }
${S} .woodfish-background-range:focus-visible { outline: 2px solid var(--color-ring, #339cff); outline-offset: 4px; }
${S} .woodfish-background-value { min-width: 40px; text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--color-text-secondary); }
${S} .woodfish-background-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
${S} .woodfish-background-buttons { display: flex; gap: 8px; }
${S} .woodfish-background-button { padding: 4px 12px; border: 1px solid var(--color-border); border-radius: 8px; font: inherit; font-size: 13px; color: var(--color-text); background-color: transparent; cursor: pointer; }
${S} .woodfish-background-button[hidden], ${S} .woodfish-effect-error:empty, ${S} .woodfish-effect-overridden:not([data-on]), ${S} .woodfish-effect-toggle[hidden], ${S} .woodfish-effect-body[hidden] { display: none; }
${S} .woodfish-background-button:disabled { opacity: 0.45; cursor: default; }
${S} .woodfish-background-primary { border-color: transparent; color: var(--app-color-text-on-accent, var(--color-text-on-accent, #ffffff)); background-color: var(--color-chart-blue, var(--color-ring, #339cff)); }
${S} .woodfish-background-button:focus-visible, ${S} .woodfish-background-remove:focus-visible, ${S} .woodfish-effect-toggle:focus-visible, ${S} .woodfish-effect-segment:focus-visible, ${S} .woodfish-effect-select:focus-visible, ${S} .woodfish-effect-color input[type="color"]:focus-visible { outline: 2px solid var(--app-color-border-focus, var(--color-ring, #339cff)); outline-offset: 2px; }
${S} .woodfish-effects-header { flex-wrap: wrap; }
${S} .woodfish-effects-header > .woodfish-background-status { flex-basis: 100%; }
${S} .woodfish-effect + .woodfish-effect, ${S} .woodfish-effects-header + .woodfish-effects-user-css, ${S} .woodfish-effects-user-css + .woodfish-effect { border-top: 1px solid color-mix(in oklab, var(--color-text) 8%, transparent); }
${S} .woodfish-effect-id { font-weight: 400; font-size: 11px; color: var(--color-text-tertiary, var(--color-text-secondary)); font-family: var(--font-code-family, ui-monospace, Consolas, monospace); }
${S} .woodfish-effect-error { font-size: 12px; line-height: 16px; color: var(--color-text-danger, #e5484d); }
${S} .woodfish-effect-overridden { font-size: 11px; color: var(--color-text-tertiary, var(--color-text-secondary)); }
${S} .woodfish-effect-toggle { padding: 2px 8px; border: 1px solid var(--color-border); border-radius: 999px; font: inherit; font-size: 12px; color: var(--color-text-secondary); background: none; cursor: pointer; }
${S} .woodfish-effect-toggle::after { content: " ▾"; }
${S} .woodfish-effect-toggle[aria-expanded="true"]::after { content: " ▴"; }
${S} .woodfish-effect-body { margin: 0 12px 10px 24px; border-left: 2px solid color-mix(in oklab, var(--color-text) 10%, transparent); }
${S} .woodfish-effect-param { padding-top: 6px !important; padding-bottom: 6px !important; }
${S} .woodfish-effect[data-state="failed"] .woodfish-effect-head { background-color: color-mix(in oklab, var(--color-text-danger, #e5484d) 6%, transparent); }
${S} .woodfish-effect-color input[type="color"] { width: 32px; height: 22px; padding: 0; border: 1px solid var(--color-border); border-radius: 6px; background: none; cursor: pointer; }
${S} .woodfish-effect-segments { display: inline-flex; padding: 2px; border-radius: 8px; background-color: color-mix(in oklab, var(--color-text) 7%, transparent); }
${S} .woodfish-effect-segment { padding: 3px 10px; border: 0; border-radius: 6px; font: inherit; font-size: 12px; color: var(--color-text-secondary); background: none; cursor: pointer; }
${S} .woodfish-effect-segment[aria-checked="true"] { color: var(--color-text); background-color: var(--color-surface-elevated, color-mix(in oklab, var(--color-text) 12%, transparent)); box-shadow: 0 1px 2px rgb(0 0 0 / 18%); }
${S} .woodfish-effect-select { padding: 3px 8px; border: 1px solid var(--color-border); border-radius: 8px; font: inherit; font-size: 12px; color: var(--color-text); background-color: var(--color-surface, transparent); }
${S} .woodfish-effect-reset-row { justify-content: space-between; }
@media (prefers-reduced-motion: reduce) { ${S} * { transition: none !important; } }
`.trim();

export const SMOOTH_SETTINGS_PANEL_CSS = prepareCornerRadii(SETTINGS_PANEL_CSS);
