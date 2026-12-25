import { defineConfig } from 'vitest/config';
import path from 'node:path';

const root = path.resolve(import.meta.dirname ?? '.');

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@quill\/core$/,
        replacement: path.join(root, 'packages/core/src/index.ts'),
      },
      {
        find: /^@quill\/core\/(.*)$/,
        replacement: path.join(root, 'packages/core') + '/$1',
      },
      {
        find: /^@quill\/extension\/(.*)$/,
        replacement: path.join(root, 'apps/extension') + '/$1',
      },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
    // The Google Docs fixtures write into a blank same-origin iframe.
    environmentOptions: { happyDOM: { settings: { enableIframePageLoading: true } } },
    include: ['packages/core/**/*.test.{ts,tsx}', 'apps/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
