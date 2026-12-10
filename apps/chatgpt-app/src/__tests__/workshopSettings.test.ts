import {
  CODEX_DEFAULT_BACKGROUND_ID,
  DEFAULT_CODEX_SETTINGS,
  applyCodexSettingsPatch,
  composeCodexCoreView,
  isCodexBackgroundId,
  isWorkshopBackgroundId,
  normalizeCodexSettings,
} from '../settings';
import { buildBackgroundSection } from '../renderer/backgroundPanel';
import { readLook } from '../renderer/panelDom';

describe('Workshop settings', () => {
  const id = 'we-1234567890';

  it('defaults Workshop access off for new and existing settings', () => {
    expect(DEFAULT_CODEX_SETTINGS.workshopEnabled).toBe(false);
    expect(normalizeCodexSettings().workshopEnabled).toBe(false);
    expect(normalizeCodexSettings({ backgroundImage: id }).workshopEnabled).toBe(false);
  });

  it.each([undefined, null, 0, 1, '', 'true', 'false', [], {}])(
    'does not coerce %p into an enabled setting',
    (workshopEnabled) => {
      expect(normalizeCodexSettings({ workshopEnabled }).workshopEnabled).toBe(false);
      for (const enabled of [false, true]) {
        const settings = normalizeCodexSettings({ workshopEnabled: enabled });
        expect(applyCodexSettingsPatch(settings, { workshopEnabled }).workshopEnabled).toBe(
          enabled
        );
      }
    }
  );

  it('accepts only literal boolean opt-in and opt-out patches', () => {
    const disabled = normalizeCodexSettings({ backgroundImage: id });
    const enabled = applyCodexSettingsPatch(disabled, { workshopEnabled: true });
    expect(enabled.workshopEnabled).toBe(true);
    expect(disabled.workshopEnabled).toBe(false);
    expect(applyCodexSettingsPatch(enabled, { workshopEnabled: false }).workshopEnabled).toBe(
      false
    );
    expect(normalizeCodexSettings({ workshopEnabled: true }).workshopEnabled).toBe(true);
  });

  it.each(['we-0', 'we-1', 'we-1234567890', 'we-12345678901234567890'])(
    'accepts valid Workshop ID %s when disabled without dropping the saved selection',
    (backgroundImage) => {
      expect(isWorkshopBackgroundId(backgroundImage)).toBe(true);
      expect(isCodexBackgroundId(backgroundImage)).toBe(true);
      expect(normalizeCodexSettings({ backgroundImage }).backgroundImage).toBe(backgroundImage);
      expect(
        applyCodexSettingsPatch(normalizeCodexSettings(), { backgroundImage }).backgroundImage
      ).toBe(backgroundImage);
    }
  );

  it.each([
    'we-',
    'we-123456789012345678901',
    'we--1',
    'we-1.0',
    'we-1e3',
    'we-abc',
    'we-１２３',
    'we-123/preview.png',
    'we-../123',
    'we-123?file=x',
    'we-123#preview',
    'we-123\n',
    ' we-123',
    'we-123 ',
    'WE-123',
  ])(
    'rejects invalid Workshop ID %p in validation, normalization and patches',
    (backgroundImage) => {
      expect(isWorkshopBackgroundId(backgroundImage)).toBe(false);
      expect(isCodexBackgroundId(backgroundImage)).toBe(false);
      expect(normalizeCodexSettings({ backgroundImage }).backgroundImage).toBe(
        CODEX_DEFAULT_BACKGROUND_ID
      );
      expect(
        applyCodexSettingsPatch(normalizeCodexSettings({ backgroundImage: id }), {
          backgroundImage,
        }).backgroundImage
      ).toBe(id);
    }
  );

  it('keeps the saved Workshop selection but renders the default until explicitly enabled', () => {
    const settings = normalizeCodexSettings({ backgroundImage: id });
    expect(settings.backgroundImage).toBe(id);
    expect(composeCodexCoreView(settings, {}).background.image).toBe(CODEX_DEFAULT_BACKGROUND_ID);
    expect(settings.backgroundImage).toBe(id);

    const enabled = applyCodexSettingsPatch(settings, { workshopEnabled: true });
    expect(enabled.backgroundImage).toBe(id);
    expect(composeCodexCoreView(enabled, {}).background.image).toBe(id);

    const disabled = applyCodexSettingsPatch(enabled, { workshopEnabled: false });
    expect(disabled.backgroundImage).toBe(id);
    expect(composeCodexCoreView(disabled, {}).background.image).toBe(CODEX_DEFAULT_BACKGROUND_ID);
  });

  it.each(['caiyun', 'gradient', '123456789abc'])(
    'does not change non-Workshop background %s when Workshop is disabled',
    (backgroundImage) => {
      const settings = normalizeCodexSettings({ backgroundImage, workshopEnabled: false });
      expect(composeCodexCoreView(settings, {}).background.image).toBe(backgroundImage);
    }
  );
});

it('limits Workshop thumbnails to three in flight and drops queued work after opt-out', async () => {
  const release: Array<(result: Blob | null) => void> = [];
  const getThumbnail = jest.fn(() => new Promise<Blob | null>((resolve) => release.push(resolve)));
  let enabled = true;
  const layout = window.getComputedStyle(document.documentElement);
  Object.defineProperty(layout, 'gridTemplateColumns', { value: '120px 120px 120px 120px' });
  const computedStyle = jest.spyOn(window, 'getComputedStyle').mockReturnValue(layout);
  const section = buildBackgroundSection(readLook(document.createElement('div')), {
    image: () => CODEX_DEFAULT_BACKGROUND_ID,
    choose: () => undefined,
    workshopEnabled: () => enabled,
    setWorkshopEnabled: (next) => (enabled = next),
    pauseVideoWhenUnfocused: () => true,
    setPauseVideoWhenUnfocused: () => undefined,
    store: {
      canSave: true,
      get: async () => new Blob(),
      list: async () => [],
      listWorkshop: async () =>
        Array.from({ length: 8 }, (_, index) => ({
          id: 'we-' + index,
          name: 'Image ' + index,
          kind: 'image' as const,
        })),
      getThumbnail,
      upload: async () => '',
      remove: async () => undefined,
      reply: () => undefined,
      dispose: () => undefined,
    },
  });
  try {
    section.sync();
    await Promise.resolve();
    expect(
      section.rows.flatMap((row) => [...row.querySelectorAll('[data-woodfish-workshop-preview]')])
    ).toHaveLength(4);
    expect(getThumbnail).toHaveBeenCalledTimes(3);
    release.shift()!(null);
    await Promise.resolve();
    await Promise.resolve();
    expect(getThumbnail).toHaveBeenCalledTimes(4);
    enabled = false;
    section.sync();
    release.splice(0).forEach((finish) => finish(null));
    await Promise.resolve();
    await Promise.resolve();
    expect(getThumbnail).toHaveBeenCalledTimes(4);
  } finally {
    section.dispose();
    computedStyle.mockRestore();
  }
});
