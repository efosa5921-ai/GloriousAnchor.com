import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trendWords, trendFit, hashtag, faithTrends, pickTags, fetchTrends, subjectWords } from '../scripts/lib/trends.js';
import { xText, X_MAX } from '../scripts/lib/announce.js';

const t = (name, count = 0, place = 1) => ({ name, count, place });

test('trendWords splits hashtags and phrases into words', () => {
  assert.deepEqual(trendWords('#JesusIsLord'), ['Jesus', 'Is', 'Lord']);
  assert.deepEqual(trendWords('Psalm 91'), ['Psalm', '91']);
});

test('faith trends are recognised and look-alikes are not', () => {
  for (const name of ['Jesus', '#JesusIsLord', '#jesusislord', 'Holy Spirit', 'Thank You Jesus', 'God is Good', '#PraiseGod', 'Psalm 91', '#SundayService', 'Amen', 'Bible Study', 'O Adonai'])
    assert.equal(trendFit(name), 'faith', name);
  for (const name of ['Merry Christmas', '#ChristmasEve', 'Good Friday', 'Happy Easter', 'Holy Week']) assert.equal(trendFit(name), 'season', name);
  for (const name of ['Godzilla', '#Godswill', 'Spirit Airlines', 'Holy', 'Love', 'Happy Sunday', 'Lord of the Rings', 'Pray for Japan', '#NoGod', 'God is dead', 'Pastor Chris', 'Taylor Swift', 'Christian Bale', '2027', 'Black Friday', 'Nigeria', '#Nigeria', 'Shabbat Shalom', 'Jummah Mubarak', 'Apostle', 'King', 'House of Lords', 'Lords'])
    assert.equal(trendFit(name), null, name);
});

test('a trend that names the subject of the post fits that post only', () => {
  const nigeria = { title: 'FESTAC 77 Prayer Points, Part 2: Purge the Land, Heal Nigeria', summary: 'Prayer points for Nigeria against the idolatry of FESTAC 77, with a scripture for each.' };
  assert.deepEqual([...subjectWords(nigeria)].sort(), ['festac', 'nigeria']);
  assert.deepEqual(pickTags(nigeria, [t('Land', 900000), t('Points', 900000), t('Part', 900000)]), []);
  assert.deepEqual(pickTags(nigeria, [t('Taylor Swift', 900000), t('Nigeria', 50000), t('Jesus', 20000), t('Amen', 90000)]), ['#Nigeria', '#Amen']);
  assert.deepEqual(pickTags({ title: 'A quiet word on patience' }, [t('Nigeria', 50000), t('Taylor Swift', 900000)]), []);
  assert.deepEqual(pickTags(nigeria, [t('Pray for Nigeria', 10)]), ['#PrayForNigeria']);
});

test('pickTags caps the number, drops repeats and tags already in the headline', () => {
  const trends = [t('#Jesus', 5), t('Jesus', 900, 23424977), t('Holy Spirit', 700), t('#PraiseGod', 800)];
  assert.deepEqual(pickTags({ title: 'A quiet word on patience' }, trends), ['#Jesus']);
  assert.deepEqual(pickTags({ title: 'Why we praise at midnight' }, trends), ['#PraiseGod', '#Jesus']);
  assert.deepEqual(pickTags({ title: 'Walking in the Holy Spirit' }, trends, { max: 3 }), ['#HolySpirit', '#Jesus']);
  assert.deepEqual(pickTags({ title: 'How Holy Gabbana found Christ in jail' }, trends), ['#Jesus']);
  assert.deepEqual(pickTags({ title: 'Why #Jesus matters' }, trends, { max: 1 }), ['#PraiseGod']);
  const season = [t('Merry Christmas', 900000), t('Amen', 10)];
  assert.deepEqual(pickTags({ title: 'Seventeen killed in village attack' }, season), ['#Amen']);
  assert.deepEqual(pickTags({ title: 'What Christmas means for the church' }, season), ['#MerryChristmas', '#Amen']);
  assert.deepEqual(pickTags({ title: 'Services resume', summary: 'On Friday the State of Texas said churches may reopen.' }, [t('Friday', 9), t('State', 9), t('Texas', 5)]), ['#Texas']);
  assert.deepEqual(pickTags({ title: 'x' }, []), []);
});

test('hashtag and faithTrends', () => {
  assert.equal(hashtag('Holy Spirit'), '#HolySpirit');
  assert.equal(hashtag('#PraiseGod'), '#PraiseGod');
  assert.equal(hashtag('psalm 91'), '#Psalm91');
  assert.equal(hashtag('2027'), '');
  assert.deepEqual(faithTrends([t('Taylor Swift', 9), t('Jesus', 5), t('#jesus', 7), t('Amen', 6)]).map((x) => x.name), ['#jesus', 'Amen']);
});

test('X post text carries tags only while the whole headline fits', () => {
  const site = { name: 'Glorious Anchor', url: 'https://gloriousanchor.com', xHandle: '@gloriousanchor' };
  const a = { id: 'o', title: 'Title o', internal: true, url: 'https://gloriousanchor.com/articles/o/' };
  assert.equal(xText(a, site, ['#Jesus', '#Amen']), 'Title o via @gloriousanchor #Jesus #Amen\nhttps://gloriousanchor.com/articles/o/');
  const long = { ...a, title: 'y'.repeat(225) };
  const text = xText(long, site, ['#Jesus', '#HolySpiritComeDown']);
  assert.ok(text.includes('y'.repeat(225)) && text.includes('#Jesus') && !text.includes('#HolySpirit'));
  assert.ok(text.length - long.url.length + 23 <= X_MAX);
  assert.ok(!xText({ ...a, title: 'y'.repeat(400) }, site, ['#Jesus']).includes('#Jesus'));
});

test('fetchTrends asks once per place, sends the token, and survives a failing place', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push([url, opts.headers.authorization.split(' ')[0]]);
    if (url.endsWith('/oauth2/token')) return { ok: true, json: async () => ({ access_token: 'tok' }) };
    if (url.includes('/woeid/2?')) return { ok: false, status: 429, text: async () => 'slow down' };
    return { ok: true, json: async () => ({ data: [{ trend_name: 'Jesus', tweet_count: 1200 }, { trend_name: 'Quiet' }] }) };
  };
  const warnings = [];
  const got = await fetchTrends({ places: [1, 2], key: 'k', secret: 's', fetchImpl, warn: (m) => warnings.push(m) });
  assert.deepEqual(got, [{ name: 'Jesus', count: 1200, place: 1 }, { name: 'Quiet', count: 0, place: 1 }]);
  assert.deepEqual(calls.map((c) => c[1]), ['Basic', 'Bearer', 'Bearer']);
  assert.equal(warnings.length, 1);
  await assert.rejects(fetchTrends({ places: [1], fetchImpl }), /no X key/);
});
