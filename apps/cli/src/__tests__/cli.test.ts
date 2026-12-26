import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parse } from 'smol-toml';
import { mergeSettings, parseArgs, parseSetting } from '../cli/args';
import { RISK_TEXT, RISK_TEXT_SHA256 } from '../cli/consent';
import { Io } from '../cli/io';
import { HELP, VERSION, guidedLaunch, run } from '../cli';
import {
  FRESH_START_SECONDS,
  PORT_STARTUP_SECONDS,
  codexStartNaps,
  createDaemonLogger,
  daemonCommand,
  decideDaemonAction,
} from '../commands/autostart';
import { codexEffectsScript } from '../codex/effects';
import { runWatcher, startCodexWithPort, waitForExit } from '../commands/inject';
import * as watcherModule from '../inject/watcher';
import {
  USERSCRIPT_KEY,
  buildUserScript,
  installUserScript,
  uninstallUserScript,
} from '../codex/userScript';
import { USERSCRIPT_CONFIG_KEY, buildInjectionScript, toScriptLiteral } from '../inject/payload';
import { resolvePaths } from '../paths';
import { CodexInstallation, CodexPlatform, CodexRuntimeState } from '../platform';
import { loadSettings, saveSettings, saveWatcherState, sha256 } from '../store';
import { normalizeCodexSettings } from '@woodfish/chatgpt-app';

/** One effect's values as saved in its folder. */
function effectValues(id: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(path.join(paths.effectsDir, id, 'params.json'), 'utf8')
  ) as Record<string, unknown>;
}

function memoryIo(answers: string[] = [], interactive = false): Io & { output: string[] } {
  const output: string[] = [];
  return {
    output,
    interactive,
    out: (message) => output.push(message),
    err: (message) => output.push(`ERR ${message}`),
    ask: async () => answers.shift() ?? '',
  };
}

let sandbox: string;
let paths: ReturnType<typeof resolvePaths>;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-cli-'));
  paths = resolvePaths({
    WOODFISH_DATA_DIR: path.join(sandbox, 'data'),
    WOODFISH_RUNTIME_DIR: path.join(sandbox, 'run'),
    CODEX_HOME: path.join(sandbox, 'codex'),
    WOODFISH_CODEX_PLUS_DIR: path.join(sandbox, 'Codex++'),
  });
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('argument parsing', () => {
  it('parses flags, values and repeated --set', () => {
    const args = parseArgs(
      ['codex', 'settings', '--set', 'a.b=1', '--set=c=true', '--palette', 'neon', '--yes'],
      new Set(['palette', 'set'])
    );
    expect(args.positionals).toEqual(['codex', 'settings']);
    expect(args.sets).toEqual(['a.b=1', 'c=true']);
    expect(args.flags.get('palette')).toBe('neon');
    expect(args.flags.get('yes')).toBe(true);
    expect(() => parseArgs(['--palette'], new Set(['palette']))).toThrow('需要一个值');
  });

  it('turns dotted assignments into nested patches with JSON values', () => {
    expect(parseSetting('glass.blur=24')).toEqual({ glass: { blur: 24 } });
    expect(parseSetting('palette.dark=neon')).toEqual({ palette: { dark: 'neon' } });
    expect(parseSetting('caret.gradientStops=["#fff","#000"]')).toEqual({
      caret: { gradientStops: ['#fff', '#000'] },
    });
    expect(() => parseSetting('__proto__.x=1')).toThrow('设置名无效');
    expect(() => parseSetting('novalue')).toThrow('key=value');
    expect(mergeSettings({ a: { b: 1, c: 2 } }, { a: { b: 3 } })).toEqual({ a: { b: 3, c: 2 } });
  });
});

describe('payloads', () => {
  it('escapes settings so they cannot break out of the script', () => {
    expect(toScriptLiteral({ x: '</script>\u2028' })).toBe('{"x":"\\u003c/script>\\u2028"}');
    const script = buildInjectionScript(
      normalizeCodexSettings({ customCss: ['a{}'] }),
      'BUNDLE();'
    );
    expect(script.startsWith('globalThis["__woodfishCodexConfig"] = {')).toBe(true);
    expect(script).toContain('\nBUNDLE();\n');
  });

  it('builds a Codex++ user script with a header and baked-in settings', () => {
    const script = buildUserScript(
      normalizeCodexSettings({ palette: { dark: 'neon' } }),
      'BUNDLE();'
    );
    expect(script.startsWith('/* @codex-plus-script')).toBe(true);
    expect(script).toContain(`globalThis[${JSON.stringify(USERSCRIPT_CONFIG_KEY)}] =`);
    expect(script).toContain('"dark":"neon"');
  });

  it('records consent against the exact risk text', () => {
    expect(RISK_TEXT).toContain('127.0.0.1');
    expect(RISK_TEXT_SHA256).toBe(sha256(RISK_TEXT));
  });
});

describe('Codex++ user script install', () => {
  it('merges its entry into user_scripts.json and removes only its own entry', () => {
    fs.mkdirSync(paths.codexPlusDir, { recursive: true });
    const config = path.join(paths.codexPlusDir, 'user_scripts.json');
    fs.writeFileSync(
      config,
      JSON.stringify({ enabled: false, scripts: { 'user:other.js': true }, market: { a: 1 } })
    );
    installUserScript(paths, normalizeCodexSettings(), 'BUNDLE();');
    let json = JSON.parse(fs.readFileSync(config, 'utf8'));
    expect(json).toEqual({
      enabled: false,
      scripts: { 'user:other.js': true, [USERSCRIPT_KEY]: true },
      market: { a: 1 },
    });
    expect(fs.existsSync(path.join(paths.codexPlusDir, 'user_scripts', 'woodfish-codex.js'))).toBe(
      true
    );

    expect(uninstallUserScript(paths)).toBe(true);
    json = JSON.parse(fs.readFileSync(config, 'utf8'));
    expect(json.scripts).toEqual({ 'user:other.js': true });
    expect(uninstallUserScript(paths)).toBe(false);
  });
});

function fakePlatform(overrides: Partial<CodexPlatform> = {}): CodexPlatform & { calls: string[] } {
  const calls: string[] = [];
  const installation: CodexInstallation = {
    name: 'OpenAI.Codex',
    familyName: 'OpenAI.Codex_test',
    version: '26.1013.3656.0',
    installLocation: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_test',
    executable: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_test\\app\\ChatGPT.exe',
    appId: 'App',
  };
  const stopped: CodexRuntimeState = { main: null, processCount: 0, debugPort: null };
  return {
    calls,
    name: 'windows',
    discover: () => ({ installation }),
    inspect: () => stopped,
    isRunning: () => false,
    launchWithPort: () => calls.push('launchWithPort'),
    launchNormal: () => calls.push('launchNormal'),
    stop: () => calls.push('stop'),
    isElevated: () => false,
    createShortcut: (name, target, args) =>
      `${calls.push(`createShortcut ${name}: ${target} ${args.join(' ')}`)}.lnk`,
    removeShortcut: () => calls.push('removeShortcut') > 0,
    userDataDir: () => null,
    installAutostart: (command) => calls.push(`installAutostart ${command.args.join(' ')}`),
    removeAutostart: () => calls.push('removeAutostart') > 0,
    readAutostart: () => null,
    ...overrides,
  };
}

it('sets Windows background rendering at launch from the pause setting regardless of wallpaper', async () => {
  const io = memoryIo();
  const launch = jest.fn(() => {
    throw new Error('validated launch arguments');
  });
  const platform = fakePlatform({ launchWithPort: launch });
  const context = { paths, platform: () => platform, io, cliPath: '', nodePath: '' };
  const installation = platform.discover().installation!;
  const file = path.join(sandbox, 'clip.mp4');
  fs.writeFileSync(file, Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00'));
  expect(await run(['codex', 'background', 'set', file], { io, context })).toBe(0);
  const saved = loadSettings(paths);
  async function expectFlags(image: string, pause: boolean, expected: boolean): Promise<void> {
    saveSettings(paths, {
      ...saved,
      codex: { ...saved.codex, backgroundImage: image, pauseVideoWhenUnfocused: pause },
    });
    await expect(startCodexWithPort(context, platform, installation)).rejects.toThrow(
      'validated launch arguments'
    );
    expect(launch).toHaveBeenLastCalledWith(installation, expect.any(Number), expected);
  }
  await expectFlags(saved.codex.backgroundImage, false, true);
  await expectFlags(saved.codex.backgroundImage, true, false);
  await expectFlags('caiyun', false, true);
  expect(await run(['codex', 'background', 'clear'], { io, context })).toBe(0);
  await expectFlags(saved.codex.backgroundImage, false, true);
});

it.each(['discover', 'inspect'] as const)('continues injecting when %s fails', async (stage) => {
  const io = memoryIo();
  const platform = fakePlatform({
    [stage]: () => {
      throw new Error('transient Windows probe error');
    },
  });
  const watcher = jest.spyOn(watcherModule, 'startWatcher').mockResolvedValue({
    pages: () => 1,
    refresh: async () => undefined,
    reload: async () => undefined,
    stop: async () => undefined,
    closed: Promise.resolve(),
  });
  try {
    await runWatcher(
      { paths, platform: () => platform, io, cliPath: '', nodePath: '' },
      12345,
      io.out
    );
    expect(watcher).toHaveBeenCalledWith(
      expect.objectContaining({ keepBackgroundRendering: false })
    );
    expect(io.output).toEqual(
      expect.arrayContaining([
        expect.stringContaining('transient Windows probe error'),
        expect.stringContaining('已注入 1 个窗口'),
      ])
    );
  } finally {
    watcher.mockRestore();
  }
});

describe('run', () => {
  it('reports an unsupported installation without writing consent or setting up a task', async () => {
    const problem = '检测到 ChatGPT Classic，请改用官方离线 MSIX。';
    const platform = fakePlatform({ discover: () => ({ installation: null, problem }) });
    const io = memoryIo();
    const context = { paths, platform: () => platform };
    expect(await run(['codex', 'launch', '--accept-risk'], { io, context })).toBe(1);
    expect(await run(['codex', 'autostart', 'on', '--accept-risk'], { io, context })).toBe(1);
    expect(io.output).toEqual([`ERR 错误：${problem}`, `ERR 错误：${problem}`]);
    expect(fs.existsSync(paths.settingsFile)).toBe(false);
    expect(platform.calls).toEqual([]);
    expect(await run(['codex', 'status', '--json'], { io, context })).toBe(0);
    expect(JSON.parse(io.output.at(-1) ?? '')).toMatchObject({
      installation: null,
      installationProblem: problem,
    });
    expect(await run(['codex', 'uninstall', '--keep-settings'], { io, context })).toBe(0);
    expect(platform.calls).toEqual(['removeAutostart', 'removeShortcut']);
  });

  it('prints help and rejects unknown commands with usage errors', async () => {
    const io = memoryIo();
    expect(await run([], { io })).toBe(0);
    expect(io.output.join('\n')).toBe(HELP);
    expect(await run(['--version'], { io })).toBe(0);
    expect(io.output.at(-1)).toBe(VERSION);
    expect(await run(['nope'], { io })).toBe(2);
    expect(await run(['codex', 'theme'], { io, context: { paths } })).toBe(2);
    expect(
      await run(['codex', 'theme', 'apply', '--palette', 'solarized'], { io, context: { paths } })
    ).toBe(2);
  });

  it('applies and restores a native theme without touching the OS', async () => {
    fs.mkdirSync(paths.codexHome, { recursive: true });
    fs.writeFileSync(paths.codexConfig, 'model = "gpt-6"\n');
    const io = memoryIo();
    expect(
      await run(['codex', 'theme', 'apply', '--palette', 'neon'], { io, context: { paths } })
    ).toBe(0);
    const parsed = parse(fs.readFileSync(paths.codexConfig, 'utf8')) as {
      desktop: { appearanceDarkChromeTheme: { accent: string } };
    };
    expect(parsed.desktop.appearanceDarkChromeTheme.accent).toBe('#ff2e97');
    expect(await run(['codex', 'theme', 'restore'], { io, context: { paths } })).toBe(0);
    expect(fs.readFileSync(paths.codexConfig, 'utf8')).toBe('model = "gpt-6"\n');
  });

  it('applies dark and light palettes plus the appearance in one command', async () => {
    fs.mkdirSync(paths.codexHome, { recursive: true });
    fs.writeFileSync(paths.codexConfig, 'model = "gpt-6"\n');
    const io = memoryIo();
    expect(
      await run(
        ['codex', 'theme', 'apply', '--dark', 'neon', '--light', 'light', '--appearance', 'dark'],
        { io, context: { paths } }
      )
    ).toBe(0);
    const parsed = parse(fs.readFileSync(paths.codexConfig, 'utf8')) as {
      desktop: {
        appearanceTheme: string;
        appearanceDarkChromeTheme: { accent: string };
        appearanceLightChromeTheme: { accent: string };
      };
    };
    expect(parsed.desktop.appearanceTheme).toBe('dark');
    expect(parsed.desktop.appearanceDarkChromeTheme.accent).toBe('#ff2e97');
    expect(parsed.desktop.appearanceLightChromeTheme.accent).toBe('#1f5fbf');
    expect(await run(['codex', 'theme', 'restore'], { io, context: { paths } })).toBe(0);
    expect(fs.readFileSync(paths.codexConfig, 'utf8')).toBe('model = "gpt-6"\n');
  });

  it('rejects palettes used for the wrong mode and unknown appearances', async () => {
    const io = memoryIo();
    expect(
      await run(['codex', 'theme', 'apply', '--dark', 'light'], { io, context: { paths } })
    ).toBe(2);
    expect(
      await run(['codex', 'theme', 'apply', '--palette', 'neon', '--dark', 'black'], {
        io,
        context: { paths },
      })
    ).toBe(2);
    expect(
      await run(['codex', 'theme', 'apply', '--appearance', 'dim'], { io, context: { paths } })
    ).toBe(2);
  });

  it('saves settings through --set: themes in codex.json, effect values in their folders', async () => {
    const io = memoryIo();
    expect(
      await run(
        [
          'codex',
          'settings',
          '--set',
          'palette.dark=neon',
          '--set',
          'glass.blur=999',
          '--set',
          'bodyText.enabled=false',
          '--set',
          'caretTrail.length=20',
          '--set',
          'typing-particles.colors=rainbow',
        ],
        { io, context: { paths } }
      )
    ).toBe(0);
    expect(loadSettings(paths).codex.palette.dark).toBe('neon');
    expect(effectValues('glass').blur).toBe(60);
    expect(effectValues('rainbow-text').enabled).toBe(false);
    expect(effectValues('caret-trail').length).toBe(20);
    expect(effectValues('typing-particles').colors).toBe('rainbow');
    expect(await run(['codex', 'settings', '--set', 'nope.x=1'], { io, context: { paths } })).toBe(
      2
    );
  });

  it('moves the effect settings of an older codex.json into the effect folders once', async () => {
    fs.mkdirSync(paths.dataDir, { recursive: true });
    fs.writeFileSync(
      paths.settingsFile,
      JSON.stringify({
        version: 1,
        codex: {
          palette: { dark: 'dracula' },
          glass: { enabled: false, blur: 12 },
          caret: { enabled: false },
          background: { enabled: true, image: 'gradient', opacity: 0.3 },
        },
      })
    );
    const io = memoryIo();
    expect(await run(['codex', 'settings'], { io, context: { paths } })).toBe(0);
    expect(effectValues('glass')).toMatchObject({ enabled: false, blur: 12 });
    expect(effectValues('caret').enabled).toBe(false);
    expect(effectValues('background')).toMatchObject({ enabled: true, opacity: 0.3 });
    const saved = JSON.parse(fs.readFileSync(paths.settingsFile, 'utf8')) as { codex: unknown };
    expect(saved.codex).toEqual({
      palette: { dark: 'dracula', light: null },
      fontPreset: 'auto',
      performanceMode: 'standard',
      backgroundImage: 'gradient',
      pauseVideoWhenUnfocused: true,
      workshopEnabled: false,
      customCss: [],
    });
  });

  it('accepts Gemini palettes, fontPreset and performanceMode through codex settings', async () => {
    const io = memoryIo();
    expect(
      await run(
        [
          'codex',
          'settings',
          '--set',
          'palette.dark=gemini-dark',
          '--set',
          'palette.light=gemini-light',
          '--set',
          'fontPreset=gemini',
          '--set',
          'performanceMode=performance',
        ],
        { io, context: { paths } }
      )
    ).toBe(0);
    const saved = loadSettings(paths).codex;
    expect(saved.palette).toEqual({ dark: 'gemini-dark', light: 'gemini-light' });
    expect(saved.fontPreset).toBe('gemini');
    expect(saved.performanceMode).toBe('performance');
  });

  it('lists, resets and restores effects, and asks for a reload', async () => {
    const io = memoryIo();
    expect(await run(['effects'], { io, context: { paths } })).toBe(0);
    expect(io.output.join('\n')).toContain('typing-particles');
    fs.writeFileSync(
      path.join(paths.effectsDir, 'caret-trail', 'effect.js'),
      'module.exports = (;'
    );
    expect(await run(['codex', 'effects'], { io, context: { paths } })).toBe(1);
    expect(io.output.join('\n')).toMatch(/caret-trail\s+失败：effect\.js 第 1 行有语法错误/);
    expect(
      await run(['codex', 'effects', 'restore', 'caret-trail'], { io, context: { paths } })
    ).toBe(0);
    expect(fs.existsSync(path.join(paths.effectsDir, 'caret-trail', 'effect.js.bak'))).toBe(true);

    // user.css rides along with the effects and can be put back to the template.
    const userCss = path.join(paths.effectsDir, 'user.css');
    fs.writeFileSync(userCss, ':root { --woodfish-caret-trail-color: red; }');
    expect(codexEffectsScript(paths)).toContain(
      '"__woodfishCodexUserCss"] = ":root { --woodfish-caret-trail-color: red; }";'
    );
    expect(await run(['codex', 'effects', 'restore', 'user.css'], { io, context: { paths } })).toBe(
      0
    );
    expect(fs.readFileSync(`${userCss}.bak`, 'utf8')).toContain('red');
    expect(fs.readFileSync(userCss, 'utf8')).toContain('Woodfish user.css');

    await run(['codex', 'settings', '--set', 'caret-trail.length=30'], { io, context: { paths } });
    expect(
      await run(['codex', 'effects', 'reset', 'caret-trail'], { io, context: { paths } })
    ).toBe(0);
    expect(effectValues('caret-trail').length).toBe(12);

    const platform = fakePlatform();
    expect(await run(['reload'], { io, context: { paths, platform: () => platform } })).toBe(0);
    expect(fs.existsSync(path.join(paths.effectsDir, '.reload'))).toBe(true);
    expect(io.output.join('\n')).toContain('Codex 没有在运行 Woodfish 注入');
  });

  it('requires consent before opening a port and never launches without it', async () => {
    const platform = fakePlatform();
    const io = memoryIo();
    const code = await run(['codex', 'launch'], {
      io,
      context: { paths, platform: () => platform },
    });
    expect(code).toBe(3);
    expect(platform.calls).toEqual([]);
    expect(io.output.join('\n')).toContain('风险说明');

    const declined = memoryIo(['no'], true);
    expect(
      await run(['codex', 'launch'], { io: declined, context: { paths, platform: () => platform } })
    ).toBe(3);
    expect(loadSettings(paths).consent).toBeUndefined();
  });

  it('refuses to restart Codex without confirmation', async () => {
    fs.mkdirSync(paths.dataDir, { recursive: true });
    fs.writeFileSync(
      paths.settingsFile,
      JSON.stringify({
        version: 1,
        codex: {},
        consent: { riskTextSha256: RISK_TEXT_SHA256, acceptedAt: 'x' },
      })
    );
    const running = fakePlatform({
      inspect: () => ({
        main: { pid: 1, commandLine: 'ChatGPT.exe', ageSeconds: 5 },
        processCount: 3,
        debugPort: null,
      }),
    });
    // Without a terminal (the VS Code extension) it asks for --yes with its own exit code.
    const quiet = memoryIo();
    expect(
      await run(['codex', 'launch'], { io: quiet, context: { paths, platform: () => running } })
    ).toBe(4);
    expect(running.calls).toEqual([]);
    expect(quiet.output.join('\n')).toContain('--yes');

    const declined = memoryIo(['n'], true);
    expect(
      await run(['codex', 'launch'], { io: declined, context: { paths, platform: () => running } })
    ).toBe(1);
    expect(running.calls).toEqual([]);
    expect(declined.output.join('\n')).toContain('已取消');
  });

  it('keeps a double-clicked exe window open and stops when consent is refused', async () => {
    const platform = fakePlatform();
    const asked: string[] = [];
    const io = {
      ...memoryIo([], true),
      ask: async (question: string) => {
        asked.push(question);
        return 'no';
      },
    };
    expect(await guidedLaunch(io, { context: { paths, platform: () => platform } })).toBe(3);
    expect(platform.calls).toEqual([]);
    expect(asked.at(-1)).toBe('按回车键关闭窗口');
  });

  it('creates the shortcut only after consent, pointing at a private copy', async () => {
    const platform = fakePlatform();
    const io = memoryIo();
    const cliPath = path.join(sandbox, 'npx-cache', 'woodfish.js');
    fs.mkdirSync(path.dirname(cliPath), { recursive: true });
    fs.writeFileSync(cliPath, '// cli');
    const context = { paths, platform: () => platform, nodePath: 'C:\\node.exe', cliPath };
    expect(await run(['codex', 'shortcut'], { io, context })).toBe(3);
    expect(platform.calls).toEqual([]);

    expect(await run(['codex', 'autostart', 'on', '--accept-risk'], { io, context })).toBe(0);
    expect(await run(['codex', 'shortcut'], { io, context })).toBe(0);
    const installed = path.join(paths.runtimeDir, 'woodfish.js');
    expect(platform.calls).toContain(
      `createShortcut Woodfish Codex: C:\\node.exe ${installed} codex launch --yes`
    );
    expect(io.output.join('\n')).toContain('原来的 Codex 快捷方式没有改动');
    expect(await run(['codex', 'uninstall'], { io, context })).toBe(0);
    expect(platform.calls).toContain('removeShortcut');
  });

  it('retries removing dataDir during codex uninstall when settings are not kept', async () => {
    fs.mkdirSync(paths.dataDir, { recursive: true });
    const nativeFs = jest.requireActual<typeof fs>('fs');
    const rmSpy = jest.spyOn(nativeFs, 'rmSync');
    const io = memoryIo();
    const context = { paths, platform: () => fakePlatform() };
    try {
      expect(await run(['codex', 'uninstall'], { io, context })).toBe(0);
      expect(rmSpy).toHaveBeenCalledWith(paths.dataDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      });
    } finally {
      rmSpy.mockRestore();
    }
  });

  it("runs the single-file exe and VS Code's Electron from private copies too", async () => {
    fs.mkdirSync(paths.dataDir, { recursive: true });
    const exe = path.join(sandbox, 'Downloads', 'woodfish.exe');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.writeFileSync(exe, 'MZ');
    const sea = fakePlatform();
    const io = memoryIo();
    const seaContext = { paths, platform: () => sea, nodePath: exe, cliPath: '' };
    expect(
      await run(['codex', 'autostart', 'on', '--accept-risk'], { io, context: seaContext })
    ).toBe(0);
    const copy = path.join(paths.runtimeDir, 'woodfish.exe');
    expect(sea.calls).toEqual([`installAutostart --headless ${copy} codex daemon`]);
    expect(fs.readFileSync(copy, 'utf8')).toBe('MZ');

    const script = path.join(sandbox, 'extension', 'out', 'woodfish.js');
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.writeFileSync(script, '// cli');
    const code = 'C:\\Users\\张三\\Microsoft VS Code\\Code.exe';
    const electron = fakePlatform();
    const electronContext = {
      paths,
      platform: () => electron,
      nodePath: code,
      cliPath: script,
      electronRunAsNode: true,
    };
    expect(await run(['codex', 'autostart', 'on'], { io, context: electronContext })).toBe(0);
    const batch = path.join(paths.runtimeDir, 'woodfish.cmd');
    expect(electron.calls).toEqual([
      `installAutostart --headless cmd.exe /d /c ${batch} codex daemon`,
    ]);
    expect(fs.readFileSync(batch, 'utf8').split('\r\n')).toEqual([
      '@echo off',
      'chcp 65001 >nul',
      'set ELECTRON_RUN_AS_NODE=1',
      `"${code}" "%~dp0woodfish.js" %*`,
      '',
    ]);

    // Switching back to the exe drops the batch file, the VS Code extension's sign that the
    // task runs on its editor.
    expect(await run(['codex', 'autostart', 'on'], { io, context: seaContext })).toBe(0);
    expect(fs.existsSync(batch)).toBe(false);
  });

  it('registers the hidden logon daemon only after consent and removes it on uninstall', async () => {
    const platform = fakePlatform();
    const cliPath = path.join(paths.dataDir, 'checkout-woodfish.js');
    fs.mkdirSync(paths.dataDir, { recursive: true });
    fs.writeFileSync(cliPath, '// cli');
    const context = { paths, platform: () => platform, nodePath: 'C:\\node.exe', cliPath };
    const refused = memoryIo();
    expect(await run(['codex', 'autostart', 'on'], { io: refused, context })).toBe(3);
    expect(platform.calls).toEqual([]);

    const io = memoryIo();
    expect(await run(['codex', 'autostart', 'on', '--accept-risk'], { io, context })).toBe(0);
    // The task runs a private copy of the CLI, independent of the checkout.
    const installed = path.join(paths.runtimeDir, 'woodfish.js');
    expect(platform.calls).toEqual([
      `installAutostart --headless C:\\node.exe ${installed} codex daemon`,
    ]);
    expect(fs.readFileSync(installed, 'utf8')).toBe('// cli');
    expect(io.output.join('\n')).toContain('不会被打断');

    expect(await run(['codex', 'autostart', 'sideways'], { io, context })).toBe(2);
    expect(await run(['codex', 'uninstall'], { io, context })).toBe(0);
    expect(platform.calls).toContain('removeAutostart');
  });
});

describe('decideDaemonAction', () => {
  const base = {
    running: true,
    mainPid: 7,
    ageSeconds: 3,
    debugPortAlive: false,
    portRequested: false,
    otherWatcherAlive: false,
    handledPid: null,
  };

  it('restarts only a fresh Codex start without a port, once', () => {
    expect(decideDaemonAction(base)).toBe('restart');
    expect(decideDaemonAction({ ...base, handledPid: 7 })).toBe('leave');
    expect(decideDaemonAction({ ...base, ageSeconds: FRESH_START_SECONDS + 1 })).toBe('leave');
    expect(decideDaemonAction({ ...base, ageSeconds: null })).toBe('leave');
  });

  it('injects into Codex with a port unless a launch watcher already does', () => {
    expect(decideDaemonAction({ ...base, debugPortAlive: true, ageSeconds: 9999 })).toBe('attach');
    expect(decideDaemonAction({ ...base, debugPortAlive: true, otherWatcherAlive: true })).toBe(
      'wait'
    );
  });

  it('never restarts a Codex that was started with a port that is not up yet', () => {
    expect(decideDaemonAction({ ...base, portRequested: true })).toBe('wait');
    expect(
      decideDaemonAction({ ...base, portRequested: true, ageSeconds: PORT_STARTUP_SECONDS + 1 })
    ).toBe('restart');
  });

  it('idles while Codex is closed', () => {
    expect(decideDaemonAction({ ...base, running: false })).toBe('idle');
    expect(decideDaemonAction({ ...base, mainPid: null })).toBe('idle');
  });
});

describe('daemonCommand', () => {
  function writeConsent(): void {
    fs.mkdirSync(paths.dataDir, { recursive: true });
    fs.writeFileSync(
      paths.settingsFile,
      JSON.stringify({ version: 1, codex: {}, consent: { riskTextSha256: RISK_TEXT_SHA256 } })
    );
  }

  it('keeps running when looking up Codex fails at start', async () => {
    writeConsent();
    const platform = fakePlatform({
      discover: () => {
        throw new Error('PowerShell 超时');
      },
    });
    const context = { paths, io: memoryIo(), platform: () => platform, cliPath: '', nodePath: '' };
    expect(await daemonCommand(context, { maxIterations: 2, pollMs: 1 })).toBe(0);
    expect(fs.readFileSync(paths.daemonLog, 'utf8')).toContain('出错：PowerShell 超时');
  });

  it('skips isRunning/inspect in steady leave state and falls back immediately when Codex exits', async () => {
    writeConsent();
    let codexAlive = true;
    let isRunningCalls = 0;
    let inspectCalls = 0;
    let aliveChecks = 0;
    const platform = fakePlatform({
      isRunning: () => {
        isRunningCalls += 1;
        return codexAlive;
      },
      inspect: () => {
        inspectCalls += 1;
        return codexAlive
          ? {
              main: { pid: 4242, commandLine: 'ChatGPT.exe', ageSeconds: FRESH_START_SECONDS + 30 },
              processCount: 3,
              debugPort: null,
            }
          : { main: null, processCount: 0, debugPort: null };
      },
    });
    const context = { paths, io: memoryIo(), platform: () => platform, cliPath: '', nodePath: '' };
    const code = await daemonCommand(context, {
      maxIterations: 6,
      pollMs: 1,
      isProcessAlive: (pid) => {
        if (pid !== 4242) {
          return false;
        }
        aliveChecks += 1;
        // Stay alive across 4 steady ticks (iterations 1..4), then exit on iteration 5.
        if (aliveChecks >= 5) {
          codexAlive = false;
        }
        return codexAlive;
      },
    });
    expect(code).toBe(0);
    // 90s red line preserved: never stopped an already-running Codex session.
    expect(platform.calls).toEqual([]);
    // Iteration 0 probes once; iterations 1..4 use zero-subprocess fast path; iteration 5 falls back on exit.
    expect(isRunningCalls).toBe(2);
    expect(inspectCalls).toBe(1);
  });

  it('skips isRunning/inspect in steady wait state and falls back when debug port disconnects', async () => {
    writeConsent();
    saveWatcherState(paths, {
      pid: 9001,
      port: 43210,
      startedAt: new Date().toISOString(),
      bundleSha256: 'abc',
    });
    let portAlive = true;
    let portChecks = 0;
    let isRunningCalls = 0;
    let inspectCalls = 0;
    const platform = fakePlatform({
      isRunning: () => {
        isRunningCalls += 1;
        return true;
      },
      inspect: () => {
        inspectCalls += 1;
        return {
          main: {
            pid: 4242,
            commandLine: 'ChatGPT.exe --remote-debugging-port=43210',
            ageSeconds: FRESH_START_SECONDS + 30,
          },
          processCount: 3,
          debugPort: portAlive ? 43210 : null,
        };
      },
    });
    const context = { paths, io: memoryIo(), platform: () => platform, cliPath: '', nodePath: '' };
    const code = await daemonCommand(context, {
      maxIterations: 5,
      pollMs: 1,
      isProcessAlive: (pid) => pid === 4242 || pid === 9001,
      isDebugPortAlive: async () => {
        portChecks += 1;
        // Tick 0 (initial) + ticks 1..3 (steady wait): alive; tick 4: port drops.
        if (portChecks >= 5) {
          portAlive = false;
        }
        return portAlive;
      },
    });
    expect(code).toBe(0);
    expect(platform.calls).toEqual([]);
    // Only tick 0 (initial discovery) and tick 4 (fallback after port drop) touch isRunning/inspect.
    expect(isRunningCalls).toBe(2);
    expect(inspectCalls).toBe(2);
  });

  it('rotates daemon log periodically when size exceeds the limit', () => {
    const logFile = path.join(paths.runtimeDir, 'daemon.log');
    const log = createDaemonLogger(logFile, 180);
    for (let i = 0; i < 8; i += 1) {
      log(`第 ${i} 条常驻日志消息 payload-${'x'.repeat(30)}`);
    }
    expect(fs.existsSync(`${logFile}.1`)).toBe(true);
    expect(fs.statSync(logFile).size).toBeLessThanOrEqual(180);
    expect(fs.readFileSync(logFile, 'utf8')).toContain('第 7 条');
    expect(fs.readFileSync(`${logFile}.1`, 'utf8')).toContain('payload-');

    // Also rotates an already-oversized log file on daemon startup.
    fs.writeFileSync(logFile, 'z'.repeat(300));
    const restarted = createDaemonLogger(logFile, 180);
    restarted('重启后首条日志');
    expect(fs.statSync(logFile).size).toBeLessThanOrEqual(180);
    expect(fs.readFileSync(logFile, 'utf8')).toContain('重启后首条日志');
    expect(fs.readFileSync(`${logFile}.1`, 'utf8')).toBe('z'.repeat(300));
  });

  it('survives locked log rotation and append failures on Windows without crashing', () => {
    const logFile = path.join(paths.runtimeDir, 'daemon.log');
    fs.mkdirSync(paths.runtimeDir, { recursive: true });
    fs.writeFileSync(logFile, 'a'.repeat(160));
    fs.writeFileSync(`${logFile}.1`, 'old-backup');

    let locked = true;
    const ops: string[] = [];
    const busy = (): never => {
      throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    };
    const log = createDaemonLogger(logFile, 180, {
      mkdirSync: fs.mkdirSync,
      statSync: fs.statSync,
      renameSync: (...args) => {
        ops.push('rename');
        if (locked) {
          busy();
        }
        return fs.renameSync(...args);
      },
      truncateSync: (...args) => {
        ops.push('truncate');
        if (locked) {
          busy();
        }
        return fs.truncateSync(...args);
      },
      rmSync: (...args) => {
        ops.push(`rm:${path.basename(String(args[0]))}`);
        if (locked) {
          busy();
        }
        return fs.rmSync(...args);
      },
      appendFileSync: (...args) => {
        ops.push('append');
        if (locked) {
          busy();
        }
        return fs.appendFileSync(...args);
      },
    });

    // Must not throw, must attempt atomic rename first (never rm backup before rename).
    expect(() => log('locked-write-1')).not.toThrow();
    expect(ops).toEqual(['rename', 'truncate', 'rm:daemon.log', 'append']);
    expect(fs.readFileSync(`${logFile}.1`, 'utf8')).toBe('old-backup');

    // Once locks clear, preserved size estimate still triggers atomic rotation onto backup.
    locked = false;
    ops.length = 0;
    log('recovered-write-2');
    expect(ops).toEqual(['rename', 'append']);
    expect(fs.readFileSync(logFile, 'utf8')).toContain('recovered-write-2');
    expect(fs.readFileSync(`${logFile}.1`, 'utf8')).toBe('a'.repeat(160));
  });

  it('periodically re-verifies steady leave state and resets handledPid after idle', async () => {
    writeConsent();
    let clock = 10_000;
    let isRunningCalls = 0;
    let inspectCalls = 0;
    const platform = fakePlatform({
      isRunning: () => {
        isRunningCalls += 1;
        return true;
      },
      inspect: () => {
        inspectCalls += 1;
        return {
          main: { pid: 4242, commandLine: 'ChatGPT.exe', ageSeconds: FRESH_START_SECONDS + 30 },
          processCount: 3,
          debugPort: null,
        };
      },
    });
    const context = { paths, io: memoryIo(), platform: () => platform, cliPath: '', nodePath: '' };
    let tick = 0;
    const code = await daemonCommand(context, {
      maxIterations: 5,
      pollMs: 1,
      leaveReverifyMs: 60_000,
      now: () => {
        // Advance past 60s re-verification threshold on tick 3.
        return clock + (tick >= 3 ? 65_000 : tick * 2000);
      },
      isProcessAlive: (pid) => {
        tick += 1;
        return pid === 4242;
      },
    });
    expect(code).toBe(0);
    // Tick 0 initial observe + tick 3 re-verification after 60s; other ticks stay on fast path.
    expect(isRunningCalls).toBe(2);
    expect(inspectCalls).toBe(2);

    // Returning to idle clears handledPid within the SAME daemon run so a later fresh Codex
    // reusing PID 4242 is restarted instead of skipped as already handled.
    let phase: 'old' | 'idle' | 'reused' = 'old';
    let idlePolls = 0;
    let aliveChecks = 0;
    const reusePlatform = fakePlatform({
      isRunning: () => {
        if (phase === 'idle') {
          idlePolls += 1;
          // Stay idle on tick 1 (clearing handledPid), then bring up reused fresh PID 4242 on tick 2.
          if (idlePolls >= 2) {
            phase = 'reused';
            return true;
          }
          return false;
        }
        return true;
      },
      inspect: () => {
        if (phase === 'old') {
          return {
            main: { pid: 4242, commandLine: 'ChatGPT.exe', ageSeconds: FRESH_START_SECONDS + 30 },
            processCount: 3,
            debugPort: null,
          };
        }
        if (phase === 'reused') {
          return {
            main: { pid: 4242, commandLine: 'ChatGPT.exe', ageSeconds: 2 },
            processCount: 3,
            debugPort: null,
          };
        }
        return { main: null, processCount: 0, debugPort: null };
      },
      stop: () => {
        reusePlatform.calls.push('stop');
        phase = 'idle';
      },
      launchWithPort: () => {
        reusePlatform.calls.push('launchWithPort');
        throw new Error('stop-after-restart');
      },
    });
    const reuseContext = {
      paths,
      io: memoryIo(),
      platform: () => reusePlatform,
      cliPath: '',
      nodePath: '',
    };
    await daemonCommand(reuseContext, {
      maxIterations: 3,
      pollMs: 1,
      isProcessAlive: (pid) => {
        if (pid !== 4242) {
          return false;
        }
        aliveChecks += 1;
        if (aliveChecks === 1) {
          // Exit old Codex on tick 1 -> daemon enters idle and clears handledPid.
          phase = 'idle';
          return false;
        }
        return true;
      },
    });
    expect(reusePlatform.calls).toContain('stop');
    expect(reusePlatform.calls).toContain('launchWithPort');
  });

  it('attaches fs.watch after delayed discovery and shuts down gracefully on abort', async () => {
    writeConsent();
    const userDir = path.join(sandbox, 'CodexDelayed');
    fs.mkdirSync(userDir, { recursive: true });
    let discoverCalls = 0;
    let runningNow = false;
    const basePlatform = fakePlatform({ userDataDir: () => userDir });
    const platform = fakePlatform({
      userDataDir: () => userDir,
      discover: () => {
        discoverCalls += 1;
        if (discoverCalls === 1) {
          throw new Error('startup timeout');
        }
        return basePlatform.discover();
      },
      isRunning: () => {
        // Appear running once on tick 1 so observeCodex discovers installation, then return to idle.
        if (discoverCalls === 1 && !runningNow) {
          runningNow = true;
          return true;
        }
        return false;
      },
      inspect: () => ({ main: null, processCount: 0, debugPort: null }),
    });

    const controller = new AbortController();
    const context = { paths, io: memoryIo(), platform: () => platform, cliPath: '', nodePath: '' };
    const started = Date.now();
    // Schedule abort while daemon is sleeping on a long 60s idle nap after delayed discovery.
    setTimeout(() => controller.abort(), 80);
    const code = await daemonCommand(context, {
      pollMs: 10,
      idleWatchPollMs: 60_000,
      signal: controller.signal,
    });
    expect(code).toBe(0);
    expect(discoverCalls).toBeGreaterThanOrEqual(2);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(fs.existsSync(paths.daemonStateFile)).toBe(false);
    expect(fs.readFileSync(paths.daemonLog, 'utf8')).toContain('收到退出信号');
  });
});

describe('codexStartNaps', () => {
  it('wakes as soon as Codex writes to its data folder', async () => {
    const dir = path.join(sandbox, 'Codex');
    fs.mkdirSync(path.join(dir, 'web'), { recursive: true });
    const naps = codexStartNaps(dir);
    const started = Date.now();
    const nap = naps.sleep(2000, 20000);
    expect(naps.isWatching()).toBe(true);
    setTimeout(() => fs.writeFileSync(path.join(dir, 'web', 'lockfile'), ''), 100);
    await nap;
    naps.stop();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('backs off to the watched interval while fs.watch is active and keeps fallback without a folder', async () => {
    const dir = path.join(sandbox, 'CodexWatched');
    fs.mkdirSync(dir, { recursive: true });
    const watched = codexStartNaps(dir);
    const watchedStart = Date.now();
    await watched.sleep(20, 220);
    expect(watched.isWatching()).toBe(true);
    watched.stop();
    expect(Date.now() - watchedStart).toBeGreaterThanOrEqual(180);

    const missing = codexStartNaps(path.join(sandbox, 'missing'));
    const missingStart = Date.now();
    await missing.sleep(40, 5000);
    expect(missing.isWatching()).toBe(false);
    missing.stop();
    const elapsed = Date.now() - missingStart;
    expect(elapsed).toBeGreaterThanOrEqual(30);
    expect(elapsed).toBeLessThan(500);
  });
});

describe('waitForExit and startCodexWithPort diagnostics', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('waits until both main and processCount reach zero before returning', async () => {
    const states: CodexRuntimeState[] = [
      {
        main: { pid: 1, commandLine: '', ageSeconds: 1 },
        pids: [1, 2],
        processCount: 2,
        debugPort: null,
      },
      { main: null, pids: [2], processCount: 1, debugPort: null },
      { main: null, pids: [], processCount: 0, debugPort: null },
    ];
    let index = 0;
    const platform = fakePlatform({
      inspect: () => states[Math.min(index++, states.length - 1)],
    });
    const installation = platform.discover().installation!;
    jest.useFakeTimers();
    const pending = waitForExit(platform, installation);
    await jest.advanceTimersByTimeAsync(2000);
    await pending;
    expect(index).toBe(3);
  });

  it.each([
    {
      name: 'process did not start',
      runtime: { main: null, pids: [], processCount: 0, debugPort: null },
      relayError: 'Invoke-CommandInDesktopPackage failed',
      fetchImpl: async () => {
        throw new Error('fetch failed');
      },
      expected: [
        '没有检测到运行中的 ChatGPT.exe',
        '提权启动错误：Invoke-CommandInDesktopPackage failed',
        'woodfish codex theme apply',
      ],
    },
    {
      name: 'process started without debug port',
      runtime: {
        main: { pid: 9, commandLine: 'ChatGPT.exe', ageSeconds: 1 },
        pids: [9],
        processCount: 1,
        debugPort: null,
      },
      relayError: null,
      fetchImpl: async () => {
        throw new Error('fetch failed');
      },
      expected: ['未带上调试端口', '单实例锁', 'ChatGPT.exe', 'woodfish codex theme apply'],
    },
    {
      name: 'port responded without matching main window',
      runtime: {
        main: { pid: 9, commandLine: 'ChatGPT.exe', ageSeconds: 1 },
        pids: [9],
        processCount: 1,
        debugPort: null,
      },
      relayError: null,
      fetchImpl: async () =>
        new Response(JSON.stringify([{ id: '1', type: 'page', url: 'app://-/other.html' }]), {
          status: 200,
        }),
      expected: ['已响应', 'app://-/other.html', 'woodfish codex theme apply'],
    },
    {
      name: 'process has port but port did not respond',
      runtime: null,
      relayError: null,
      fetchImpl: async () => {
        throw new Error('connect ECONNREFUSED');
      },
      expected: ['已带上调试端口', 'connect ECONNREFUSED', 'woodfish codex theme apply'],
    },
  ])(
    'reports clear diagnostic when $name',
    async ({ runtime, relayError, fetchImpl, expected }) => {
      let launchedPort = 0;
      const platform = fakePlatform({
        launchWithPort: (_inst, port) => {
          launchedPort = port;
        },
        inspect: () =>
          runtime ?? {
            main: {
              pid: 9,
              commandLine: `ChatGPT.exe --remote-debugging-port=${launchedPort}`,
              ageSeconds: 1,
            },
            pids: [9],
            processCount: 1,
            debugPort: launchedPort,
          },
        lastLaunchError: () => relayError,
      });
      const installation = platform.discover().installation!;
      const context = {
        paths,
        platform: () => platform,
        io: memoryIo(),
        cliPath: '',
        nodePath: '',
        fetchImpl: fetchImpl as typeof fetch,
      };
      jest.useFakeTimers();
      const promise = startCodexWithPort(context, platform, installation);
      const assertion = expect(promise).rejects.toThrow();
      await jest.advanceTimersByTimeAsync(46_000);
      await assertion;
      const message = await promise.catch((error: Error) => error.message);
      for (const part of expected) {
        expect(message).toContain(part);
      }
    }
  );
});
