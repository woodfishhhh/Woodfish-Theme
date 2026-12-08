import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { Io } from '../cli/io';
import { WoodfishPaths } from '../paths';
import { CodexPlatform } from '../platform';
import { ProcessProbe, isValidPid, probeProcess } from '../platform/processIdentity';

export interface CommandContext {
  paths: WoodfishPaths;
  io: Io;
  platform: () => CodexPlatform;
  cliPath: string;
  nodePath: string;
  electronRunAsNode?: boolean;
  fetchImpl?: typeof fetch;
  /** Optional process probe override for deterministic tests. */
  probeProcess?: ProcessProbe;
  /** Optional process terminator override for deterministic tests. */
  killProcess?: (pid: number) => void;
}

export const EXIT = {
  ok: 0,
  failure: 1,
  usage: 2,
  consentRequired: 3,
  confirmRequired: 4,
} as const;

export interface SelfCommand {
  command: string;
  args: string[];
}

export const selfCommand = (ctx: CommandContext, args: readonly string[]): SelfCommand => ({
  command: ctx.nodePath,
  args: [...(ctx.cliPath ? [ctx.cliPath] : []), ...args],
});

export const selfEnv = (ctx: CommandContext): NodeJS.ProcessEnv =>
  ctx.electronRunAsNode ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env;

function refreshCopy(source: string, target: string): void {
  if (path.resolve(source) === path.resolve(target)) return;
  if (fs.existsSync(target) && fs.readFileSync(source).equals(fs.readFileSync(target))) return;
  try {
    fs.copyFileSync(source, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EBUSY' && code !== 'EPERM') throw error;
    fs.renameSync(target, `${target}.${Date.now()}.old`);
    fs.copyFileSync(source, target);
  }
}

export function installPrivateCopy(context: CommandContext): SelfCommand {
  const dir = context.paths.runtimeDir;
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.old'))) {
    try {
      fs.rmSync(path.join(dir, name), { force: true });
    } catch {
      // Still running.
    }
  }
  const batch = path.join(dir, 'woodfish.cmd');
  if (!context.electronRunAsNode || !context.cliPath) fs.rmSync(batch, { force: true });
  if (!context.cliPath) {
    const exe = path.join(dir, 'woodfish.exe');
    refreshCopy(context.nodePath, exe);
    return { command: exe, args: [] };
  }
  const script = path.join(dir, 'woodfish.js');
  refreshCopy(context.cliPath, script);
  if (!context.electronRunAsNode) return { command: context.nodePath, args: [script] };
  fs.writeFileSync(
    batch,
    `@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${context.nodePath}" "%~dp0woodfish.js" %*\r\n`,
    'utf8'
  );
  return { command: 'cmd.exe', args: ['/d', '/c', batch] };
}

export class CommandError extends Error {
  public constructor(
    message: string,
    public readonly exitCode: number = EXIT.failure
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(
  check: () => Promise<T | undefined | false> | T | undefined | false,
  timeoutMs: number,
  intervalMs = 500
): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value !== undefined && value !== false) return value;
    if (Date.now() >= deadline) return undefined;
    await sleep(intervalMs);
  }
}

export const isPortFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });

export async function pickFreePort(random: () => number = Math.random): Promise<number> {
  for (let i = 0; i < 30; i += 1) {
    const port = 20000 + Math.floor(random() * 41000);
    if (await isPortFree(port)) return port;
  }
  throw new CommandError('找不到可用的本机端口');
}

export function isProcessAlive(pid: number): boolean {
  if (!isValidPid(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function getProcessProbe(context: CommandContext): ProcessProbe {
  return context.probeProcess ?? probeProcess;
}

export function terminateProcess(context: CommandContext, pid: number): void {
  if (!isValidPid(pid) || pid === process.pid) return;
  const killer =
    context.killProcess ??
    ((targetPid: number): void => {
      process.kill(targetPid);
    });
  killer(pid);
}
