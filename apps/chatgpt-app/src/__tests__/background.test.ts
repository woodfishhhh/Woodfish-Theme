import { Blob as NodeBlob } from 'buffer';
import { EffectValues } from '@woodfish/theme-core';
import { CODEX_BACKGROUND_VIDEO_MAX_BYTES, readBackgroundVideoFormat } from '../backgroundVideo';
import { prepareBackgroundUpload } from '../renderer/backgroundPanel';
import {
  CODEX_DEFAULT_BACKGROUND_ID,
  CODEX_GRADIENT_BACKGROUND_ID,
  DEFAULT_CODEX_SETTINGS,
  applyCodexSettingsPatch,
  buildBackgroundCss,
  composeCodexCoreView,
  isCodexBackgroundId,
  normalizeCodexSettings,
} from '../index';

/** The background effect at its defaults (its values come from effects/background). */
const ON = { enabled: true } as EffectValues;

it('validates QuickTime box sizes and recognizes compatible MP4 brands', () => {
  expect(readBackgroundVideoFormat(Buffer.from('textmdat not a movie'))).toBeNull();
  expect(
    readBackgroundVideoFormat(Buffer.from('\x00\x00\x00\x08wide\x00\x00\x00\x08free'))?.extension
  ).toBe('mov');
  expect(
    readBackgroundVideoFormat(Buffer.from('\x00\x00\x00\x18ftypunkn\0\0\0\0iso6av01'))?.extension
  ).toBe('mp4');
  expect(
    readBackgroundVideoFormat(Buffer.from('\x00\x00\x00\x10ftyphev1\0\0\0\0'))?.extension
  ).toBe('mp4');
});

it('rejects animated WebP uploads', async () => {
  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0);
  webp.write('WEBPVP8X', 8);
  webp[20] = 0x02;
  const picture = new NodeBlob([webp]) as unknown as Blob;
  await expect(prepareBackgroundUpload(picture)).rejects.toThrow('不支持动态 WebP');
});

it('reports an unreadable supported video before treating it as an image', async () => {
  const broken = new NodeBlob(['corrupt']) as unknown as Blob;
  await expect(prepareBackgroundUpload(broken, 'broken.MKV')).rejects.toThrow('视频解析失败');
});

it('passes MP4 over the image size limit through unchanged and enforces its own limit', async () => {
  const header = Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00');
  const data = Buffer.concat([header, Buffer.alloc(4 * 1024 * 1024)]);
  const video = new NodeBlob([data]) as unknown as Blob;
  const upload = await prepareBackgroundUpload(video);
  expect(upload.type).toBe('video/mp4');
  expect(Buffer.from(await upload.arrayBuffer())).toEqual(data);

  const overLimit = {
    size: CODEX_BACKGROUND_VIDEO_MAX_BYTES + 1,
    slice: () => new NodeBlob([header]),
  } as unknown as Blob;
  await expect(prepareBackgroundUpload(overLimit)).rejects.toThrow('216 MB');
});

function view(image = CODEX_DEFAULT_BACKGROUND_ID, values: EffectValues | null = ON) {
  return composeCodexCoreView(normalizeCodexSettings({ backgroundImage: image }), {
    background: values,
  });
}

describe('Codex background settings', () => {
  it("uses 《彩云》 and the owner's defaults when the effect is on", () => {
    expect(view().background).toMatchObject({
      enabled: true,
      image: CODEX_DEFAULT_BACKGROUND_ID,
      opacity: 0.15,
      blur: 10,
      mask: 0.35,
      saturate: 150,
    });
  });

  it('accepts only built-in ids and 12-hex saved ids', () => {
    expect(isCodexBackgroundId('caiyun')).toBe(true);
    expect(isCodexBackgroundId('gradient')).toBe(true);
    expect(isCodexBackgroundId('0123456789ab')).toBe(true);
    expect(isCodexBackgroundId('../../secret')).toBe(false);
    expect(isCodexBackgroundId('0123456789AB')).toBe(false);
    expect(normalizeCodexSettings({ backgroundImage: 'x.png' }).backgroundImage).toBe(
      CODEX_DEFAULT_BACKGROUND_ID
    );
  });

  it('lets the panel pick a picture, nothing else', () => {
    const next = applyCodexSettingsPatch(DEFAULT_CODEX_SETTINGS, {
      backgroundImage: 'abcdefabcdef',
    });
    expect(next.backgroundImage).toBe('abcdefabcdef');
    expect(applyCodexSettingsPatch(next, { backgroundImage: 'javascript:1' }).backgroundImage).toBe(
      'abcdefabcdef'
    );
  });
});

describe('buildBackgroundCss', () => {
  it('emits nothing when the effect is off', () => {
    expect(buildBackgroundCss(view(CODEX_DEFAULT_BACKGROUND_ID, null))).toBe('');
  });

  it('keeps the opacity veil above both scene layers and clears the scene footer backing', () => {
    const css = buildBackgroundCss(view());
    const scene = '#woodfish-codex-workshop-scene';
    const still = scene + '-still';
    const active = 'body:has(> ' + scene + '[data-woodfish-scene-ready])';
    const frozen = 'body:has(> ' + still + ')';
    expect(css).toContain(scene + ' {\n  z-index: -3;');
    expect(css).toContain(still + ' {\n  z-index: -2;');
    expect(css).toContain(
      active + '::before,\n' + frozen + '::before {\n  background-color: transparent;'
    );
    expect(css).toContain(active + ', ' + frozen + ') :is([data-thread-scroll-footer]');
    expect(css).toMatch(/body::before \{[^}]*z-index: -1;[^}]*background-image: linear-gradient/s);
  });

  it.each(['cover', 'contain'])('fits the scene still without stretching it (%s)', (size) => {
    const css = buildBackgroundCss(view(CODEX_DEFAULT_BACKGROUND_ID, { ...ON, size }));
    const start = css.indexOf('#woodfish-codex-workshop-scene-still {\n  z-index: -2;');
    expect(start).toBeGreaterThan(-1);
    const rule = css.slice(start, css.indexOf('}', start));
    expect(rule).toContain('object-fit: ' + size);
    expect(rule).toContain('object-position: center');
  });

  it('clears the thread and draws panels and bands as static copies of the layer', () => {
    const css = buildBackgroundCss(view());
    expect(css.startsWith('@media not (prefers-reduced-transparency: reduce) {')).toBe(true);
    expect(css).toContain('body::before {');
    expect(css).toContain('--woodfish-codex-surface: var(--color-surface);');
    // Frosted panels: the pre-blurred copy under the luminosity layer and a 35 % tint.
    const sidebar = css.slice(css.indexOf('[data-sidebar-navigation-root] {'));
    expect(sidebar.slice(0, sidebar.indexOf('}'))).toContain(
      'var(--woodfish-codex-surface) 35%, transparent)'
    );
    expect(sidebar.slice(0, sidebar.indexOf('}'))).toContain(
      'var(--woodfish-background-image-soft'
    );
    expect(css).toContain('--composer-layout-surface-backdrop-filter: none !important;');
    expect(css).not.toContain('background-attachment: fixed');
    expect(css).not.toMatch(
      /\[data-app-action-timeline-scroll\][^{]*\{[^}]*\bcontain\s*:[^;}]*\b(?:layout|paint|strict|content)\b/i
    );
    expect(css).toContain(
      'linear-gradient(to bottom, color-mix(in oklab, var(--woodfish-codex-surface) 92%, transparent), transparent)'
    );
    expect(css).toContain(
      'linear-gradient(to top, color-mix(in oklab, var(--woodfish-codex-surface) 92%, transparent), transparent)'
    );
    // Video / scene wallpapers must keep the smooth topFade & footerFade gradients instead of solid bars.
    expect(css).not.toMatch(
      /woodfish-codex-background-video[^{]*\[data-app-shell-main-surface\][^{]*\{/
    );
    expect(css).not.toMatch(
      /woodfish-codex-workshop-scene[^{]*\.from-surface\.pointer-events-none/
    );
    // No live backdrop filter anywhere: it is recomputed every frame while a reply streams.
    expect(css).not.toContain('backdrop-filter: blur');
    expect(css).toContain('var(--woodfish-background-image, none)');
  });

  it('clears only the window backings when the user allows transparency', () => {
    const style = document.createElement('style');
    style.textContent = buildBackgroundCss(view());
    document.head.appendChild(style);
    const rules = Array.from(style.sheet!.cssRules);
    style.remove();
    expect(rules).toHaveLength(1);
    const media = rules[0] as CSSMediaRule;
    expect(media.media.mediaText).toBe('not (prefers-reduced-transparency: reduce)');
    const cleared = Array.from(media.cssRules as CSSRuleList, (rule) => rule as CSSStyleRule)
      .filter((rule) => rule.style.getPropertyValue('background-color') === 'transparent')
      .flatMap((rule) => rule.selectorText.split(',').map((selector) => selector.trim()));
    expect(cleared.sort()).toEqual(
      [
        'body',
        'body:has(> #woodfish-codex-background-video[data-woodfish-background-video-ready]:not([data-woodfish-background-video-still]))::before',
        'body:has(> #woodfish-codex-background-video[data-woodfish-background-video-still] + canvas[data-woodfish-background-video-frame])::before',
        'body:has(> #woodfish-codex-workshop-scene[data-woodfish-scene-ready])::before',
        'body:has(> #woodfish-codex-workshop-scene-still)::before',
        'main.bg-surface',
        '[data-app-shell-main-surface]',
        '[data-codex-history-swipe-page] > .electron\\:bg-surface',
        '[data-app-shell-surface-backing]',
        '.messaging-root.messaging-embedded',
        '.messaging-root.messaging-embedded .thread-pane',
      ].sort()
    );
  });

  it("paints the composer on the element Codex rounds, so the copy follows Codex's radius", () => {
    const css = buildBackgroundCss(view());
    const ruleOf = (selector: string): string => {
      const start = css.indexOf(selector);
      return css.slice(start, css.indexOf('}', start));
    };
    const root = '[data-codex-composer-root] [data-composer-surface-variant="default"]';
    const newChat = '[data-composer-utility-bar-variant="home"]';
    // Codex's color variables stay on the layout root, which is where Codex reads them.
    expect(ruleOf(`${root},`)).toContain('--composer-layout-surface-background: transparent');
    expect(ruleOf(`${root},`)).not.toContain('background-image');
    // The copy goes where Codex sets the radius: the root in a thread, the inner body on the
    // new-chat page (its root is square and has no surface). No radius is written here.
    const fill = ruleOf(`${root}:not(${newChat}),`);
    expect(fill).toContain(`${root}${newChat} [data-composer-body],`);
    expect(fill).toContain('background-attachment: scroll !important;');
    expect(fill).not.toContain('background-attachment: fixed');
    expect(fill).not.toContain('border-radius');
  });

  it('clears the thread footer backdrop pseudo-elements when the background is enabled (#47)', () => {
    for (const image of [CODEX_DEFAULT_BACKGROUND_ID, CODEX_GRADIENT_BACKGROUND_ID]) {
      const style = document.createElement('style');
      style.textContent = buildBackgroundCss(view(image));
      document.head.appendChild(style);
      const rules = Array.from(style.sheet!.cssRules);
      style.remove();

      expect(rules).toHaveLength(1);
      const media = rules[0] as CSSMediaRule;
      expect(media.media.mediaText).toBe('not (prefers-reduced-transparency: reduce)');
      const backdropRule = Array.from(
        media.cssRules as CSSRuleList,
        (rule) => rule as CSSStyleRule
      ).find((rule) => rule.selectorText.includes(':has(> [data-thread-scroll-footer])::before'));
      expect(backdropRule).toBeDefined();
      expect(
        backdropRule!.selectorText
          .split(',')
          .map((selector) => selector.trim())
          .sort()
      ).toEqual([
        ':not(body):has(> [data-thread-scroll-footer])::after',
        ':not(body):has(> [data-thread-scroll-footer])::before',
      ]);
      expect(backdropRule!.style.getPropertyValue('background')).toContain('transparent');
      expect(backdropRule!.style.getPropertyPriority('background')).toBe('important');
    }
  });

  it('targets only the direct non-body wrapper of [data-thread-scroll-footer], never the composer or body (#47)', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <main data-app-shell-main-surface>
        <div id="regular-wrapper">
          <div id="regular-footer" data-thread-scroll-footer="true">
            <div id="regular-backdrop" data-thread-composer-backdrop="true">
              <div id="regular-composer" data-codex-composer-root>
                <div id="regular-surface" data-composer-surface-variant="default">
                  <div id="regular-body" data-composer-body></div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <section id="section-wrapper">
          <div id="section-footer" data-thread-scroll-footer="true"></div>
        </section>
        <div id="dot-root" class="messaging-root messaging-embedded">
          <div id="dot-pane" class="thread-pane">
            <div id="dot-footer" class="conversation-footer"></div>
          </div>
        </div>
      </main>`;
    document.body.append(host);
    try {
      const selector = ':not(body):has(> [data-thread-scroll-footer])';
      const matched = [...document.querySelectorAll(selector)].map((node) => node.id);
      expect(matched).toEqual(['regular-wrapper', 'section-wrapper']);
      for (const excluded of [
        document.body,
        document.getElementById('regular-footer')!,
        document.getElementById('regular-backdrop')!,
        document.getElementById('regular-composer')!,
        document.getElementById('regular-surface')!,
        document.getElementById('regular-body')!,
        document.getElementById('dot-root')!,
        document.getElementById('dot-pane')!,
        document.getElementById('dot-footer')!,
      ]) {
        expect(excluded.matches(selector)).toBe(false);
      }
    } finally {
      host.remove();
    }
  });

  it('paints the fill gradient instead of a picture', () => {
    const css = buildBackgroundCss(view(CODEX_GRADIENT_BACKGROUND_ID));
    expect(css).toContain('linear-gradient(180deg, #2990bd, #e2ab5b, #e384be)');
    expect(css).not.toContain('--woodfish-background-image');
  });
});
