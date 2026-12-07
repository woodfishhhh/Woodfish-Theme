import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

function resolveSiteBase(): string {
  const raw = process.env.SITE_BASE?.trim();
  if (!raw) return '/Woodfish-Theme/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig({
  base: resolveSiteBase(),
  resolve: {
    alias: {
      '@woodfish/theme-core': path.resolve(repoRoot, 'packages/theme-core/src/index.ts'),
      '@woodfish/renderer-runtime': path.resolve(
        repoRoot,
        'packages/renderer-runtime/src/index.ts'
      ),
      '@woodfish/caiyun-webp': path.resolve(
        repoRoot,
        'packages/renderer-runtime/assets/caiyun.webp'
      ),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
