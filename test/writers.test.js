import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWriters, writerFor, nameKey, bylineHtml, writerBoxHtml, renderWriterPage } from '../scripts/lib/writers.js';
import { renderPostPage } from '../scripts/lib/posts.js';

const site = { name: 'Glorious Anchor', url: 'https://gloriousanchor.com', verse: 'v' };
const writers = validateWriters({ writers: [
  { name: 'Cyril Ineh', title: 'Apostle', aliases: ['Apst. Cyril Ineh'], ministry: "God's Kingdom and Glory Ministries", location: 'Benin City, Nigeria', address: 'No 4, Agbonmwanre Street', phone: ['+234 805 781 5401'], email: 'c@example.com', bio: 'First paragraph.\n\nSecond.' },
  { name: '' }, { name: 'Cyril Ineh' },
] });

test('writers are tidied: a slug from the name, nameless and duplicate entries dropped', () => {
  assert.equal(writers.length, 1);
  assert.equal(writers[0].slug, 'cyril-ineh');
  assert.equal(writers[0].displayName, 'Apostle Cyril Ineh');
});

test('an author line names its writer with or without the title, and nobody else', () => {
  for (const a of ['Cyril Ineh', 'Apostle Cyril Ineh', 'Apst. Cyril Ineh', 'apostle  cyril ineh', 'Pastor Cyril Ineh']) assert.equal(writerFor(a, writers)?.slug, 'cyril-ineh', a);
  for (const a of ['The Glorious Anchor team', 'Cyril', 'Efosa Adun', '']) assert.equal(writerFor(a, writers), null, a);
  assert.equal(nameKey('Rev. Dr. John Smith'), 'john smith');
});

test('the byline links to the profile and the box shows the first paragraph of the bio', () => {
  assert.ok(bylineHtml('Apostle Cyril Ineh', writers).includes('href="../../writers/cyril-ineh/"'));
  assert.equal(bylineHtml('The Glorious Anchor team', writers), 'The Glorious Anchor team');
  const box = writerBoxHtml('Cyril Ineh', writers);
  assert.ok(box.includes('First paragraph.') && !box.includes('Second.'));
  assert.equal(writerBoxHtml('Efosa Adun', writers), '');
});

test('the profile page lists the writer\'s own articles and shows only what the file holds', () => {
  const posts = [{ slug: 'a', title: 'By Cyril', author: 'Apostle Cyril Ineh', publishedAt: Date.UTC(2026, 11, 1) }, { slug: 'b', title: 'By another', author: 'Efosa Adun', publishedAt: Date.UTC(2026, 11, 2) }];
  const html = renderWriterPage(writers[0], posts, site);
  for (const want of ['Apostle Cyril Ineh', "God&#39;s Kingdom and Glory Ministries", 'No 4, Agbonmwanre Street', 'tel:+2348057815401', 'mailto:c@example.com', 'By Cyril', '"@type":"Person"', 'https://gloriousanchor.com/writers/cyril-ineh/']) assert.ok(html.includes(want), want);
  assert.ok(!html.includes('By another'));
  assert.ok(!/born|birth|1962/i.test(html), 'no date of birth');
  assert.ok(renderWriterPage(writers[0], [], site).includes('will be listed here'));
});

test('an article by a writer carries the linked byline, the box and the author address in its data', () => {
  const tpl = '<p>{{author}}</p>{{writerBox}}{{jsonld}}';
  const post = { title: 'T', summary: 'S', url: 'https://gloriousanchor.com/articles/t/', slug: 't', author: 'Apostle Cyril Ineh', publishedAt: Date.UTC(2026, 11, 1), readingMinutes: 1, html: '' };
  const page = renderPostPage(tpl, post, site, [], writers);
  assert.ok(page.includes('rel="author"') && page.includes('About the writer') && page.includes('"url":"https://gloriousanchor.com/writers/cyril-ineh/"'));
  const plain = renderPostPage(tpl, { ...post, author: 'The Glorious Anchor team' }, site, [], writers);
  assert.ok(!plain.includes('About the writer') && !plain.includes('rel="author"'));
});

test('a profile shows the writer\'s own words and statement of faith when the file has them', () => {
  const [w] = validateWriters({ writers: [{ name: 'Cyril Ugochukwu Ineh', title: 'Apostle', slug: 'cyril-ineh', aliases: ['Cyril Ineh'], role: 'Founder', ministry: 'God\'s Kingdom and Glory Ministries',
    bio: 'First.\n\nSecond.', quote: 'My strength lies in the Holy Spirit of God.', beliefs: ['Baptism by immersion', 'The name of Jesus Christ'] }] });
  assert.ok(writerFor('Apostle Cyril Ineh', [w]) && writerFor('Apst. Cyril Ugochukwu Ineh', [w]), 'short and full names both find the writer');
  const html = renderWriterPage(w, [], { name: 'Glorious Anchor', url: 'https://gloriousanchor.com' });
  assert.match(html, /<blockquote class="writer__quote"><p>“My strength lies in the Holy Spirit of God\.”/);
  assert.match(html, /Statement of faith[\s\S]*<li>Baptism by immersion<\/li>[\s\S]*<li>The name of Jesus Christ<\/li>/);
  assert.match(html, /Founder, God&#39;s Kingdom and Glory Ministries/);
  const plain = renderWriterPage(validateWriters({ writers: [{ name: 'A Writer' }] })[0], [], { name: 'Glorious Anchor', url: 'https://gloriousanchor.com' });
  assert.ok(!plain.includes('Statement of faith') && !plain.includes('writer__quote'));
});
