#!/usr/bin/env node
/**
 * Takes the phone screenshots for the Google Play listing from the live site, at 1215 x 2160 (9:16).
 * Run by the "Store screenshots" workflow:  node scripts/store-screens.mjs <folder> [site address]
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const [out = 'store-screens', base = 'https://gloriousanchor.com'] = process.argv.slice(2);
const PAGES = [
  ['1-top-stories', '/'],
  ['2-prophecy-in-the-news', '/pitn/'],
  ['3-prayer-times', '/pray/'],
  ['4-our-articles', '/articles/'],
  ['5-teaching', '/teaching/'],
  ['6-find-a-church', '/church-finder/'],
  ['7-bible-quiz', '/quiz/'],
  ['8-members', '/members/'],
  ['9-radio', '/radio/'],
  ['10-video', '/tv/'],
  ['11-generals', '/generals/'],
  ['12-news', '/news/'],
  ['13-holy-spirit', '/holyspirit/'],
  ['14-digest', '/digest/'],
];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 405, height: 720 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  locale: 'en-US', timezoneId: 'America/New_York', colorScheme: 'light',
  userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
});
let failed = 0;
for (const [name, where] of PAGES) {
  const page = await context.newPage();
  try {
    const answer = await page.goto(base + where, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(2500); // pictures and the slider settle
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    console.log(`✓ ${name}: ${where} answered ${answer?.status()}`);
  } catch (e) { failed++; console.log(`✗ ${name}: ${where} — ${String(e.message).split('\n')[0]}`); }
  await page.close();
}
await browser.close();
process.exit(failed === PAGES.length ? 1 : 0);
