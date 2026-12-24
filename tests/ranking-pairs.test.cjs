const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { measuredSeries } = require("../src/lib/ranking-overview.ts");

const before = "2026-12-01", after = "2026-12-15", later = "2026-12-29";
const now = new Date("2027-01-02T12:00:00Z");
const mobile = "GROWTH_APPROVED_MOBILE", supplement = "GROWTH_APPROVED_SUPPLEMENT";
const hit = (periodKey, keyword, rank, scope = "GROWTH_APPROVED") => ({
  site: "flatkey.ai", source: "serp", period: { periodKey, scope }, keyword, rank,
  country: "US", language: "en", checkedAt: periodKey + "T10:00:00.000Z",
  url: "https://flatkey.ai/blog/sample", complete: true, exact: true, captureState: "ranked",
});
const miss = (period, keyword, depth) => ({
  ...hit(period, keyword, null), url: null, coveredThroughRank: depth,
  captureState: depth === 100 ? "outside100" : "incomplete", complete: depth === 100,
});
const series = (rows, device = "desktop", keys = [before, after]) => measuredSeries(keys, rows, now, device);
const count = (size, previous, current) => ({ size, previous, current });

test("paired cutoffs include confirmed lower ranks and misses only to their verified depth", () => {
  const timeline = series([
    hit(before, "ＧＰＵ   rental", 100), hit(after, "gpu rental", 10),
    hit(before, "Flat Key API", 3), miss(after, "flat key api", 100),
    miss(before, "OpenRouter API", 20), hit(after, "OpenRouter API", 20),
    miss(before, "unranked query", 50), miss(after, "unranked query", 10),
    miss(before, "partial results", 3), hit(after, "partial results", 1),
    hit(before, "discontinued", 1), hit(after, "new keyword", 1),
  ]);
  assert.equal(timeline.get(before).paired, undefined);
  const current = timeline.get(after);
  assert.deepEqual(current.paired, {
    all: { 3: count(5, 1, 1), 10: count(4, 1, 1), 20: count(3, 1, 2), 50: count(2, 1, 1) },
    brand: { 3: count(1, 1, 0), 10: count(1, 1, 0), 20: count(1, 1, 0), 50: count(1, 1, 0) },
    other: { 3: count(4, 0, 1), 10: count(3, 0, 1), 20: count(2, 0, 2), 50: count(1, 0, 1) },
  });
  assert.doesNotMatch(JSON.stringify(current), /unranked query|flat key api|discontinued/);
  assert.equal(current.ranked.length, 4);
});

test("the latest capture and best page win within one market and device", () => {
  const rows = [
    hit(before, "GPU rental", 1), hit(after, "GPU rental", 10),
    { ...hit(before, "GPU rental", 20, supplement), checkedAt: before + "T14:00:00.000Z" },
    { ...hit(after, "GPU rental", 4), url: "https://flatkey.ai/pricing" },
    hit(before, "GPU rental", 2, mobile), hit(after, "GPU rental", 50, mobile),
    hit(before, "desktop only", 2), hit(after, "desktop only", 1, mobile),
  ];
  const desktop = series(rows).get(after).paired;
  assert.deepEqual(desktop.all, { 3: count(1, 0, 0), 10: count(1, 0, 1), 20: count(1, 1, 1), 50: count(1, 1, 1) });
  assert.deepEqual(desktop.brand, {});
  assert.deepEqual(series(rows, "mobile").get(after).paired.all[10], count(1, 1, 0));
});

test("ambiguous markets or conflicting tasks, wrong source, and unknown depth cannot establish a pair", () => {
  const invalid = [
    { country: "BR", language: "pt" }, { country: "" }, { language: "es" }, { source: "database" },
    { source: "gsc" }, { site: "rackrate.org" }, { exact: false }, { complete: false },
    { url: "https://staging.flatkey.ai/blog/fake" }, { rank: 101 }, { rank: 2.5 },
    { checkedAt: "2027-02-01T10:00:00.000Z" }, { period: { periodKey: after, scope: "SCHEDULED" } },
  ].flatMap((changes, index) => {
    const keyword = "API price " + index;
    return [hit(before, keyword, 3), { ...hit(after, keyword, 1), ...changes }];
  });
  for (const depth of [undefined, 2, 3.5, 101]) {
    const keyword = "GPU price " + depth;
    invalid.push(hit(before, keyword, 1), miss(after, keyword, depth));
  }
  const snapshot = series([
    ...invalid, hit(before, "multiple markets", 10), hit(after, "multiple markets", 1),
    { ...hit(before, "multiple markets", 7), country: "BR", language: "pt" },
    hit(before, "conflict", 2), hit(after, "conflict", 3), miss(after, "conflict", 100),
    hit(before, "duplicate tasks", 1), { ...hit(after, "duplicate tasks", 1), evidenceId: "A" },
    { ...hit(after, "duplicate tasks", 12), evidenceId: "B" },
    hit(before, "failed", 3), { ...miss(after, "failed", 99), captureState: "failed" },
    hit(before, "ai invoice reconciliation", 2), hit(after, "ai invoice reconciliation", 1),
    hit(before, "stale", 1), hit(after, "stale", 1),
    { ...miss(after, "stale", 2), checkedAt: after + "T12:00:00.000Z" },
  ]).get(after);
  assert.equal(snapshot.paired, undefined);
});

test("no comparisons bridge a missing period or manufacture values above verified depth", () => {
  const rows = [hit(before, "GPU rental", 1), hit(later, "GPU rental", 3)];
  for (const keys of [[before, after, later], [before, later]]) {
    const timeline = series(rows, "desktop", keys);
    assert.equal(timeline.get(later).paired, undefined);
  }
  rows.push(miss(after, "GPU rental", 9));
  const timeline = series(rows, "desktop", [before, after, later]);
  assert.deepEqual(timeline.get(after).paired.all, { 3: count(1, 1, 0) });
  assert.deepEqual(timeline.get(later).paired.all, { 3: count(1, 0, 1) });
});
