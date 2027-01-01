/* The timetable in the week the clocks change where the visitor lives (New York: 14 March and 7 November 2027). */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const real = Date; const zone = process.env.TZ; process.env.TZ = 'America/New_York';
after(() => { globalThis.Date = real; if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
const src = await readFile(new URL('../src/members/altar.js', import.meta.url), 'utf8');
const part = src.slice(src.indexOf('const lasts ='), src.indexOf('function grouped('));
function at(when) {
  globalThis.Date = class extends real { constructor(...x) { super(...(x.length ? x : [when])); } static now() { return +new real(when); } };
  const { said, clocksChange, watches } = new Function('V', 'HOUR', 'h', `${part}; return { said, clocksChange, watches };`)({ length: 3, slots: [] }, 3600e3, (tag, attrs, text) => text);
  return (slot, days) => [said({ slot, days }).replace(/\s/g, ' '), clocksChange(watches(slot, days))];
}

test('a team is named by its coming days and hours, before, during and after the clocks change', () => {
  const before = at('2027-03-09T20:00:00Z'); assert.deepEqual(before('1-14', 'weekdays'), ['Monday to Friday, 9:00 AM – 12:00 PM (2 PM – 5 PM GMT)', 'The clocks change where you are: from Monday this watch starts at 10:00 AM.']);
  assert.match(before('1-02', 'weekdays')[0], /^Sunday to Thursday, 9:00 PM – 12:00 AM \(Monday to Friday, 2 AM – 5 AM GMT\)$/);
  const gone = at('2027-03-16T12:00:00Z'); assert.deepEqual(gone('1-14', 'weekdays'), ['Monday to Friday, 10:00 AM – 1:00 PM (2 PM – 5 PM GMT)', null]); assert.match(gone('1-02', 'weekdays')[0], /^Sunday to Thursday, 10:00 PM/);
  const winter = at('2027-01-05T12:00:00Z'); assert.deepEqual(winter('6-14', 'weekend'), ['Saturday and Sunday, 9:00 AM – 12:00 PM (2 PM – 5 PM GMT)', null]); assert.match(winter('1-05', 'daily')[0], /^Every day, 12:00 AM/);
  const autumn = at('2027-11-04T20:00:00Z'); assert.match(autumn('1-14', 'weekdays')[0], /^Monday to Friday, 10:00 AM/); assert.match(autumn('1-14', 'weekdays')[1], /from Monday this watch starts at 9:00 AM/);
});

test('GMT stands beside the time of a visitor in Nigeria, with its own days when they differ, and is left out where the clock is on GMT', () => {
  try {
    process.env.TZ = 'Africa/Lagos'; const lagos = at('2027-01-05T12:00:00Z');
    assert.equal(lagos('1-23', 'weekdays')[0], 'Tuesday to Saturday, 12:00 AM – 3:00 AM (Monday to Friday, 11 PM – 2 AM GMT)'); assert.equal(lagos('1-05', 'weekdays')[0], 'Monday to Friday, 6:00 AM – 9:00 AM (5 AM – 8 AM GMT)');
    assert.equal(lagos('3-23')[0], 'Thursday, 12:00 AM – 3:00 AM (Wednesday, 11 PM – 2 AM GMT)'); assert.match(lagos('1-23', 'daily')[0], /^Every day, 12:00 AM – 3:00 AM \(11 PM – 2 AM GMT\)$/);
    process.env.TZ = 'Africa/Accra'; assert.equal(at('2027-01-05T12:00:00Z')('1-14', 'weekdays')[0], 'Monday to Friday, 2:00 PM – 5:00 PM');
  } finally { process.env.TZ = 'America/New_York'; }
});
