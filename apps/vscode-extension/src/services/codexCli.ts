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
  'pwsh',
  'sh',
  'bash',
  'zsh',
  'fish',
  'schtasks.exe',
  'taskkill.exe',
  'explorer.exe',
]);

const CANDIDATE_HOST_EXECUTABLES = new Set([
  'node',
  'node.exe',
  'nodejs',
  'bun',
  'bun.exe',
  'deno',
  'deno.exe',
  'tsx',
  'tsx.exe',
  'electron',
  'electron.exe',
  'code',
  'code.exe',
  'code - insiders.exe',
  'cursor',
  'cursor.exe',
  'windsurf',
  'windsurf.exe',
  'antigravity',
  'antigravity.exe',
  'trae',
  'trae.exe',
  'kiro',
  'kiro.exe',
  'codium',
  'codium.exe',
  'vscodium',
  'vscodium.exe',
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

/**
 * Win32-compatible double-quote tokenizer: preserves backslashes and treats single quotes (`'`)
 * as literal characters so unquoted paths like `C:\Users\O'Brien\...\woodfish.exe` stay intact.
 */
function tokenizeWinCommandLine(commandLine: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inToken = false;
  let inDoubleQuote = false;
  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (inDoubleQuote) {
      if (ch === '\\' && commandLine[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inDoubleQuote = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inDoubleQuote = true;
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

function isWoodfishExecutableName(exeBase: string): boolean {
  return /^woodfish(?:[-._][a-z0-9._-]+)?(?:\.exe)?$/i.test(exeBase);
}

function isCandidateHostExecutableName(exeBase: string): boolean {
  const lower = exeBase.toLowerCase();
  return isWoodfishExecutableName(lower) || CANDIDATE_HOST_EXECUTABLES.has(lower);
}

function parseTasklistImageName(stdout: string, expectedPid: number): string | null {
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('"')) {
      continue;
    }
    const match = /^"([^"]+)","(\d+)"/.exec(line);
    if (!match) {
      continue;
    }
    if (Number(match[2]) === expectedPid) {
      return match[1];
    }
  }
  return null;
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
  '--title',
  '--redirect-warnings',
  '--diagnostic-dir',
  '--openssl-config',
  '--icu-data-dir',
  '--input-type',
  '--max-old-space-size',
]);

const EVAL_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c', '--check']);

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
    isWoodfishExecutableName(exe) &&
    tokens[1]?.toLowerCase() === 'codex' &&
    tokens[2]?.toLowerCase() === 'daemon'
  ) {
    return true;
  }
  const isScriptToken = (token: string): boolean => {
    const cleaned = token.trim().replace(/^"|"$/g, '').replace(/\\/g, '/').toLowerCase();
    if (!cleaned) {
      return false;
    }
    const base = baseNameLower(cleaned);
    return (
      /^woodfish(?:\.(?:js|cjs|mjs))?$/.test(base) ||
      cleaned === 'apps/cli/src/cli.ts' ||
      cleaned.endsWith('/apps/cli/src/cli.ts') ||
      cleaned === 'apps/cli/out/cli.js' ||
      cleaned.endsWith('/apps/cli/out/cli.js')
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
    if (EVAL_FLAGS.has(token)) {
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

export interface VerifyWindowsDaemonDeps {
  signalCheck?: (pid: number) => 'alive' | 'not-found' | 'eperm';
  runCimScript?: (script: string) => Promise<{ error: Error | null; stdout: string }>;
  runTasklist?: (pid: number) => Promise<{ error: Error | null; stdout: string }>;
}

function decodeProbeField(field: string | undefined): string | null {
  if (!field || field === '-') {
    return null;
  }
  if (field.startsWith('b64:')) {
    return Buffer.from(field.slice(4), 'base64').toString('utf8');
  }
  return field;
}

function parseWindowsDaemonProbeOutput(output: string): {
  Name?: string | null;
  ExecutablePath?: string | null;
  CommandLine?: string | null;
} {
  const trimmed = output.trim();
  if (trimmed.startsWith('WF1\t')) {
    const parts = trimmed.split('\t');
    if (parts.length < 5) {
      throw new Error('Windows daemon probe output incomplete');
    }
    return {
      Name: decodeProbeField(parts[2]),
      ExecutablePath: decodeProbeField(parts[3]),
      CommandLine: decodeProbeField(parts[4]),
    };
  }
  return JSON.parse(trimmed) as {
    Name?: string | null;
    ExecutablePath?: string | null;
    CommandLine?: string | null;
  };
}

const psQuote = (value: string): string => `'${value.replace(/'/g, "''")}'`;

/**
 * Wraps a probe script so FullLanguage uses UTF-8 stdout directly while ConstrainedLanguage
 * writes pipeline output to a UTF-8 file, avoiding CP936/OEM console codepage corruption.
 */
export function wrapWindowsProbeScript(script: string, outFile?: string): string {
  if (!outFile) {
    return script;
  }
  return [
    "if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {",
    script,
    '} else {',
    '  $__wfOut = @(& {',
    script,
    '  })',
    '  if ($__wfOut.Count -gt 0) {',
    '    $__wfLines = @($__wfOut | ForEach-Object { if ($null -ne $_) { [string]$_ } })',
    '    if ($__wfLines.Count -gt 0) {',
    `      Set-Content -LiteralPath ${psQuote(outFile)} -Value $__wfLines -Encoding UTF8`,
    '    }',
    '  }',
    '}',
  ].join('\n');
}

function defaultRunCimScript(script: string): Promise<{ error: Error | null; stdout: string }> {
  const id = `${process.pid}-${randomBytes(6).toString('hex')}`;
  const scriptFile = path.join(os.tmpdir(), `woodfish-probe-${id}.ps1`);
  const outFile = path.join(os.tmpdir(), `woodfish-probe-${id}.out.txt`);
  try {
    fs.writeFileSync(scriptFile, `\uFEFF${wrapWindowsProbeScript(script, outFile)}`, {
      encoding: 'utf8',
      flag: 'wx',
    });
  } catch (error) {
    return Promise.resolve({ error: error as Error, stdout: '' });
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
      { encoding: 'utf8', windowsHide: true, timeout: 15000 },
      (error, stdout) => {
        let output = stdout ?? '';
        try {
          if (fs.existsSync(outFile)) {
            output = fs.readFileSync(outFile, 'utf8').replace(/^\uFEFF/, '');
          }
        } finally {
          fs.rmSync(scriptFile, { force: true });
          fs.rmSync(outFile, { force: true });
        }
        resolve({ error: error ?? null, stdout: output });
      }
    );
  });
}

function defaultRunTasklist(pid: number): Promise<{ error: Error | null; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      'tasklist.exe',
      ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', windowsHide: true, timeout: 5000 },
      (error, stdout) => {
        resolve({ error: error ?? null, stdout: stdout ?? '' });
      }
    );
  });
}

export async function verifyWindowsDaemonPidAsync(
  pid: number,
  deps: VerifyWindowsDaemonDeps = {}
): Promise<boolean> {
  if (!isValidPid(pid)) {
    return false;
  }
  const signalCheck = deps.signalCheck ?? checkPidSignal;
  const runCimScript = deps.runCimScript ?? defaultRunCimScript;
  const runTasklist = deps.runTasklist ?? defaultRunTasklist;

  const fallbackTasklist = async (): Promise<boolean> => {
    try {
      const tl = await runTasklist(pid);
      if (!tl.error) {
        const imageName = parseTasklistImageName(tl.stdout, pid);
        if (imageName) {
          return isCandidateHostExecutableName(baseNameLower(imageName));
        }
        const recheck = signalCheck(pid);
        if (recheck === 'not-found' || recheck === 'eperm') {
          return false;
        }
      }
    } catch {
      // Conservative fallback below when both CIM and tasklist fail.
    }
    return true;
  };

  // Query Win32_Process via zero-module .NET ManagementObjectSearcher to avoid cold-loading
  // CimCmdlets / ConvertTo-Json modules; never pass `-ErrorAction SilentlyContinue`.
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    "if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {",
    '  try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}',
    '}',
    'try { $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}',
    `$searcher = New-Object System.Management.ManagementObjectSearcher("SELECT ProcessId, Name, ExecutablePath, CommandLine FROM Win32_Process WHERE ProcessId = ${pid}")`,
    'try {',
    '  foreach ($p in $searcher.Get()) {',
    "    if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {",
    '      $enc = [Text.Encoding]::UTF8',
    "      $n = if ($null -ne $p['Name']) { 'b64:' + [Convert]::ToBase64String($enc.GetBytes([string]$p['Name'])) } else { '-' }",
    "      $e = if ($null -ne $p['ExecutablePath']) { 'b64:' + [Convert]::ToBase64String($enc.GetBytes([string]$p['ExecutablePath'])) } else { '-' }",
    "      $c = if ($null -ne $p['CommandLine']) { 'b64:' + [Convert]::ToBase64String($enc.GetBytes([string]$p['CommandLine'])) } else { '-' }",
    '      [Console]::WriteLine("WF1`t$([int]$p[\'ProcessId\'])`t$n`t$e`t$c")',
    '    } else {',
    "      @{ ProcessId = [int]$p['ProcessId']; Name = $p['Name']; ExecutablePath = $p['ExecutablePath']; CommandLine = $p['CommandLine'] } | ConvertTo-Json -Compress",
    '    }',
    '    break',
    '  }',
    '} finally {',
    '  $searcher.Dispose()',
    '}',
  ].join('\n');

  const cim = await runCimScript(script);
  if (cim.error) {
    return fallbackTasklist();
  }
  const trimmed = cim.stdout.trim();
  if (!trimmed) {
    const recheck = signalCheck(pid);
    if (recheck === 'not-found' || recheck === 'eperm') {
      return false;
    }
    return fallbackTasklist();
  }
  try {
    const parsed = parseWindowsDaemonProbeOutput(trimmed);
    if (parsed.CommandLine === null || parsed.CommandLine === undefined) {
      const exeBase = baseNameLower(parsed.ExecutablePath || parsed.Name);
      return exeBase ? isCandidateHostExecutableName(exeBase) : false;
    }
    return isWoodfishDaemonCommandLine(parsed.ExecutablePath || parsed.Name, parsed.CommandLine);
  } catch {
    return fallbackTasklist();
  }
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
          void verified
            .then((alive) => {
              if (!alive) {
                startTask();
              }
            })
            .catch(() => undefined);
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
