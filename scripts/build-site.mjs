import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { buildCollaboration } from '../collaboration/build.mjs';
import { publicConfig } from '../collaboration/config.js';

// Generated public output only. Never overwrite hand-authored dist/ source or
// serialize an admin key. The two public values are browser-visible by design.
export async function buildSite(config = publicConfig({ url: process.env.CS2_SUPABASE_URL, key: process.env.CS2_SUPABASE_PUBLISHABLE_KEY })) {
  await buildCollaboration();
  await mkdir('.output/public', { recursive: true });
  await cp('dist', '.output/public', { recursive: true });
  await cp('dist/index.html', '.output/public/editor.html');
  const html = await readFile('collaboration/index.html', 'utf8');
  await writeFile('.output/public/index.html', html.replace('href="/style.css"', 'href="/account-style.css"').replace('src="/app.js"', 'src="/account.js"'));
  await cp('collaboration/style.css', '.output/public/account-style.css');
  await cp('.collaboration-build/app.js', '.output/public/account.js');
  await writeFile('.output/public/public-config.json', JSON.stringify(config));
  console.log(`Unified site built (${config.enabled ? 'account service configured' : 'account service not configured'})`);
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) await buildSite();
