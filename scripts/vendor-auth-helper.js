#!/usr/bin/env node
/**
 * Copy Firebase's sign-in helper pages from the project's own firebaseapp.com address into src/__/, so the site can
 * serve them itself at /__/auth/handler. With site.firebase.authDomain set to our own domain, Google's sign-in
 * window then says "Sign in to gloriousanchor.com" instead of the project's technical address.
 *
 * Firebase documents this as "self-host the sign-in helper code on your domain". Run by the "Sign-in helper"
 * workflow, which commits the result; run it again after a big Firebase update if Google sign-in misbehaves.
 * The site's OAuth client must also list https://<our domain>/__/auth/handler as an authorized redirect URI.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { site } = JSON.parse(await readFile(path.join(ROOT, 'feeds.json'), 'utf8'));
const project = site?.firebase?.projectId;
if (!project) { console.log('✗ feeds.json has no site.firebase.projectId'); process.exit(1); }
const from = `https://${project}.firebaseapp.com`;

// [address on Firebase's side, file in src/, what it must contain to be the real thing]
const FILES = [
  ['/__/auth/handler', '__/auth/handler.html', /<script/i],
  ['/__/auth/handler.js', '__/auth/handler.js', /\S/],
  ['/__/auth/experiments.js', '__/auth/experiments.js', /\S/],
  ['/__/auth/iframe', '__/auth/iframe.html', /<script/i],
  ['/__/auth/iframe.js', '__/auth/iframe.js', /\S/],
];
// Firebase only serves this one for projects that use Firebase Hosting. Ours does not, and sign-in works on
// Firebase's own address without it, so it is copied when it exists and left out when it does not.
const OPTIONAL = [['/__/firebase/init.json', '__/firebase/init.json', /"apiKey"/]];

const got = [];
for (const [url, file, must] of FILES) {
  const res = await fetch(from + url, { redirect: 'follow' });
  const body = await res.text();
  if (!res.ok || body.length < 20 || !must.test(body)) { console.log(`✗ ${url}: ${res.status}, ${body.length} bytes, not what was expected. Nothing was written.`); process.exit(1); }
  got.push([file, body]);
  console.log(`✓ ${url}  ${body.length} bytes`);
}
for (const [url, file, must] of OPTIONAL) {
  const res = await fetch(from + url, { redirect: 'follow' });
  const body = await res.text();
  if (res.ok && must.test(body)) { got.push([file, body]); console.log(`✓ ${url}  ${body.length} bytes`); } else console.log(`– ${url}: not served for this project (${res.status}); left out`);
}
for (const [file, body] of got) {
  const to = path.join(ROOT, 'src', file);
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, body);
}
console.log(`Sign-in helper copied from ${from} into src/__/`);
