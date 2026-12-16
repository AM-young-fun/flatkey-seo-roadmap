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

test('weekends, makeup Sundays and public holidays leave no work, even after 18:00', () => {
  for (const day of ['2026-12-12', '2026-12-13', '2027-01-01', '2027-01-31', '2027-02-12', '2027-02-14']) {
    for (const time of ['11:00', '18:30']) {
      const run = seoCollectionWindow(new Date(day + 'T' + time + ':00+08:00'));
      assert.deepEqual(run.scheduledSourceDates, [], day);
      assert.equal(run.retrySourceDate, null);
      assert.deepEqual(run.dailyReportDates, []);
      assert.equal(run.retryReportDate, null);
      assert.equal(run.patrolDate, null);
    }
  }
});

test('Monday includes skipped LA source days, with one patrol and a separate retry', () => {
  const monday = seoCollectionWindow(new Date('2026-12-14T11:00:00+08:00'));
  assert.deepEqual(monday.scheduledSourceDates, ['2026-12-10', '2026-12-11', '2026-12-12']);
  assert.equal(monday.retrySourceDate, '2026-12-09');
  assert.deepEqual(monday.dailyReportDates, []);
  assert.equal(monday.patrolDate, '2026-12-14');
  const tuesday = seoCollectionWindow(new Date('2026-12-15T11:00:00+08:00'));
  assert.deepEqual(tuesday.scheduledSourceDates, ['2026-12-13']);
});

test('holiday catch-up includes each closed LA day once, across years and long breaks', () => {
  const early = seoCollectionWindow(new Date('2027-01-04T10:59:59+08:00'));
  assert.deepEqual(early.scheduledSourceDates, []);
  assert.equal(early.retrySourceDate, null);
  const january = seoCollectionWindow(new Date('2027-01-04T11:00:00+08:00'));
  assert.deepEqual(january.scheduledSourceDates, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(january.retrySourceDate, '2026-12-29');
  const february = seoCollectionWindow(new Date('2027-02-15T11:00:00+08:00'));
  assert.deepEqual(february.scheduledSourceDates, [
    '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08',
    '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13',
  ]);
  assert.equal(february.retrySourceDate, '2027-02-02');
  assert.equal(february.patrolDate, '2027-02-15');
});

test('a late holiday restart includes the newly closed day without losing the earliest date', () => {
  const late = seoCollectionWindow(new Date('2027-01-04T18:00:00+08:00'));
  assert.deepEqual(late.scheduledSourceDates, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  assert.deepEqual(late.dailyReportDates, ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04']);
  assert.equal(late.retryReportDate, '2026-12-30');
});

test('Los Angeles midnight, DST and year boundaries retain complete source days', () => {
  assert.deepEqual(seoCollectionWindow(new Date('2026-12-09T07:59:59Z')).scheduledSourceDates, ['2026-12-07']);
  assert.deepEqual(seoCollectionWindow(new Date('2026-12-09T08:00:00Z')).scheduledSourceDates, ['2026-12-08']);
  assert.deepEqual(seoCollectionWindow(new Date('2026-07-10T03:00:00Z')).scheduledSourceDates, ['2026-07-08']);
  assert.deepEqual(seoCollectionWindow(new Date('2027-03-15T03:00:00Z')).scheduledSourceDates, ['2027-03-11', '2027-03-12', '2027-03-13']);
});
