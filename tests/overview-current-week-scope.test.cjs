const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { browserForDisplay, browserTrafficForDisplay, displayWeekEnd, rangeInDisplayWeek, rollingForDisplay } = require("../src/lib/overview-display-scope.ts");

const current = { start: "2026-12-25", end: "2026-12-31" };
const archive = { start: "2026-12-18", end: "2026-12-24" };
const rolling = range => ({ range, daily: [], metrics: {} });
const browser = cutoff => ({ cutoff, week: [], gsc: [], ga4: [] });

test("a current Friday cannot display the previous rolling week", () => {
  assert.equal(rollingForDisplay(rolling({ start: "2026-12-17", end: "2026-12-23" }), current), null);
  assert.equal(rollingForDisplay(rolling({ start: "2026-12-25", end: "2026-12-31" }), current).range.start, current.start);
});

test("browser quick reports are scoped to the selected week", () => {
  assert.equal(browserForDisplay(browser("2026-12-23"), current), null);
  assert.equal(browserForDisplay(browser("2026-12-25"), current).cutoff, "2026-12-25");
  assert.equal(browserForDisplay(browser("2026-12-23"), archive).cutoff, "2026-12-23");
});

test("traffic aggregates cannot cross the selected week even when their cutoff does", () => {
  const report = browser("2026-12-25");
  report.week = [{ date: "2026-12-24", clicks: 1, impressions: 2 }];
  report.ga4 = [{ site: "flatkey.ai", start: "2026-12-19", end: "2026-12-25", kind: "organicSessions", value: 1, freshness: "observed" }];
  assert.equal(browserTrafficForDisplay(report, current), null);
  report.week = [{ date: "2026-12-25", clicks: 1, impressions: 2 }];
  report.ga4[0].start = "2026-12-25";
  assert.equal(browserTrafficForDisplay(report, current).cutoff, "2026-12-25");
});

test("range checks reject cross-week and malformed ordering without filling gaps", () => {
  assert.equal(rangeInDisplayWeek({ start: "2026-12-24", end: "2026-12-30" }, current), false);
  assert.equal(rangeInDisplayWeek({ start: "2026-12-26", end: "2026-12-25" }, current), false);
  assert.equal(rangeInDisplayWeek(undefined, current), false);
  assert.equal(displayWeekEnd(current.start), current.end);
});
