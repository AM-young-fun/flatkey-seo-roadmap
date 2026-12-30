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
    assert.equal(report.comparisons[0].current.sessions, null);
    assert.equal(report.comparisons[0].current.revenueMicros, null);
    assert.equal(report.comparisons[0].current.status, "partial");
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
test("a proof shared across adjacent windows suppresses both sides", () => {
  const days=records(56);
  days[7].payload.rows[0].proof=days[0].payload.rows[0].proof;
  const result=backlinkPerformance(book,now,[...periods,...days,review]);
  const {current,prior,delta}=result.comparisons[0];
  assert.equal(current.status,"conflict");
  assert.equal(prior.status,"conflict");
  assert.equal(current.sessions,null);
  assert.equal(prior.sessions,null);
  assert.equal(delta.revenueMicros,null);
  assert.equal(result.quotes[0].potential,null);
});
test("unbound scope retains historical publication without credit and overlap checks the exact target",()=>{
  const data=[...periods,...records(56)];
  const unbound=backlinkPerformance(book,now,data,{targets:[]});
  assert.equal(unbound.publishers[0].publication.placement,sourceUrl);
  assert.equal(unbound.publishers[0].targetType,"unbound");
  assert.equal(unbound.comparisons[0].current.sessions,null);
  const listing={listingUrl:sourceUrl,targets:["/other"]};
  data.push({kind:"SEO_COLD_LIBRARY_V1",date:end,complete:true,payload:{rows:[listing]}});
  assert.equal(backlinkPerformance(book,now,data).comparisons[0].current.sessions,7);
  listing.targets.push("/blog/prices");
  assert.equal(backlinkPerformance(book,now,data).comparisons[0].current.sessions,null);
});
test("conversion rates count distinct matched sessions, even with multiple events in one session",()=>{
  const data=records(7);
  Object.assign(data[0].payload.rows[0],{registrations:4,purchases:0});
  const current=backlinkPerformance(book,now,[...periods,...data]).comparisons[0].current;
  assert.equal(current.registrations,10);
  assert.equal(current.registrationRate,1);
  assert.equal(current.purchaseRate,6/7);
  data[0].payload.rows[0].purchases=null;
  assert.equal(backlinkPerformance(book,now,[...periods,...data]).comparisons[0].current.purchaseRate,null);
});
test("a shared listing needs independent evidence and a shared domain alone does not transfer credit", () => {
  const cold = {kind:"SEO_COLD_LIBRARY_V1",date:end,complete:true,
    payload:{rows:[{host:"example.org",listingUrl:sourceUrl}]}};
  const data=[...periods,...records(56),review];
  const overlap=backlinkPerformance(book,now,[...data,cold]);
  assert.equal(overlap.comparisons[0].current.overlap,7);
  assert.equal(overlap.comparisons[0].current.revenueMicros,null);
  assert.equal(overlap.publishers[0].forecast,null);
  assert.deepEqual(overlap.ranked,[]);
  cold.payload.rows[0].listingUrl="https://example.org/different";
  assert.equal(backlinkPerformance(book,now,[...data,cold]).comparisons[0].current.sessions,7);
});
test("mixed anonymous evidence reports matched sessions with partial coverage only", () => {
  const days=records(7);
  days[0].payload.rows[0].source="unrelated.example";
  const report=backlinkPerformance(book,now,[...periods,...days]);
  const w=report.comparisons[0].current;
  assert.equal(w.status,"partial");
  assert.equal(w.sessions,6);
  assert.equal(w.unknown,1);
  assert.equal(w.revenueMicros,24000000);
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

function beforePurchase(overrides = {}) {
  const pending = { ...item, stage: "replied", history: [item.history[1]], publication: undefined,
    flow: undefined, ...overrides };
  return { items: [pending] };
}

function placementEvidence() {
  const sample = { market: "US", slot: "API pricing paragraph", start: "2026-11-29", end,
    placement: sourceUrl, evidenceUrl: sourceUrl, complete: true };
  const comparable = { ...sample, placement: "https://example.org/pricing", target };
  return { quoteProof: receipt.proof, durationDays: 365,
    reach: { ...sample, metric: "visible-slot-impressions", impressions: 10000, sourceSha256: hash("reach") },
    clicks: { ...comparable, metric: "link-clicks", impressions: 8000, clicks: 160, sourceSha256: hash("clicks") },
    signups: { ...comparable, property: "541304395", event: "sign_up_success", sameSession: true,
      channel: "Referral", sessions: 120, registeredSessions: 12, sourceSha256: hash("signups") } };
}

function preReview(prePurchase = placementEvidence()) {
  return { ...review, payload: [{ ...review.payload[0], targetMarket: "US", prePurchase,
    fitReason: "API pricing readership in the US", captureHash: hash("captured page") }] };
}

test("a sponsored article package without an insertion price remains visible and cannot be recommended",()=>{
  const offer={...receipt,quote:undefined,excerpt:"USD 100 for English or USD 150 for all local versions. Dofollow. No insertion price."};
  const q=backlinkPerformance(beforePurchase({history:[{...item.history[1],receipt:offer}]}),now).quotes[0];
  assert.equal(q.quote,"USD 100 / USD 150");
  assert.equal(q.decision,"decline");
  assert.ok(q.decisionReasons.includes("placement-scope"));
  assert.equal(q.ratio,null);
});
test("pre-purchase scenarios use the exact slot and comparable samples without a live link", () => {
  const report = backlinkPerformance(beforePurchase(), now, [preReview()]);
  const q = report.quotes[0];
  const p = q.prePurchase;
  assert.equal(p.state, "estimated");
  assert.equal(p.horizonDays, 28);
  assert.deepEqual(p.missing, []);
  assert.ok(p.sessions[0] < 150 && p.sessions[1] > 150);
  assert.ok(p.registrations[0] < 15 && p.registrations[1] > 15);
  assert.equal(p.costPerRegistration.currency, "USD");
  assert.ok(p.costPerRegistration.lowCents <= 8000 / 15 && p.costPerRegistration.highCents >= 8000 / 15);
  assert.equal(q.decision, "hold");
  assert.equal(q.potential, null);
  assert.equal(q.ratio, null);
  assert.equal(q.upperRatio, null);
  assert.equal(q.placement, null);
  assert.equal(report.comparisons[0].current.sessions, null);
  assert.deepEqual(report.ranked, []);
  assert.equal(report.publishers[0].paid, false);
  assert.equal(report.publishers[0].forecast, null);
  assert.equal(p.samples.clicks.placement, "https://example.org/pricing");
  assert.equal(p.samples.signups.sourceSha256, hash("signups"));
  const { outreachStats } = require("../src/lib/outreach-stats.ts");
  const stats = outreachStats(beforePurchase(), now).overall;
  assert.equal(stats.rateState, "missing-delivery");
  assert.equal(stats.verifiedSuccessRate, null);
  assert.equal(stats.verifiedLive, 0);
  assert.equal(stats.paidCents, null);
  const { BacklinkPerformancePanel } = require("../src/components/BacklinkPerformance.tsx");
  const html = renderToStaticMarkup(createElement(BacklinkPerformancePanel, { performance: report }));
  assert.match(html, /购买前评估/);
  assert.match(html, /每次注册成本 USD/);
  assert.match(html, /160 次点击/);
  assert.match(html, /12 \/ 120 次会话/);
  assert.match(html, /2026-11-29 至 2026-12-26/);
  assert.ok(html.includes(p.samples.signups.sourceSha256));
});

test("a documented minimum term in the original Spanish quote is retained without inventing tax terms", () => {
  const offer = { ...item.history[1], receipt: { ...receipt, quote: "€450",
    excerpt: "El precio es de 450 euros. Garantizada durante al menos 24 meses." } };
  const q = backlinkPerformance(beforePurchase({ history: [offer] }), now).quotes[0];
  assert.equal(q.prePurchase.state, "unknown");
  assert.ok(q.prePurchase.missing.includes("all-in-fee"));
  assert.ok(!q.prePurchase.missing.includes("contract-duration"));
  assert.ok(!q.prePurchase.missing.includes("currency"));
  assert.equal(q.prePurchase.costPerRegistration, null);
});

test("missing samples and incomplete cost records expose exactly the required inputs", () => {
  const evidence = placementEvidence();
  const missing = backlinkPerformance(beforePurchase(), now, [preReview({ quoteProof: receipt.proof })]).quotes[0];
  assert.deepEqual(missing.prePurchase.missing, ["slot-impressions", "comparable-clicks", "same-session-signups"]);
  assert.equal(missing.prePurchase.sessions, null);
  const noClicks = backlinkPerformance(beforePurchase(), now, [preReview({ ...evidence, clicks: undefined })]).quotes[0];
  assert.deepEqual(noClicks.prePurchase.missing, ["comparable-clicks"]);
  assert.equal(noClicks.prePurchase.registrations, null);
  const partial = preReview();
  partial.payload[0].agreement = null;
  const noTerms = backlinkPerformance(beforePurchase(), now, [partial]).quotes[0];
  assert.deepEqual(noTerms.prePurchase.missing, ["all-in-fee", "contract-duration"]);
  assert.equal(noTerms.prePurchase.costPerRegistration, null);
  const zero = placementEvidence();
  zero.signups.registeredSessions = 0;
  const zeroObserved = backlinkPerformance(beforePurchase(), now, [preReview(zero)]).quotes[0].prePurchase;
  assert.equal(zeroObserved.registrations[0], 0);
  assert.equal(zeroObserved.costPerRegistration.highCents, null);
});

test("an implausible, misaligned, cross-market or reused sample cannot enter a forecast", () => {
  for (const mutate of [
    e => e.clicks.clicks = 8001, e => e.signups.sessions = 161, e => e.signups.registeredSessions = 121,
    e => e.reach.market = "ES", e => e.clicks.slot = "sidebar", e => e.signups.placement = "https://example.org/other",
    e => e.reach.placement = "https://other.org/guide", e => e.clicks.target = "https://flatkey.ai/blog/other",
    e => e.signups.sourceSha256 = e.clicks.sourceSha256, e => e.durationDays = 7,
    e => e.signups.end = "2026-12-27", e => e.reach.start = "2026-12-11",
    e => e.quoteProof = hash("older-quote"),
  ]) {
    const evidence = placementEvidence();
    mutate(evidence);
    const q = backlinkPerformance(beforePurchase(), now, [preReview(evidence)]).quotes[0];
    assert.equal(q.prePurchase.state, "conflict");
    assert.equal(q.prePurchase.sessions, null);
    assert.equal(q.prePurchase.registrations, null);
    assert.equal(q.prePurchase.costPerRegistration, null);
    assert.equal(q.decision, "hold");
  }
  const domain = placementEvidence();
  domain.reach.metric = "domain-traffic";
  const rejected = backlinkPerformance(beforePurchase(), now, [preReview(domain)]).quotes[0];
  assert.equal(rejected.prePurchase.sessions, null);
  const wrongGrain = placementEvidence();
  wrongGrain.signups.sameSession = false;
  assert.equal(backlinkPerformance(beforePurchase(), now, [preReview(wrongGrain)]).quotes[0].prePurchase.registrations, null);
});

test("replacing a quote invalidates its old assessment while rejected offers remain blocked", () => {
  const next = { ...item.history[1], at: "2026-12-17T00:00:00Z", receipt: { ...receipt,
    proof: hash("new"), receivedAt: "2026-12-17T00:00:00Z", quote: "USD 90", excerpt: "USD 90" } };
  const q = backlinkPerformance(beforePurchase({ history: [next, item.history[1]] }), now, [preReview()]).quotes[0];
  assert.equal(q.quoteProof, next.receipt.proof);
  assert.equal(q.prePurchase.state, "unknown");
  assert.equal(q.prePurchase.costPerRegistration, null);
  assert.equal(q.prePurchase.samples.reach, null);
  const blocked = backlinkPerformance({ ...beforePurchase(), landingChecks: {
    [target]: { checkedAt: observedAt, status: 301 },
  } }, now, [preReview()]).quotes[0];
  assert.equal(blocked.prePurchase.state, "blocked");
  assert.equal(blocked.targetIssue, "原网址返回 HTTP 301");
  assert.equal(blocked.prePurchase.sessions, null);
});
