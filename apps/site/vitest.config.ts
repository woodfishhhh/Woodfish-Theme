import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

export default defineConfig({
  resolve: {
    alias: {
      '@woodfish/theme-core': path.resolve(repoRoot, 'packages/theme-core/src/index.ts'),
      '@woodfish/renderer-runtime': path.resolve(
        repoRoot,
        'packages/renderer-runtime/src/index.ts'
      ),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
  },
});
