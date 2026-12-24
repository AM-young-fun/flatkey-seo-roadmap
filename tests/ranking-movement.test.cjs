const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { measuredSeries, indexSnapshot, publicIndex } = require("../src/lib/ranking-overview.ts");

const before = "2026-12-01", after = "2026-12-15", now = new Date("2026-12-24T12:00:00Z");
const url = "https://flatkey.ai/blog/sample";
const check = (periodKey, keyword, outcome, fields = {}) => ({
  site: "flatkey.ai", source: "serp", period: { periodKey, scope: "GROWTH_APPROVED" },
  keyword, country: "US", language: "en", checkedAt: periodKey + "T10:00:00.000Z", exact: true,
  ...((outcome === "hit") ? { rank: 15, url, complete: true, captureState: "ranked" }
    : { rank: null, url: null, complete: outcome === 100, coveredThroughRank: outcome,
        captureState: outcome === 100 ? "outside100" : "incomplete" }),
  ...fields,
});
const row = (keyword, changes) => ({ keyword, country: "US", rank: 15, url, checkedAt: before + "T10:00:00.000Z", ...changes });
const index = ranked => new Map([[after, { basis: "index", ranked }]]);
const run = (rows, labs, device = "desktop") => measuredSeries([before, after], rows, now, device, labs);

test("only a newer exact desktop miss reaching an index position can supersede that position", () => {
  const saved = [row("ＧＰＵ  API"), row("rental", { rank: 100 }), row("lower"), row("unknown", { checkedAt: null }),
    row("same day", { checkedAt: after + "T10:00:00.000Z" }), row("other country"), row("not exact"),
    row("ambiguous"), row("newest", { checkedAt: "2026-12-16T01:00:00Z" }), row("bad depth"), row("unrelated scope")];
  const labs = index(saved);
  const evidence = [
    check(after, "gpu api", 15), check(after, "rental", 100), check(after, "lower", 14),
    check(after, "unknown", 100), check(after, "same day", 100), check(after, "other country", 100, { country: "BR" }),
    check(after, "not exact", 100, { exact: false }), check(after, "ambiguous", 100), check(after, "ambiguous", "hit"),
    check(after, "newest", 100), check(after, "bad depth", 99.9),
    check(after, "unrelated scope", 100, { period: { periodKey: after, scope: "SCHEDULED" } }),
  ];
  run(evidence, labs);
  const annotated = labs.get(after).ranked;
  assert.deepEqual(annotated.filter(r => r.superseded).map(r => r.keyword), ["ＧＰＵ  API", "rental"]);
  assert.deepEqual(annotated.map(({ superseded: _superseded, ...rest }) => rest), saved);
  assert.equal(saved.some(r => r.superseded), false);
});

test("movement reconciles original markets, incomplete checks, confirmed losses and missing words", () => {
  const prior = ["GPU API", "new market", "mixed", "verified", "partial", "omitted", "failed", "short result"];
  const series = run([
    ...prior.map(keyword => check(before, keyword, "hit")),
    check(after, "gpu   api", "hit", { url: url + "-2" }), check(after, "gpu api", "hit", { rank: 1 }),
    check(after, "new market", 100, { country: "BR" }),
    check(after, "mixed", 100), check(after, "mixed", 99, { country: "ES" }),
    check(after, "verified", 100), check(after, "verified", 100, { country: "ES" }),
    check(after, "partial", 99), check(after, "failed", 100, { exact: false, captureState: "failed" }),
    check(after, "short result", 100, { coveredThroughRank: 99 }),
    check(after, "new query", "hit"),
  ]);
  assert.equal(series.get(before).movement, undefined);
  const result = series.get(after);
  assert.deepEqual(result.movement, { retained: 1, added: 1, lost: 1, unknown: 5, unchecked: 1 });
  assert.doesNotMatch(JSON.stringify(result), /partial|omitted|verified|mixed/);
});

test("latest checks replace stale misses and no movement crosses an absent period or a device boundary", () => {
  const phone = periodKey => ({ period: { periodKey, scope: "GROWTH_APPROVED_MOBILE" } });
  const evidence = [
    check(before, "GPU API", "hit"), check(after, "GPU API", 100),
    check(after, "GPU API", 5, { checkedAt: after + "T11:00:00.000Z" }),
    check(before, "GPU API", "hit", phone(before)), check(after, "GPU API", 100, phone(after)),
    check(after, "phone only", "hit", phone(after)), check(after, "mobile term", 100, phone(after)),
  ];
  const labs = index([row("GPU API"), row("mobile term")]);
  assert.deepEqual(run(evidence, labs).get(after).movement, { retained: 0, added: 0, lost: 0, unknown: 1, unchecked: 0 });
  assert.deepEqual(run(evidence, labs, "mobile").get(after).movement, { retained: 0, added: 1, lost: 1, unknown: 0, unchecked: 0 });
  assert.equal(labs.get(after).ranked.some(r => r.superseded), false);
  const later = "2026-12-29";
  const timeline = measuredSeries([before, after, later], [check(before, "GPU API", "hit"), check(later, "GPU API", 100)],
    new Date("2027-01-01T10:00:00Z"), "desktop");
  assert.equal(timeline.get(after), null);
  assert.equal(timeline.get(later).movement, undefined);
});

test("a newer US miss keeps the next eligible country with its own URL and date", () => {
  const first = { rawKeyword:"gpu rental", country:"US", rank:2, url, hostScope:"public_website",
    sourceSerpUpdatedAt:before+"T10:00:00.000Z" };
  const second = {...first, country:"ES", rank:16, url:"https://flatkey.ai/es/blog/sample"};
  const data = indexSnapshot({countries:[{country:"US",rawDistinctKeywords:1,collectedAt:first.sourceSerpUpdatedAt},
    {country:"ES",rawDistinctKeywords:1,collectedAt:first.sourceSerpUpdatedAt}],items:[{observations:[first,second]}]});
  const labs = new Map([[after, data]]);
  run([check(after, "gpu rental", 30)], labs);
  const resolved = publicIndex(labs.get(after));
  assert.equal("candidates" in resolved, false);
  assert.deepEqual(resolved.ranked, [row("gpu rental", {country:"ES",rank:16,url:second.url})]);
});
