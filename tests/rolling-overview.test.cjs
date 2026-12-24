const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { emptyDay, rollingTraffic } = require("../src/lib/library-overview.ts");
const { latestClosedLa7DayRange, shiftDay } = require("../src/lib/seo-date-range.ts");

const series = (end, length = 14) => ({
  daily: new Map(Array.from({ length }, (_, i) => [
    shiftDay(end, -i), { ...emptyDay(), organicSessions: i, clicks: i, impressions: 4 * i, organicRegistrations: 1 },
  ])),
  periods: [],
});

test("the rolling week advances at LA midnight only after the latest day has evidence", () => {
  const evidence = series("2026-12-24", 16);
  const read = (time) => rollingTraffic(evidence, latestClosedLa7DayRange(new Date(time)).end);
  assert.equal(read("2026-12-24T07:59:59Z").range.end, "2026-12-22");
  const week = read("2026-12-24T08:00:00Z");
  assert.deepEqual(week.range, { start: "2026-12-17", end: "2026-12-23" });
  assert.equal(week.daily.at(-1).date, "2026-12-23");
  assert.equal(week.daily[0].previousDate, "2026-12-10");
  assert.equal(week.daily.at(-1).previousDate, "2026-12-16");
  assert.equal(week.metrics.organicSessions.current, 28);
  assert.equal(week.metrics.organicSessions.previous, 77);
  evidence.daily.get("2026-12-23").organicSessions = null;
  assert.equal(read("2026-12-24T08:01:00Z").range.end, "2026-12-22");
});

test("a gap selects the last consecutive seven dates instead of stitching days together", () => {
  const source = series("2027-01-05");
  source.daily.delete("2027-01-03");
  const week = rollingTraffic(source, "2027-01-05");
  assert.deepEqual(week.range, { start: "2026-12-27", end: "2027-01-02" });
  assert.equal(week.metrics.organicSessions.current, 42);
  assert.equal(week.metrics.organicSessions.previous, null);
  source.daily.delete("2026-12-27");
  assert.equal(rollingTraffic(source, "2027-01-05"), null);
});

test("exact weekly observations take precedence without creating daily points or adding registrations", () => {
  const source = series("2026-12-21");
  const range = { start: "2026-12-15", end: "2026-12-21" };
  source.periods.push(
    { ...range, organicSessions: { value: 19 }, organicRegistrations: { value: 3 } },
    { start: "2026-12-08", end: "2026-12-14", organicSessions: { value: 66 } },
    { start: "2026-12-17", end: "2026-12-22", organicSessions: { value: 99 } },
    { start: "2026-12-17", end: "2026-12-23", organicSessions: { value: 110 } },
  );
  const week = rollingTraffic(source, "2026-12-22");
  assert.deepEqual(week.metrics.organicSessions, { range, current: 19, previous: 66 });
  assert.deepEqual(week.metrics.organicRegistrations, { range, current: 3, previous: null });
  source.daily.clear();
  const summary = rollingTraffic(source, "2026-12-22");
  assert.deepEqual(summary.metrics, { ...week.metrics, clicks: { range: null, current: null, previous: null },
    impressions: { range: null, current: null, previous: null } });
  assert.ok(summary.daily.every(day => day.current.organicSessions === null));
});

test("partial GSC and registration evidence never turns into a full seven-day metric", () => {
  const source = series("2026-12-23");
  source.daily.get("2026-12-23").clicks = null;
  source.daily.get("2026-12-14").impressions = null;
  source.daily.get("2026-12-10").organicSessions = null;
  source.periods.push({ start: "2026-12-17", end: "2026-12-22", organicRegistrations: { value: 6 } });
  const { metrics, daily } = rollingTraffic(source, "2026-12-23");
  assert.equal(metrics.organicSessions.current, 21);
  assert.equal(metrics.organicSessions.previous, null);
  assert.deepEqual(metrics.clicks, { current: null, previous: 70, range: null });
  assert.equal(metrics.impressions.current, 84);
  assert.equal(metrics.impressions.previous, null);
  assert.equal(metrics.organicRegistrations.current, null);
  assert.equal(daily.at(-1).current.organicSessions, 0);
  assert.equal(daily.at(-1).current.clicks, null);
  assert.equal(daily.at(-2).current.clicks, 1);
  assert.equal(daily[0].previous.organicSessions, null);
});

test("session comparisons cannot mix whole-interval GA4 and summed daily observations", () => {
  const source = series("2026-12-22");
  for (const row of source.daily.values()) row.totalSessions = 20;
  const prior = {start:"2026-12-09",end:"2026-12-15",organicSessions:{value:76},totalSessions:{value:138}};
  const current = {start:"2026-12-16",end:"2026-12-22",organicSessions:{value:22},totalSessions:{value:144}};
  source.periods = [prior];
  let week = rollingTraffic(source, current.end);
  assert.deepEqual(week.sessionBasisByMetric, {organicSessions:"daily",totalSessions:"daily"});
  assert.equal(week.metrics.totalSessions.previous,140);
  assert.equal(week.metrics.organicSessions.previous,70);
  source.periods = [current];
  week = rollingTraffic(source, current.end);
  assert.equal(week.metrics.organicSessions.previous,null);
  assert.equal(week.metrics.totalSessions.previous,null);
  source.periods = [current,prior];
  week = rollingTraffic(source, current.end);
  assert.deepEqual(week.sessionBasisByMetric, {organicSessions:"period",totalSessions:"period"});
  assert.equal(week.metrics.organicSessions.current,22);
  assert.equal(week.metrics.organicSessions.previous,76);
  assert.equal(week.metrics.totalSessions.current,144);
  assert.equal(week.metrics.totalSessions.previous,138);
  assert.equal(week.daily.reduce((sum,day)=>sum+day.current.totalSessions,0),140);
  source.periods = [{...current,totalSessions:null},prior];
  week = rollingTraffic(source,current.end);
  assert.deepEqual(week.sessionBasisByMetric,{organicSessions:"period",totalSessions:"daily"});
  source.daily.get("2026-12-11").totalSessions=null;
  assert.equal(rollingTraffic(source,current.end).metrics.totalSessions.previous,null);
});
