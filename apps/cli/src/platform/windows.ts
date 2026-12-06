import { spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  PowerShellRunner,
  psQuote,
  runPowerShell,
  runPowerShellJson,
  writePowerShellScript,
} from './powershell';
import {
  AutostartCommand,
  CodexDiscovery,
  CodexInstallation,
  CodexPlatform,
  CodexProcess,
  CodexRuntimeState,
  PlatformError,
} from './types';

const CODEX_PACKAGE_NAMES = ['OpenAI.Codex', 'OpenAI.CodexBeta'];
const CLASSIC_PACKAGE_NAME = 'OpenAI.ChatGPT-Desktop';
const PUBLISHER_ID = '2p2nqsd0c76g0';
const INSTALL_HINT =
  '请安装 OpenAI 官网的 ChatGPT（含 Codex）：可用 Microsoft Store（9PLM9XGG6VKS）或官方离线 MSIX。';
const DEBUG_PORT_ARGUMENT = /--remote-debugging-port=(\d{2,5})(?:\s|"|$)/;
const UNSAFE_CMD_CHARACTERS = /["%^&|<>!\r\n]/;
const PROGRAMS_FOLDER = "[Environment]::GetFolderPath('Programs')";

export const AUTOSTART_TASK_PATH = '\\Woodfish\\';
export const AUTOSTART_TASK_NAME = 'Woodfish Codex';

interface AppxRecord {
  Name: string;
  PackageFamilyName: string;
  Version: string;
  InstallLocation: string;
  Executable: string | null;
  AppId: string | null;
}

interface ProcessRecord {
  ProcessId: number;
  ExecutablePath: string | null;
  CommandLine: string | null;
  AgeSeconds?: number | null;
}

const asArray = <T>(value: T | T[] | null): T[] =>
  value === null ? [] : Array.isArray(value) ? value : [value];

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function pickInstallation(records: readonly AppxRecord[]): CodexDiscovery {
  const codex = records.filter((r) => CODEX_PACKAGE_NAMES.includes(r.Name));
  const sorted = codex
    .filter((r) => r.PackageFamilyName === `${r.Name}_${PUBLISHER_ID}`)
    .sort(
      (a, b) =>
        CODEX_PACKAGE_NAMES.indexOf(a.Name) - CODEX_PACKAGE_NAMES.indexOf(b.Name) ||
        compareVersions(b.Version, a.Version)
    );
  for (const r of sorted) {
    if (r.InstallLocation && r.Executable && r.AppId) {
      return {
        installation: {
          name: r.Name,
          familyName: r.PackageFamilyName,
          version: r.Version,
          installLocation: r.InstallLocation,
          executable: path.win32.join(r.InstallLocation, r.Executable),
          appId: r.AppId,
        },
      };
    }
  }
  return {
    installation: null,
    problem:
      (codex.length
        ? '发现 Codex 安装包，但它不是受支持的 OpenAI 包，或缺少可启动的 Codex 入口。'
        : records.some((r) => r.Name === CLASSIC_PACKAGE_NAME)
          ? '检测到 ChatGPT Classic（旧版 Windows 应用），它不是带 Codex 工作区的 Electron 客户端。'
          : '当前 Windows 用户未注册 Codex 桌面版的 MSIX。浏览器/PWA、命令行版和解包版没有 Woodfish 所需的桌面应用包身份。') +
      INSTALL_HINT,
  };
}

export function summarizeProcesses(
  installation: CodexInstallation,
  records: readonly ProcessRecord[]
): CodexRuntimeState {
  const exe = installation.executable.toLowerCase();
  const own = records.filter((r) => r.ExecutablePath?.toLowerCase() === exe);
  const mainRec = own.find((r) => !(r.CommandLine ?? '').includes('--type='));
  const main: CodexProcess | null = mainRec
    ? {
        pid: mainRec.ProcessId,
        commandLine: mainRec.CommandLine ?? '',
        ageSeconds: typeof mainRec.AgeSeconds === 'number' ? mainRec.AgeSeconds : null,
      }
    : null;
  const match = main ? DEBUG_PORT_ARGUMENT.exec(main.commandLine) : null;
  const port = match ? Number(match[1]) : null;
  return {
    main,
    processCount: own.length,
    debugPort: port !== null && port > 0 && port < 65536 ? port : null,
  };
}

export function buildLaunchWrapper(executable: string, port: number): string {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new PlatformError(`端口无效：${port}`);
  }
  if (UNSAFE_CMD_CHARACTERS.test(executable) || !/^[A-Za-z]:\\/.test(executable)) {
    throw new PlatformError(`Codex 路径包含不安全的字符，已拒绝启动：${executable}`);
  }
  return `@echo off\r\nstart "" /b "${executable}" --remote-debugging-port=${port} --remote-allow-origins=http://127.0.0.1:${port}\r\n`;
}

export function buildLaunchScript(installation: CodexInstallation, wrapperPath: string): string {
  if (UNSAFE_CMD_CHARACTERS.test(wrapperPath)) {
    throw new PlatformError(`临时脚本路径包含不安全的字符：${wrapperPath}`);
  }
  return [
    'Invoke-CommandInDesktopPackage',
    `  -PackageFamilyName ${psQuote(installation.familyName)}`,
    `  -AppId ${psQuote(installation.appId)}`,
    "  -Command 'cmd.exe'",
    `  -Args ${psQuote(`/d /c "${wrapperPath}"`)}`,
    '  -PreventBreakaway',
  ].join(' `\n');
}

export const buildDeelevatedRelay = (): string =>
  '@echo off\r\npowershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dpn0.ps1"\r\n';

export function buildAutostartArguments(args: readonly string[]): string {
  for (const arg of args) {
    if (arg.includes('"') || /[\r\n]/.test(arg)) {
      throw new PlatformError(`自启命令包含不安全的字符：${arg}`);
    }
  }
  return args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ');
}

export function buildAutostartScript(command: AutostartCommand): string {
  return [
    `$action = New-ScheduledTaskAction -Execute ${psQuote(command.execute)} -Argument ${psQuote(buildAutostartArguments(command.args))}`,
    '$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name',
    '$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user',
    '$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited',
    '$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)',
    `Register-ScheduledTask -TaskPath ${psQuote(AUTOSTART_TASK_PATH)} -TaskName ${psQuote(AUTOSTART_TASK_NAME)} -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description ${psQuote('Woodfish：让 Codex 桌面端的配色与效果在重启、更新后自动恢复')} -Force | Out-Null`,
    `Start-ScheduledTask -TaskPath ${psQuote(AUTOSTART_TASK_PATH)} -TaskName ${psQuote(AUTOSTART_TASK_NAME)}`,
  ].join('\n');
}

export interface WindowsPlatformOptions {
  runner?: PowerShellRunner;
  runtimeDir: string;
  localAppData?: string;
}

export function createWindowsPlatform(options: WindowsPlatformOptions): CodexPlatform {
  const runner = options.runner ?? runPowerShell;
  let elevated: boolean | undefined;

  return {
    name: 'windows',
    discover(): CodexDiscovery {
      const names = [...CODEX_PACKAGE_NAMES, CLASSIC_PACKAGE_NAME].map(psQuote).join(',');
      const records = runPowerShellJson<AppxRecord | AppxRecord[]>(
        runner,
        [
          `$packages = @(${names} | ForEach-Object { Get-AppxPackage -Name $_ })`,
          '$packages | ForEach-Object {',
          '  $package = $_; $app = $null',
          `  if ($package.Name -ne ${psQuote(CLASSIC_PACKAGE_NAME)} -and $package.InstallLocation) {`,
          '    $apps = (Get-AppxPackageManifest -Package $package.PackageFullName).Package.Applications.Application',
          "    $app = $apps | Where-Object { $_.EntryPoint -eq 'Windows.FullTrustApplication' -and $_.Executable -and [IO.Path]::GetFileName($_.Executable) -eq 'ChatGPT.exe' } | Select-Object -First 1",
          '  }',
          '  [pscustomobject]@{ Name = $package.Name; PackageFamilyName = $package.PackageFamilyName; Version = $package.Version.ToString(); InstallLocation = $package.InstallLocation; Executable = $app.Executable; AppId = $app.Id }',
          '} | ConvertTo-Json -Compress',
        ].join('\n')
      );
      return pickInstallation(asArray(records));
    },

    inspect(installation: CodexInstallation): CodexRuntimeState {
      return summarizeProcesses(
        installation,
        asArray(
          runPowerShellJson<ProcessRecord | ProcessRecord[]>(
            runner,
            "Get-CimInstance Win32_Process -Filter \"Name='ChatGPT.exe'\" | Select-Object ProcessId, ExecutablePath, CommandLine, @{n='AgeSeconds';e={[int]((Get-Date) - $_.CreationDate).TotalSeconds}} | ConvertTo-Json -Compress"
          )
        )
      );
    },

    isRunning(): boolean {
      const r = spawnSync(
        'tasklist.exe',
        ['/FI', 'IMAGENAME eq ChatGPT.exe', '/NH', '/FO', 'CSV'],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 10000,
        }
      );
      return /"ChatGPT\.exe"/i.test(r.stdout ?? '');
    },

    launchWithPort(installation: CodexInstallation, port: number): void {
      const runDir = path.join(options.runtimeDir, 'run');
      fs.mkdirSync(runDir, { recursive: true });
      const id = randomBytes(8).toString('hex');
      const wrapperPath = path.join(runDir, `launch-${id}.cmd`);
      const relayPath = path.join(runDir, `relay-${id}.cmd`);
      const relayScriptPath = path.join(runDir, `relay-${id}.ps1`);
      const script = buildLaunchScript(installation, wrapperPath);
      try {
        fs.writeFileSync(wrapperPath, buildLaunchWrapper(installation.executable, port), 'ascii');
        if (this.isElevated()) {
          writePowerShellScript(relayScriptPath, script);
          fs.writeFileSync(relayPath, buildDeelevatedRelay(), 'ascii');
          runner(
            `Start-Process -FilePath 'explorer.exe' -ArgumentList ${psQuote(`"${relayPath}"`)}`
          );
        } else {
          runner(script);
        }
      } finally {
        setTimeout(() => {
          for (const f of [wrapperPath, relayPath, relayScriptPath]) fs.rmSync(f, { force: true });
        }, 20000).unref();
      }
    },

    launchNormal(installation: CodexInstallation): void {
      runner(
        `Start-Process -FilePath 'explorer.exe' -ArgumentList ${psQuote(`shell:AppsFolder\\${installation.familyName}!${installation.appId}`)}`
      );
    },

    stop(_installation: CodexInstallation, state: CodexRuntimeState): void {
      if (!state.main) return;
      spawnSync('taskkill.exe', ['/PID', String(state.main.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 15000,
      });
    },

    isElevated(): boolean {
      elevated ??=
        runner(
          '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
        ).toLowerCase() === 'true';
      return elevated;
    },

    createShortcut(name: string, target: string, args: readonly string[]): string {
      const quotedArgs = args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
      return runner(
        [
          `$link = Join-Path (${PROGRAMS_FOLDER}) ${psQuote(`${name}.lnk`)}`,
          '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)',
          `$s.TargetPath = ${psQuote(target)}; $s.Arguments = ${psQuote(quotedArgs)}; $s.WindowStyle = 7; $s.Description = ${psQuote('用 Woodfish 效果启动 Codex')}; $s.Save()`,
          'Write-Output $link',
        ].join('\n')
      );
    },

    removeShortcut(name: string): boolean {
      return runner(
        `$link = Join-Path (${PROGRAMS_FOLDER}) ${psQuote(`${name}.lnk`)}\nif (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link -Force; 'removed' }`
      ).includes('removed');
    },

    userDataDir(installation: CodexInstallation): string | null {
      const localAppData = options.localAppData ?? process.env.LOCALAPPDATA;
      return localAppData
        ? path.win32.join(
            localAppData,
            'Packages',
            installation.familyName,
            'LocalCache',
            'Roaming',
            'Codex'
          )
        : null;
    },

    installAutostart(command: AutostartCommand): void {
      runner(buildAutostartScript(command));
    },

    removeAutostart(): boolean {
      return runner(
        [
          `$task = Get-ScheduledTask -TaskPath ${psQuote(AUTOSTART_TASK_PATH)} -TaskName ${psQuote(AUTOSTART_TASK_NAME)} -ErrorAction SilentlyContinue`,
          "if ($task) { $task | Stop-ScheduledTask -ErrorAction SilentlyContinue; $task | Unregister-ScheduledTask -Confirm:$false; 'removed' }",
          "$service = New-Object -ComObject Schedule.Service; $service.Connect(); try { $service.GetFolder('\\').DeleteFolder('Woodfish', 0) } catch { }",
          'exit 0',
        ].join('\n')
      ).includes('removed');
    },

    readAutostart(): string | null {
      const output = runner(
        [
          `$task = Get-ScheduledTask -TaskPath ${psQuote(AUTOSTART_TASK_PATH)} -TaskName ${psQuote(AUTOSTART_TASK_NAME)} -ErrorAction SilentlyContinue`,
          'if ($task) { $task.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments)" } }',
          'exit 0',
        ].join('\n')
      );
      return output === '' ? null : output;
    },
  };
}
