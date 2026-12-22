"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { reportDefinitions, buildClusterAttribution: project } = require("../scripts/seo-loop/cluster-attribution.cjs");

const window = { start: "2026-12-18", end: "2026-12-19", asOf: "2026-12-21", cutoff: "2026-12-19" };
const observedAt = "2026-12-21T08:12:00Z";
const sha = "1".repeat(64);
function fixture() {
  const defs = reportDefinitions(window.start, window.end);
  const reports = {};
  const put = (key, data) => reports[key] = { ...defs[key], observedAt, status: 200, data };
  const ga = (key, values) => {
    const { request, property } = defs[key];
    const timeZone = ["558899190","558978062"].includes(property) ? "Asia/Shanghai" : "America/Los_Angeles";
    put(key, { kind: "analyticsData#runReport", metadata: { timeZone }, rowCount: values.length,
      dimensionHeaders: request.dimensions, metricHeaders: request.metrics.map(m => ({ ...m, type: "TYPE_INTEGER" })),
      rows: values.map(([name,...numbers]) => ({
        dimensionValues: name ? [{ value: name }] : [], metricValues: numbers.map(n => ({ value: String(n) })),
      })) });
  };
  ga("rackrate.traffic", [[null, 15, 10, 4]]);
  ga("rackrate.organic", [[null, 0, 0, 0]]);
  ga("rackrate.utm", [[null, 8, 3, 4]]);
  ga("rackrate.hosts", [["flatkey.ai", 8, 3, 4], ["console.flatkey.ai", 3, 2, 2]]);
  ga("rackrate.link", [[null, 4, 2]]);
  ga("rackrate.custom", [[null, 4, 2]]);
  ga("rackrate.activity", [["outbound_click", 7, 4]]);
  ga("rackrate.registered", [[null, 2]]);
  ga("rackrate.success", [[null, 1]]);
  ga("rackrate.acquired", [[null, 0]]);
  ga("rackrate.purchase", [[null, 0, 0]]);
  ga("rackrate.behavior", [["sign_up", 3, 2], ["sign_up_success", 1, 1]]);
  ga("modelfit.traffic", []);
  ga("rouge-cue.campaign", [["image_prompt", 1, 1, 1]]);
  ga("destination", [["page_view", 456789, 4], ["purchase", 300, 3]]);
  put("rackrate.search", { responseAggregationType: "byProperty", rows: [
    { keys: [window.start], clicks: 0, impressions: 1, position: 7 },
    { keys: [window.end], clicks: 1, impressions: 3, position: 3 },
  ] });
  put("rackrate.index0", { verdict: "PASS", canonicalMatch: true, lastCrawlTime: "2026-12-17T10:00:00Z" });
  put("rouge-cue.index1", { verdict: "NEUTRAL", coverageState: "URL is unknown to Google" });
  const ci = { site: "rackrate", status: "completed", result: "success", jobs: { "ecs-deploy": { status: "success" } },
    sha: "1".repeat(40), branch: "main", url: "private-ci" };
  const check = { ok: true, http: "200", checkedAt: "2026-12-21T08:01:00Z", sha256: sha };
  const link = { url: "https://flatkey.ai/compute?utm_source=rackrate&utm_medium=referral&utm_campaign=gpu_quote&utm_content=flatkey_profile_quote",
    rel: "sponsored nofollow noreferrer", label: "PRIVATE" };
  const production = { status: "verified_live", checkedAt: "2026-12-21T08:05:00Z", sites: { rackrate: {
    deployed: ci.sha, receipt: "rackrate-production.json", productionChecks: 2, run: ci.url, branch: ci.branch } } };
  const deployments = { rackrate: { ci, checks: [
    { ...check, url: "https://rackrate.org/providers/flatkey", links: [link] },
    { ...check, url: "https://rackrate.org/logos/flatkey.svg" },
  ] } };
  return { window: { ...window }, reports, production, deployments };
}

test("separate scopes, no cross-host sums, no double counting or invented joins", () => {
  const result = project(fixture());
  const [r, m, q] = result.sites;
  assert.equal(result.sites.length, 3);
  assert.deepEqual(result.destination.observedEventNames, ["page_view","purchase"]);
  assert.equal(r.baseline.organic.sessions, 0);
  assert.equal(m.baseline.traffic, null);
  assert.equal(result.coverage["modelfit.traffic"], "no-row");
  assert.equal(result.coverage["modelfit.utm"], "missing");
  assert.equal(r.flatkey.tagged.sessions, 8);
  assert.equal(r.flatkey.domainReferral, null);
  assert.equal(r.clicks.custom.eventCount, 4);
  assert.equal(r.clicks.linkDomain.eventCount, 4);
  assert.equal(r.flatkey.sessionRegistrationUsers, 2);
  assert.equal(r.flatkey.sessionSignUpSuccessUsers, 1);
  assert.equal(r.flatkey.firstSourceRegistrationUsers, 0);
  assert.equal(r.flatkey.sessionSourceEvents.gpu_rental_success, null);
  assert.equal(r.flatkey.sessionPurchases.totalUsers, 0);
  assert.equal(r.flatkey.joinedRegistrations, null);
  assert.equal(r.flatkey.conversionRate, null);
  assert.equal(q.flatkey.byCampaign.video_prompt, null);
  assert.equal(q.flatkey.byCampaign.image_prompt.sessions, 1);
  assert.equal(q.flatkey.tagged, null);
  assert.equal(q.baseline.index.unknownToGoogle, 1);
  assert.equal(q.baseline.index.missing, 2);
  assert.equal(m.baseline.index.passed, null);
  assert.equal(r.baseline.index.sitewideIndexed, null);
  assert.equal(r.baseline.index.crawledBeforeReadback, 1);
});

test("full Web final daily coverage required and positions weighted only by impressions", () => {
  const input = fixture(), search = () => project(input).sites[0].baseline.search;
  const rows = input.reports["rackrate.search"].data.rows;
  assert.equal(search().averagePosition, 4);
  assert.equal(search().ctr, .25);
  assert.equal(search().serpRank, null);
  for (const r of rows) Object.assign(r, { impressions: 0, clicks: 0, position: 0 });
  assert.equal(search().averagePosition, null);
  assert.equal(search().clicks, 0);
  rows.pop();
  assert.equal(search().clicks, null);
  rows.push(rows[0]);
  assert.equal(search().status, "invalid-row");
  input.reports["rackrate.search"].request.dataState = "all";
  assert.equal(project(input).coverage["rackrate.search"], "scope");
});

test("reject wrong scope, incomplete and restricted GA4 receipts independently", () => {
  for (const [status, change] of [
    ["scope", r => r.property = "other"],
    ["scope", r => r.request.dateRanges[0].startDate = "2026-11-01"],
    ["scope", r => r.request.dimensionFilter.andGroup.expressions.pop()],
    ["unavailable", r => r.status = 403],
    ["timezone", r => r.data.metadata.timeZone = "UTC"],
    ["limited", r => r.data.metadata.subjectToThresholding = true],
    ["limited", r => r.data.metadata.dataLossFromOtherRow = true],
    ["limited", r => r.data.metadata.samplingMetadatas = [{}]],
    ["schema", r => r.data.metricHeaders[0].name = "clicks"],
    ["invalid-count", r => r.data.rows[0].metricValues[0].value = ""],
    ["invalid-count", r => r.data.rows[0].metricValues[0].value = "9007199254740992"],
    ["incomplete", r => r.data.rowCount++],
    ["date", r => r.observedAt = "2026-12-19T21:00:00Z"],
    ["date", r => r.observedAt = "2026-12-22T01:00:00Z"],
  ]) {
    const input = fixture();
    change(input.reports["rackrate.utm"]);
    const output = project(input);
    assert.equal(output.coverage["rackrate.utm"], status);
    assert.equal(output.sites[0].flatkey.tagged, null);
    assert.equal(output.sites[0].baseline.organic.sessions, 0);
  }
});

test("reject wrong site, duplicate dimensions and unknown event values without echoing input", () => {
  const input = fixture();
  input.reports["rackrate.behavior"].data.rows[0].dimensionValues[0].value = "PRIVATE";
  const hosts = input.reports["rackrate.hosts"].data.rows;
  hosts[1] = hosts[0];
  input.reports["rackrate.index0"].request.inspectionUrl = "https://other.test/";
  input.reports["rackrate.link"].data.note = "PRIVATE";
  const output = project(input);
  assert.equal(output.sites[0].flatkey.sessionSourceEvents, null);
  assert.equal(output.sites[0].flatkey.byHostNonAdditive, null);
  assert.equal(output.sites[0].baseline.index.reported, 0);
  assert.doesNotMatch(JSON.stringify(output), /https:|PRIVATE|private-ci|558899190|541304395|456789|utm_source=/);
});

test("deployment is technical evidence, not observed traffic or post-release results", () => {
  const input = fixture();
  const read = () => project(input).sites[0];
  assert.equal(read().phase, "before-readback");
  assert.equal(read().firstFullDayAfterReadback.destination, "2026-12-22");
  assert.equal(read().deployment.suppressedReferrers, 1);
  assert.equal(read().deployment.customClickHandler, null);
  input.deployments.rackrate.checks[0].links[0].url += "&prompt=PRIVATE";
  assert.equal(read().phase, "unknown");
  assert.equal(read().flatkey.tagged.sessions, 8);
  const other = fixture();
  other.deployments.rackrate.ci.sha = "0".repeat(40);
  assert.equal(project(other).sites[0].deployment.status, "unverified");
  assert.throws(() => project({ window: { ...window, end: "2026-12-20" } }), /cutoff/);
  assert.throws(() => reportDefinitions("2026-11-31", "2026-12-02"), /window/);
});

test("historical SERP sample cannot substitute GSC or use a partial or duplicate target set", () => {
  const input = fixture();
  const target = { site: "rackrate.org", rankSource: "serp", rank: 8, checkedAt: "2026-12-18T05:00:00Z",
    country: "US", rankUrl: "https://rackrate.org/", publishedUrls: ["https://rackrate.org/"], id: "PRIVATE" };
  input.rankings = { rackrate: { targets: [target], sha256: sha, pagination: { page: 1, pageCount: 1, total: 1 } } };
  const read = () => project(input).sites[0].baseline;
  assert.equal(read().historicalSerp.best, 8);
  assert.equal(read().search.averagePosition, 4);
  assert.doesNotMatch(JSON.stringify(read()), /PRIVATE/);
  input.rankings.rackrate.pagination.total = 2;
  assert.equal(read().historicalSerp, null);
  input.rankings.rackrate.targets.push(target);
  assert.equal(read().historicalSerp, null);
});

test("metadata evidence must match the property and distinguish absent from untested", () => {
  const input = fixture();
  const metadata = { observedAt, status: 200, property: "558899190", dimensions: 300,
    checked: ["customEvent:cta_id", "linkDomain"], available: ["linkDomain", "PRIVATE"] };
  input.metadata = { rackrate: metadata, modelfit: metadata };
  const [r, m] = project(input).sites;
  assert.equal(r.dimensions.linkDomain, true);
  assert.equal(r.dimensions["customEvent:cta_id"], false);
  assert.equal(r.dimensions["customEvent:visit_id"], null);
  assert.equal(m.dimensions.linkDomain, null);
  assert.equal(r.baseline.onsiteBusinessEvents, null);
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE/);
});

test("commit-matched technical evidence requires an intact production receipt", () => {
  const input = fixture();
  input.audits = { rackrate: { verified: true, observedAt, site: "rackrate", commit: "1".repeat(40),
    productionSha256: sha, files: { a: sha, b: sha, c: sha, d: sha }, customClickHandler: true, conditionalTag: true } };
  input.hashes = { rackrate: sha };
  const read = () => project(input).sites[0].deployment;
  assert.equal(read().status, "verified");
  assert.equal(read().customClickHandler, true);
  input.hashes.rackrate = "0".repeat(64);
  assert.equal(read().status, "unverified");
  assert.equal(read().customClickHandler, null);
  input.hashes.rackrate = sha;
  const link = input.deployments.rackrate.checks[0].links[0];
  link.url = link.url.replace("/compute", "/unrelated");
  assert.equal(read().status, "unverified");
});
