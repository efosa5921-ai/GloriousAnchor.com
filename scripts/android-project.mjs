#!/usr/bin/env node
/**
 * Writes the Android project for the Play Store app from android/twa-manifest.json, using the same library that
 * Google's Bubblewrap tool uses. The app is a "Trusted Web Activity": it opens gloriousanchor.com full screen, with
 * no address bar once the site vouches for the app in /.well-known/assetlinks.json. Run by the "Android app"
 * workflow:  node scripts/android-project.mjs <folder> [versionCode]
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(`${process.cwd()}/`);
const { TwaManifest, TwaGenerator, ConsoleLog } = require('@bubblewrap/core');
const [out, code] = process.argv.slice(2);
if (!out) { console.error('Say which folder to write the project to.'); process.exit(1); }

const json = JSON.parse(await readFile(new URL('../android/twa-manifest.json', import.meta.url), 'utf8'));
if (code) { json.appVersionCode = Number(code); json.appVersion = `1.0.${Number(code) - 1}`; } // Play needs a higher number for every upload
const manifest = new TwaManifest(json);
const wrong = manifest.validate();
if (wrong) { console.error(`✗ android/twa-manifest.json: ${wrong}`); process.exit(1); }
await new TwaGenerator().createTwaProject(out, manifest, new ConsoleLog('android'));
console.log(`✓ Android project written to ${out}: ${json.packageId}, version ${json.appVersion} (${json.appVersionCode}).`);
