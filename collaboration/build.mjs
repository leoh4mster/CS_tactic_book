import { build } from 'esbuild';
export async function buildCollaboration() {
  await build({ entryPoints: ['collaboration/app.js'], bundle: true, outfile: '.collaboration-build/app.js', platform: 'browser', format: 'esm', target: 'es2022', minify: true });
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) await buildCollaboration();
