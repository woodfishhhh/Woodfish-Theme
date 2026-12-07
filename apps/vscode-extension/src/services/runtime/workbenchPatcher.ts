export const WOODFISH_MARKER_START = '<!-- WOODFISH_THEME_START -->';
export const WOODFISH_MARKER_END = '<!-- WOODFISH_THEME_END -->';

const BLOCK_SOURCE = `${WOODFISH_MARKER_START}[\\s\\S]*?${WOODFISH_MARKER_END}`;
const WOODFISH_BLOCK_PATTERN = new RegExp(BLOCK_SOURCE, 'g');
const BLOCK_WITH_TRAILING_NEWLINE = new RegExp(`${BLOCK_SOURCE}\\r?\\n`, 'g');
const BLOCK_WITH_LEADING_NEWLINE = new RegExp(`\\r?\\n?${BLOCK_SOURCE}`, 'g');
const STYLE_TAG_PATTERN = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const LINK_TAG_PATTERN = /<link\b[^>]*>/gi;
const LEGACY_CONTEXT = ['bearded theme', 'bearded%20theme', 'woodfish-theme'];
const LEGACY_ASSETS = [
  'glow-effects.css',
  'syntax-highlighting.css',
  'cursor-core.css',
  'cursor-glow.css',
  'cursor-loader.css',
  'cursor-animation.css',
  'activity-bar.css',
  'tab-bar.css',
  'index-all.css',
  'index-base.css',
  'index-with-glow.css',
  'index-with-rainbow.css',
  'transparent-ui.css',
  'woodfish-theme-test.css',
];

export type LegacyWoodfishPayloadMatch = { fragment: string; signature: string };
export type LegacyWoodfishRemovalResult = { html: string; removed: LegacyWoodfishPayloadMatch[] };

export function findKnownLegacyWoodfishPayloads(htmlContent: string): LegacyWoodfishPayloadMatch[] {
  const seen = new Set<string>();
  const matches: LegacyWoodfishPayloadMatch[] = [];
  for (const fragment of [
    ...(htmlContent.match(STYLE_TAG_PATTERN) ?? []),
    ...(htmlContent.match(LINK_TAG_PATTERN) ?? []),
  ]) {
    if (seen.has(fragment)) continue;
    const lower = fragment.toLowerCase();
    if (!LEGACY_CONTEXT.some((t) => lower.includes(t))) continue;
    const signature = LEGACY_ASSETS.find((t) => lower.includes(t));
    if (signature) {
      seen.add(fragment);
      matches.push({ fragment, signature });
    }
  }
  return matches;
}

export function removeKnownLegacyWoodfishPayloads(
  htmlContent: string
): LegacyWoodfishRemovalResult {
  const removed = findKnownLegacyWoodfishPayloads(htmlContent);
  if (removed.length === 0) return { html: htmlContent, removed };
  let html = htmlContent;
  for (const match of removed) html = html.replace(match.fragment, '');
  return { html: html.replace(/\n{3,}/g, '\n\n'), removed };
}

export function hasWoodfishPayload(htmlContent: string): boolean {
  WOODFISH_BLOCK_PATTERN.lastIndex = 0;
  return WOODFISH_BLOCK_PATTERN.test(htmlContent);
}

export function removeWorkbenchPayload(htmlContent: string): string {
  return hasWoodfishPayload(htmlContent)
    ? htmlContent.replace(BLOCK_WITH_TRAILING_NEWLINE, '').replace(BLOCK_WITH_LEADING_NEWLINE, '')
    : htmlContent;
}

export function injectWorkbenchPayload(htmlContent: string, payload: string): string {
  const cleaned = removeWorkbenchPayload(htmlContent);
  const block = `${WOODFISH_MARKER_START}\n${payload}\n${WOODFISH_MARKER_END}`;
  return cleaned.includes('</html>')
    ? cleaned.replace('</html>', () => `${block}\n</html>`)
    : `${cleaned}\n${block}`;
}
