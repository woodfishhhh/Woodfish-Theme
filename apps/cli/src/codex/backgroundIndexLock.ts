import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { writeFileAtomic } from '../store';

const TICKET = /^\.index-ticket-(\d+)-[a-f0-9]{16}$/;
const wait = new Int32Array(new SharedArrayBuffer(4));

export function importOwnerExited(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

function listTickets(dir: string, own: string): Array<{ name: string; number: number }> {
  const tickets: Array<{ name: string; number: number }> = [];
  for (const name of fs.readdirSync(dir)) {
    const match = TICKET.exec(name);
    if (!match || name === own) continue;
    const file = path.join(dir, name);
    if (importOwnerExited(Number(match[1]))) {
      fs.rmSync(file, { force: true });
      continue;
    }
    try {
      tickets.push({ name, number: Number(fs.readFileSync(file, 'utf8')) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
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
    const number =
      listTickets(dir, own).reduce((max, ticket) => Math.max(max, ticket.number), 0) + 1;
    writeFileAtomic(file, String(number));
    const deadline = Date.now() + 5000;
    while (
      listTickets(dir, own).some(
        (ticket) =>
          ticket.number === 0 ||
          ticket.number < number ||
          (ticket.number === number && ticket.name < own)
      )
    ) {
      if (Date.now() >= deadline) throw new Error('背景列表正在使用，请重试');
      Atomics.wait(wait, 0, 0, 15);
    }
    return update();
  } finally {
    fs.rmSync(file, { force: true });
  }
}
