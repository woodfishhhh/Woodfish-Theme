export const WOODFISH_MARKER_START = '<!-- WOODFISH_THEME_START -->';
export const WOODFISH_MARKER_END = '<!-- WOODFISH_THEME_END -->';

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
  const start = htmlContent.indexOf(WOODFISH_MARKER_START);
  return start !== -1 && htmlContent.lastIndexOf(WOODFISH_MARKER_END) > start;
}

export function removeWorkbenchPayload(htmlContent: string): string {
  const start = htmlContent.indexOf(WOODFISH_MARKER_START);
  const end = htmlContent.lastIndexOf(WOODFISH_MARKER_END);
  if (start === -1 || end <= start) return htmlContent;
  const afterEnd = end + WOODFISH_MARKER_END.length;
  if (htmlContent[afterEnd] === '\r' && htmlContent[afterEnd + 1] === '\n') {
    return htmlContent.slice(0, start) + htmlContent.slice(afterEnd + 2);
  }
  if (htmlContent[afterEnd] === '\n') {
    return htmlContent.slice(0, start) + htmlContent.slice(afterEnd + 1);
  }
  let removeFrom = start;
  if (
    removeFrom >= 2 &&
    htmlContent[removeFrom - 2] === '\r' &&
    htmlContent[removeFrom - 1] === '\n'
  ) {
    removeFrom -= 2;
  } else if (removeFrom >= 1 && htmlContent[removeFrom - 1] === '\n') {
    removeFrom -= 1;
  }
  return htmlContent.slice(0, removeFrom) + htmlContent.slice(afterEnd);
}

export function injectWorkbenchPayload(htmlContent: string, payload: string): string {
  const cleaned = removeWorkbenchPayload(htmlContent);
  const block = `${WOODFISH_MARKER_START}\n${payload}\n${WOODFISH_MARKER_END}`;
  return cleaned.includes('</html>')
    ? cleaned.replace('</html>', () => `${block}\n</html>`)
    : `${cleaned}\n${block}`;
}
