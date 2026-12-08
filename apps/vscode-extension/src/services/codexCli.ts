import { execFile } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * The Woodfish CLI for the Codex desktop app (apps/cli), shipped inside the VSIX as
 * out/woodfish.js (scripts/bundle.js). It runs on the editor's own Electron as Node, so
 * nobody needs to install Node.js; the GitHub Release (and later npm) carries the same file.
 */

/** The CLI's exit codes the commands react to (apps/cli/src/commands/context.ts). */
export const CODEX_CLI_EXIT = { ok: 0, consentRequired: 3, confirmRequired: 4 } as const;

export interface CodexCliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Packaged copy first, then the repository build when running from source. */
export function locateCodexCli(extensionPath: string): string | undefined {
  return [
    path.join(extensionPath, 'out', 'woodfish.js'),
    path.resolve(extensionPath, '..', 'cli', 'out', 'woodfish.js'),
  ].find((candidate) => fs.existsSync(candidate));
}

/** Why the CLI cannot run in this editor, or undefined when it can. */
export function codexCliUnsupported(
  host: string,
  platform: NodeJS.Platform = process.platform,
  nodeVersion: string = process.versions.node
): string | undefined {
  if (platform !== 'win32') {
    return 'Woodfish 的 Codex 桌面效果目前只支持 Windows 10 / 11 上的官方 ChatGPT（含 Codex）MSIX';
  }
  if (Number(nodeVersion.split('.')[0]) < 22) {
    return `${host} 自带的 Node.js 是 ${nodeVersion}，Woodfish 的 Codex 工具需要 22 或更高。可以改用 GitHub Release 里的 woodfish.exe（不用装 Node.js）`;
  }
  return undefined;
}

/** Runs the CLI with the editor's executable as Node (ELECTRON_RUN_AS_NODE=1). */
export function runCodexCli(cliPath: string, args: readonly string[]): Promise<CodexCliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cliPath, ...args],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        windowsHide: true,
        timeout: 180000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        resolve({ code, stdout, stderr: stderr || (error && code === 1 ? error.message : '') });
      }
    );
  });
}

/** The last line the CLI wrote to stderr, without its `错误：` prefix. */
export function codexCliError(result: CodexCliResult): string {
  const lines = result.stderr.trim().split(/\r?\n/).filter(Boolean);
  const last = lines.at(-1) ?? result.stdout.trim().split(/\r?\n/).at(-1) ?? '';
  return last.replace(/^错误：/, '') || `退出码 ${result.code}`;
}

const WRAPPER_SHELLS = new Set([
  'conhost.exe',
  'cmd.exe',
  'powershell.exe',
  'pwsh.exe',
  'schtasks.exe',
  'explorer.exe',
]);

function isValidPid(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function checkPidSignal(pid: number): 'alive' | 'not-found' | 'eperm' {
  if (!isValidPid(pid)) {
    return 'not-found';
  }
  try {
    process.kill(pid, 0);
    return 'alive';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM' ? 'eperm' : 'not-found';
  }
}

function tokenizeWinCommandLine(commandLine: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inToken = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (quote === '"') {
      if (ch === '\\' && commandLine[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
    } else if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
    } else if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
    } else {
      current += ch;
      inToken = true;
    }
  }
  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

function baseNameLower(raw: string | null | undefined): string {
  const normalized = (raw ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return (idx >= 0 ? normalized.slice(idx + 1) : normalized).toLowerCase();
}

const FLAGS_WITH_VALUE = new Set([
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
  '-C',
  '--conditions',
  '--env-file',
  '--env-file-if-exists',
]);

/** Matches Woodfish standalone exe or Node/Electron host running `woodfish.js codex daemon`. */
export function isWoodfishDaemonCommandLine(
  executablePath: string | null | undefined,
  commandLine: string | null | undefined
): boolean {
  const tokens = tokenizeWinCommandLine(commandLine ?? '');
  if (tokens.length < 3) {
    return false;
  }
  const exe = baseNameLower(executablePath || tokens[0]);
  if (!exe || WRAPPER_SHELLS.has(exe)) {
    return false;
  }
  if (
    /^woodfish(?:[-._][a-z0-9._-]+)?(?:\.exe)?$/.test(exe) &&
    tokens[1]?.toLowerCase() === 'codex' &&
    tokens[2]?.toLowerCase() === 'daemon'
  ) {
    return true;
  }
  const isScriptToken = (token: string): boolean => {
    const base = baseNameLower(token);
    const normalized = token.replace(/\\/g, '/').toLowerCase();
    return (
      /^woodfish(?:\.(?:js|cjs|mjs))?$/.test(base) ||
      normalized.endsWith('/apps/cli/src/cli.ts') ||
      normalized.endsWith('/apps/cli/out/cli.js')
    );
  };
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === '--') {
      const script = tokens[i + 1];
      return Boolean(
        script &&
        isScriptToken(script) &&
        tokens[i + 2]?.toLowerCase() === 'codex' &&
        tokens[i + 3]?.toLowerCase() === 'daemon'
      );
    }
    if (token === '-e' || token === '--eval' || token === '-p' || token === '--print') {
      return false;
    }
    if (FLAGS_WITH_VALUE.has(token)) {
      i += 1;
      continue;
    }
    if (token.startsWith('-')) {
      continue;
    }
    return (
      isScriptToken(token) &&
      tokens[i + 1]?.toLowerCase() === 'codex' &&
      tokens[i + 2]?.toLowerCase() === 'daemon'
    );
  }
  return false;
}

function verifyWindowsDaemonPidAsync(pid: number): Promise<boolean> {
  if (!isValidPid(pid)) {
    return Promise.resolve(false);
  }
  const scriptFile = path.join(
    os.tmpdir(),
    `woodfish-probe-${process.pid}-${randomBytes(6).toString('hex')}.ps1`
  );
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue`,
    'if ($null -ne $p) {',
    '  [pscustomobject]@{ ExecutablePath = $p.ExecutablePath; CommandLine = $p.CommandLine } | ConvertTo-Json -Compress',
    '}',
  ].join('\n');
  try {
    fs.writeFileSync(scriptFile, `\uFEFF${script}`, { encoding: 'utf8', flag: 'wx' });
  } catch {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptFile,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 8000 },
      (error, stdout) => {
        fs.rmSync(scriptFile, { force: true });
        if (error) {
          resolve(true);
          return;
        }
        const trimmed = stdout.trim();
        if (!trimmed) {
          resolve(false);
          return;
        }
        try {
          const parsed = JSON.parse(trimmed) as {
            ExecutablePath?: string | null;
            CommandLine?: string | null;
          };
          if (parsed.CommandLine === null || parsed.CommandLine === undefined) {
            resolve(false);
            return;
          }
          resolve(isWoodfishDaemonCommandLine(parsed.ExecutablePath, parsed.CommandLine));
        } catch {
          resolve(true);
        }
      }
    );
  });
}

/** The CLI's runtime folder (`%LOCALAPPDATA%\Woodfish`): private copy, daemon state, logs. */
export function codexRuntimeDir(env: NodeJS.ProcessEnv = process.env): string {
  const localAppData = env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  return env.WOODFISH_RUNTIME_DIR ?? path.join(localAppData, 'Woodfish');
}

/**
 * Whether the Codex part runs on this editor: 「为 Codex 启用 Woodfish」 leaves a
 * `woodfish.cmd` that starts the CLI with the editor's executable.
 */
export function codexRunsOnEditor(
  executablePath: string = process.execPath,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  try {
    const batch = fs.readFileSync(path.join(codexRuntimeDir(env), 'woodfish.cmd'), 'utf8');
    return batch.toLowerCase().includes(`"${executablePath.toLowerCase()}"`);
  } catch {
    return false;
  }
}

export type DaemonPidVerifier = (pid: number) => boolean | Promise<boolean>;

/**
 * VS Code's updater ends every process that runs its Code.exe, including the Codex daemon
 * 「为 Codex 启用 Woodfish」 runs on it (its batch file `woodfish.cmd` is the sign). When
 * the editor starts and the daemon is gone (or its recorded PID was reused by another process),
 * the logon task is started again.
 */
export function restartCodexDaemonIfStopped(
  env: NodeJS.ProcessEnv = process.env,
  startTask: () => void = startDaemonTask,
  platform: NodeJS.Platform = process.platform,
  verifyDaemonPid: DaemonPidVerifier = verifyWindowsDaemonPidAsync
): boolean {
  if (platform !== 'win32') {
    return false;
  }
  const runtimeDir = codexRuntimeDir(env);
  if (!fs.existsSync(path.join(runtimeDir, 'woodfish.cmd'))) {
    return false;
  }
  try {
    const state = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'codex-daemon.json'), 'utf8')
    ) as { pid?: unknown };
    if (isValidPid(state.pid) && state.pid !== process.pid) {
      const sig = checkPidSignal(state.pid);
      if (sig === 'alive') {
        const verified = verifyDaemonPid(state.pid);
        if (typeof verified === 'boolean') {
          if (verified) {
            return false;
          }
        } else {
          void verified.then((alive) => {
            if (!alive) {
              startTask();
            }
          });
          return false;
        }
      }
    }
  } catch {
    // No daemon has run yet, state is corrupted, or `autostart off` removed it: the task decides.
  }
  startTask();
  return true;
}

/** A missing task (autostart off) just makes schtasks fail quietly. */
function startDaemonTask(): void {
  execFile(
    'schtasks.exe',
    ['/Run', '/TN', '\\Woodfish\\Woodfish Codex'],
    { windowsHide: true },
    () => undefined
  );
}
