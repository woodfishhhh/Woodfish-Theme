import { spawn, spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { prepareScript, psQuote, runPowerShell, runPowerShellJson } from '../platform/powershell';
import { probeWindowsProcess } from '../platform/processIdentity';
import {
  buildAutostartArguments,
  buildAutostartScript,
  buildLaunchScript,
  buildLaunchWrapper,
  buildWindowsShortcutBytes,
  collectStopPids,
  createWindowsPlatform,
  pickInstallation,
  summarizeProcesses,
} from '../platform/windows';

const INSTALL = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1013.3656.0_x64__2p2nqsd0c76g0';
const installation = {
  name: 'OpenAI.Codex',
  familyName: 'OpenAI.Codex_2p2nqsd0c76g0',
  version: '26.1013.3656.0',
  installLocation: INSTALL,
  executable: `${INSTALL}\\app\\ChatGPT.exe`,
  appId: 'App',
};

const store = {
  Name: installation.name,
  PackageFamilyName: installation.familyName,
  Version: installation.version,
  InstallLocation: INSTALL,
  Executable: 'app/ChatGPT.exe',
  AppId: 'App',
};
const offline = {
  ...store,
  Version: '26.1111.2228.0',
  InstallLocation: String.raw`D:\WindowsApps\OpenAI.Codex_26.1111.2228.0_arm64__2p2nqsd0c76g0`,
};
const classic = {
  ...store,
  Name: 'OpenAI.ChatGPT-Desktop',
  PackageFamilyName: 'OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0',
  Executable: null,
  AppId: null,
};

describe('PowerShell helpers', () => {
  it('quotes single-quoted literals', () => {
    expect(psQuote("it's")).toBe("'it''s'");
  });

  it('parses JSON output and treats empty output as null', () => {
    expect(runPowerShellJson(() => '{"a":1}', 'x')).toEqual({ a: 1 });
    expect(runPowerShellJson(() => '', 'x')).toBeNull();
    expect(() => runPowerShellJson(() => 'oops', 'x')).toThrow('不是 JSON');
  });

  it('guards Console.OutputEncoding behind FullLanguage mode without chcp', () => {
    const wrapped = prepareScript("Write-Output 'ok'", 'C:\\tmp\\out.txt');
    expect(wrapped).toContain(
      "if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage')"
    );
    expect(wrapped).toContain(
      '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)'
    );
    expect(wrapped).toContain("Set-Content -LiteralPath 'C:\\tmp\\out.txt'");
    expect(wrapped).not.toContain('chcp');
  });
});

describe('package discovery', () => {
  it('prefers stable Codex, then the newest version, regardless of the install drive', () => {
    const beta = {
      ...offline,
      Name: 'OpenAI.CodexBeta',
      PackageFamilyName: 'OpenAI.CodexBeta_2p2nqsd0c76g0',
      Version: '27.0.0.0',
    };
    const picked = pickInstallation([classic, beta, store, offline]).installation;
    expect(picked?.name).toBe('OpenAI.Codex');
    expect(picked?.version).toBe(offline.Version);
    expect(picked?.executable).toBe(`${offline.InstallLocation}\\app\\ChatGPT.exe`);
    expect(pickInstallation([{ ...offline, AppId: null }, store]).installation).toEqual(
      installation
    );
  });

  it('distinguishes Classic, unregistered apps, and packages with no supported entry or publisher', () => {
    expect(pickInstallation([classic]).problem).toContain('ChatGPT Classic');
    expect(pickInstallation([]).problem).toContain('未注册');
    expect(pickInstallation([{ ...store, Executable: null }]).problem).toContain('缺少可启动');
    expect(
      pickInstallation([{ ...store, PackageFamilyName: 'OpenAI.Codex_other' }]).problem
    ).toContain('不是受支持');
  });

  it('queries current-user Appx registration and uses the manifest entry', () => {
    const scripts: string[] = [];
    const platform = createWindowsPlatform({
      runtimeDir: 'C:\\tmp',
      runner: (script) => {
        scripts.push(script);
        return JSON.stringify({
          ...offline,
          AppId: 'ActualEntry',
          Executable: 'desktop/ChatGPT.exe',
        });
      },
    });
    expect(platform.discover().installation).toMatchObject({
      appId: 'ActualEntry',
      executable: `${offline.InstallLocation}\\desktop\\ChatGPT.exe`,
    });
    expect(scripts[0]).toContain('ForEach-Object { Get-AppxPackage -Name $_ }');
    expect(scripts[0]).toContain('Get-AppxPackageManifest');
  });
});

describe('process inspection', () => {
  it('finds the main process and its debugging port, ignoring other apps', () => {
    const state = summarizeProcesses(installation, [
      {
        ProcessId: 10,
        ExecutablePath: installation.executable,
        CommandLine: `"${installation.executable}" --remote-debugging-port=24680 --remote-allow-origins=http://127.0.0.1:24680`,
      },
      {
        ProcessId: 11,
        ExecutablePath: installation.executable,
        CommandLine: `"${installation.executable}" --type=renderer`,
      },
      { ProcessId: 12, ExecutablePath: 'C:\\Other\\ChatGPT.exe', CommandLine: 'ChatGPT.exe' },
      {
        ProcessId: 13,
        ExecutablePath: `${INSTALL}-other\\app\\ChatGPT.exe`,
        CommandLine: 'ChatGPT.exe',
      },
    ]);
    expect(state.main?.pid).toBe(10);
    expect(state.pids).toEqual([10, 11]);
    expect(state.processCount).toBe(2);
    expect(state.debugPort).toBe(24680);
  });

  it('reports no port for a normal launch', () => {
    const state = summarizeProcesses(installation, [
      {
        ProcessId: 10,
        ExecutablePath: installation.executable,
        CommandLine: `"${installation.executable}"`,
      },
    ]);
    expect(state.debugPort).toBeNull();
  });
});

describe('launching from an elevated shell', () => {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-relay-'));
  afterAll(() => fs.rmSync(runtimeDir, { recursive: true, force: true }));

  it('hands the package launch to the desktop shell through a relay', () => {
    const scripts: string[] = [];
    const platform = createWindowsPlatform({
      runtimeDir,
      runner: (script) => {
        scripts.push(script);
        return script.includes('IsInRole') ? 'True' : '';
      },
    });
    platform.launchWithPort(installation, 24680);
    expect(scripts.some((script) => script.includes('Invoke-CommandInDesktopPackage'))).toBe(false);
    const relayCall = scripts.find((script) => script.includes("-FilePath 'explorer.exe'"));
    expect(relayCall).toMatch(/relay-[0-9a-f]{16}\.cmd/);
    const run = path.join(runtimeDir, 'run');
    const batch =
      fs.readdirSync(run).find((file) => file.startsWith('relay-') && file.endsWith('.cmd')) ?? '';
    const relay = fs.readFileSync(path.join(run, batch), 'ascii');
    expect(relay).toContain('-WindowStyle Hidden -File "%~dpn0.ps1"');
    expect(relay).not.toContain('-EncodedCommand');
    const script = fs.readFileSync(path.join(run, batch.replace(/\.cmd$/, '.ps1')), 'utf8');
    expect(script.startsWith('\uFEFF')).toBe(true);
    expect(script).toContain('Invoke-CommandInDesktopPackage');
    expect(script).toContain('try {');
    expect(script).toContain('catch {');
    const errMatch = /Set-Content -LiteralPath '([^']+)'/.exec(script);
    expect(errMatch).not.toBeNull();
    fs.writeFileSync(errMatch![1], '\uFEFFrelay boom\r\n', 'utf8');
    expect(platform.lastLaunchError?.()).toBe('relay boom');
  });
});

describe('autostart task', () => {
  it('quotes paths with spaces and refuses quotes or line breaks', () => {
    expect(
      buildAutostartArguments(['--headless', String.raw`C:\Program Files\n.exe`, 'codex'])
    ).toBe(String.raw`--headless "C:\Program Files\n.exe" codex`);
    expect(() => buildAutostartArguments(['a"b'])).toThrow('不安全');
    expect(() => buildAutostartArguments(['a\nb'])).toThrow('不安全');
  });

  it('runs at logon for the current user with normal rights and no time limit', () => {
    const script = buildAutostartScript({ execute: 'conhost.exe', args: ['--headless', 'node'] });
    expect(script).toContain('-AtLogOn -User $user');
    expect(script).toContain('-LogonType Interactive -RunLevel Limited');
    expect(script).toContain('-ExecutionTimeLimit ([TimeSpan]::Zero)');
    expect(script).toContain("-TaskPath '\\Woodfish\\' -TaskName 'Woodfish Codex'");
    expect(script).toContain('Start-ScheduledTask');
  });

  it('reads the age of the Codex main process', () => {
    const state = summarizeProcesses(installation, [
      {
        ProcessId: 10,
        ExecutablePath: `${INSTALL}\\app\\ChatGPT.exe`,
        CommandLine: '"ChatGPT.exe"',
        AgeSeconds: 12,
      },
    ]);
    expect(state.main?.ageSeconds).toBe(12);
  });
});

describe('stopping', () => {
  it('ends Codex without a PowerShell round trip and asks about elevation once', () => {
    const scripts: string[] = [];
    const platform = createWindowsPlatform({
      runtimeDir: String.raw`C:\tmp`,
      runner: (script) => {
        scripts.push(script);
        return '';
      },
    });
    platform.stop(installation, {
      main: { pid: 42, commandLine: '', ageSeconds: null },
      processCount: 3,
      debugPort: null,
    });
    expect(scripts).toEqual([]);
    platform.isElevated();
    platform.isElevated();
    expect(scripts).toHaveLength(1);
  });

  it('orders the main PID first and deduplicates remaining matching PIDs for stop', () => {
    expect(
      collectStopPids({
        main: { pid: 100, commandLine: '', ageSeconds: null },
        pids: [101, 100, 102, 101],
        processCount: 3,
        debugPort: null,
      })
    ).toEqual([100, 101, 102]);
    expect(
      collectStopPids({
        main: null,
        pids: [201, 202, 201],
        processCount: 2,
        debugPort: null,
      })
    ).toEqual([201, 202]);
  });
});

describe('launching', () => {
  it.each([
    ['Store', store],
    ['offline MSIX', offline],
  ])('%s uses the registered entry and the same profile', (_channel, record) => {
    const installed = pickInstallation([record]).installation;
    if (!installed) throw new Error('expected an installation');
    const script = buildLaunchScript(installed, String.raw`C:\run\launch-ab.cmd`);
    expect(script).toContain(`-PackageFamilyName '${record.PackageFamilyName}'`);
    expect(script).toContain("-AppId 'App'");
    expect(buildLaunchWrapper(installed.executable, 24680)).toContain(
      `"${installed.executable}" --remote-debugging-port=24680 --remote-debugging-address=127.0.0.1 --remote-allow-origins=http://127.0.0.1:24680`
    );
    const runner = jest.fn(() => '');
    const platform = createWindowsPlatform({
      runtimeDir: String.raw`C:\run`,
      localAppData: String.raw`C:\Users\me\AppData\Local`,
      runner,
    });
    platform.launchNormal(installed);
    expect(runner).toHaveBeenCalledWith(
      `Start-Process -FilePath 'explorer.exe' -ArgumentList 'shell:AppsFolder\\${record.PackageFamilyName}!App'`
    );
    expect(platform.userDataDir(installed)).toBe(
      String.raw`C:\Users\me\AppData\Local\Packages\OpenAI.Codex_2p2nqsd0c76g0\LocalCache\Roaming\Codex`
    );
  });

  it('writes a wrapper that binds the port to loopback origins only', () => {
    expect(buildLaunchWrapper(installation.executable, 24680)).toBe(
      `@echo off\r\nstart "" /b "${installation.executable}" --remote-debugging-port=24680 --remote-debugging-address=127.0.0.1 --remote-allow-origins=http://127.0.0.1:24680\r\n`
    );
    expect(buildLaunchWrapper(installation.executable, 24680, true)).toContain(
      ' --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion\r\n'
    );
  });

  it('rejects unsafe paths and ports', () => {
    expect(() => buildLaunchWrapper('C:\\a&calc\\ChatGPT.exe', 24680)).toThrow('不安全');
    expect(() => buildLaunchWrapper('\\\\server\\share\\ChatGPT.exe', 24680)).toThrow('不安全');
    expect(() => buildLaunchWrapper(installation.executable, 80)).toThrow('端口无效');
    expect(() => buildLaunchWrapper(installation.executable, 1.5)).toThrow('端口无效');
  });

  it('runs the package wrapper headlessly with breakaway prevented', () => {
    const script = buildLaunchScript(
      installation,
      'C:\\Users\\me\\AppData\\Local\\Woodfish\\run\\launch-ab.cmd'
    );
    expect(script).toContain("-PackageFamilyName 'OpenAI.Codex_2p2nqsd0c76g0'");
    expect(script).toContain("-AppId 'App'");
    expect(script).toContain("-Command 'conhost.exe'");
    expect(script).toContain(
      '-Args \'--headless cmd.exe /d /c "C:\\Users\\me\\AppData\\Local\\Woodfish\\run\\launch-ab.cmd"\''
    );
    expect(script).toContain('-PreventBreakaway');
  });
});

const onWindows = process.platform === 'win32' ? describe : describe.skip;

onWindows('generated PowerShell is syntactically valid', () => {
  function parseErrors(script: string): string[] {
    const check = [
      '$errors = $null',
      '$tokens = $null',
      `$null = [System.Management.Automation.Language.Parser]::ParseInput([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(${psQuote(
        Buffer.from(script, 'utf8').toString('base64')
      )})), [ref]$tokens, [ref]$errors)`,
      '$errors | ForEach-Object { $_.Message } | ConvertTo-Json -Compress',
    ].join('\n');
    const output = runPowerShell(check);
    if (output === '') {
      return [];
    }
    const parsed = JSON.parse(output) as string | string[];
    return Array.isArray(parsed) ? parsed : [parsed];
  }

  it('parses every script the Windows platform runs', () => {
    const scripts: string[] = [];
    const platform = createWindowsPlatform({
      runtimeDir: String.raw`C:\tmp`,
      runner: (script) => {
        scripts.push(script);
        if (script.includes('Get-AppxPackage')) {
          return JSON.stringify(store);
        }
        if (script.includes('IsInRole')) {
          return 'False';
        }
        return '';
      },
    });
    platform.discover();
    platform.inspect(installation);
    platform.isElevated();
    platform.launchNormal(installation);
    platform.stop(installation, {
      main: { pid: 42, commandLine: '', ageSeconds: null },
      processCount: 1,
      debugPort: null,
    });
    platform.createShortcut('Woodfish Codex', String.raw`C:\node.exe`, [
      String.raw`C:\w f\woodfish.js`,
      'codex',
      'launch',
    ]);
    platform.installAutostart({
      execute: 'conhost.exe',
      args: ['--headless', String.raw`C:\Program Files\nodejs\node.exe`, 'codex', 'daemon'],
    });
    platform.removeShortcut('Woodfish Codex');
    platform.removeAutostart();
    platform.readAutostart();
    scripts.push(
      buildLaunchScript(
        installation,
        String.raw`C:\Users\me\AppData\Local\Woodfish\run\launch-ab.cmd`
      )
    );
    expect(scripts.length).toBe(10);
    for (const script of scripts) {
      expect({ script, errors: parseErrors(prepareScript(script)) }).toEqual({
        script,
        errors: [],
      });
    }
  });
});

onWindows('stopping a real process tree', () => {
  it('ends the tree without a terminating error, even when run twice', async () => {
    const child = spawn('cmd.exe', ['/d', '/c', 'ping -n 30 127.0.0.1 >nul'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    const pid = child.pid ?? 0;
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const platform = createWindowsPlatform({ runtimeDir: String.raw`C:\tmp` });
    const state = {
      main: { pid, commandLine: '', ageSeconds: null },
      processCount: 2,
      debugPort: null,
    };
    expect(() => platform.stop(installation, state)).not.toThrow();
    await exited;
    expect(() => platform.stop(installation, state)).not.toThrow();
  });
});

onWindows('PowerShell ConstrainedLanguage mode compatibility', () => {
  const runInConstrainedLanguage = (
    script: string,
    options: { timeoutMs?: number; exe?: 'powershell.exe' | 'pwsh.exe'; codepage?: number } = {}
  ): string => {
    const id = `${process.pid}-${randomBytes(6).toString('hex')}`;
    const file = path.join(os.tmpdir(), `woodfish-clm-${id}.ps1`);
    const outFile = path.join(os.tmpdir(), `woodfish-clm-${id}.out.txt`);
    const wrapped = prepareScript(script, outFile);
    // Force ConstrainedLanguage inside the child PowerShell session (and also pass __PSLockdownPolicy=4
    // for hosts/runners that honor it at startup). Once set, PowerShell forbids returning to FullLanguage.
    const clmHeader = "$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'";
    fs.writeFileSync(file, `\uFEFF${clmHeader}\n${wrapped}`, { encoding: 'utf8', flag: 'wx' });
    const exe = options.exe ?? 'powershell.exe';
    const timeoutMs = options.timeoutMs ?? 30000;
    try {
      const result = options.codepage
        ? spawnSync(
            'cmd.exe',
            [
              '/d',
              '/c',
              `chcp ${options.codepage} >nul && ${exe} -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ${file}`,
            ],
            {
              encoding: 'utf8',
              timeout: timeoutMs,
              windowsHide: true,
              env: { ...process.env, __PSLockdownPolicy: '4' },
            }
          )
        : spawnSync(
            exe,
            [
              '-NoLogo',
              '-NoProfile',
              '-NonInteractive',
              '-ExecutionPolicy',
              'Bypass',
              '-File',
              file,
            ],
            {
              encoding: 'utf8',
              timeout: timeoutMs,
              windowsHide: true,
              env: { ...process.env, __PSLockdownPolicy: '4' },
            }
          );
      if (result.error) {
        throw result.error;
      }
      if (result.status !== 0) {
        throw new Error(
          `ConstrainedLanguage script failed (${result.status}): ${(result.stderr || result.stdout || '').trim()}`
        );
      }
      if (fs.existsSync(outFile)) {
        return fs
          .readFileSync(outFile, 'utf8')
          .replace(/^\uFEFF/, '')
          .trim();
      }
      return result.stdout.trim();
    } finally {
      fs.rmSync(file, { force: true });
      fs.rmSync(outFile, { force: true });
    }
  };

  it('confirms ConstrainedLanguage is active and round-trips Chinese paths under real CP936 in PS 5.1 and PS 7', () => {
    const chinesePath = String.raw`C:\Users\张 空间\woodfish.exe`;
    const shells: Array<'powershell.exe' | 'pwsh.exe'> = ['powershell.exe'];
    const pwshCheck = spawnSync(
      'pwsh.exe',
      ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'],
      { encoding: 'utf8', windowsHide: true }
    );
    if (pwshCheck.status === 0) {
      shells.push('pwsh.exe');
    }

    for (const exe of shells) {
      const raw = runInConstrainedLanguage(
        [
          '@{',
          '  Mode = [string]$ExecutionContext.SessionState.LanguageMode',
          '  Errors = $Error.Count',
          '  CodePage = [Console]::OutputEncoding.CodePage',
          `  Path = ${psQuote(chinesePath)}`,
          '} | ConvertTo-Json -Compress',
        ].join('\n'),
        { exe, codepage: 936 }
      );
      const parsed = JSON.parse(raw) as {
        Mode: string;
        Errors: number;
        CodePage: number;
        Path: string;
      };
      expect(parsed).toEqual({
        Mode: 'ConstrainedLanguage',
        Errors: 0,
        CodePage: 936,
        Path: chinesePath,
      });
    }
  });

  it('runs discover, inspect, isElevated, and missing-task checks cleanly in ConstrainedLanguage', () => {
    const platform = createWindowsPlatform({
      runtimeDir: path.join(os.tmpdir(), `woodfish-clm-rt-${process.pid}`),
      runner: (script, timeoutMs) => runInConstrainedLanguage(script, { timeoutMs }),
    });
    expect(() => platform.discover()).not.toThrow();
    expect(() => platform.inspect(installation)).not.toThrow();
    expect(typeof platform.isElevated()).toBe('boolean');

    // Nonexistent scheduled task query/delete under ConstrainedLanguage must exit 0 with no NativeCommandError.
    const missingTask = `\\Woodfish\\Woodfish Codex Missing ${process.pid}-${randomBytes(4).toString('hex')}`;
    const readMissing = runInConstrainedLanguage(
      [
        `$xmlLines = & cmd.exe /d /c ${psQuote(`schtasks.exe /Query /TN "${missingTask}" /XML 2>nul`)}`,
        'if ($LASTEXITCODE -eq 0 -and $xmlLines) { "FOUND" }',
        '$global:LASTEXITCODE = 0',
      ].join('\n')
    );
    expect(readMissing).toBe('');
  });

  it('registers, reads, and deletes a scheduled task using ASCII SID under CP936 ConstrainedLanguage and surfaces schtasks diagnostics', () => {
    const tempTaskPath = '\\Woodfish\\';
    const tempTaskName = `Woodfish Codex CLM Test ${process.pid}-${randomBytes(4).toString('hex')}`;
    const fullTempTask = `${tempTaskPath}${tempTaskName}`;
    const script = buildAutostartScript(
      { execute: 'cmd.exe', args: ['/d', '/c', 'exit 0'] },
      tempTaskPath,
      tempTaskName
    );
    expect(script).toContain('whoami.exe /user /fo csv /nh');
    expect(script).toContain(psQuote(fullTempTask));
    try {
      expect(() => runInConstrainedLanguage(script, { codepage: 936 })).not.toThrow();
      const xmlOutput = runInConstrainedLanguage(
        [
          `$xmlLines = & cmd.exe /d /c ${psQuote(`schtasks.exe /Query /TN "${fullTempTask}" /XML 2>nul`)}`,
          'if ($LASTEXITCODE -eq 0 -and $xmlLines) {',
          '  $xmlLines -join "`n"',
          '}',
          '$global:LASTEXITCODE = 0',
        ].join('\n'),
        { codepage: 936 }
      );
      expect(xmlOutput).toContain('<Command>cmd.exe</Command>');
      expect(xmlOutput).toContain('<Arguments>/d /c "exit 0"</Arguments>');
      expect(xmlOutput).toMatch(/<UserId>S-1-5-[^<]+<\/UserId>/);
    } finally {
      runInConstrainedLanguage(
        [
          `$null = & cmd.exe /d /c ${psQuote(`schtasks.exe /End /TN "${fullTempTask}" 1>nul 2>nul`)}`,
          `$null = & cmd.exe /d /c ${psQuote(`schtasks.exe /Delete /TN "${fullTempTask}" /F 1>nul 2>nul`)}`,
          '$global:LASTEXITCODE = 0',
        ].join('\n')
      );
    }

    const badScript = buildAutostartScript(
      { execute: 'cmd.exe', args: ['/d', '/c', 'exit 0'] },
      '\\Woodfish\\',
      'Invalid:Task*Name?'
    );
    expect(() => runInConstrainedLanguage(badScript)).toThrow(/schtasks create failed \(\d+\): .+/);
  });

  it('builds MS-SHLLINK shortcuts that WScript.Shell COM reads back accurately across ASCII, spaces, Chinese, empty args, and % literals', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-lnk-com-'));
    const cases = [
      {
        name: 'ascii',
        target: String.raw`C:\Windows\System32\cmd.exe`,
        args: '/d /c exit 0',
        workingDir: String.raw`C:\Windows\System32`,
        description: 'Woodfish ASCII',
        iconLocation: String.raw`C:\Windows\System32\cmd.exe,0`,
        expectedTarget: String.raw`C:\Windows\System32\cmd.exe`,
      },
      {
        name: 'spaces',
        target: String.raw`C:\Program Files\nodejs\node.exe`,
        args: '"C:\\a b\\woodfish.js" codex launch --yes',
        workingDir: String.raw`C:\Program Files\nodejs`,
        description: 'Woodfish Spaces',
        iconLocation: String.raw`C:\Program Files\nodejs\node.exe,0`,
        expectedTarget: String.raw`C:\Program Files\nodejs\node.exe`,
      },
      {
        name: 'chinese',
        target: String.raw`C:\Users\张 空间\woodfish.exe`,
        args: 'codex launch --yes',
        workingDir: String.raw`C:\Users\张 空间`,
        description: '用 Woodfish 效果启动 Codex',
        iconLocation: '',
        expectedTarget: String.raw`C:\Users\张 空间\woodfish.exe`,
      },
      {
        name: 'emptyArgs',
        target: String.raw`C:\Tools\woodfish.exe`,
        args: '',
        workingDir: '',
        description: 'Empty Args',
        iconLocation: '',
        expectedTarget: String.raw`C:\Tools\woodfish.exe`,
      },
      {
        name: 'percentLiteral',
        target: String.raw`C:\Users\%TMP%\woodfish.exe`,
        args: '--dir %APPDATA%',
        workingDir: String.raw`C:\Users\%TMP%`,
        description: 'Percent Literal',
        iconLocation: '',
        expectedTarget: String.raw`C:\Users\%TMP%\woodfish.exe`,
      },
      {
        name: 'bareCmd',
        target: 'cmd.exe',
        args: '/d /c "C:\\Users\\张 空间\\woodfish.cmd" codex launch --yes',
        workingDir: '',
        description: 'Bare Cmd',
        iconLocation: '',
        expectedTarget: path.win32.join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32',
          'cmd.exe'
        ),
      },
    ];

    try {
      const readLines: string[] = [
        '$acp = [System.Text.Encoding]::Default.CodePage',
        '$wsh = New-Object -ComObject WScript.Shell',
        '$sh = New-Object -ComObject Shell.Application',
        `$folder = $sh.Namespace(${psQuote(tmpDir)})`,
        '$rows = @()',
      ];
      for (const c of cases) {
        const lnkPath = path.join(tmpDir, `${c.name}.lnk`);
        const bytes = buildWindowsShortcutBytes(c.target, c.args, c.description, {
          workingDir: c.workingDir || undefined,
          iconLocation: c.iconLocation || undefined,
        });

        // Verify pure-ASCII ANSI fields (no GBK/CP936 bytes) and 0xBEEF0004 + LinkInfo(0x24) layout.
        const linkFlags = bytes.readUInt32LE(20);
        expect(linkFlags & 0x01).toBe(0x01); // HasLinkTargetIDList
        expect(linkFlags & 0x02).toBe(0x02); // HasLinkInfo
        expect(linkFlags & 0x80).toBe(0x80); // IsUnicode
        expect(linkFlags & 0x200).toBe(0); // Never HasExpString
        const idListSize = bytes.readUInt16LE(76);
        let itemPos = 78;
        let itemIdx = 0;
        while (itemPos < 78 + idListSize) {
          const itemSize = bytes.readUInt16LE(itemPos);
          if (itemSize === 0) break;
          if (itemIdx >= 2) {
            const ansiEnd = bytes.indexOf(0, itemPos + 14);
            expect(ansiEnd).toBeGreaterThan(itemPos + 14);
            for (const b of bytes.subarray(itemPos + 14, ansiEnd)) {
              expect(b).toBeGreaterThanOrEqual(0x20);
              expect(b).toBeLessThanOrEqual(0x7e);
            }
            const extOffset = bytes.readUInt16LE(itemPos + itemSize - 2);
            expect(bytes.readUInt32LE(itemPos + extOffset + 4)).toBe(0xbeef0004);
          }
          itemPos += itemSize;
          itemIdx += 1;
        }
        const linkInfoPos = 78 + idListSize;
        expect(bytes.readUInt32LE(linkInfoPos + 4)).toBe(0x24);
        const ansiBaseOff = linkInfoPos + bytes.readUInt32LE(linkInfoPos + 16);
        const ansiBaseEnd = bytes.indexOf(0, ansiBaseOff);
        for (const b of bytes.subarray(ansiBaseOff, ansiBaseEnd)) {
          expect(b).toBeGreaterThanOrEqual(0x20);
          expect(b).toBeLessThanOrEqual(0x7e);
        }

        const byteLiteral = Array.from(bytes).join(',');
        runInConstrainedLanguage(
          [
            `$link = ${psQuote(lnkPath)}`,
            `[byte[]]$bytes = @(${byteLiteral})`,
            'Set-Content -LiteralPath $link -Value $bytes -Encoding Byte',
          ].join('\n')
        );
        readLines.push(`$s = $wsh.CreateShortcut(${psQuote(lnkPath)})`);
        readLines.push(`$g = $folder.ParseName(${psQuote(`${c.name}.lnk`)}).GetLink`);
        readLines.push('$iconPath = ""');
        readLines.push('$iconIdx = $g.GetIconLocation([ref]$iconPath)');
        readLines.push(
          `$rows += @{ Name = ${psQuote(c.name)}; Acp = $acp; WshTargetPath = $s.TargetPath; WshArguments = $s.Arguments; WshWorkingDirectory = $s.WorkingDirectory; WshDescription = $s.Description; WshIconLocation = $s.IconLocation; ShellPath = $g.Path; ShellArguments = $g.Arguments; ShellWorkingDirectory = $g.WorkingDirectory; ShellDescription = $g.Description; ShellIcon = "$iconPath,$iconIdx" }`
        );
      }
      readLines.push('$rows | ConvertTo-Json -Compress');
      const actual = JSON.parse(runPowerShell(readLines.join('\n'))) as Array<{
        Name: string;
        Acp: number;
        WshTargetPath: string;
        WshArguments: string;
        WshWorkingDirectory: string;
        WshDescription: string;
        WshIconLocation: string;
        ShellPath: string;
        ShellArguments: string;
        ShellWorkingDirectory: string;
        ShellDescription: string;
        ShellIcon: string;
      }>;
      for (const c of cases) {
        const got = actual.find((row) => row.Name === c.name);
        expect(got).toBeDefined();
        // Shell.Application (IShellLinkW) must preserve full Unicode on every locale (CP1252, CP936, CP65001).
        expect(got?.ShellPath.toLowerCase()).toBe(c.expectedTarget.toLowerCase());
        expect(got?.ShellArguments).toBe(c.args);
        expect(got?.ShellWorkingDirectory).toBe(c.workingDir);
        expect(got?.ShellDescription).toBe(c.description);
        if (c.iconLocation) {
          expect(got?.ShellIcon.toLowerCase()).toBe(c.iconLocation.toLowerCase());
        }

        // wshom.ocx (WScript.Shell) uses IID_IShellLinkA (CP_ACP), so non-ASCII strings only survive
        // through Wsh when the OS active codepage can encode them (936/65001), whereas ASCII fields always match.
        const isPureAscii = (s: string): boolean => /^[\x20-\x7e]*$/.test(s);
        const acpSupportsUnicode = got?.Acp === 65001 || got?.Acp === 936;
        if (acpSupportsUnicode || isPureAscii(c.expectedTarget)) {
          expect(got?.WshTargetPath.toLowerCase()).toBe(c.expectedTarget.toLowerCase());
        }
        if (acpSupportsUnicode || isPureAscii(c.args)) {
          expect(got?.WshArguments).toBe(c.args);
        }
        if (acpSupportsUnicode || isPureAscii(c.workingDir)) {
          expect(got?.WshWorkingDirectory).toBe(c.workingDir);
        }
        if (acpSupportsUnicode || isPureAscii(c.description)) {
          expect(got?.WshDescription).toBe(c.description);
        }
        if (c.iconLocation) {
          expect(got?.WshIconLocation.toLowerCase()).toBe(c.iconLocation.toLowerCase());
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('probes live process identity in ConstrainedLanguage under CP936 without falling back to tasklist', () => {
    let tasklistCalled = false;
    const probed = probeWindowsProcess(process.pid, {
      psRunner: (script, timeoutMs) =>
        runInConstrainedLanguage(script, { timeoutMs, codepage: 936 }),
      tasklist: () => {
        tasklistCalled = true;
        return { status: 0, stdout: '' };
      },
    });
    expect(tasklistCalled).toBe(false);
    expect(probed.status).toBe('found');
    if (probed.status === 'found') {
      expect(probed.info.pid).toBe(process.pid);
      expect(probed.info.executablePath).toBeTruthy();
      expect(probed.info.commandLine).toBeTruthy();
      expect(Number.isFinite(Date.parse(probed.info.createdAt ?? ''))).toBe(true);
    }
  });
});
