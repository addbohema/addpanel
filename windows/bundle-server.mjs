import { build } from 'esbuild';

await build({
  entryPoints: ['./server.ts'],
  outfile: 'build/electron-windows/resources/app/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['vite'],
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
