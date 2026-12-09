import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isFileLockError, retryFileLock, writeFileAtomic } from '../store';

const TICKET = /^\.index-ticket-(\d+)-[a-f0-9]{16}$/;
const TICKET_MAX_AGE_MS = 30_000;
const wait = new Int32Array(new SharedArrayBuffer(4));

export function importOwnerExited(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

function listTickets(dir: string, own: string): Array<{ name: string; number: number | null }> {
  const tickets: Array<{ name: string; number: number | null }> = [];
  for (const name of fs.readdirSync(dir)) {
    const match = TICKET.exec(name);
    if (!match || name === own) continue;
    const file = path.join(dir, name);
    try {
      const { mtimeMs } = fs.statSync(file);
      if (importOwnerExited(Number(match[1])) || Date.now() - mtimeMs >= TICKET_MAX_AGE_MS) {
        fs.rmSync(file, { force: true });
        continue;
      }
      tickets.push({ name, number: Number(fs.readFileSync(file, 'utf8')) || 0 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      if (!isFileLockError(error)) throw error;
      // A temporarily unreadable contender still has to block ticket assignment and entry.
      tickets.push({ name, number: null });
    }
  }
  return tickets;
}

/** Reserve a ticket before reading the others. Zero means its owner is still choosing. */
export function withBackgroundIndex<T>(dir: string, update: () => T): T {
  fs.mkdirSync(dir, { recursive: true });
  const own = `.index-ticket-${process.pid}-${randomBytes(8).toString('hex')}`;
  const file = path.join(dir, own);
  fs.closeSync(fs.openSync(file, 'wx'));
  try {
    const deadline = Date.now() + 5000;
    const pause = (): void => {
      if (Date.now() >= deadline) throw new Error('背景列表正在使用，请重试');
      Atomics.wait(wait, 0, 0, 15);
    };
    let tickets = listTickets(dir, own);
    while (tickets.some((ticket) => ticket.number === null)) {
      pause();
      tickets = listTickets(dir, own);
    }
    const number = tickets.reduce((max, ticket) => Math.max(max, ticket.number ?? 0), 0) + 1;
    writeFileAtomic(file, String(number));
    while (
      listTickets(dir, own).some(
        (ticket) =>
          ticket.number === null ||
          ticket.number === 0 ||
          ticket.number < number ||
          (ticket.number === number && ticket.name < own)
      )
    ) {
      pause();
    }
    if (Date.now() >= deadline || !fs.existsSync(file)) throw new Error('背景列表正在使用，请重试');
    return update();
  } finally {
    try {
      retryFileLock(() => fs.rmSync(file, { force: true }));
    } catch {
      // Other writers can reclaim this ticket once it expires.
    }
  }
}
