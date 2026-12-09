import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PowerShellRunner, runPowerShell } from './powershell';

export type WoodfishProcessRole = 'daemon' | 'watcher';

export interface RecordedProcessState {
  pid: number;
  startedAt?: string;
}

export interface DaemonState {
  pid: number;
  startedAt: string;
  role?: 'codex-daemon';
  processCreatedAt?: string;
  executableName?: string;
}

export interface ProcessInspection {
  pid: number;
  name?: string | null;
  executablePath: string | null;
  commandLine: string | null;
  argv?: readonly string[];
  createdAt?: string | null;
}

export type ProcessProbeResult =
  | { status: 'not-found' }
  | { status: 'found'; info: ProcessInspection }
  | {
      status: 'access-denied';
      reason?: string;
      executableName?: string | null;
      createdAt?: string | null;
    }
  | { status: 'error'; reason: string };

export type ProcessProbe = (pid: number) => ProcessProbeResult;

export type ParsedStateResult<T> =
  { status: 'missing' } | { status: 'invalid'; reason: string } | { status: 'ok'; state: T };

export type ProcessVerificationStatus =
  | 'missing'
  | 'invalid-state'
  | 'self'
  | 'stale-dead'
  | 'stale-reused'
  | 'alive-woodfish'
  | 'unverified';

export interface ProcessVerification {
  status: ProcessVerificationStatus;
  pid?: number;
  reason?: string;
  info?: ProcessInspection;
}

export interface DaemonStartupDecision {
  action: 'start' | 'exit-running' | 'exit-unverified';
  logMessage?: string;
}

export interface ProcessStopDecision {
  action: 'kill' | 'cleanup-only' | 'noop';
  reason?: string;
}

/**
 * Wrapper shells that may launch Woodfish (for example `conhost.exe --headless woodfish.exe ...`
 * or `cmd.exe /d /c woodfish.cmd ...`) but are never the Woodfish daemon/watcher process itself.
 */
const SHELL_WRAPPERS = new Set([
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

/**
 * Runtime executables that may legitimately host Woodfish CLI scripts (Node.js, Electron editors
 * running with ELECTRON_RUN_AS_NODE=1, or dev runners). Only used when CommandLine is unavailable
 * (e.g. elevated process or tasklist fallback) to distinguish obvious non-Woodfish processes.
 */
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

/** Node/runtime flags that consume the next argument as their value. */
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

/** Flags that execute inline code rather than a script file. */
const EVAL_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c', '--check']);

/** Grace window when comparing OS process creation time against recorded `startedAt`. */
const CREATION_CLOCK_SKEW_MS = 60_000;
const WINDOWS_PROBE_TIMEOUT_MS = 15_000;
const UNIX_PROBE_TIMEOUT_MS = 5_000;

export function isValidPid(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses `codex-daemon.json` safely, staying backward-compatible with older files that only
 * contain `{ pid }` or `{ pid, startedAt }`.
 */
export function parseDaemonState(
  raw: unknown
): Exclude<ParsedStateResult<DaemonState>, { status: 'missing' }> {
  if (!isRecordObject(raw)) {
    return { status: 'invalid', reason: '内容不是 JSON 对象' };
  }
  if (!isValidPid(raw.pid)) {
    return { status: 'invalid', reason: 'PID 不是有效的正整数' };
  }
  const state: DaemonState = {
    pid: raw.pid,
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : '',
    ...(raw.role === 'codex-daemon' ? { role: 'codex-daemon' } : {}),
    ...(typeof raw.processCreatedAt === 'string' ? { processCreatedAt: raw.processCreatedAt } : {}),
    ...(typeof raw.executableName === 'string' ? { executableName: raw.executableName } : {}),
  };
  return { status: 'ok', state };
}

export function readDaemonStateFile(file: string): ParsedStateResult<DaemonState> {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'missing' };
    }
    return { status: 'invalid', reason: `读取失败：${(error as Error).message}` };
  }
  try {
    return parseDaemonState(JSON.parse(text));
  } catch (error) {
    return { status: 'invalid', reason: `JSON 损坏：${(error as Error).message}` };
  }
}

export function buildDaemonState(
  pid: number = process.pid,
  now: Date = new Date(),
  uptimeSeconds: number = process.uptime(),
  execPath: string = process.execPath
): DaemonState {
  const createdMs = now.getTime() - Math.max(0, Math.round(uptimeSeconds * 1000));
  return {
    pid,
    startedAt: now.toISOString(),
    role: 'codex-daemon',
    processCreatedAt: new Date(createdMs).toISOString(),
    executableName: path.basename(execPath),
  };
}

/**
 * Double-quote-aware command line tokenizer matching Win32 `CommandLineToArgvW` semantics:
 * preserves Windows backslashes inside paths, handles escaped double quotes (`\"`), and treats
 * single quotes (`'`) as literal characters so unquoted paths such as `C:\Users\O'Brien\...`
 * are never corrupted.
 */
export function tokenizeCommandLine(commandLine: string): string[] {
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
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      continue;
    }
    current += ch;
    inToken = true;
  }

  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

export function extractExecutableName(
  executablePath: string | null | undefined,
  fallback?: string | null
): string {
  const raw = (executablePath || fallback || '').trim();
  if (!raw) return '';
  const normalized = raw.replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return (idx >= 0 ? normalized.slice(idx + 1) : normalized).toLowerCase();
}

export function isWoodfishExecutableName(exeBase: string): boolean {
  return /^woodfish(?:[-._][a-z0-9._-]+)?(?:\.exe)?$/i.test(exeBase);
}

export function isCandidateHostExecutableName(exeBase: string): boolean {
  const lower = exeBase.toLowerCase();
  return isWoodfishExecutableName(lower) || CANDIDATE_HOST_EXECUTABLES.has(lower);
}

export function isWoodfishScriptPath(arg: string): boolean {
  const cleaned = arg.trim().replace(/^"|"$/g, '').replace(/\\/g, '/').toLowerCase();
  if (!cleaned) return false;
  const idx = cleaned.lastIndexOf('/');
  const base = idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
  if (/^woodfish(?:\.(?:js|cjs|mjs))?$/.test(base)) {
    return true;
  }
  return (
    cleaned === 'apps/cli/src/cli.ts' ||
    cleaned.endsWith('/apps/cli/src/cli.ts') ||
    cleaned === 'apps/cli/out/cli.js' ||
    cleaned.endsWith('/apps/cli/out/cli.js')
  );
}

function matchesRoleSubcommand(
  sub0: string | undefined,
  sub1: string | undefined,
  role: WoodfishProcessRole
): boolean {
  if (sub0?.toLowerCase() !== 'codex') return false;
  const second = sub1?.toLowerCase();
  if (role === 'daemon') {
    return second === 'daemon';
  }
  // `daemonCommand` runs `runWatcher` in-process and writes its own PID to `codex-state.json`,
  // so both `codex watch` and `codex daemon` are legitimate watcher processes.
  return second === 'watch' || second === 'daemon';
}

/**
 * Verifies whether a live process inspection matches the expected Woodfish background role.
 * Rejects wrapper shells, unrelated executables, inline eval scripts, and short-lived Woodfish
 * CLI invocations such as `woodfish codex status`.
 */
export function matchesWoodfishCommand(
  info: ProcessInspection,
  role: WoodfishProcessRole
): boolean {
  const tokens =
    info.argv && info.argv.length > 0
      ? [...info.argv]
      : tokenizeCommandLine(info.commandLine ?? '');
  if (tokens.length < 3) {
    return false;
  }
  const exeBase = extractExecutableName(info.executablePath, tokens[0] ?? info.name);
  if (!exeBase || SHELL_WRAPPERS.has(exeBase)) {
    return false;
  }

  // Case 1: standalone single-file `woodfish.exe` / `woodfish` SEA executable.
  if (isWoodfishExecutableName(exeBase) && matchesRoleSubcommand(tokens[1], tokens[2], role)) {
    return true;
  }

  // Case 2: Node.js, Electron (`ELECTRON_RUN_AS_NODE=1`), or dev runner executing a Woodfish script.
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === '--') {
      const script = tokens[i + 1];
      return Boolean(
        script &&
        isWoodfishScriptPath(script) &&
        matchesRoleSubcommand(tokens[i + 2], tokens[i + 3], role)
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
    return isWoodfishScriptPath(token) && matchesRoleSubcommand(tokens[i + 1], tokens[i + 2], role);
  }
  return false;
}

function isProcessCreatedAfterRecord(
  createdAt: string | null | undefined,
  startedAt: string | undefined
): boolean {
  if (!createdAt || !startedAt) return false;
  const createdMs = Date.parse(createdAt);
  const startedMs = Date.parse(startedAt);
  if (!Number.isFinite(createdMs) || !Number.isFinite(startedMs)) return false;
  return createdMs - startedMs > CREATION_CLOCK_SKEW_MS;
}

/**
 * Pure verification state machine for a recorded Woodfish daemon or watcher process.
 */
export function verifyRecordedProcess(
  parsed: ParsedStateResult<RecordedProcessState>,
  role: WoodfishProcessRole,
  probe: ProcessProbe,
  selfPid: number = process.pid
): ProcessVerification {
  if (parsed.status === 'missing') {
    return { status: 'missing' };
  }
  if (parsed.status === 'invalid') {
    return { status: 'invalid-state', reason: parsed.reason };
  }
  const { pid, startedAt } = parsed.state;
  if (pid === selfPid) {
    return { status: 'self', pid };
  }
  const probed = probe(pid);
  if (probed.status === 'not-found') {
    return { status: 'stale-dead', pid, reason: '进程已退出' };
  }
  if (probed.status === 'access-denied') {
    if (isProcessCreatedAfterRecord(probed.createdAt, startedAt)) {
      return { status: 'stale-reused', pid, reason: '进程创建时间晚于状态记录' };
    }
    const exeBase = extractExecutableName(null, probed.executableName);
    if (exeBase && !isCandidateHostExecutableName(exeBase)) {
      return { status: 'stale-reused', pid, reason: `PID 已被其他进程（${exeBase}）复用` };
    }
    if (!exeBase) {
      // Cross-user or elevated system process (kill(pid, 0) returned EPERM): a per-user Woodfish
      // background process runs under the current user's account and does not yield EPERM to itself.
      return {
        status: 'stale-reused',
        pid,
        reason: 'PID 属于其他用户或系统高权限进程（权限受限）',
      };
    }
    return {
      status: 'unverified',
      pid,
      reason: probed.reason ?? `无法读取候选进程（${exeBase}）的命令行`,
    };
  }
  if (probed.status === 'error') {
    return { status: 'unverified', pid, reason: probed.reason };
  }

  const { info } = probed;
  const hasCommandDetails =
    info.argv !== undefined ||
    (typeof info.commandLine === 'string' && info.commandLine.trim().length > 0);

  if (!hasCommandDetails) {
    if (isProcessCreatedAfterRecord(info.createdAt, startedAt)) {
      return { status: 'stale-reused', pid, info, reason: '进程创建时间晚于状态记录' };
    }
    const exeBase = extractExecutableName(info.executablePath, info.name);
    if (exeBase && !isCandidateHostExecutableName(exeBase)) {
      return { status: 'stale-reused', pid, info, reason: `PID 已被其他进程（${exeBase}）复用` };
    }
    return {
      status: 'unverified',
      pid,
      info,
      reason: exeBase ? `无法读取候选进程（${exeBase}）的命令行` : '无法读取进程命令行',
    };
  }

  if (matchesWoodfishCommand(info, role)) {
    return { status: 'alive-woodfish', pid, info };
  }
  const exeBase = extractExecutableName(info.executablePath, info.name);
  return {
    status: 'stale-reused',
    pid,
    info,
    reason: exeBase ? `PID 已被其他进程（${exeBase}）复用` : 'PID 已被无关进程复用',
  };
}

export function decideDaemonStartup(verification: ProcessVerification): DaemonStartupDecision {
  switch (verification.status) {
    case 'alive-woodfish':
      return {
        action: 'exit-running',
        logMessage: `常驻进程 ${verification.pid} 已在运行，本进程退出`,
      };
    case 'unverified':
      return {
        action: 'exit-unverified',
        logMessage: `无法核验记录中的常驻进程 ${verification.pid}（${verification.reason ?? '未知原因'}），为避免重复启动本次退出`,
      };
    case 'invalid-state':
      return {
        action: 'start',
        logMessage: `检测到损坏的常驻状态文件（${verification.reason ?? '格式无效'}），已清理并重新启动`,
      };
    case 'stale-dead':
      return {
        action: 'start',
        logMessage: `记录中的旧常驻进程 ${verification.pid} 已退出，清理过期状态并继续启动`,
      };
    case 'stale-reused':
      return {
        action: 'start',
        logMessage: `检测到过期的常驻状态记录（PID ${verification.pid}，${verification.reason ?? '已被其他进程复用'}），已忽略并重新启动`,
      };
    case 'missing':
    case 'self':
      return { action: 'start' };
  }
}

/**
 * Safety invariant for stop/cleanup paths: NEVER terminate a process unless it has been
 * affirmatively verified as the expected Woodfish background process.
 */
export function decideProcessStop(verification: ProcessVerification): ProcessStopDecision {
  switch (verification.status) {
    case 'alive-woodfish':
      return { action: 'kill' };
    case 'missing':
      return { action: 'noop' };
    case 'self':
      return { action: 'noop', reason: '不会终止当前进程' };
    case 'stale-dead':
    case 'stale-reused':
    case 'invalid-state':
    case 'unverified':
      return { action: 'cleanup-only', reason: verification.reason };
  }
}

export function isVerifiedWoodfishProcess(verification: ProcessVerification): boolean {
  return verification.status === 'alive-woodfish';
}

/** Cheap zero-subprocess existence check via signal 0. */
export function checkPidSignal(pid: number): 'alive' | 'not-found' | 'eperm' {
  if (!isValidPid(pid)) return 'not-found';
  try {
    process.kill(pid, 0);
    return 'alive';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM') return 'eperm';
    return 'not-found';
  }
}

/** Parses the first CSV column (Image Name) from `tasklist.exe /FI "PID eq <pid>" /FO CSV /NH`. */
export function parseTasklistImageName(stdout: string, expectedPid: number): string | null {
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('"')) continue;
    const match = /^"([^"]+)","(\d+)"/.exec(line);
    if (!match) continue;
    if (Number(match[2]) === expectedPid) {
      return match[1];
    }
  }
  return null;
}

interface WinProcessRecord {
  ProcessId?: number;
  Name?: string | null;
  ExecutablePath?: string | null;
  CommandLine?: string | null;
  CreationDate?: string | null;
}

function decodeProbeField(field: string | undefined): string | null {
  if (!field || field === '-') return null;
  if (field.startsWith('b64:')) {
    return Buffer.from(field.slice(4), 'base64').toString('utf8');
  }
  return field;
}

const WMI_DATE_PATTERN = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.(\d{6})([+-]\d{3})$/;

/** Normalizes ISO-8601, `/Date(ms)/`, and WMI DMTF `CreationDate` strings to ISO-8601 UTC. */
export function normalizeWindowsDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return null;
  const wmi = WMI_DATE_PATTERN.exec(trimmed);
  if (wmi) {
    const [, y, mo, d, h, mi, s, us, off] = wmi;
    const ms = Math.floor(Number(us) / 1000);
    const utcBase = Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(s),
      ms
    );
    const offsetMinutes = Number(off);
    return new Date(utcBase - offsetMinutes * 60_000).toISOString();
  }
  const dotNet = /^\/Date\((\d+)\)\/$/.exec(trimmed);
  if (dotNet) {
    return new Date(Number(dotNet[1])).toISOString();
  }
  return trimmed;
}

export function parseWindowsProbeOutput(output: string): WinProcessRecord {
  const trimmed = output.trim();
  if (trimmed.startsWith('WF1\t')) {
    const parts = trimmed.split('\t');
    if (parts.length < 6) {
      throw new Error('Windows 进程探针输出字段不完整');
    }
    const pid = Number(parts[1]);
    return {
      ProcessId: isValidPid(pid) ? pid : undefined,
      Name: decodeProbeField(parts[2]),
      ExecutablePath: decodeProbeField(parts[3]),
      CommandLine: decodeProbeField(parts[4]),
      CreationDate: normalizeWindowsDate(parts[5]),
    };
  }
  const record = JSON.parse(trimmed) as WinProcessRecord;
  return {
    ...record,
    CreationDate: normalizeWindowsDate(record.CreationDate),
  };
}

export interface WindowsProbeDeps {
  signalCheck?: (pid: number) => 'alive' | 'not-found' | 'eperm';
  psRunner?: PowerShellRunner;
  tasklist?: (pid: number) => { status: number | null; stdout: string; error?: Error };
}

/**
 * Windows process probe using zero-module .NET `System.Management.ManagementObjectSearcher`
 * (no `wmic.exe`, no `CimCmdlets` or `ConvertTo-Json` module import, `windowsHide: true`,
 * validated positive integer PID) with a `tasklist.exe` fallback when WMI fails.
 */
export function probeWindowsProcess(pid: number, deps: WindowsProbeDeps = {}): ProcessProbeResult {
  if (!isValidPid(pid)) {
    return { status: 'not-found' };
  }
  const signalCheck = deps.signalCheck ?? checkPidSignal;
  const sig = signalCheck(pid);
  if (sig === 'not-found') {
    return { status: 'not-found' };
  }
  if (sig === 'eperm') {
    return { status: 'access-denied', reason: 'EPERM' };
  }

  const psRunner = deps.psRunner ?? runPowerShell;
  // Query Win32_Process directly via .NET ManagementObjectSearcher to avoid cold-loading
  // CimCmdlets / Microsoft.PowerShell.Utility modules on startup or slow CI runners.
  // Never pass `-ErrorAction SilentlyContinue`: WMI failures must surface into the catch block
  // so `tasklist.exe` fallback runs, while a genuinely nonexistent PID returns empty output.
  const script = [
    `$searcher = New-Object System.Management.ManagementObjectSearcher("SELECT ProcessId, Name, ExecutablePath, CommandLine, CreationDate FROM Win32_Process WHERE ProcessId = ${pid}")`,
    'try {',
    '  foreach ($p in $searcher.Get()) {',
    "    if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {",
    '      $enc = [Text.Encoding]::UTF8',
    "      $n = if ($null -ne $p['Name']) { 'b64:' + [Convert]::ToBase64String($enc.GetBytes([string]$p['Name'])) } else { '-' }",
    "      $e = if ($null -ne $p['ExecutablePath']) { 'b64:' + [Convert]::ToBase64String($enc.GetBytes([string]$p['ExecutablePath'])) } else { '-' }",
    "      $c = if ($null -ne $p['CommandLine']) { 'b64:' + [Convert]::ToBase64String($enc.GetBytes([string]$p['CommandLine'])) } else { '-' }",
    "      $cd = if ($null -ne $p['CreationDate']) { [System.Management.ManagementDateTimeConverter]::ToDateTime([string]$p['CreationDate']).ToUniversalTime().ToString('o') } else { '-' }",
    '      [Console]::WriteLine("WF1`t$([int]$p[\'ProcessId\'])`t$n`t$e`t$c`t$cd")',
    '    } else {',
    "      @{ ProcessId = [int]$p['ProcessId']; Name = $p['Name']; ExecutablePath = $p['ExecutablePath']; CommandLine = $p['CommandLine']; CreationDate = $p['CreationDate'] } | ConvertTo-Json -Compress",
    '    }',
    '    break',
    '  }',
    '} finally {',
    '  $searcher.Dispose()',
    '}',
  ].join('\n');

  try {
    const output = psRunner(script, WINDOWS_PROBE_TIMEOUT_MS);
    if (!output) {
      const recheck = signalCheck(pid);
      if (recheck === 'not-found') {
        return { status: 'not-found' };
      }
      if (recheck === 'eperm') {
        return { status: 'access-denied', reason: 'EPERM' };
      }
      throw new Error('Win32_Process 查询返回空输出但目标进程仍在运行');
    }
    const parsed = parseWindowsProbeOutput(output);
    return {
      status: 'found',
      info: {
        pid: isValidPid(parsed.ProcessId) ? parsed.ProcessId : pid,
        name: typeof parsed.Name === 'string' ? parsed.Name : null,
        executablePath: typeof parsed.ExecutablePath === 'string' ? parsed.ExecutablePath : null,
        commandLine: typeof parsed.CommandLine === 'string' ? parsed.CommandLine : null,
        createdAt: typeof parsed.CreationDate === 'string' ? parsed.CreationDate : null,
      },
    };
  } catch (psError) {
    // Fallback to tasklist.exe so obvious PID reuse (svchost.exe, chrome.exe, etc.) is still
    // detected even if WMI/CIM is temporarily unavailable.
    const runTasklist =
      deps.tasklist ??
      ((targetPid: number): { status: number | null; stdout: string; error?: Error } => {
        const res = spawnSync('tasklist.exe', ['/FI', `PID eq ${targetPid}`, '/FO', 'CSV', '/NH'], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 5_000,
        });
        return { status: res.status, stdout: res.stdout ?? '', error: res.error };
      });
    try {
      const tl = runTasklist(pid);
      if (!tl.error && tl.status === 0) {
        const imageName = parseTasklistImageName(tl.stdout, pid);
        if (imageName) {
          return {
            status: 'found',
            info: {
              pid,
              name: imageName,
              executablePath: null,
              commandLine: null,
            },
          };
        }
        if (signalCheck(pid) === 'not-found') {
          return { status: 'not-found' };
        }
      }
    } catch {
      // Preserve the primary CIM probe error below.
    }
    return { status: 'error', reason: (psError as Error).message };
  }
}

export interface LinuxProbeDeps {
  signalCheck?: (pid: number) => 'alive' | 'not-found' | 'eperm';
  readCmdline?: (pid: number) => Buffer;
  readExe?: (pid: number) => string;
}

/** Linux process probe reading `/proc/<pid>/cmdline` directly with zero subprocess overhead. */
export function probeLinuxProcess(pid: number, deps: LinuxProbeDeps = {}): ProcessProbeResult {
  if (!isValidPid(pid)) {
    return { status: 'not-found' };
  }
  const signalCheck = deps.signalCheck ?? checkPidSignal;
  const sig = signalCheck(pid);
  if (sig === 'not-found') return { status: 'not-found' };
  if (sig === 'eperm') return { status: 'access-denied', reason: 'EPERM' };

  const readCmdline =
    deps.readCmdline ?? ((p: number): Buffer => fs.readFileSync(`/proc/${p}/cmdline`));
  const readExe = deps.readExe ?? ((p: number): string => fs.readlinkSync(`/proc/${p}/exe`));

  let raw: Buffer;
  try {
    raw = readCmdline(pid);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ESRCH') return { status: 'not-found' };
    if (code === 'EACCES' || code === 'EPERM') return { status: 'access-denied', reason: code };
    return { status: 'error', reason: (error as Error).message };
  }

  const argv = raw
    .toString('utf8')
    .split('\0')
    .filter((segment) => segment.length > 0);
  let executablePath: string | null = null;
  try {
    executablePath = readExe(pid);
  } catch {
    // Optional; cmdline argv is sufficient for verification.
  }
  return {
    status: 'found',
    info: {
      pid,
      executablePath,
      commandLine: argv.join(' '),
      argv,
    },
  };
}

export interface PosixProbeDeps {
  signalCheck?: (pid: number) => 'alive' | 'not-found' | 'eperm';
  runPs?: (pid: number) => string;
  runPsComm?: (pid: number) => string;
}

const MACOS_APP_BUNDLE_BINARY_PREFIX =
  /^(\/[^\r\n]*?\.app\/Contents\/(?:[^\s/]+\/)*MacOS\/[^\s]+)(?=\s|$)/;

/**
 * Splits a POSIX `ps -o command=` line into argv tokens while preserving unquoted macOS
 * executable paths containing spaces (e.g. `/Applications/Visual Studio Code.app/Contents/MacOS/Electron`)
 * and unquoted Woodfish script paths containing spaces (e.g. `.../Application Support/.../woodfish.js`).
 */
export function parsePosixPsCommand(
  commandLine: string,
  comm?: string | null
): { executablePath: string | null; argv: string[] } {
  const trimmed = commandLine.trim();
  if (!trimmed) {
    return { executablePath: null, argv: [] };
  }

  let exe: string | null = null;
  let rest = '';
  const cleanComm = (comm ?? '').trim();

  if (
    cleanComm &&
    trimmed.startsWith(cleanComm) &&
    (trimmed.length === cleanComm.length || /\s/.test(trimmed[cleanComm.length]))
  ) {
    exe = cleanComm;
    rest = trimmed.slice(cleanComm.length).trim();
  } else {
    const bundleMatch = MACOS_APP_BUNDLE_BINARY_PREFIX.exec(trimmed);
    if (bundleMatch) {
      exe = bundleMatch[1];
      rest = trimmed.slice(exe.length).trim();
    }
  }

  let restTokens: string[];
  if (exe === null) {
    const tokens = tokenizeCommandLine(trimmed);
    if (tokens.length === 0) {
      return { executablePath: null, argv: [] };
    }
    exe = tokens[0];
    restTokens = tokens.slice(1);
  } else {
    restTokens = rest ? tokenizeCommandLine(rest) : [];
  }

  if (restTokens.length === 0) {
    return { executablePath: exe.startsWith('/') ? exe : null, argv: [exe] };
  }
  // If an unquoted script path after runtime flags contains spaces (e.g. `Application Support`),
  // reassemble it when the remainder starts with `/` and is followed by `codex daemon|watch`.
  const prefixFlags: string[] = [];
  let flagEndIndex = 0;
  for (let i = 0; i < restTokens.length; i += 1) {
    const token = restTokens[i];
    if (token === '--' || EVAL_FLAGS.has(token)) {
      return {
        executablePath: exe.startsWith('/') ? exe : null,
        argv: [exe, ...restTokens],
      };
    }
    if (FLAGS_WITH_VALUE.has(token)) {
      prefixFlags.push(token);
      if (i + 1 < restTokens.length) {
        prefixFlags.push(restTokens[i + 1]);
        i += 1;
      }
      flagEndIndex = i + 1;
      continue;
    }
    if (token.startsWith('-')) {
      prefixFlags.push(token);
      flagEndIndex = i + 1;
      continue;
    }
    break;
  }

  const tailTokens = restTokens.slice(flagEndIndex);
  if (
    tailTokens.length >= 3 &&
    !isWoodfishScriptPath(tailTokens[0]) &&
    tailTokens[0].startsWith('/')
  ) {
    for (let i = 1; i <= tailTokens.length - 2; i += 1) {
      if (
        tailTokens[i].toLowerCase() === 'codex' &&
        (tailTokens[i + 1].toLowerCase() === 'daemon' ||
          tailTokens[i + 1].toLowerCase() === 'watch')
      ) {
        const candidateParts = tailTokens.slice(0, i);
        if (!candidateParts.some((part) => part.startsWith('-'))) {
          const candidatePath = candidateParts.join(' ');
          if (isWoodfishScriptPath(candidatePath)) {
            return {
              executablePath: exe.startsWith('/') ? exe : null,
              argv: [exe, ...prefixFlags, candidatePath, ...tailTokens.slice(i)],
            };
          }
        }
        break;
      }
    }
  }

  return {
    executablePath: exe.startsWith('/') ? exe : null,
    argv: [exe, ...restTokens],
  };
}

/** macOS / POSIX process probe using `execFileSync('ps', ['-p', String(pid), '-o', 'command='])`. */
export function probePosixProcess(pid: number, deps: PosixProbeDeps = {}): ProcessProbeResult {
  if (!isValidPid(pid)) {
    return { status: 'not-found' };
  }
  const signalCheck = deps.signalCheck ?? checkPidSignal;
  const sig = signalCheck(pid);
  if (sig === 'not-found') return { status: 'not-found' };
  if (sig === 'eperm') return { status: 'access-denied', reason: 'EPERM' };

  const runPs =
    deps.runPs ??
    ((targetPid: number): string =>
      execFileSync('ps', ['-p', String(targetPid), '-o', 'command='], {
        encoding: 'utf8',
        timeout: UNIX_PROBE_TIMEOUT_MS,
        windowsHide: true,
      }));
  const runPsComm =
    deps.runPsComm ??
    (deps.runPs
      ? undefined
      : (targetPid: number): string =>
          execFileSync('ps', ['-p', String(targetPid), '-o', 'comm='], {
            encoding: 'utf8',
            timeout: UNIX_PROBE_TIMEOUT_MS,
            windowsHide: true,
          }));
  try {
    const commandLine = runPs(pid).trim();
    if (!commandLine) {
      return signalCheck(pid) === 'not-found'
        ? { status: 'not-found' }
        : { status: 'error', reason: 'ps 未返回命令行' };
    }
    let comm: string | null = null;
    if (runPsComm) {
      try {
        comm = runPsComm(pid).trim() || null;
      } catch {
        comm = null;
      }
    }
    const parsed = parsePosixPsCommand(commandLine, comm);
    return {
      status: 'found',
      info: {
        pid,
        executablePath: parsed.executablePath,
        commandLine,
        argv: parsed.argv,
      },
    };
  } catch (error) {
    if (signalCheck(pid) === 'not-found') {
      return { status: 'not-found' };
    }
    return { status: 'error', reason: (error as Error).message };
  }
}

/** Cross-platform OS process probe entry point. */
export function probeProcess(
  pid: number,
  platform: NodeJS.Platform = process.platform
): ProcessProbeResult {
  if (platform === 'win32') return probeWindowsProcess(pid);
  if (platform === 'linux') return probeLinuxProcess(pid);
  return probePosixProcess(pid);
}
