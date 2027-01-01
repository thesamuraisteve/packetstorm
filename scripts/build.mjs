import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outFile = resolve(rootDir, 'assets', 'app.js');

mkdirSync(dirname(outFile), { recursive: true });

await build({
  entryPoints: [resolve(rootDir, 'src', 'main.ts')],
  bundle: true,
  format: 'iife',
  target: ['es2022'],
  minify: true,
  sourcemap: false,
  outfile: outFile,
  logLevel: 'info',
});

console.log('Built assets/app.js successfully.');
