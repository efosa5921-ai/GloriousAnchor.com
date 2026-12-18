#!/usr/bin/env node
/**
 * Show what is trending on X right now and which of it the site would use as hashtags.
 *
 *   node scripts/trends.js                 list the trends per place, faith trends marked with ✝
 *   node scripts/trends.js "A headline"    also show the tags a post with that headline would carry
 *
 * Needs X_API_KEY and X_API_SECRET (or X_BEARER_TOKEN). X bills one small request per place, so run it sparingly.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchTrends, faithTrends, pickTags, trendFit } from './lib/trends.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
const NAMES = { 1: 'Worldwide', 23424977: 'United States', 23424975: 'United Kingdom', 23424908: 'Nigeria' };

async function main() {
  const { site } = JSON.parse(await readFile(path.join(ROOT, 'feeds.json'), 'utf8'));
  const places = Array.isArray(site.xTrendPlaces) ? site.xTrendPlaces : [];
  if (!places.length) { console.log('trends: site.xTrendPlaces is empty, nothing to look up.'); return; }
  if (!env.X_BEARER_TOKEN && !(env.X_API_KEY && env.X_API_SECRET)) { console.log('trends: no X credentials set, skipping.'); return; }
  const trends = await fetchTrends({ places, key: env.X_API_KEY, secret: env.X_API_SECRET, bearer: env.X_BEARER_TOKEN, warn: (m) => console.warn(`✗ ${m}`) });
  for (const place of places) {
    const here = trends.filter((t) => t.place === place);
    console.log(`\n${NAMES[place] || `Place ${place}`} — ${here.length} trend(s)`);
    for (const t of here) console.log(`  ${trendFit(t.name) ? '✝' : ' '} ${t.name}${t.count ? ` (${t.count.toLocaleString('en')} posts)` : ''}`);
  }
  const faith = faithTrends(trends);
  console.log(`\nFaith trends: ${faith.map((t) => t.name).join(', ') || 'none right now'}`);
  const headline = process.argv.slice(2).join(' ').trim();
  if (headline) console.log(`Tags for "${headline}": ${pickTags({ title: headline }, trends).join(' ') || 'none'}`);
  if (!trends.length) process.exitCode = 1;
}

main().catch((err) => { console.error(`✗ ${err.message}`); process.exit(1); });
