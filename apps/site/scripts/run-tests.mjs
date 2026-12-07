import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const vitestEntry = require.resolve('vitest/vitest.mjs');

// Root CI invokes `pnpm test --runInBand` (a Jest flag). Map it to sequential Vitest execution
// instead of forwarding an unknown CLI flag.
const rawArgs = process.argv.slice(2);
const vitestArgs = ['run'];
for (const arg of rawArgs) {
  if (arg === '--runInBand' || arg === '-i') {
    vitestArgs.push('--maxWorkers=1');
    continue;
  }
  vitestArgs.push(arg);
}

const result = spawnSync(process.execPath, [vitestEntry, ...vitestArgs], {
  stdio: 'inherit',
  cwd: process.cwd(),
});

process.exit(result.status ?? 1);
