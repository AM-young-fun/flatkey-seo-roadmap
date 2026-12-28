require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { renderToStaticMarkup } = require("react-dom/server");
const { createElement } = require("react");
const { backlinkPerformance, backlinkRanges, backlinkSessionKind, backlinkSiteKind } = require("../src/lib/backlink-performance.ts");
const { shiftDay } = require("../src/lib/seo-date-range.ts");
const { trafficSummaryPeriodKind } = require("../src/lib/seo-traffic-summary.ts");
const hash = x => createHash("sha256").update(x).digest("hex");
const now = new Date("2026-12-28T03:15:00Z");
const observedAt = "2026-12-28T03:00:00Z";
const end = "2026-12-26";
const sourceUrl = "https://example.org/guide";
const target = "https://flatkey.ai/blog/prices";
const receipt = { kind: "human", quote: "USD 80", excerpt: "USD 80", receivedAt: "2026-10-08T00:00:00Z", proof: hash("offer") };
const item = { id: "p", sourceUrl, targetUrl: target, keyword: "pricing", name: "Example", market: "US",
  contact: "private@example.org", channel: "editorial", category: "token", stage: "live", expenses: [],
  history: [{ label: "人工验收上线", at: "2026-10-10T00:00:00Z", note: "manual acceptance" },
    { label: "已回复", at: receipt.receivedAt, receipt }], flow: { review: { proof: receipt.proof, choice: "approve" } },
  publication: { url: sourceUrl, anchor: "pricing", rel: "sponsored", date: "2026-10-09" } };
const book = { items: [item] };
const sameSession = { source: "example.org", channel: "Referral", medium: "referral", campaign: "spring",
  landing: "/blog/prices", placement: sourceUrl, target, registrations: 1, purchases: 1, revenueMicros: 4000000 };
const native = { property: "541304395", timezone: "America/Los_Angeles" };
function records(size, other = {}) {
  return Array.from({ length: size }, (_, i) => {
    const date = shiftDay(end, -i);
    const rows = [{ ...sameSession, ...other, proof: hash(date + "a") },
      { ...sameSession, channel: "Direct", source: "(direct)", medium: "(none)", placement: null, target: null, proof: hash(date + "b") }];
    return { kind: backlinkSessionKind, date, complete: true, payload: { ...native, date, kind: backlinkSessionKind,
      site: "flatkey.ai", currency: "USD", scope: "all-flatkey-sessions", source: "browser-export",
      observedAt, complete: true, sameSession: true, totalSessions: rows.length, rows, sourceSha256: hash(date) } };
  });
}
function period(range, value) {
  return { kind: trafficSummaryPeriodKind(range), date: range.end, complete: true,
    payload: { ...native, ...range, kind: "flatkey-traffic-summary-period-v1", totalSessions: { value, observedAt,
      sourceSha256: hash("period" + range.start) }, organicSessions: null, totalRegistrations: null, organicRegistrations: null } };
}
const review = { kind: backlinkSiteKind, date: "2026-12-27", complete: true, payload: [{
  publisher: "example.org", sourceUrl, target, quoteProof: receipt.proof, observedAt, sourceSha256: hash("evidence"),
  evidenceUrl: sourceUrl, authority: 90, authorityMetric: "DR", quality: "pass", audience: "match", market: "match",
  agreement: { currency: "USD", totalCents: 8000, taxIncluded: true, duration: "12 months", renewal: "optional",
    disclosure: "sponsored", singleArticle: true },
}] };
const periods = backlinkRanges(now).flatMap(({ days, current, prior }) => [period(current, 2 * days), period(prior, 2 * days)]);
test("closed LA dates, paired comparisons, and native totals without a fabricated zero", () => {
  const report = backlinkPerformance(book, now, periods);
  assert.deepEqual(report.comparisons.map(c => [c.current.start, c.current.end, c.prior.start, c.prior.end]), [
    ["2026-12-20", end, "2026-12-13", "2026-12-19"], ["2026-12-13", end, "2026-11-29", "2026-12-12"],
    ["2026-11-29", end, "2026-11-01", "2026-11-28"]]);
  assert.equal(report.comparisons[0].current.allSessions, 14);
  assert.equal(report.comparisons[0].current.sessions, null);
  assert.equal(report.comparisons[0].current.share, null);
  assert.equal(report.comparisons[0].delta.revenueMicros, null);
  assert.equal(backlinkRanges(new Date("2026-12-28T02:59:59Z"))[0].current.end, "2026-12-25");
});
test("same-session placement attribution and a repeat scenario preserve evidence without exposing session identities", () => {
  const report = backlinkPerformance(book, now, [...periods, ...records(56), review]);
  for (const { days, current, delta } of report.comparisons) {
    assert.equal(current.status, "verified");
    assert.equal(current.sessions, days);
    assert.equal(current.share, 0.5);
    assert.equal(current.registrations, days);
    assert.equal(current.purchases, days);
    assert.equal(current.revenueMicros, days * 4000000);
    assert.equal(delta.share, 0);
    assert.equal(current.rows[0].placement, sourceUrl);
    assert.equal(current.rows[0].campaign, "spring");
  }
  const q = report.quotes[0];
  assert.equal(q.decision, "pursue");
  assert.equal(q.ratio, 1.4);
  assert.equal(q.score, 100);
  assert.deepEqual(q.potential.sessions, [28, 28]);
  assert.doesNotMatch(JSON.stringify(report), /private@|manual acceptance/);
  assert.ok(!JSON.stringify(report).includes(hash(end + "a")));
});
test("missing data, duplicate sessions or an unmatched landing cannot yield an estimate", () => {
  const missing = backlinkPerformance(book, now, [...periods, ...records(6)]);
  assert.equal(missing.comparisons[0].current.sessions, null);
  const duplicate = records(7);
  duplicate[1].payload.rows[0].proof = duplicate[0].payload.rows[0].proof;
  assert.equal(backlinkPerformance(book, now, [...periods, ...duplicate]).comparisons[0].current.status, "conflict");
  for (const changes of [{ landing: "/blog/other" }, { placement: null }, { channel: "Unassigned" }]) {
    const report = backlinkPerformance(book, now, [...periods, ...records(28, changes), review]);
    assert.equal(report.comparisons[0].current.sessions, 0);
    assert.equal(report.quotes[0].potential, null);
    assert.equal(report.quotes[0].decision, "hold");
    assert.equal(report.comparisons[0].current[changes.channel ? "unassigned" : "unknown"], 7);
  }
  const submitted = { items: [{ ...item, stage: "contacted", watch: { submittedAt: "2026-10-08", checks: [] } }] };
  assert.equal(backlinkPerformance(submitted, now, [...periods, ...records(7)]).comparisons[0].current.sessions, null);
});
test("unknown outcomes and ambiguous or undisclosed prices remain separate from verified traffic", () => {
  const report = backlinkPerformance(book, now, [...periods, ...records(28, { purchases: null, revenueMicros: null }), review]);
  assert.equal(report.comparisons[0].current.sessions, 7);
  assert.equal(report.quotes[0].potential.revenueMicros, null);
  assert.equal(report.quotes[0].decision, "hold");
  const withoutTraffic = backlinkPerformance(book, now, [review]).quotes[0];
  assert.equal(withoutTraffic.checks.authority, 90);
  assert.equal(withoutTraffic.potential, null);
  const changed = { ...item, history: [item.history[0], { ...item.history[1],
    receipt: { ...receipt, quote: "$15", excerpt: "$15, no sponsored label", currencyUnspecified: true } }] };
  const q = backlinkPerformance({items:[changed]}, now, []).quotes[0];
  assert.equal(q.decision, "decline");
  assert.equal(q.currency, null);
  assert.equal(q.ratio, null);
});
test("quoted currency remains visible when localized terms prevent a price comparison", () => {
  for (const [quote, excerpt, currency] of [
    ["USD 700", "Our rate is $700 USD", "USD"], ["€450", "El precio es de 450 euros", "EUR"],
  ]) {
    const row = { ...item, history: [item.history[0], { ...item.history[1], receipt: { ...receipt, quote, excerpt } }] };
    const q = backlinkPerformance({ items: [row] }, now, [...periods, ...records(28), review]).quotes[0];
    assert.equal(q.currency, currency);
    assert.equal(q.ambiguous, true);
    assert.equal(q.ratio, null);
    assert.equal(q.decision, "hold");
  }
});
test("page renders evidence gaps, period labels and offer details", () => {
  require.extensions[".css"] = m => { m.exports = {}; };
  const { BacklinkPerformancePanel } = require("../src/components/BacklinkPerformance.tsx");
  const html = renderToStaticMarkup(createElement(BacklinkPerformancePanel, { performance: backlinkPerformance(book, now, periods) }));
  assert.match(html, /2026-12-20/);
  assert.match(html, /Unassigned/);
  assert.match(html, /USD 80/);
  assert.match(html, /待补证/);
  assert.doesNotMatch(html, /private@/);
  assert.match(html, /data-audit-state="partial"/);
  assert.match(html, /覆盖报价所需收入 USD 80.00/);
  assert.doesNotMatch(html, /data-audit-state="estimated"/);
  const conflict=renderToStaticMarkup(createElement(BacklinkPerformancePanel, {
    performance:backlinkPerformance(book,now,[period(backlinkRanges(now)[0].current,13), ...records(7)]),
  }));
  assert.match(conflict,/全站会话总数与明细不一致/);
  const measured=renderToStaticMarkup(createElement(BacklinkPerformancePanel, {
    performance:backlinkPerformance(book,now,[...periods,...records(56),review]),
  }));
  assert.match(measured,/data-audit-state="estimated"/);
  assert.match(measured,/data-audit-state="observed"/);
  assert.match(measured,/data-audit-state="assessed"/);
});

test("a site review cannot transfer across quote, publisher, evidence host, target or market", () => {
  for (const patch of [{ publisher: "other.org" }, { sourceUrl: "https://example.org/other" },
    { evidenceUrl: "https://other.org/page" }, { target: "https://flatkey.ai/blog/wrong" },
    { targetMarket: "ES" }, { quoteProof: hash("another") }]) {
    const evidence = { ...review, payload: [{ ...review.payload[0], ...patch }] };
    const q = backlinkPerformance(book, now, [...periods, ...records(28), evidence]).quotes[0];
    assert.equal(q.ratio, null);
    assert.equal(q.decision, "hold");
    assert.equal(q.checks.authority, null);
    assert.equal(q.evidenceState, patch.quoteProof ? "missing" : "conflict");
  }
  const shared = { ...item, id: "two", sourceUrl: "https://other.org/guide" };
  const report = backlinkPerformance({ items: [item, shared] }, now, [...periods, ...records(28), review]);
  assert.ok(report.quotes.every(q => q.evidenceState === "conflict" && q.ratio === null && q.potential === null));
});

test("only a verified, disclosed placement can enter a financial comparison", () => {
  const data = [...periods, ...records(28), review];
  const current = backlinkPerformance(book, now, data).quotes[0];
  assert.equal(current.publisher, "example.org");
  assert.equal(current.sourceUrl, sourceUrl);
  assert.equal(current.target, target);
  assert.equal(current.market, "US");
  assert.equal(current.excerpt, receipt.excerpt);
  assert.equal(current.quoteProof, receipt.proof);
  assert.equal(current.placement, sourceUrl);
  assert.equal(current.rel, "sponsored");
  assert.ok(current.trafficSources.includes(hash(end)));
  for (const changed of [
    { stage: "replied" }, { history: [item.history[1]] },
    { publication: { ...item.publication, rel: "editorial" } },
    { publication: { ...item.publication, url: "https://other.org/post" } },
  ]) {
    const q = backlinkPerformance({ items: [{ ...item, ...changed }] }, now, data).quotes[0];
    assert.equal(q.ratio, null);
    assert.equal(q.upperRatio, null);
    assert.notEqual(q.decision, "pursue");
  }
});

test("rejection details preserve disclosure and exact landing failures separately", () => {
  const blocked = { ...item, stage: "replied", history: [{ ...item.history[1],
    receipt: { ...receipt, excerpt: "$15, permanent dofollow with no sponsored label", quote: "$15", currencyUnspecified: true } }] };
  const cases = [
    [blocked, { status: 301 }, "原网址返回 HTTP 301"],
    [{ ...item, stage: "replied" }, { status: 200, canonical: true, indexable: true, language: true, inSitemap: false }, "同语种站点地图缺少目标页"],
  ];
  for (const [entry, landing, reason] of cases) {
    const q = backlinkPerformance({ items: [entry], landingChecks: { [target]: { ...landing, checkedAt: observedAt } } }, now).quotes[0];
    assert.equal(q.targetIssue, reason);
    assert.equal(q.decision, "decline");
    assert.equal(q.ratio, null);
    assert.ok(q.decisionReasons.includes("invalid-target"));
    assert.equal(q.decisionReasons.includes("sponsored-disclosure"), entry === blocked);
  }
});
