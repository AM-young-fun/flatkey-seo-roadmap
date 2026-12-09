const test = require('node:test');
const assert = require('node:assert/strict');
const {seoCollectionWindow} = require('../scripts/lib/seo-collection-window.cjs');

test('11:00 Beijing uses the previous Los Angeles day, not Beijing yesterday', () => {
  const before = seoCollectionWindow(new Date('2026-12-10T02:59:59Z'));
  assert.deepEqual(before.scheduledSourceDates, []);
  assert.equal(before.patrolDate, null);
  const run = seoCollectionWindow(new Date('2026-12-10T03:00:00Z'));
  assert.deepEqual(run.scheduledSourceDates, ['2026-12-08']);
  assert.equal(run.retrySourceDate, '2026-12-07');
  assert.equal(run.patrolDate, '2026-12-10');
});

test('weekends run daily and Monday does not duplicate a three-day batch', () => {
  assert.deepEqual(seoCollectionWindow(new Date('2026-12-12T03:00:00Z')).scheduledSourceDates, ['2026-12-10']);
  assert.deepEqual(seoCollectionWindow(new Date('2026-12-14T03:00:00Z')).scheduledSourceDates, ['2026-12-12']);
});

test('Los Angeles midnight, DST and year boundaries retain complete source days', () => {
  assert.deepEqual(seoCollectionWindow(new Date('2026-12-09T07:59:59Z')).scheduledSourceDates, ['2026-12-07']);
  assert.deepEqual(seoCollectionWindow(new Date('2026-12-09T08:00:00Z')).scheduledSourceDates, ['2026-12-08']);
  assert.deepEqual(seoCollectionWindow(new Date('2026-07-10T03:00:00Z')).scheduledSourceDates, ['2026-07-08']);
  assert.deepEqual(seoCollectionWindow(new Date('2027-01-01T03:00:00Z')).scheduledSourceDates, ['2026-12-30']);
});
