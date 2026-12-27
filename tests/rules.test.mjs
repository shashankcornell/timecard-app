// node --test tests/
import test from 'node:test'; import assert from 'node:assert/strict';
import { parse, buildCard, minutes, iso } from '../docs/js/rules.js'; import { totals } from '../docs/js/hours.js';
const now = Date.UTC(2026, 11, 27), at = (h, m = 0) => h * 60 + m, two = (slot, t, u = t) => ({ slot, texts: [t, u] });
const go = (...r) => buildCard(r, now);
test('reads stamps', () => {
  assert.equal(parse('26DEC211:21PM').time, at(13, 21)); assert.equal(parse('26 DEC 21 11:21PM').time, at(23, 21));
  assert.equal(parse('6DFC21 12:05AM').time, at(0, 5)); assert.equal(parse('26JAN04 12:30PM').time, at(12, 30));
  assert.equal(parse('10:00 AM').date, null); assert.equal(parse('26DEC21 9:75AM').time, null);
});
test('normal day, lunch break, day off', () => {
  const c = go(two(0, '26DEC21 9:00AM'), two(1, '26DEC21 12:00PM'), two(2, '26DEC21 12:30PM'), two(3, '26DEC21 5:00PM'), two(9, 'OFF'));
  assert.equal(iso(c.week), '2026-12-21'); assert.deepEqual(c.shifts.map(minutes), [180, 270]); assert.ok(c.shifts.every(s => s.ok)); assert.deepEqual(c.off, [2]);
});
test('overnight on one row group and across two', () => {
  assert.equal(minutes(go(two(12, '26DEC24 11:02PM'), two(14, '26DEC25 7:00AM')).shifts[0]), 478);
  const c = go(two(12, '26DEC24 11:00PM'), two(16, '26DEC25 7:00AM')); assert.equal(c.shifts.length, 1); assert.equal(minutes(c.shifts[0]), 480); assert.ok(c.shifts[0].ok);
});
test('things a person must check are held', () => {
  for (const c of [go(two(0, '26DEC21 9:00AM')), go(two(0, '10:00 AM'), two(3, '26DEC21 2:00PM')), go(two(0, '26DEC21 9:00AM'), two(3, '26DEC21 1:00PM', '26DEC21 7:00PM')),
    go(two(0, '26DEC21 9:00AM'), two(3, 'xx')), go(two(0, '26DEC23 9:00AM'), two(3, '26DEC23 1:00PM')), go(two(0, '26DEC21 9:00AM'), two(1, '26DEC21 9:00AM'))])
    assert.ok(totals(c.shifts, 10).waiting > 0, JSON.stringify(c.shifts));
});
test('a missing punch never borrows from another day', () => {
  const c = go(two(0, '26DEC21 9:00AM'), two(4, '26DEC22 9:00AM'), two(7, '26DEC22 1:00PM')); assert.equal(minutes(c.shifts[0]), null); assert.equal(minutes(c.shifts[1]), 240);
});
test('unclear AM/PM is suggested and flagged', () => { const s = go(two(0, '26DEC21 9:06AM'), two(3, '26DEC21 1:21')).shifts[0]; assert.equal(s.end, at(13, 21)); assert.equal(s.ok, false); });
test('week over New Year', () => {
  const c = buildCard([two(12, '26DEC31 9:00AM'), two(15, '26DEC31 5:00PM'), two(16, '27JAN01 9:00AM'), two(19, '27JAN01 5:00PM')], Date.UTC(2027, 0, 4));
  assert.equal(iso(c.week), '2026-12-28'); assert.ok(c.shifts.every(s => s.ok), JSON.stringify(c.shifts));
});
test('New Year overnight', () => assert.ok(buildCard([two(0, '26DEC28 9:00AM'), two(3, '26DEC28 5:00PM'), two(12, '26DEC31 11:00PM'), two(14, '27JAN01 7:00AM')], Date.UTC(2027, 0, 4)).shifts.every(s => s.ok)));
test('pay', () => { const s = [{ start: at(9), end: at(17, 20), ok: true }]; assert.equal(totals(s, 15.5).pay, 129.17); assert.equal(totals(s, 0).pay, null); });
const T = c => c.shifts.map(s => [s.day, minutes(s), s.ok]);
test('stamped in the next day\'s box: the printed date decides', () => assert.deepEqual(T(go(two(1, '26DEC21 9:59AM'), two(4, '26DEC21 3:00PM'), two(9, '26DEC23 10:01AM'), two(11, '26DEC23 3:02PM'), two(21, '26DEC26 9:59AM'), two(24, '26DEC26 4:02PM'))), [[0, 301, true], [2, 301, true], [5, 363, true]]));
test('back-to-back night shifts', () => assert.deepEqual(T(go(two(12, '26DEC24 11:00PM'), two(16, '26DEC25 7:00AM'), two(18, '26DEC25 11:00PM'), two(20, '26DEC26 7:00AM'))), [[3, 480, true], [4, 480, true]]));
test('Sunday night into Monday', () => assert.deepEqual(T(go(two(0, '26DEC21 9:00AM'), two(3, '26DEC21 5:00PM'), two(24, '26DEC27 11:00PM'), two(26, '26DEC28 7:00AM'))), [[0, 480, true], [6, 480, true]]));
test('whole grid a day off is flagged', () => assert.ok(go(two(4, '26DEC21 9:00AM'), two(7, '26DEC21 1:00PM'), two(8, '26DEC22 9:00AM'), two(11, '26DEC22 1:00PM')).shifts.every(s => !s.ok)));
test('a misread date is flagged', () => { const c = go(two(0, '26DEC21 9:00AM'), two(3, '26DEC22 5:00PM'), two(4, '26DEC22 9:00AM'), two(7, '26DEC22 5:00PM')); assert.ok(c.shifts.some(s => !s.ok), JSON.stringify(c)); });
test('overtime and tax', () => {
  const week = h => [{ start: 0, end: at(12), ok: true }, { start: 0, end: at(12), ok: true }, { start: 0, end: at(12), ok: true }, { start: 0, end: at(h - 36), ok: true }];
  const f = (h, r, o) => { const { over, regular, extra, gross, taken, pay } = totals(week(h), r, o); return [over / 60, regular, extra, gross, taken, pay]; };
  assert.deepEqual(f(45, 20, { overtime: true }), [5, 800, 150, 950, 0, 950]);
  assert.deepEqual(f(45, 20, {}), [0, 900, 0, 900, 0, 900]);
  assert.deepEqual(f(40, 20, { overtime: true }), [0, 800, 0, 800, 0, 800]);
  assert.deepEqual(f(45, 20, { overtime: true, tax: 10 }), [5, 800, 150, 950, 95, 855]);
  assert.deepEqual(f(45, 20, { tax: 7.65 }), [0, 900, 0, 900, 68.85, 831.15]);
  assert.deepEqual(f(45, 20, { tax: 0 }), [0, 900, 0, 900, 0, 900]);
});
