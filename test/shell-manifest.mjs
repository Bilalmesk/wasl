// Regenerate static shell identities when shipping changes to app assets.
// This is a source check, not a deploy-time dependency.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const required = [
  'wasl.css', 'wasl.js', 'codec.js', 'relay.js', 'attachments.js',
  'manifest.webmanifest', 'icon.svg', 'icons/icon-192.png',
];
const optional = ['vendor/qrcode.js', 'icons/icon-180.png', 'icons/icon-512.png'];
const digest = data => createHash('sha256').update(data).digest('hex');
const hashes = Object.fromEntries(await Promise.all([...required,...optional].map(async path =>
  [path, digest(await readFile(new URL(path,root)))])));
const version = digest(JSON.stringify([digest(await readFile(new URL('index.html',root))), hashes])).slice(0,16);
const block = [
  '// BEGIN GENERATED STATIC SHELL',
  "const CACHE = 'wasl-v3-shell-" + version + "';",
  'const SHELL_ASSETS = ' + JSON.stringify(required,null,2) + ';',
  'const ASSET_HASHES = ' + JSON.stringify(hashes,null,2) + ';',
  '// END GENERATED STATIC SHELL',
].join('\n');
const file = new URL('sw.js',root);
const js = await readFile(file,'utf8');
const pattern = /\/\/ BEGIN GENERATED STATIC SHELL[\s\S]*?\/\/ END GENERATED STATIC SHELL/;
if (!pattern.test(js)) throw Error('Static shell manifest block not found');
if (process.argv.includes('--write')) {
  await writeFile(file,js.replace(pattern,block));
  console.log('Updated Wasl static shell version ' + version);
} else if (!js.includes(block)) {
  throw Error('Static shell identities are stale; run npm run shell:hashes and commit sw.js with the changed assets.');
} else {
  console.log('Static shell identities match all shipped bytes.');
}
