const handlers = new Map<string, () => Promise<void>>();
const warnings: Array<{ message: string; detail: string; buttons: string[] }> = [];
let warningAnswers: Array<string | undefined> = [];

jest.mock(
  'vscode',
  () => ({
    commands: {
      registerCommand: jest.fn((command: string, callback: () => Promise<void>) => {
        handlers.set(command, callback);
        return { dispose: jest.fn() };
      }),
    },
    window: {
      showWarningMessage: jest.fn(
        (message: string, options: { detail: string }, ...buttons: string[]) => {
          warnings.push({ message, detail: options.detail, buttons });
          return Promise.resolve(warningAnswers.shift());
        }
      ),
      showInformationMessage: jest.fn().mockResolvedValue(undefined),
      showErrorMessage: jest.fn(),
      withProgress: jest.fn((_options: unknown, task: () => Promise<unknown>) => task()),
    },
    ProgressLocation: { Notification: 15 },
    env: { appName: 'Visual Studio Code' },
  }),
  { virtual: true }
);

const cliCalls: string[][] = [];
let cliResults: Array<{ code: number; stdout: string; stderr: string }> = [];

jest.mock('../services/codexCli', () => {
  const actual: typeof import('../services/codexCli') = jest.requireActual('../services/codexCli');
  return {
    ...actual,
    codexCliUnsupported: () => undefined,
    locateCodexCli: () => 'C:\\ext\\out\\woodfish.js',
    runCodexCli: (_cli: string, args: string[]) => {
      cliCalls.push(args);
      return Promise.resolve(cliResults.shift() ?? { code: 0, stdout: '', stderr: '' });
    },
  };
});

jest.mock('../ui/output', () => ({
  getOutputChannel: () => ({ appendLine: jest.fn(), show: jest.fn() }),
}));

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { registerCodexCommands } from '../commands/codex';
import type { CommandDeps } from '../commands/types';
import { COMMANDS } from '../constants/commands';

// The commands above use the mocked runner; the helpers are tested for real.
const {
  codexCliError,
  codexCliUnsupported,
  isWoodfishDaemonCommandLine,
  locateCodexCli,
  restartCodexDaemonIfStopped,
  verifyWindowsDaemonPidAsync,
  wrapWindowsProbeScript,
} = jest.requireActual<typeof import('../services/codexCli')>('../services/codexCli');

const deps = { extensionContext: { extensionPath: 'C:\\ext' } } as unknown as CommandDeps;
const ok = { code: 0, stdout: '', stderr: '' };

beforeEach(() => {
  handlers.clear();
  warnings.length = 0;
  cliCalls.length = 0;
  jest.clearAllMocks();
  registerCodexCommands(deps);
});

describe('为 Codex 启用 Woodfish', () => {
  it('shows the CLI risk text, asks before restarting Codex, then turns on autostart', async () => {
    cliResults = [
      { code: 3, stdout: '开启 Woodfish 注入效果前，请先了解：\n\n', stderr: '错误：需要先同意' },
      { code: 4, stdout: '', stderr: '错误：需要重启正在运行的 Codex' },
      ok,
      ok,
    ];
    warningAnswers = ['同意并启用', '重启 Codex'];
    await handlers.get(COMMANDS.codexEnable)?.();

    expect(cliCalls).toEqual([
      ['codex', 'launch'],
      ['codex', 'launch', '--accept-risk'],
      ['codex', 'launch', '--accept-risk', '--yes'],
      ['codex', 'autostart', 'on'],
    ]);
    expect(warnings[0].detail).toContain('开启 Woodfish 注入效果前');
    expect(warnings[0].detail).toContain('原来的 Codex 快捷方式不会被修改');
    expect(warnings[1].message).toBe('需要重启 Codex');
    expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
  });

  it('stops when the risk is not accepted', async () => {
    cliResults = [{ code: 3, stdout: 'risk', stderr: '' }];
    warningAnswers = [undefined];
    await handlers.get(COMMANDS.codexEnable)?.();
    expect(cliCalls).toEqual([['codex', 'launch']]);
  });

  it('reports what the CLI printed when it fails', async () => {
    cliResults = [
      { code: 1, stdout: '', stderr: '错误：检测到 ChatGPT Classic，请改用官方离线 MSIX。\n' },
    ];
    await handlers.get(COMMANDS.codexEnable)?.();
    expect(vscode.window.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining('检测到 ChatGPT Classic，请改用官方离线 MSIX。')
    );
    expect(cliCalls).toHaveLength(1);
  });
});

describe('为 Codex 停用 / 卸载 Woodfish', () => {
  it('removes the logon task and the effects, and restarts Codex only when asked', async () => {
    warningAnswers = ['停用并重启 Codex'];
    await handlers.get(COMMANDS.codexDisable)?.();
    expect(cliCalls).toEqual([
      ['codex', 'autostart', 'off'],
      ['codex', 'stop-inject'],
      ['codex', 'relaunch', '--normal', '--yes'],
    ]);
  });

  it('keeps the effects folder VS Code shares when uninstalling', async () => {
    warningAnswers = ['卸载'];
    await handlers.get(COMMANDS.codexUninstall)?.();
    expect(cliCalls).toEqual([['codex', 'uninstall', '--keep-settings']]);
  });
});

describe('codexCli helpers', () => {
  it('needs Windows and Node 22', () => {
    expect(codexCliUnsupported('VS Code', 'darwin', '22.0.0')).toContain('Windows');
    expect(codexCliUnsupported('Cursor', 'win32', '20.18.1')).toContain(
      'Cursor 自带的 Node.js 是 20.18.1'
    );
    expect(codexCliUnsupported('VS Code', 'win32', '24.22.1')).toBeUndefined();
  });

  it('takes the last error line without its prefix', () => {
    expect(codexCliError({ code: 1, stdout: '', stderr: 'a\n错误：坏了\n' })).toBe('坏了');
    expect(codexCliError({ code: 2, stdout: '', stderr: '' })).toBe('退出码 2');
  });

  it('finds the packaged CLI before the repository build', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-ext-'));
    const extension = path.join(root, 'vscode-extension');
    fs.mkdirSync(path.join(root, 'cli', 'out'), { recursive: true });
    fs.mkdirSync(path.join(extension, 'out'), { recursive: true });
    expect(locateCodexCli(extension)).toBeUndefined();
    fs.writeFileSync(path.join(root, 'cli', 'out', 'woodfish.js'), '');
    expect(locateCodexCli(extension)).toBe(path.join(root, 'cli', 'out', 'woodfish.js'));
    fs.writeFileSync(path.join(extension, 'out', 'woodfish.js'), '');
    expect(locateCodexCli(extension)).toBe(path.join(extension, 'out', 'woodfish.js'));
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('verifies Woodfish daemon command lines accurately (including apostrophe paths and CLI flag parity)', () => {
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
        '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon'
      )
    ).toBe(true);
    // P1-2: unquoted Windows path with apostrophe (O'Brien).
    expect(
      isWoodfishDaemonCommandLine(
        "C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe",
        "C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe codex daemon"
      )
    ).toBe(true);
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        '"C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe" "C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.js" codex daemon'
      )
    ).toBe(true);
    // P2-2: bare relative dev paths and value flags aligned with CLI.
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Program Files\\nodejs\\node.exe',
        'node --title my-daemon --max-old-space-size 4096 apps/cli/src/cli.ts codex daemon'
      )
    ).toBe(true);
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Program Files\\nodejs\\node.exe',
        'node apps\\cli\\out\\cli.js codex daemon'
      )
    ).toBe(true);
    // P2-2: reject -c / --check inline syntax checks.
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Program Files\\nodejs\\node.exe',
        'node --check woodfish.js codex daemon'
      )
    ).toBe(false);
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Program Files\\nodejs\\node.exe',
        'node -c woodfish.js codex daemon'
      )
    ).toBe(false);
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --type=renderer'
      )
    ).toBe(false);
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Windows\\System32\\conhost.exe',
        'conhost.exe --headless "C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon'
      )
    ).toBe(false);
    expect(
      isWoodfishDaemonCommandLine(
        'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
        '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex status'
      )
    ).toBe(false);
  });

  it('verifyWindowsDaemonPidAsync omits SilentlyContinue, falls back to tasklist on empty/error CIM, and recognizes kiro.exe (P1-1, P2-2, P2-3)', async () => {
    // 1. CIM script must not use -ErrorAction SilentlyContinue; empty stdout while alive falls back to tasklist.
    let seenScript = '';
    const emptyAliveKiro = await verifyWindowsDaemonPidAsync(8881, {
      signalCheck: () => 'alive',
      runCimScript: async (script) => {
        seenScript = script;
        return { error: null, stdout: '' };
      },
      runTasklist: async () => ({
        error: null,
        stdout: '"kiro.exe","8881","Console","1","40,000 K"\r\n',
      }),
    });
    expect(seenScript).toContain('ManagementObjectSearcher');
    expect(seenScript).toContain("LanguageMode -eq 'FullLanguage'");
    expect(seenScript).not.toContain('Get-CimInstance');
    expect(seenScript).not.toContain('-ErrorAction SilentlyContinue');
    expect(seenScript).not.toContain('chcp');
    expect(emptyAliveKiro).toBe(true);

    // 1b. WF1 encoded .NET WMI output parses Woodfish daemon and null CommandLine accurately.
    const b64 = (s: string): string => `b64:${Buffer.from(s, 'utf8').toString('base64')}`;
    expect(
      await verifyWindowsDaemonPidAsync(8880, {
        signalCheck: () => 'alive',
        runCimScript: async () => ({
          error: null,
          stdout: [
            'WF1',
            '8880',
            b64('woodfish.exe'),
            b64("C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe"),
            b64("C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe codex daemon"),
          ].join('\t'),
        }),
      })
    ).toBe(true);

    // 2. CIM error falling back to tasklist detects obvious non-candidate PID reuse (svchost.exe).
    const cimErrReused = await verifyWindowsDaemonPidAsync(8882, {
      signalCheck: () => 'alive',
      runCimScript: async () => ({ error: new Error('WMI down'), stdout: '' }),
      runTasklist: async () => ({
        error: null,
        stdout: '"svchost.exe","8882","Services","0","12,000 K"\r\n',
      }),
    });
    expect(cimErrReused).toBe(false);

    // 3. Empty CIM stdout when process genuinely exited -> returns false.
    const emptyExited = await verifyWindowsDaemonPidAsync(8883, {
      signalCheck: () => 'not-found',
      runCimScript: async () => ({ error: null, stdout: '' }),
    });
    expect(emptyExited).toBe(false);

    // 4. Null CommandLine with candidate Name (kiro.exe) stays conservative (true); svchost.exe returns false.
    expect(
      await verifyWindowsDaemonPidAsync(8884, {
        signalCheck: () => 'alive',
        runCimScript: async () => ({
          error: null,
          stdout: JSON.stringify({ Name: 'kiro.exe', ExecutablePath: null, CommandLine: null }),
        }),
      })
    ).toBe(true);
    expect(
      await verifyWindowsDaemonPidAsync(8885, {
        signalCheck: () => 'alive',
        runCimScript: async () => ({
          error: null,
          stdout: JSON.stringify({ Name: 'svchost.exe', ExecutablePath: null, CommandLine: null }),
        }),
      })
    ).toBe(false);
  });

  it('restarts the daemon task when gone, self-PID, corrupted, or reused by another process', async () => {
    const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-run-'));
    const env = { WOODFISH_RUNTIME_DIR: runtime };
    const start = jest.fn();
    expect(restartCodexDaemonIfStopped(env, start, 'win32', () => true)).toBe(false);
    fs.writeFileSync(path.join(runtime, 'woodfish.cmd'), '');

    // Verified live daemon (distinct PID such as process.ppid) -> do not restart.
    const otherLivePid = process.ppid && process.ppid !== process.pid ? process.ppid : null;
    if (otherLivePid !== null) {
      fs.writeFileSync(
        path.join(runtime, 'codex-daemon.json'),
        JSON.stringify({ pid: otherLivePid })
      );
      expect(restartCodexDaemonIfStopped(env, start, 'win32', () => true)).toBe(false);
      // Same live PID fails identity verification (reused by unrelated process) -> restart.
      expect(restartCodexDaemonIfStopped(env, start, 'win32', () => false)).toBe(true);
      expect(start).toHaveBeenCalledTimes(1);
      // Async verification discovering PID reuse triggers restart without blocking.
      expect(restartCodexDaemonIfStopped(env, start, 'win32', () => Promise.resolve(false))).toBe(
        false
      );
      await new Promise((resolve) => setImmediate(resolve));
      expect(start).toHaveBeenCalledTimes(2);
      // Rejected async verification must be swallowed safely without unhandled rejection or restart (P2-2).
      expect(
        restartCodexDaemonIfStopped(env, start, 'win32', () =>
          Promise.reject(new Error('probe boom'))
        )
      ).toBe(false);
      await new Promise((resolve) => setImmediate(resolve));
      expect(start).toHaveBeenCalledTimes(2);
    }

    // State pointing at current editor PID or corrupted JSON -> restart immediately.
    const beforeSelf = start.mock.calls.length;
    fs.writeFileSync(path.join(runtime, 'codex-daemon.json'), JSON.stringify({ pid: process.pid }));
    expect(restartCodexDaemonIfStopped(env, start, 'win32', () => true)).toBe(true);
    fs.writeFileSync(path.join(runtime, 'codex-daemon.json'), '{ corrupted');
    expect(restartCodexDaemonIfStopped(env, start, 'win32', () => true)).toBe(true);
    fs.rmSync(path.join(runtime, 'codex-daemon.json'));
    expect(restartCodexDaemonIfStopped(env, start, 'win32', () => true)).toBe(true);
    expect(restartCodexDaemonIfStopped(env, start, 'darwin', () => true)).toBe(false);
    expect(start).toHaveBeenCalledTimes(beforeSelf + 3);
    fs.rmSync(runtime, { recursive: true, force: true });
  });

  (process.platform === 'win32' ? it : it.skip)(
    'verifyWindowsDaemonPidAsync executes cleanly under CP936 PowerShell ConstrainedLanguage mode',
    async () => {
      let tasklistCalled = false;
      const result = await verifyWindowsDaemonPidAsync(process.pid, {
        runCimScript: async (script) => {
          const tmp = path.join(os.tmpdir(), `woodfish-ext-clm-${process.pid}.ps1`);
          const outFile = path.join(os.tmpdir(), `woodfish-ext-clm-${process.pid}.out.txt`);
          fs.writeFileSync(
            tmp,
            `\uFEFF$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n${wrapWindowsProbeScript(script, outFile)}`,
            'utf8'
          );
          try {
            const stdout = execFileSync(
              'cmd.exe',
              [
                '/d',
                '/c',
                `chcp 936 >nul && powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ${tmp}`,
              ],
              {
                encoding: 'utf8',
                windowsHide: true,
                timeout: 15000,
                env: { ...process.env, __PSLockdownPolicy: '4' },
              }
            );
            const finalOut = fs.existsSync(outFile)
              ? fs.readFileSync(outFile, 'utf8').replace(/^\uFEFF/, '')
              : stdout;
            return { error: null, stdout: finalOut };
          } catch (error) {
            return { error: error as Error, stdout: '' };
          } finally {
            fs.rmSync(tmp, { force: true });
            fs.rmSync(outFile, { force: true });
          }
        },
        runTasklist: async () => {
          tasklistCalled = true;
          return { error: null, stdout: '' };
        },
      });
      expect(tasklistCalled).toBe(false);
      expect(result).toBe(false);
    }
  );
});
