import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RISK_TEXT_SHA256 } from '../cli/consent';
import { Io } from '../cli/io';
import { autostartCommand, daemonCommand, stopDaemon } from '../commands/autostart';
import { CommandContext } from '../commands/context';
import { isWatcherAlive, stopWatcher } from '../commands/inject';
import { statusCommand } from '../commands/manage';
import { WoodfishPaths, resolvePaths } from '../paths';
import { CodexPlatform } from '../platform';
import {
  ProcessInspection,
  ProcessProbe,
  ProcessProbeResult,
  buildDaemonState,
  decideDaemonStartup,
  decideProcessStop,
  isCandidateHostExecutableName,
  isValidPid,
  matchesWoodfishCommand,
  normalizeWindowsDate,
  parseDaemonState,
  parsePosixPsCommand,
  parseTasklistImageName,
  parseWindowsProbeOutput,
  probeLinuxProcess,
  probePosixProcess,
  probeWindowsProcess,
  readDaemonStateFile,
  tokenizeCommandLine,
  verifyRecordedProcess,
} from '../platform/processIdentity';
import {
  parseWatcherState,
  readWatcherStateResult,
  saveWatcherState,
  writeFileAtomic,
} from '../store';

function memoryIo(): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    interactive: false,
    stdout,
    stderr,
    out: (line) => stdout.push(line),
    err: (line) => stderr.push(line),
    ask: async () => '',
  };
}

function fakePlatform(): CodexPlatform {
  return {
    name: 'windows',
    discover: () => ({
      installation: {
        name: 'OpenAI.Codex',
        familyName: 'OpenAI.Codex_2p2nqsd0c76g0',
        version: '26.1201.5006.0',
        installLocation: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex',
        executable: 'C:\\Program Files\\WindowsApps\\OpenAI.Codex\\app\\ChatGPT.exe',
        appId: 'App',
      },
    }),
    inspect: () => ({ main: null, processCount: 0, debugPort: null }),
    isRunning: () => false,
    launchWithPort: () => undefined,
    launchNormal: () => undefined,
    stop: () => undefined,
    isElevated: () => false,
    createShortcut: () => '',
    removeShortcut: () => false,
    userDataDir: () => null,
    installAutostart: () => undefined,
    removeAutostart: () => true,
    readAutostart: () => 'conhost.exe --headless woodfish.exe codex daemon',
  };
}

describe('tokenizeCommandLine & matchesWoodfishCommand', () => {
  it('preserves Windows backslashes while handling quoted paths with spaces', () => {
    expect(
      tokenizeCommandLine(
        '"C:\\Users\\Alice Smith\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon'
      )
    ).toEqual([
      'C:\\Users\\Alice Smith\\AppData\\Local\\Woodfish\\woodfish.exe',
      'codex',
      'daemon',
    ]);
    expect(
      tokenizeCommandLine(
        '"C:\\Program Files\\nodejs\\node.exe" --import tsx "D:\\My Repo\\apps\\cli\\src\\cli.ts" codex daemon'
      )
    ).toEqual([
      'C:\\Program Files\\nodejs\\node.exe',
      '--import',
      'tsx',
      'D:\\My Repo\\apps\\cli\\src\\cli.ts',
      'codex',
      'daemon',
    ]);
    // Unquoted Windows path containing a literal apostrophe (P1-2 regression).
    expect(
      tokenizeCommandLine("C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe codex daemon")
    ).toEqual(["C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe", 'codex', 'daemon']);
  });

  it("recognizes unquoted Windows paths with apostrophes (O'Brien) as valid Woodfish daemons", () => {
    expect(
      matchesWoodfishCommand(
        {
          pid: 1091,
          executablePath: "C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe",
          commandLine: "C:\\Users\\O'Brien\\AppData\\Local\\Woodfish\\woodfish.exe codex daemon",
        },
        'daemon'
      )
    ).toBe(true);
    expect(
      matchesWoodfishCommand(
        {
          pid: 1092,
          executablePath: 'C:\\Program Files\\nodejs\\node.exe',
          commandLine:
            '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\O\'Brien\\AppData\\Local\\Woodfish\\woodfish.js codex daemon',
        },
        'daemon'
      )
    ).toBe(true);
  });

  it('includes kiro / kiro.exe in candidate host executables (P2-3)', () => {
    expect(isCandidateHostExecutableName('kiro')).toBe(true);
    expect(isCandidateHostExecutableName('kiro.exe')).toBe(true);
    const kiroFallback = verifyRecordedProcess(
      { status: 'ok', state: { pid: 1099 } },
      'daemon',
      () => ({
        status: 'found',
        info: { pid: 1099, name: 'kiro.exe', executablePath: null, commandLine: null },
      }),
      9999
    );
    expect(kiroFallback.status).toBe('unverified');
  });

  it('accepts legitimate Woodfish daemon command lines across exe, Node, tsx, and Electron', () => {
    const validDaemons: ProcessInspection[] = [
      {
        pid: 1001,
        executablePath: 'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
        commandLine: '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon',
      },
      {
        pid: 1002,
        executablePath: 'C:\\Tools\\woodfish-8.5.0.exe',
        commandLine: '"C:\\Tools\\woodfish-8.5.0.exe" codex daemon',
      },
      {
        pid: 1003,
        executablePath: 'C:\\Program Files\\nodejs\\node.exe',
        commandLine:
          '"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.js" codex daemon',
      },
      {
        pid: 1004,
        executablePath: 'C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        commandLine:
          '"C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe" "C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.js" codex daemon',
      },
      {
        pid: 1005,
        executablePath: 'C:\\Program Files\\nodejs\\node.exe',
        commandLine: 'node --import tsx apps\\cli\\src\\cli.ts codex daemon',
      },
      {
        pid: 1006,
        executablePath: '/usr/local/bin/node',
        commandLine: null,
        argv: [
          '/usr/local/bin/node',
          '/usr/local/lib/node_modules/woodfish/out/woodfish.js',
          'codex',
          'daemon',
        ],
      },
      {
        pid: 1007,
        executablePath: '/usr/local/bin/node',
        commandLine: '/usr/local/bin/node -- /opt/woodfish/woodfish.js codex daemon',
      },
    ];

    for (const info of validDaemons) {
      expect(matchesWoodfishCommand(info, 'daemon')).toBe(true);
      // Daemon also runs watcher in-process, so it is a valid watcher owner too.
      expect(matchesWoodfishCommand(info, 'watcher')).toBe(true);
    }
  });

  it('distinguishes watcher processes from daemon processes', () => {
    const watchProc: ProcessInspection = {
      pid: 2001,
      executablePath: 'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
      commandLine:
        '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex watch --port 34567',
    };
    expect(matchesWoodfishCommand(watchProc, 'watcher')).toBe(true);
    expect(matchesWoodfishCommand(watchProc, 'daemon')).toBe(false);
  });

  it('rejects unrelated processes, wrapper shells, eval scripts, and short-lived woodfish commands', () => {
    const rejected: ProcessInspection[] = [
      {
        pid: 3001,
        executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        commandLine: '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --type=renderer',
      },
      {
        pid: 3002,
        executablePath: 'C:\\Windows\\System32\\svchost.exe',
        commandLine: 'C:\\Windows\\System32\\svchost.exe -k netsvcs -p',
      },
      {
        pid: 3003,
        executablePath: 'C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        commandLine:
          '"C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe" --type=renderer --user-data-dir=C:\\tmp',
      },
      {
        pid: 3004,
        executablePath: 'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
        commandLine: '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex status',
      },
      {
        pid: 3005,
        executablePath: 'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
        commandLine: '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex autostart off',
      },
      {
        pid: 3006,
        executablePath: 'C:\\Windows\\System32\\conhost.exe',
        commandLine:
          'conhost.exe --headless "C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon',
      },
      {
        pid: 3007,
        executablePath: 'C:\\Windows\\System32\\cmd.exe',
        commandLine:
          'cmd.exe /d /c "C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.cmd" codex daemon',
      },
      {
        pid: 3008,
        executablePath: 'C:\\Program Files\\nodejs\\node.exe',
        commandLine: 'node.exe -e "woodfish.js codex daemon"',
      },
      {
        pid: 3009,
        executablePath: null,
        commandLine: '',
        argv: [],
      },
    ];

    for (const info of rejected) {
      expect(matchesWoodfishCommand(info, 'daemon')).toBe(false);
      expect(matchesWoodfishCommand(info, 'watcher')).toBe(false);
    }
  });
});

describe('state parsing & backward compatibility', () => {
  it('accepts legacy codex-daemon.json shapes with only pid or pid+startedAt', () => {
    expect(parseDaemonState({ pid: 4321 })).toEqual({
      status: 'ok',
      state: { pid: 4321, startedAt: '' },
    });
    expect(parseDaemonState({ pid: 4321, startedAt: '2026-12-01T00:00:00.000Z' })).toEqual({
      status: 'ok',
      state: { pid: 4321, startedAt: '2026-12-01T00:00:00.000Z' },
    });
    const fresh = buildDaemonState(
      9876,
      new Date('2026-12-08T10:00:00.000Z'),
      5,
      'C:\\x\\woodfish.exe'
    );
    expect(parseDaemonState(fresh)).toEqual({
      status: 'ok',
      state: fresh,
    });
  });

  it('rejects invalid PIDs and malformed payloads safely', () => {
    for (const badPid of [0, -1, -9999, NaN, Infinity, 1.5, '1234', null, undefined]) {
      expect(isValidPid(badPid)).toBe(false);
      expect(parseDaemonState({ pid: badPid }).status).toBe('invalid');
      expect(parseWatcherState({ pid: badPid, port: 9222 }).status).toBe('invalid');
    }
    for (const badRoot of [null, undefined, [], 'text', 123, true]) {
      expect(parseDaemonState(badRoot).status).toBe('invalid');
      expect(parseWatcherState(badRoot).status).toBe('invalid');
    }
    expect(parseWatcherState({ pid: 1234, port: 0 }).status).toBe('invalid');
    expect(parseWatcherState({ pid: 1234, port: 70000 }).status).toBe('invalid');
  });
});

describe('verifyRecordedProcess & decision invariants', () => {
  const selfPid = 5555;

  it('classifies all verification outcomes and enforces bidirectional safety invariants', () => {
    const cases: Array<{
      name: string;
      parsed: Parameters<typeof verifyRecordedProcess>[0];
      probe: ProcessProbe;
      expectedStatus: ReturnType<typeof verifyRecordedProcess>['status'];
      expectedStartup: ReturnType<typeof decideDaemonStartup>['action'];
      expectedStop: ReturnType<typeof decideProcessStop>['action'];
    }> = [
      {
        name: 'missing state file',
        parsed: { status: 'missing' },
        probe: () => {
          throw new Error('probe should not run');
        },
        expectedStatus: 'missing',
        expectedStartup: 'start',
        expectedStop: 'noop',
      },
      {
        name: 'corrupted state file',
        parsed: { status: 'invalid', reason: 'JSON 损坏' },
        probe: () => {
          throw new Error('probe should not run');
        },
        expectedStatus: 'invalid-state',
        expectedStartup: 'start',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'self PID',
        parsed: { status: 'ok', state: { pid: selfPid, startedAt: '2026-12-08T00:00:00.000Z' } },
        probe: () => {
          throw new Error('probe should not run');
        },
        expectedStatus: 'self',
        expectedStartup: 'start',
        expectedStop: 'noop',
      },
      {
        name: 'dead process',
        parsed: { status: 'ok', state: { pid: 1111 } },
        probe: () => ({ status: 'not-found' }),
        expectedStatus: 'stale-dead',
        expectedStartup: 'start',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'reused PID (chrome.exe)',
        parsed: { status: 'ok', state: { pid: 2222 } },
        probe: () => ({
          status: 'found',
          info: {
            pid: 2222,
            name: 'chrome.exe',
            executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            commandLine: '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
          },
        }),
        expectedStatus: 'stale-reused',
        expectedStartup: 'start',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'reused PID (elevated svchost.exe with null CommandLine)',
        parsed: { status: 'ok', state: { pid: 2223 } },
        probe: () => ({
          status: 'found',
          info: {
            pid: 2223,
            name: 'svchost.exe',
            executablePath: null,
            commandLine: null,
          },
        }),
        expectedStatus: 'stale-reused',
        expectedStartup: 'start',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'reused PID (EPERM cross-user / SYSTEM)',
        parsed: { status: 'ok', state: { pid: 2224 } },
        probe: () => ({ status: 'access-denied', reason: 'EPERM' }),
        expectedStatus: 'stale-reused',
        expectedStartup: 'start',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'reused PID (candidate host with CreationDate newer than startedAt)',
        parsed: {
          status: 'ok',
          state: { pid: 2225, startedAt: '2026-12-08T00:00:00.000Z' },
        },
        probe: () => ({
          status: 'found',
          info: {
            pid: 2225,
            name: 'woodfish.exe',
            executablePath: null,
            commandLine: null,
            createdAt: '2026-12-08T00:05:00.000Z',
          },
        }),
        expectedStatus: 'stale-reused',
        expectedStartup: 'start',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'live Woodfish daemon',
        parsed: { status: 'ok', state: { pid: 3333 } },
        probe: () => ({
          status: 'found',
          info: {
            pid: 3333,
            name: 'woodfish.exe',
            executablePath: 'C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe',
            commandLine: '"C:\\Users\\a\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon',
          },
        }),
        expectedStatus: 'alive-woodfish',
        expectedStartup: 'exit-running',
        expectedStop: 'kill',
      },
      {
        name: 'probe timeout / error (unverified)',
        parsed: { status: 'ok', state: { pid: 4444 } },
        probe: () => ({ status: 'error', reason: 'PowerShell 超时' }),
        expectedStatus: 'unverified',
        expectedStartup: 'exit-unverified',
        expectedStop: 'cleanup-only',
      },
      {
        name: 'candidate executable with unreadable CommandLine (unverified)',
        parsed: { status: 'ok', state: { pid: 4445 } },
        probe: () => ({
          status: 'access-denied',
          executableName: 'woodfish.exe',
          reason: '无权限读取命令行',
        }),
        expectedStatus: 'unverified',
        expectedStartup: 'exit-unverified',
        expectedStop: 'cleanup-only',
      },
    ];

    for (const c of cases) {
      const verification = verifyRecordedProcess(c.parsed, 'daemon', c.probe, selfPid);
      const startup = decideDaemonStartup(verification);
      const stop = decideProcessStop(verification);
      expect({ case: c.name, status: verification.status }).toEqual({
        case: c.name,
        status: c.expectedStatus,
      });
      expect({ case: c.name, startup: startup.action }).toEqual({
        case: c.name,
        startup: c.expectedStartup,
      });
      expect({ case: c.name, stop: stop.action }).toEqual({
        case: c.name,
        stop: c.expectedStop,
      });

      // Global safety invariant: kill is ONLY permitted for affirmatively verified Woodfish PIDs != selfPid.
      if (stop.action === 'kill') {
        expect(verification.status).toBe('alive-woodfish');
        expect(verification.pid).not.toBe(selfPid);
      }
    }
  });

  it('satisfies bidirectional stop-safety and stale-recovery invariants across 200 randomized scenarios', () => {
    let seed = 0x49c0de;
    const next = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
    const unrelatedExes = [
      'chrome.exe',
      'svchost.exe',
      'msedge.exe',
      'Code.exe',
      'conhost.exe',
      'cmd.exe',
      'powershell.exe',
      'notepad.exe',
      'ChatGPT.exe',
    ];
    const shortWoodfishArgs = [
      'codex status',
      'codex autostart off',
      'codex doctor',
      '--version',
      'help',
    ];

    for (let i = 0; i < 200; i += 1) {
      const role = i % 2 === 0 ? 'daemon' : 'watcher';
      const kind = i % 10;
      const pid = 10000 + i;
      let parsed: Parameters<typeof verifyRecordedProcess>[0] = {
        status: 'ok',
        state: { pid, startedAt: '2026-12-08T00:00:00.000Z' },
      };
      let probe: ProcessProbe = () => ({ status: 'not-found' });
      let expectedKillable = false;

      if (kind === 0) {
        parsed = { status: 'missing' };
      } else if (kind === 1) {
        parsed = { status: 'invalid', reason: `bad-${i}` };
      } else if (kind === 2) {
        parsed = { status: 'ok', state: { pid: selfPid } };
      } else if (kind === 3) {
        probe = () => ({ status: 'not-found' });
      } else if (kind === 4) {
        const exe = pick(unrelatedExes);
        probe = () => ({
          status: 'found',
          info: {
            pid,
            name: exe,
            executablePath: `C:\\Apps\\${exe}`,
            commandLine: `"C:\\Apps\\${exe}" --arg=${i}`,
          },
        });
      } else if (kind === 5) {
        const sub = pick(shortWoodfishArgs);
        probe = () => ({
          status: 'found',
          info: {
            pid,
            name: 'woodfish.exe',
            executablePath: 'C:\\Local\\woodfish.exe',
            commandLine: `"C:\\Local\\woodfish.exe" ${sub}`,
          },
        });
      } else if (kind === 6) {
        probe = () => ({ status: 'access-denied', reason: 'EPERM' });
      } else if (kind === 7) {
        probe = () => ({ status: 'error', reason: `probe-error-${i}` });
      } else if (kind === 8) {
        probe = () => ({
          status: 'found',
          info: {
            pid,
            name: 'woodfish.exe',
            executablePath: null,
            commandLine: null,
          },
        });
      } else {
        expectedKillable = true;
        const sub =
          role === 'daemon' ? 'codex daemon' : pick(['codex watch --port 31234', 'codex daemon']);
        probe = () => ({
          status: 'found',
          info: {
            pid,
            name: 'woodfish.exe',
            executablePath: 'C:\\Local\\woodfish.exe',
            commandLine: `"C:\\Local\\woodfish.exe" ${sub}`,
          },
        });
      }

      const verification = verifyRecordedProcess(parsed, role, probe, selfPid);
      const stop = decideProcessStop(verification);
      expect(stop.action === 'kill').toBe(expectedKillable);
      if (stop.action === 'kill') {
        expect(verification.status).toBe('alive-woodfish');
        expect(verification.pid).not.toBe(selfPid);
      }

      if (role === 'daemon') {
        const startup = decideDaemonStartup(verification);
        if (verification.status === 'alive-woodfish') {
          expect(startup.action).toBe('exit-running');
        } else if (verification.status === 'unverified') {
          expect(startup.action).toBe('exit-unverified');
        } else {
          expect(startup.action).toBe('start');
        }
      }
    }
  });
});

describe('cross-platform process probes (unit)', () => {
  it('probeWindowsProcess short-circuits dead/EPERM PIDs and falls back to tasklist on WMI failure', () => {
    let psCalled = 0;
    expect(
      probeWindowsProcess(0, {
        psRunner: () => {
          psCalled += 1;
          return '';
        },
      })
    ).toEqual({ status: 'not-found' });
    expect(
      probeWindowsProcess(9999, {
        signalCheck: () => 'not-found',
        psRunner: () => {
          psCalled += 1;
          return '';
        },
      })
    ).toEqual({ status: 'not-found' });
    expect(
      probeWindowsProcess(9999, {
        signalCheck: () => 'eperm',
        psRunner: () => {
          psCalled += 1;
          return '';
        },
      })
    ).toEqual({ status: 'access-denied', reason: 'EPERM' });
    expect(psCalled).toBe(0);

    // Normal zero-module .NET WMI response: must NOT use wmic, Get-CimInstance, or SilentlyContinue.
    const found = probeWindowsProcess(8888, {
      signalCheck: () => 'alive',
      psRunner: (script) => {
        expect(script).toContain('ProcessId = 8888');
        expect(script).toContain('ManagementObjectSearcher');
        expect(script).not.toContain('wmic');
        expect(script).not.toContain('Get-CimInstance');
        expect(script).not.toContain('SilentlyContinue');
        const b64 = (s: string): string => `b64:${Buffer.from(s, 'utf8').toString('base64')}`;
        return [
          'WF1',
          '8888',
          b64('woodfish.exe'),
          b64('C:\\Local\\woodfish.exe'),
          b64('"C:\\Local\\woodfish.exe" codex daemon'),
          '2026-12-08T01:00:00.0000000Z',
        ].join('\t');
      },
    });
    expect(found).toEqual({
      status: 'found',
      info: {
        pid: 8888,
        name: 'woodfish.exe',
        executablePath: 'C:\\Local\\woodfish.exe',
        commandLine: '"C:\\Local\\woodfish.exe" codex daemon',
        createdAt: '2026-12-08T01:00:00.0000000Z',
      },
    });

    // WF1 decoder handles UTF-8 paths and null (`-`) fields accurately.
    const b64Utf8 = `b64:${Buffer.from("C:\\用户\\O'Brien\\woodfish.exe", 'utf8').toString('base64')}`;
    expect(parseWindowsProbeOutput(`WF1\t8891\t-\t${b64Utf8}\t-\t-`)).toEqual({
      ProcessId: 8891,
      Name: null,
      ExecutablePath: "C:\\用户\\O'Brien\\woodfish.exe",
      CommandLine: null,
      CreationDate: null,
    });

    // ConstrainedLanguage JSON fallback normalizes WMI DMTF and /Date(...)/ timestamps.
    expect(normalizeWindowsDate('20261209182803.773112+480')).toBe('2026-12-09T10:28:03.773Z');
    expect(normalizeWindowsDate('/Date(1796812083773)/')).toBe('2026-12-09T10:28:03.773Z');
    expect(normalizeWindowsDate('-')).toBeNull();
    expect(
      parseWindowsProbeOutput(
        JSON.stringify({
          ProcessId: 8892,
          Name: 'woodfish.exe',
          ExecutablePath: 'C:\\Local\\woodfish.exe',
          CommandLine: '"C:\\Local\\woodfish.exe" codex daemon',
          CreationDate: '20261209182803.773112+480',
        })
      )
    ).toEqual({
      ProcessId: 8892,
      Name: 'woodfish.exe',
      ExecutablePath: 'C:\\Local\\woodfish.exe',
      CommandLine: '"C:\\Local\\woodfish.exe" codex daemon',
      CreationDate: '2026-12-09T10:28:03.773Z',
    });

    // Empty CIM output while process is STILL alive must NOT return not-found; it must fall back
    // to tasklist.exe (P1-1 regression).
    let tasklistCalls = 0;
    const emptyWhileAlive = probeWindowsProcess(8889, {
      signalCheck: () => 'alive',
      psRunner: () => '',
      tasklist: () => {
        tasklistCalls += 1;
        return {
          status: 0,
          stdout: '"woodfish.exe","8889","Console","1","32,000 K"\r\n',
        };
      },
    });
    expect(tasklistCalls).toBe(1);
    expect(emptyWhileAlive).toEqual({
      status: 'found',
      info: {
        pid: 8889,
        name: 'woodfish.exe',
        executablePath: null,
        commandLine: null,
      },
    });

    // Empty CIM output when process actually exited during probe -> rechecked signal returns not-found.
    let sigStep = 0;
    const emptyWhenExited = probeWindowsProcess(8890, {
      signalCheck: () => {
        sigStep += 1;
        return sigStep === 1 ? 'alive' : 'not-found';
      },
      psRunner: () => '',
    });
    expect(emptyWhenExited).toEqual({ status: 'not-found' });

    // WMI failure falls back to tasklist.exe and extracts image name.
    const fallback = probeWindowsProcess(7777, {
      signalCheck: () => 'alive',
      psRunner: () => {
        throw new Error('WMI unavailable');
      },
      tasklist: () => ({
        status: 0,
        stdout: '"svchost.exe","7777","Services","0","12,340 K"\r\n',
      }),
    });
    expect(fallback).toEqual({
      status: 'found',
      info: {
        pid: 7777,
        name: 'svchost.exe',
        executablePath: null,
        commandLine: null,
      },
    });
    expect(parseTasklistImageName('信息: 没有运行的任务匹配指定标准。', 7777)).toBeNull();
  });

  it('probeLinuxProcess reads /proc/<pid>/cmdline NUL-delimited argv with zero subprocesses', () => {
    const res = probeLinuxProcess(1234, {
      signalCheck: () => 'alive',
      readCmdline: () => Buffer.from('/usr/bin/node\0/opt/woodfish/woodfish.js\0codex\0daemon\0'),
      readExe: () => '/usr/bin/node',
    });
    expect(res).toEqual({
      status: 'found',
      info: {
        pid: 1234,
        executablePath: '/usr/bin/node',
        commandLine: '/usr/bin/node /opt/woodfish/woodfish.js codex daemon',
        argv: ['/usr/bin/node', '/opt/woodfish/woodfish.js', 'codex', 'daemon'],
      },
    });

    // Kernel thread with empty /proc/<pid>/cmdline -> found with empty argv -> stale-reused.
    const kthread = probeLinuxProcess(2, {
      signalCheck: () => 'alive',
      readCmdline: () => Buffer.alloc(0),
      readExe: () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    });
    expect(
      verifyRecordedProcess({ status: 'ok', state: { pid: 2 } }, 'daemon', () => kthread, 9999)
        .status
    ).toBe('stale-reused');
  });

  it('probePosixProcess parses macOS unquoted .app and spaced script paths accurately (P2-4)', () => {
    const res = probePosixProcess(4567, {
      signalCheck: () => 'alive',
      runPs: () => '/usr/local/bin/node /Users/a/.local/woodfish.js codex daemon\n',
    });
    expect(res).toEqual({
      status: 'found',
      info: {
        pid: 4567,
        executablePath: '/usr/local/bin/node',
        commandLine: '/usr/local/bin/node /Users/a/.local/woodfish.js codex daemon',
        argv: ['/usr/local/bin/node', '/Users/a/.local/woodfish.js', 'codex', 'daemon'],
      },
    });

    // Unquoted macOS VS Code .app path without comm helper.
    const macVscode = probePosixProcess(4568, {
      signalCheck: () => 'alive',
      runPs: () =>
        '/Applications/Visual Studio Code.app/Contents/MacOS/Electron /path/to/apps/cli/out/cli.js codex daemon\n',
    });
    expect(macVscode.status).toBe('found');
    if (macVscode.status === 'found') {
      expect(macVscode.info.executablePath).toBe(
        '/Applications/Visual Studio Code.app/Contents/MacOS/Electron'
      );
      expect(matchesWoodfishCommand(macVscode.info, 'daemon')).toBe(true);
    }

    // Both .app binary path and script path contain unquoted spaces (`Application Support`).
    const macSpacedBoth = probePosixProcess(4569, {
      signalCheck: () => 'alive',
      runPs: () =>
        '/Applications/Visual Studio Code.app/Contents/MacOS/Electron /Users/alice/Library/Application Support/Woodfish/woodfish.js codex daemon\n',
      runPsComm: () => '/Applications/Visual Studio Code.app/Contents/MacOS/Electron\n',
    });
    expect(macSpacedBoth.status).toBe('found');
    if (macSpacedBoth.status === 'found') {
      expect(matchesWoodfishCommand(macSpacedBoth.info, 'daemon')).toBe(true);
    }

    // Normal VS Code renderer process on macOS must still be rejected.
    const macRenderer = probePosixProcess(4570, {
      signalCheck: () => 'alive',
      runPs: () =>
        '/Applications/Visual Studio Code.app/Contents/MacOS/Electron --type=renderer --app-path=/Applications/Visual Studio Code.app/Contents/Resources/app\n',
    });
    expect(macRenderer.status).toBe('found');
    if (macRenderer.status === 'found') {
      expect(matchesWoodfishCommand(macRenderer.info, 'daemon')).toBe(false);
    }

    // Direct parsePosixPsCommand check with Kiro .app bundle.
    const kiroParsed = parsePosixPsCommand(
      '/Applications/Kiro.app/Contents/MacOS/Electron /Users/alice/woodfish.js codex daemon'
    );
    expect(kiroParsed.argv).toEqual([
      '/Applications/Kiro.app/Contents/MacOS/Electron',
      '/Users/alice/woodfish.js',
      'codex',
      'daemon',
    ]);
  });

  it('writeFileAtomic retries transient Windows rename locks and always cleans up temp files (P2-1)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-atomic-'));
    try {
      const target = path.join(dir, 'codex-daemon.json');
      const waits: number[] = [];
      let attempts = 0;
      writeFileAtomic(target, '{"pid":1}\n', {
        renameSync: (src, dst) => {
          attempts += 1;
          if (attempts <= 2) {
            throw Object.assign(new Error('EBUSY'), { code: attempts === 1 ? 'EBUSY' : 'EPERM' });
          }
          fs.renameSync(src, dst);
        },
        sleepMs: (ms) => waits.push(ms),
      });
      expect(attempts).toBe(3);
      expect(waits).toEqual([10, 20]);
      expect(fs.readFileSync(target, 'utf8')).toBe('{"pid":1}\n');
      expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

      // Exhausting transient lock retries throws and removes temp file.
      const exhaustedWaits: number[] = [];
      expect(() =>
        writeFileAtomic(target, '{"pid":2}\n', {
          renameSync: () => {
            throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
          },
          sleepMs: (ms) => exhaustedWaits.push(ms),
        })
      ).toThrow('EACCES');
      expect(exhaustedWaits).toEqual([10, 20, 40, 80]);
      expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

      // Non-lock error fails immediately without sleeping/retrying.
      const nonLockWaits: number[] = [];
      expect(() =>
        writeFileAtomic(target, '{"pid":3}\n', {
          renameSync: () => {
            throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
          },
          sleepMs: (ms) => nonLockWaits.push(ms),
        })
      ).toThrow('ENOSPC');
      expect(nonLockWaits).toEqual([]);
      expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('end-to-end daemon & watcher stale-PID recovery and stop safety', () => {
  let sandbox: string;
  let paths: WoodfishPaths;

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'woodfish-pid-'));
    paths = resolvePaths({
      WOODFISH_DATA_DIR: path.join(sandbox, 'data'),
      WOODFISH_RUNTIME_DIR: path.join(sandbox, 'run'),
      CODEX_HOME: path.join(sandbox, 'codex'),
      WOODFISH_CODEX_PLUS_DIR: path.join(sandbox, 'codex-plus'),
    });
    fs.mkdirSync(paths.dataDir, { recursive: true });
    fs.mkdirSync(paths.runtimeDir, { recursive: true });
    fs.writeFileSync(
      paths.settingsFile,
      JSON.stringify({ version: 1, codex: {}, consent: { riskTextSha256: RISK_TEXT_SHA256 } })
    );
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  function makeContext(
    probeProcess: ProcessProbe,
    killed: number[] = []
  ): CommandContext & { io: ReturnType<typeof memoryIo> } {
    const io = memoryIo();
    return {
      paths,
      io,
      platform: () => fakePlatform(),
      cliPath: '',
      nodePath: 'C:\\Local\\woodfish.exe',
      probeProcess,
      killProcess: (pid) => {
        killed.push(pid);
      },
    };
  }

  it('recovers automatically when legacy codex-daemon.json PID was reused by chrome.exe (Issue #49)', async () => {
    // Legacy state file format (no role/processCreatedAt/executableName).
    fs.writeFileSync(
      paths.daemonStateFile,
      JSON.stringify({ pid: 41234, startedAt: '2026-12-01T08:00:00.000Z' })
    );
    const context = makeContext((pid): ProcessProbeResult => {
      if (pid === 41234) {
        return {
          status: 'found',
          info: {
            pid: 41234,
            name: 'chrome.exe',
            executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            commandLine:
              '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --secret-token=abc',
          },
        };
      }
      return { status: 'not-found' };
    });

    const code = await daemonCommand(context, { maxIterations: 1, pollMs: 1 });
    expect(code).toBe(0);
    const log = fs.readFileSync(paths.daemonLog, 'utf8');
    expect(log).toContain('检测到过期的常驻状态记录（PID 41234');
    expect(log).toContain('chrome.exe');
    expect(log).toContain('常驻进程已启动');
    // Must never leak full command line or sensitive flags into daemon log.
    expect(log).not.toContain('secret-token');
    expect(log).not.toContain('Program Files');
  });

  it('exits without overwriting state when a real Woodfish daemon is already running', async () => {
    const original = { pid: 51234, startedAt: '2026-12-08T08:00:00.000Z' };
    fs.writeFileSync(paths.daemonStateFile, JSON.stringify(original));
    const context = makeContext((pid): ProcessProbeResult => {
      if (pid === 51234) {
        return {
          status: 'found',
          info: {
            pid: 51234,
            name: 'woodfish.exe',
            executablePath: 'C:\\Users\\u\\AppData\\Local\\Woodfish\\woodfish.exe',
            commandLine: '"C:\\Users\\u\\AppData\\Local\\Woodfish\\woodfish.exe" codex daemon',
          },
        };
      }
      return { status: 'not-found' };
    });

    const code = await daemonCommand(context, { maxIterations: 1, pollMs: 1 });
    expect(code).toBe(0);
    expect(fs.readFileSync(paths.daemonLog, 'utf8')).toContain(
      '常驻进程 51234 已在运行，本进程退出'
    );
    expect(readDaemonStateFile(paths.daemonStateFile)).toEqual({ status: 'ok', state: original });
  });

  it('recovers from corrupted codex-daemon.json without crashing', async () => {
    fs.writeFileSync(paths.daemonStateFile, '{ broken json');
    const context = makeContext(() => ({ status: 'not-found' }));
    const code = await daemonCommand(context, { maxIterations: 1, pollMs: 1 });
    expect(code).toBe(0);
    expect(fs.readFileSync(paths.daemonLog, 'utf8')).toContain('检测到损坏的常驻状态文件');
    expect(fs.readFileSync(paths.daemonLog, 'utf8')).toContain('常驻进程已启动');
  });

  it('stopDaemon NEVER kills reused or unverified PIDs, and kills verified Woodfish daemon only', async () => {
    const killed: number[] = [];

    // 1. Reused PID -> must NOT kill, must clean up state file.
    fs.writeFileSync(
      paths.daemonStateFile,
      JSON.stringify({ pid: 61001, startedAt: '2026-12-01T00:00:00.000Z' })
    );
    const reusedCtx = makeContext(
      () => ({
        status: 'found',
        info: {
          pid: 61001,
          name: 'Code.exe',
          executablePath: 'C:\\Users\\u\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
          commandLine:
            '"C:\\Users\\u\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe" --type=renderer',
        },
      }),
      killed
    );
    stopDaemon(reusedCtx);
    expect(killed).toEqual([]);
    expect(fs.existsSync(paths.daemonStateFile)).toBe(false);

    // 2. Unverified probe error -> must NOT kill.
    fs.writeFileSync(paths.daemonStateFile, JSON.stringify({ pid: 61002 }));
    const errCtx = makeContext(() => ({ status: 'error', reason: 'timeout' }), killed);
    stopDaemon(errCtx);
    expect(killed).toEqual([]);
    expect(fs.existsSync(paths.daemonStateFile)).toBe(false);

    // 3. Verified Woodfish daemon -> MUST kill and remove state file.
    fs.writeFileSync(paths.daemonStateFile, JSON.stringify({ pid: 61003 }));
    const realCtx = makeContext(
      () => ({
        status: 'found',
        info: {
          pid: 61003,
          name: 'woodfish.exe',
          executablePath: 'C:\\Local\\woodfish.exe',
          commandLine: '"C:\\Local\\woodfish.exe" codex daemon',
        },
      }),
      killed
    );
    stopDaemon(realCtx);
    expect(killed).toEqual([61003]);
    expect(fs.existsSync(paths.daemonStateFile)).toBe(false);

    // 4. autostart status reports 未运行 when PID is reused or file is corrupted.
    fs.writeFileSync(paths.daemonStateFile, JSON.stringify({ pid: 61004 }));
    expect(await autostartCommand(reusedCtx, undefined, { acceptRisk: false })).toBe(0);
    expect(reusedCtx.io.stdout.join('\n')).toContain('常驻进程：未运行');
  });

  it('stopWatcher & statusCommand reject reused watcher PIDs without killing unrelated processes', async () => {
    const killed: number[] = [];
    saveWatcherState(paths, {
      pid: 71001,
      port: 34567,
      startedAt: '2026-12-01T00:00:00.000Z',
      bundleSha256: 'abc',
    });

    const reusedCtx = makeContext(
      () => ({
        status: 'found',
        info: {
          pid: 71001,
          name: 'notepad.exe',
          executablePath: 'C:\\Windows\\notepad.exe',
          commandLine: 'notepad.exe',
        },
      }),
      killed
    );
    expect(isWatcherAlive(reusedCtx)).toBe(false);
    expect(await statusCommand(reusedCtx, true)).toBe(0);
    const jsonReport = JSON.parse(reusedCtx.io.stdout.join('\n')) as {
      watcher: { alive: boolean } | null;
    };
    expect(jsonReport.watcher?.alive).toBe(false);

    stopWatcher(reusedCtx);
    expect(killed).toEqual([]);
    expect(readWatcherStateResult(paths)).toEqual({ status: 'missing' });

    // Real watcher is terminated cleanly.
    saveWatcherState(paths, {
      pid: 71002,
      port: 34567,
      startedAt: '2026-12-08T00:00:00.000Z',
    });
    const realWatcherCtx = makeContext(
      () => ({
        status: 'found',
        info: {
          pid: 71002,
          name: 'woodfish.exe',
          executablePath: 'C:\\Local\\woodfish.exe',
          commandLine: '"C:\\Local\\woodfish.exe" codex watch --port 34567',
        },
      }),
      killed
    );
    expect(isWatcherAlive(realWatcherCtx)).toBe(true);
    stopWatcher(realWatcherCtx);
    expect(killed).toEqual([71002]);
    expect(readWatcherStateResult(paths)).toEqual({ status: 'missing' });
  });
});

const describeWin32 = process.platform === 'win32' ? describe : describe.skip;

describeWin32('live Windows process probe self-test', () => {
  it('inspects current Node process via .NET WMI with windowsHide and rejects it as a Woodfish daemon', () => {
    const live = probeWindowsProcess(process.pid);
    expect(live.status).toBe('found');
    if (live.status === 'found') {
      expect(live.info.pid).toBe(process.pid);
      expect(live.info.executablePath).toBeTruthy();
      expect(live.info.commandLine).toBeTruthy();
      expect(live.info.createdAt).toBeTruthy();
      expect(Number.isFinite(Date.parse(live.info.createdAt ?? ''))).toBe(true);
      expect(matchesWoodfishCommand(live.info, 'daemon')).toBe(false);
    }

    const nonexistent = probeWindowsProcess(2147483640);
    expect(nonexistent).toEqual({ status: 'not-found' });
  }, 25_000);
});
