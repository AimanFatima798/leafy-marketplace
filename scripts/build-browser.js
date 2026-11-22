import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(scriptDirectory, '..');

await build({
  entryPoints: [path.join(projectDirectory, 'src/browser/vercel-blob-client.js')],
  outfile: path.join(projectDirectory, 'public/vendor/vercel-blob-client.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
});
