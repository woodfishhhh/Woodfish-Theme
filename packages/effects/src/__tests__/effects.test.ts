import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import {
  EFFECTS_LEDGER_FILE,
  USER_CSS_FILE,
  buildEffectsModule,
  buildEffectsScript,
  builtinEffectFiles,
  readUserCss,
  readUserEffects,
  removeShippedEffects,
  resetEffectValues,
  restoreBuiltinEffect,
  seedEffectValues,
  syncUserEffects,
  writeEffectValues,
} from '../index';

const MANIFEST = JSON.stringify({
  name: '测试',
  version: 1,
  hosts: ['codex'],
  params: { size: { type: 'number', default: 2, min: 1, max: 9 } },
});
const SCRIPT = 'module.exports = function (ctx) { return {}; };\n';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-effects-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(relative: string, content: string): void {
  const file = path.join(dir, ...relative.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function read(relative: string): string {
  return fs.readFileSync(path.join(dir, ...relative.split('/')), 'utf8');
}

describe('syncUserEffects', () => {
  const v1 = { 'demo/effect.json': MANIFEST, 'demo/effect.js': SCRIPT, 'AGENTS.md': '# v1\n' };

  it('seeds a new folder and is idempotent', () => {
    expect(syncUserEffects(dir, v1).created.sort()).toEqual([
      'AGENTS.md',
      'demo/effect.js',
      'demo/effect.json',
    ]);
    expect(syncUserEffects(dir, v1)).toEqual({
      created: [],
      updated: [],
      kept: [],
      removed: [],
      retiredKept: [],
    });
    expect(fs.existsSync(path.join(dir, EFFECTS_LEDGER_FILE))).toBe(true);
  });

  it('upgrades files the user never touched and keeps the ones they edited', () => {
    syncUserEffects(dir, v1);
    write('demo/effect.js', '// mine\n' + SCRIPT);
    const manifest2 = MANIFEST.replace('"version":1', '"version":2');
    const v2 = {
      'demo/effect.json': manifest2,
      'demo/effect.js': SCRIPT + '// v2\n',
      'AGENTS.md': '# v2\n',
    };
    const result = syncUserEffects(dir, v2);
    expect(result.updated.sort()).toEqual(['AGENTS.md', 'demo/effect.json']);
    expect(result.kept).toEqual(['demo/effect.js']);
    expect(read('demo/effect.js')).toContain('// mine');
    expect(read('AGENTS.md')).toBe('# v2\n');
  });

  it('does not bring back files the user deleted, and never downgrades', () => {
    const manifest2 = MANIFEST.replace('"version":1', '"version":2');
    syncUserEffects(dir, { ...v1, 'demo/effect.json': manifest2 });
    fs.rmSync(path.join(dir, 'AGENTS.md'));
    const older = syncUserEffects(dir, v1);
    expect(older.created).toEqual([]);
    expect(older.updated).toEqual([]);
    expect(read('demo/effect.json')).toBe(manifest2);
    expect(fs.existsSync(path.join(dir, 'AGENTS.md'))).toBe(false);
  });

  it('deletes an effect it stopped shipping unless the user edited it', () => {
    const shipped = { ...v1, 'gone/effect.json': MANIFEST, 'gone/effect.js': SCRIPT };
    syncUserEffects(dir, shipped);
    write('gone/params.json', '{"size":3}');
    const removed = syncUserEffects(dir, v1);
    expect(removed.removed).toEqual(['gone']);
    expect(removed.retiredKept).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'gone'))).toBe(false);
    expect(read(EFFECTS_LEDGER_FILE)).not.toContain('gone/');

    syncUserEffects(dir, shipped);
    write('gone/effect.js', '// mine\n' + SCRIPT);
    const kept = syncUserEffects(dir, v1);
    expect(kept.removed).toEqual([]);
    expect(kept.retiredKept).toEqual(['gone']);
    expect(read('gone/effect.js')).toContain('// mine');
    expect(read('gone/effect.json')).toBe(MANIFEST);
    // Reported once: the folder is the user's own effect now.
    expect(syncUserEffects(dir, v1).retiredKept).toEqual([]);
    expect(readUserEffects(dir).map((effect) => effect.id)).toContain('gone');
  });

  it('restores one shipped effect and backs up edits', () => {
    syncUserEffects(dir, v1);
    write('demo/effect.js', 'broken(');
    expect(restoreBuiltinEffect(dir, 'demo', v1).sort()).toEqual([
      'demo/effect.js',
      'demo/effect.json',
    ]);
    expect(read('demo/effect.js')).toBe(SCRIPT);
    expect(read('demo/effect.js.bak')).toBe('broken(');
    expect(() => restoreBuiltinEffect(dir, 'nope', v1)).toThrow(/没有自带/);
  });

  it('removes what it shipped on uninstall and keeps what the user made (#29)', () => {
    const files = { ...v1, 'other/effect.json': MANIFEST, [USER_CSS_FILE]: '/* v1 */\n' };
    syncUserEffects(dir, files);
    write('demo/effect.js', '// mine\n');
    write('demo/params.json', '{"size":3}');
    write('other/params.json', '{"size":4}');
    write('mine/effect.js', SCRIPT);
    write('.reload', '1');
    expect(removeShippedEffects(dir).sort()).toEqual([
      'demo/effect.js',
      'demo/params.json',
      'mine/effect.js',
    ]);
    expect(fs.readdirSync(dir).sort()).toEqual(['demo', 'mine']);

    fs.rmSync(path.join(dir, 'demo'), { recursive: true });
    fs.rmSync(path.join(dir, 'mine'), { recursive: true });
    syncUserEffects(dir, files);
    expect(removeShippedEffects(dir)).toEqual([]);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('keeps an edited user.css on upgrade and restores the template on request', () => {
    const files = { ...v1, [USER_CSS_FILE]: '/* v1 */\n' };
    expect(readUserCss(dir)).toBe('');
    syncUserEffects(dir, files);
    write(USER_CSS_FILE, ':root { --woodfish-demo-size: 3; }');
    expect(syncUserEffects(dir, { ...files, [USER_CSS_FILE]: '/* v2 */\n' }).kept).toEqual([
      USER_CSS_FILE,
    ]);
    expect(readUserCss(dir)).toBe(':root { --woodfish-demo-size: 3; }');
    expect(restoreBuiltinEffect(dir, USER_CSS_FILE, files)).toEqual([USER_CSS_FILE]);
    expect(readUserCss(dir)).toBe('/* v1 */\n');
    expect(read(`${USER_CSS_FILE}.bak`)).toBe(':root { --woodfish-demo-size: 3; }');
  });
});

describe('readUserEffects', () => {
  it('loads values, reports broken folders with a reason and skips non-effects', () => {
    write('good/effect.json', MANIFEST);
    write('good/effect.js', SCRIPT);
    write('good/params.json', JSON.stringify({ size: 50, enabled: false }));
    write('syntax/effect.json', MANIFEST);
    write('syntax/effect.js', 'module.exports = function (ctx) {\n  const a = ;\n};\n');
    write('json/effect.json', '{ nope');
    write('values/effect.json', MANIFEST);
    write('values/effect.js', SCRIPT);
    write('values/params.json', '{ "size": ');
    write('nothing/effect.json', MANIFEST);
    write('Not-An-Id/effect.json', MANIFEST);
    write('loose/readme.txt', 'not an effect');
    const effects = readUserEffects(dir);
    expect(effects.map((effect) => effect.id)).toEqual([
      'good',
      'json',
      'nothing',
      'syntax',
      'values',
    ]);
    const byId = Object.fromEntries(effects.map((effect) => [effect.id, effect]));
    expect(byId.good.values).toEqual({ enabled: false, size: 9 });
    expect(byId.good.error).toBeUndefined();
    expect(byId.syntax.error).toMatch(/effect\.js 第 2 行有语法错误/);
    expect(byId.json.error).toMatch(/effect\.json 不是有效的 JSON/);
    expect(byId.values.error).toMatch(/params\.json 不是有效的 JSON/);
    expect(byId.nothing.error).toMatch(/缺少 effect\.js/);
  });

  it('changes the hash with the code but not with the values', () => {
    write('a/effect.json', MANIFEST);
    write('a/effect.js', SCRIPT);
    const first = readUserEffects(dir)[0].hash;
    writeEffectValues(dir, 'a', { size: 3 });
    expect(readUserEffects(dir)[0].hash).toBe(first);
    write('a/effect.js', SCRIPT + '\n');
    expect(readUserEffects(dir)[0].hash).not.toBe(first);
  });
});

describe('effect values', () => {
  beforeEach(() => {
    write('a/effect.json', MANIFEST);
    write('a/effect.js', SCRIPT);
  });

  it('patches, resets and seeds params.json', () => {
    expect(writeEffectValues(dir, 'a', { size: 100, unknown: 1 })).toEqual({
      enabled: true,
      size: 9,
    });
    expect(JSON.parse(read('a/params.json'))).toEqual({ enabled: true, size: 9 });
    expect(resetEffectValues(dir, 'a')).toEqual({ enabled: true, size: 2 });
    expect(seedEffectValues(dir, 'a', { size: 5 })).toBe(false);
    fs.rmSync(path.join(dir, 'a', 'params.json'));
    expect(seedEffectValues(dir, 'a', { size: 5 })).toBe(true);
    expect(JSON.parse(read('a/params.json'))).toEqual({ enabled: true, size: 5 });
    expect(() => writeEffectValues(dir, '../x', {})).toThrow(/效果名无效/);
    expect(() => writeEffectValues(dir, 'missing', {})).toThrow(/没有名为 missing/);
  });
});

describe('page payload', () => {
  it('builds a script whose factories run and whose data matches the folders', () => {
    write('a/effect.json', MANIFEST);
    write('a/effect.js', 'module.exports = function (ctx) { return { size: ctx.params.size }; };');
    write('b/effect.json', '{ broken');
    write('c/effect.json', JSON.stringify({ name: 'VS Code 专用', hosts: ['vscode'], params: {} }));
    write('c/effect.js', SCRIPT);
    const effects = readUserEffects(dir);
    const sandbox: Record<string, unknown> = {};
    vm.runInNewContext(buildEffectsScript(effects, 'codex', '__fx'), { globalThis: sandbox });
    const list = sandbox.__fx as Array<{
      id: string;
      values: Record<string, unknown>;
      error?: string;
      factory?: (module: { exports: unknown }, exports: unknown) => void;
    }>;
    expect(list.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(list[1].error).toMatch(/JSON/);
    const module: { exports: unknown } = { exports: {} };
    list[0].factory?.(module, module.exports);
    expect((module.exports as (ctx: unknown) => unknown)({ params: { size: 7 } })).toEqual({
      size: 7,
    });

    const overridden = buildEffectsModule(effects, 'vscode', () => ({ enabled: false }));
    expect(overridden.startsWith('export default [')).toBe(true);
    expect(overridden).toContain('id: "c"');
    expect(overridden).toContain('values: {"enabled":false}');
    expect(overridden).not.toContain('id: "a"');
    expect(buildEffectsModule(effects, 'vscode', undefined, ':root{}')).toContain(
      'export const userCss = ":root{}";'
    );
  });

  it('escapes data so it cannot end the script early', () => {
    write('a/effect.json', JSON.stringify({ name: '</script><b> ', hosts: ['codex'], params: {} }));
    write('a/effect.css', '.x { color: red }');
    const script = buildEffectsScript(readUserEffects(dir), 'codex', '__fx');
    expect(script).not.toContain('</script>');
    expect(script).not.toContain(' ');
  });
});

describe('the shipped effects', () => {
  it('all load without errors and keep their ids', () => {
    syncUserEffects(dir, builtinEffectFiles());
    const effects = readUserEffects(dir);
    expect(effects.map((effect) => [effect.id, effect.error ?? 'ok'])).toEqual(
      effects.map((effect) => [effect.id, 'ok'])
    );
    expect(effects.map((effect) => effect.id).sort()).toEqual([
      'accent',
      'background',
      'caret',
      'caret-trail',
      'code-gradient',
      'glass',
      'rainbow-text',
      'squircle-corners',
      'stream-cursor',
      'text-reveal',
      'thread-ring',
      'typing-particles',
    ]);
    expect(fs.existsSync(path.join(dir, 'AGENTS.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'CLAUDE.md'))).toBe(true);
    expect(readUserCss(dir)).toContain('--woodfish-caret-trail-color');
  });

  it('puts the composer glow on the element Codex rounds, not on the square inner body', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const accent = require('../../builtin/accent/effect.js') as (ctx: unknown) => unknown;
    let css = '';
    accent({
      params: { composerGlow: true, glow: 1, sendButton: false, tabBar: false },
      selectors: { composerSurface: '.round-a, .round-b', composerPrimaryButton: '.send' },
      style: (value: string) => {
        css = value;
      },
    });
    expect(css).toContain(':is(.round-a, .round-b):focus-within {');
    expect(css).not.toContain('data-composer-body');
  });

  it('emits Dot inline-code overrides in rainbow-text only when the host supplies dotInlineCode', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rainbowText = require('../../builtin/rainbow-text/effect.js') as (
      ctx: unknown
    ) => unknown;
    const baseCtx = {
      params: { colors: 'theme', strength: 42, angle: 135 },
      rainbow: ['#ff2d95', '#00ffff'],
      theme: () => ({
        mode: 'dark',
        stops: ['#ff2d95', '#00ffff'],
        foreground: '#fafafa',
        reply: 'linear-gradient(135deg, #f38ba8, #89b4fa)',
      }),
      onTheme: jest.fn(),
    };

    let codexCss = '';
    rainbowText({
      ...baseCtx,
      selectors: {
        assistantMarkdown: '.asst',
        bodyText: '.asst p',
        dotInlineCode: '[data-woodfish-codex] .dot-code',
      },
      style: (value: string) => {
        codexCss = value;
      },
    });
    expect(codexCss).toContain('[data-woodfish-codex] .dot-code {');
    expect(codexCss).toContain(
      'background: color-mix(in srgb, var(--color-background-secondary-ghost-hover) 60%, var(--color-text) 6%);'
    );
    expect(codexCss).toContain('-webkit-text-fill-color: inherit;');

    let dshCss = '';
    rainbowText({
      ...baseCtx,
      selectors: {
        assistantMarkdown: '[data-chat-flow-kind="assistant-step"]',
        bodyText: '[data-chat-flow-kind="assistant-step"] p',
      },
      style: (value: string) => {
        dshCss = value;
      },
    });
    expect(dshCss).not.toContain('InlineCode');
    expect(dshCss).not.toContain('--color-background-secondary-ghost-hover');
  });

  it('list every parameter variable in README.md (node scripts/css-variables.js)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { README, renderReadme } = require('../../scripts/css-variables.js') as {
      README: string;
      renderReadme: (current: string) => string;
    };
    const current = fs.readFileSync(README, 'utf8').replace(/\r\n/g, '\n');
    expect(renderReadme(current)).toBe(current);
    expect(current).toContain('`--woodfish-caret-trail-color`');
  });

  it('avoids expensive filter blur in thread-ring and degrades heavy effects under performance mode', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const threadRing = require('../../builtin/thread-ring/effect.js') as (ctx: unknown) => unknown;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rainbowText = require('../../builtin/rainbow-text/effect.js') as (
      ctx: unknown
    ) => unknown;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const accent = require('../../builtin/accent/effect.js') as (ctx: unknown) => unknown;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const glass = require('../../builtin/glass/effect.js') as (ctx: unknown) => unknown;

    let ringCss = '';
    threadRing({
      params: {
        followTheme: false,
        turnSeconds: 3.2,
        border: 1.5,
        radius: 10,
        halo: 0.5,
        hoverHalo: 0.85,
        runningHalo: 0.2,
        lift: true,
      },
      selectors: { threadRow: '.row', activeThread: '.active', runningThread: '.running' },
      theme: () => ({
        mode: 'dark',
        stops: ['#8ab4f8', '#c58af9'],
        background: '#131314',
        foreground: '#e3e3e3',
      }),
      onTheme: jest.fn(),
      style: (value: string) => {
        ringCss = value;
      },
    });
    expect(ringCss).not.toContain('filter: blur(');
    expect(ringCss).not.toMatch(/\bcontain\s*:[^;{}]*\b(?:layout|paint|strict|content)\b/i);
    expect(ringCss).toContain('radial-gradient(');
    expect(ringCss).toContain(':root[data-woodfish-perf="performance"]');

    let headingsCss = '';
    rainbowText({
      params: { colors: 'theme', strength: 42, angle: 135, scope: 'headings' },
      rainbow: ['#8ab4f8', '#c58af9'],
      theme: () => ({
        mode: 'dark',
        stops: ['#8ab4f8', '#c58af9'],
        foreground: '#e3e3e3',
        reply: 'linear-gradient(135deg, #8ab4f8, #c58af9)',
      }),
      onTheme: jest.fn(),
      selectors: { assistantMarkdown: '.asst', bodyText: '.asst p, .asst h1' },
      style: (value: string) => {
        headingsCss = value;
      },
    });
    expect(headingsCss).toContain('.asst h1');
    expect(headingsCss).not.toContain('.asst p');
    expect(headingsCss).toContain(':root[data-woodfish-perf="performance"]');
    expect(headingsCss).toContain('-webkit-text-fill-color: currentColor !important;');

    const dshActiveTab =
      '[data-conversation-tabs] [role="tab"][aria-selected="true"], [data-dockkit-strip] [role="tab"][aria-selected="true"]';
    let accentCss = '';
    accent({
      host: 'dsh',
      params: { composerGlow: true, sendButton: true, tabBar: true, glow: 1 },
      selectors: {
        composerSurface: '.comp',
        composerPrimaryButton: '.send-a, .send-b',
        activeTab: dshActiveTab,
      },
      style: (value: string) => {
        accentCss = value;
      },
    });
    expect(accentCss).toContain(`:is(${dshActiveTab})::after {`);
    expect(accentCss).toContain(`:root[data-woodfish-paused] :is(${dshActiveTab})::after {`);
    expect(accentCss).toContain(
      `:root[data-woodfish-perf="performance"] :is(${dshActiveTab})::after,`
    );
    expect(accentCss).toContain(`:root[data-woodfish-perf="performance"] :is(.send-a, .send-b) {`);
    expect(accentCss).not.toContain('34px');

    let glassCss = '';
    glass({
      host: 'codex',
      params: {
        mode: 'blur',
        opacity: 0.4,
        blur: 24,
        saturate: 150,
        noise: 0,
        borderRadius: 0,
        animations: true,
        reveal: true,
      },
      selectors: { floatingLayer: '.menu', composerMenuHeader: '.hdr', revealTarget: '.item' },
      lib: {
        acrylicFilterId: 'wf',
        noiseDataUri: () => 'none',
        startReveal: () => () => undefined,
        mountAcrylicFilter: () => () => undefined,
      },
      style: (value: string) => {
        glassCss = value;
      },
    });
    expect(glassCss).toContain(':root[data-woodfish-perf="performance"]');
    expect(glassCss).toContain('backdrop-filter: none !important;');
    expect(glassCss).toContain(
      ':root[data-woodfish-perf="performance"] [data-woodfish-reveal="true"],'
    );

    let dshGlassCss = '';
    glass({
      host: 'dsh',
      params: {
        mode: 'blur',
        opacity: 0.4,
        blur: 24,
        saturate: 150,
        noise: 0,
        borderRadius: 12,
        animations: true,
        reveal: true,
      },
      selectors: {
        floatingLayer: '[data-menu-material], [role="menu"]',
        composerMenuHeader: '.hdr',
        revealTarget: '.item',
      },
      lib: {
        acrylicFilterId: 'wf',
        noiseDataUri: () => 'none',
        startReveal: () => () => undefined,
        mountAcrylicFilter: () => () => undefined,
      },
      style: (value: string) => {
        dshGlassCss = value;
      },
    });
    expect(dshGlassCss).toContain(':root:root[data-woodfish-perf="performance"] body {');
    expect(dshGlassCss).toContain('--dsw-menu-surface-fill: var(--dsw-alias-bg-layer-2);');
    expect(dshGlassCss).toContain('--dsw-menu-backdrop-filter: none;');
    expect(dshGlassCss).toContain(
      ':root[data-woodfish-perf="performance"] :where([data-menu-material], [role="menu"]),'
    );
    expect(dshGlassCss).toContain(
      ':root[data-woodfish-perf="performance"] [data-woodfish-reveal="true"],'
    );
    expect(dshGlassCss).toContain('corner-shape: var(--squircle-shape, round) !important;');
  });
});
