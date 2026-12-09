import { spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PlatformError } from './types';

/** Wraps a script so its output is UTF-8 and errors stop it, safely under ConstrainedLanguage. */
export function prepareScript(script: string, outFile?: string): string {
  const prologue = ["$ErrorActionPreference = 'Stop'", "$ProgressPreference = 'SilentlyContinue'"];
  if (!outFile) {
    return [
      ...prologue,
      "if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {",
      '  try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}',
      '}',
      'try { $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}',
      script,
    ].join('\n');
  }
  return [
    ...prologue,
    "if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {",
    '  try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}',
    '  try { $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}',
    script,
    '} else {',
    '  try { $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}',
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

export function writePowerShellScript(file: string, script: string, outFile?: string): void {
  fs.writeFileSync(file, `\uFEFF${prepareScript(script, outFile)}`, {
    encoding: 'utf8',
    flag: 'wx',
  });
}

/** Quotes a value as a PowerShell single-quoted literal. */
export function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export type PowerShellRunner = (script: string, timeoutMs?: number) => string;

/**
 * Runs a script with Windows PowerShell and returns trimmed stdout. The script goes through
 * a temporary file, not -EncodedCommand: Windows Defender holds encoded PowerShell that an
 * unsigned program starts (the single-file woodfish.exe) for 30 s and longer, measured
 * 2026-11-14. The file is UTF-8 with a BOM, which Windows PowerShell 5.1 needs for Chinese.
 * Under ConstrainedLanguage, output travels through a temporary UTF-8 file so CP936/OEM
 * console codepages never corrupt non-ASCII paths.
 */
export const runPowerShell: PowerShellRunner = (script, timeoutMs = 30000) => {
  const id = `${process.pid}-${randomBytes(6).toString('hex')}`;
  const file = path.join(os.tmpdir(), `woodfish-${id}.ps1`);
  const outFile = path.join(os.tmpdir(), `woodfish-${id}.out.txt`);
  writePowerShellScript(file, script, outFile);
  let result;
  let fileOutput: string | null = null;
  try {
    result = spawnSync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
      { encoding: 'utf8', timeout: timeoutMs, windowsHide: true }
    );
    if (fs.existsSync(outFile)) {
      fileOutput = fs
        .readFileSync(outFile, 'utf8')
        .replace(/^\uFEFF/, '')
        .trim();
    }
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(outFile, { force: true });
  }
  if (result.error) {
    throw new PlatformError(`无法运行 PowerShell：${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '')
      .trim()
      .split(/\r?\n/)
      .slice(0, 4)
      .join(' ');
    throw new PlatformError(`PowerShell 执行失败（退出码 ${result.status}）：${detail}`);
  }
  return fileOutput ?? result.stdout.trim();
};

/** Runs a script that prints JSON (`ConvertTo-Json`) and parses it; empty output is null. */
export function runPowerShellJson<T>(runner: PowerShellRunner, script: string): T | null {
  const output = runner(script);
  if (output === '') {
    return null;
  }
  try {
    return JSON.parse(output) as T;
  } catch {
    throw new PlatformError(`PowerShell 输出不是 JSON：${output.slice(0, 200)}`);
  }
}
