#!/usr/bin/env node
/**
 * Copy the three Firebase browser files the members' area uses into src/members/vendor/, so they are served from our
 * own site and no visitor's browser has to fetch code from another host.
 *
 *   npm i --no-save firebase@<version> && node scripts/vendor-firebase.js [path/to/node_modules/firebase]
 *
 * Google publishes these files ready for the browser; each one imports firebase-app.js from Google's own address,
 * which is rewritten here to the copy beside it. Run this again to move to a newer Firebase version.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.resolve(process.argv[2] || path.join(ROOT, 'node_modules', 'firebase'));
const to = path.join(ROOT, 'src', 'members', 'vendor');
const FILES = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore-lite.js'];

const { version } = JSON.parse(await readFile(path.join(from, 'package.json'), 'utf8'));
await mkdir(to, { recursive: true });
for (const f of FILES) {
  let code = await readFile(path.join(from, f), 'utf8');
  code = code.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[^/"']+\/(firebase-[a-z-]+\.js)/g, './$1').replace(/\n\/\/# sourceMappingURL=.*$/gm, '');
  if (/gstatic\.com\/firebasejs/.test(code)) throw new Error(`${f} still loads code from another host`);
  await writeFile(path.join(to, f), code);
  console.log(`${f}  ${Math.round(code.length / 1024)} KB`);
}
await writeFile(path.join(to, 'README.md'), `Firebase JavaScript SDK ${version} (Apache-2.0, © Google LLC), copied by \`scripts/vendor-firebase.js\`.\nDo not edit these files by hand.\n`);
console.log(`Firebase ${version} → ${path.relative(ROOT, to)}`);
