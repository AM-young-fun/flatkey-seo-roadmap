require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { coldSiteCard, coldSiteRows, coldTargets } = require("../src/lib/cold-site-review.ts");
const { CLUSTER_SITES } = require("../src/lib/seo-cluster-sites.ts");
const hash = c => c.repeat(64);
const ref = {path: ".local/review.json", sha256: hash("a"), version: "r1", readback: hash("b")};
const observedAt = "2026-12-28T03:00:00Z";
const target = "https://flatkey.ai/models/a";
const source = "https://publisher.org/submit";
const terms = {
  checkedAt: observedAt, evidence: hash("c"), free: false, priceCents: 2500, currency: "USD",
  priceUrl: "https://publisher.org/pricing", duration: "28 days", impressions: 1500, example: "https://publisher.org/case",
  oneTime: true, exchange: false, badge: false, link: false, widget: false, audience: "match", slot: "directory",
};
const sample = {
  source, target, slot: "directory", start: "2026-11-29", end: "2026-12-26", evidence: hash("d"),
  impressions: 1000, clicks: 100, complete: true, market: "US", duration: "28 days", audience: "developers",
  comparable: { source: "https://other.org/case", evidence: hash("e"), currency: "USD", priceCents: 3000,
    clicks: 100, market: "US", duration: "28 days", slot: "directory", audience: "developers" },
};
const candidate = {
  publisher: "publisher.org", source, target, lane: "paid", status: "candidate", channel: "directory",
  reviewState: "pending", nextCheck: "2026-12-29", sourceRef: ref, confirmedCostCents: null, costEvidence: null,
  observedAt, evidence: hash("1"), targetProof: hash("2"), terms, sample, quote: null, listing: null,
  placementProof: null, submittedAt: null, placementDate: null, market: "US",
};
const live = {...candidate, status: "live", submittedAt: "2026-11-20", placementDate: "2026-11-25",
  listing: "https://publisher.org/flatkey", placementProof: hash("3"), reviewState: "accepted"};
const session = {proof: hash("4"), publisher: live.publisher, medium: "referral", landing: "/models/a",
  source, target, listing: live.listing, campaign: null,
  events: {proof: hash("5"), registrations: 1, purchases: null, revenueUSD: null}};
const period = {days: 7, period: "current", start: "2026-12-20", end: "2026-12-26",
  total: 100, rowSum: 100, unassigned: 3, sourceSha256: hash("6"), complete: true,
  scope: "all-site-sessions", sameSession: true, rows: [session]};
function report(site = "flatkey.ai", rows = [candidate], periods = []) {
  const peer = CLUSTER_SITES.find(s => s.domain === site);
  const sourceTimezone = peer?.ga4TimeZone ?? "America/Los_Angeles";
  return {
    schema: "cold-site-review-v1", site, property: peer?.ga4 ?? "541304395", timezone: "America/Los_Angeles",
    sourceTimezone, alignment: sourceTimezone === "Asia/Shanghai" ? "source-hour-filter" : "native",
    day: "2026-12-28", cutoff: "2026-12-26", observedAt, sourceSha256: hash("a"), owner: "46",
    releaseAllowed: false, rows, periods, inventoryComplete: true, ledger: ref, homepage: ref, history: [],
  };
}
test("the four-site scope and exact target filters preserve the original per-site ownership", () => {
  const cards = Object.keys(coldTargets).map(site => coldSiteCard(report(site, [
    {...candidate, sample: null, target: "https://" + site + "/"},
  ])));
  assert.equal(cards.length, 4);
  assert.equal(coldSiteRows(cards, {site: "rougecue.org", target: "https://rougecue.org/"}).length, 1);
  assert.equal(coldSiteRows(cards, {site: "modelfit.cc", target: "https://flatkey.ai/"}).length, 0);
  assert.throws(() => coldSiteCard(report("jev-llm.com", [])));
  assert.throws(() => coldSiteCard(report("rackrate.org")));
  assert.throws(() => coldSiteRows([cards[0], cards[0]]));
});
test("free first, paid review requires recent comparable terms, no automatic submission or charge", () => {
  const free = {...candidate, target: "https://flatkey.ai/tools", lane: "free", sample: null,
    terms: {...terms, free: true, priceCents: 0}};
  const card = coldSiteCard(report(undefined, [candidate, free]));
  assert.deepEqual(coldSiteRows([card]).map(r => r.lane), ["free", "paid"]);
  assert.equal(card.paid[0].price, "USD 25.00");
  assert.equal(card.paid[0].priceDecision, "reasonable");
  assert.equal(card.paid[0].costPerClickCents, 25);
  assert.equal(card.paid[0].state, "estimated");
  assert.equal(card.summary.fee[0].meanCents, 2500);
  assert.equal(card.summary.fee[0].confirmedCents, null);
  assert.equal(card.submissionAllowed, false);
  assert.equal(card.paymentAllowed, false);
  assert.equal(card.contactAllowed, false);
  const high = coldSiteCard(report(undefined, [{...candidate, terms: {...terms, priceCents: 3500}}]));
  assert.equal(high.rows[0].followup, "negotiate");
  for (const change of [{currency: "EUR"}, {audience: "writers"}, {market: "BR"}, {duration: "year"}]) {
    const uncertain = {...candidate, sample: {...sample, comparable: {...sample.comparable, ...change}}};
    const row = coldSiteCard(report(undefined, [uncertain])).rows[0];
    assert.equal(row.priceDecision, "unknown");
    assert.equal(row.followup, "hold");
  }
});
test("a prior submission cannot become a new order, including historic publisher-only evidence", () => {
  const prior = {publisher: candidate.publisher, target: null, evidence: hash("f")};
  const card = coldSiteCard({...report(), history: [prior]});
  assert.equal(card.statusOnly.length, 1);
  assert.equal(card.paid.length, 0);
  assert.equal(card.rows[0].estimatedClicks, null);
  assert.throws(() => coldSiteCard(report(undefined, [candidate, candidate])));
  const submitted = coldSiteCard(report(undefined, [{...candidate, status: "submitted"}]));
  assert.equal(submitted.rows[0].submissionStatus, "OK");
  assert.equal(submitted.rows[0].nextAction, "verify-placement");
  assert.equal(submitted.summary.missingListing, 1);
});
test("missing inventory, absent homepage and mandatory link, widget or badge block eligibility", () => {
  const incomplete = coldSiteCard({...report(), inventoryComplete: false, ledger: null});
  assert.equal(incomplete.summary.discovered, null);
  assert.equal(incomplete.summary.free, null);
  assert.equal(incomplete.rows[0].followup, "hold");
  const peer = report("modelfit.cc", [{...candidate, sample: null, target: "https://modelfit.cc/"}]);
  assert(coldSiteCard({...peer, homepage: null}).rows[0].gaps.includes("homepage-acceptance"));
  for (const condition of ["badge", "widget", "exchange", "link"]) {
    const row = coldSiteCard(report(undefined, [{...candidate, terms: {...terms, [condition]: true}}])).rows[0];
    assert.equal(row.followup, "excluded");
    assert.equal(row.estimatedClicks, null);
  }
});
test("only exact, reconciled sessions can expose outcomes, with six separate closed windows", () => {
  const card = coldSiteCard(report(undefined, [live], [period]));
  assert.equal(card.periods.length, 6);
  assert.equal(card.periods[0].share, 0.01);
  assert.equal(card.periods[0].unassigned, 3);
  const result = coldSiteRows([card], {status: "OK"})[0].outcome;
  assert.equal(result.registrations, 1);
  assert.equal(result.purchases, null);
  assert.equal(result.revenueUSD, null);
  assert.equal(card.periods[1].sessions, null);
  const mismatch = coldSiteCard(report(undefined, [live], [{...period, rowSum: 101}]));
  assert.equal(mismatch.periods[0].share, null);
  assert.equal(mismatch.periods[0].targets[0].registrations, null);
  assert.throws(() => coldSiteCard(report(undefined, [live], [{...period, rows: [session, session]}])));
  assert.throws(() => coldSiteCard(report(undefined, [live], [{...period, rows: [{...session, landing: "/"}]}])));
  const peer = "https://rackrate.org/";
  const peerRow = {...live, target: peer, sample: null};
  assert.throws(() => coldSiteCard(report("rackrate.org", [peerRow], [
    {...period, rows: [{...session, target: peer, landing: "/"}]},
  ])));
});

test("historical quotes are visible without becoming confirmed fees or an approval", () => {
  const historic = {...candidate, terms: null, sample: null, quote: {
    currency: "USD", cents: 1999, source: "https://publisher.org/pricing", historic: true,
  }};
  const card = coldSiteCard(report(undefined, [historic]));
  assert.equal(card.paid[0].price, "USD 19.99");
  assert.equal(card.paid[0].priceDecision, "unknown");
  assert.equal(card.summary.fee[0].meanCents, null);
  assert.equal(card.summary.pending, 0);
  assert.equal(card.summary.missingPrice, 1);
});

test("a verified listing can retain its original submission and missing dates independently", () => {
  const row = {...live, submittedAt: null, confirmedSubmission: true, placementDate: null};
  const card = coldSiteCard(report(undefined, [row]));
  assert.equal(card.summary.submitted, 1);
  assert.equal(card.summary.live, 1);
  assert.equal(card.summary.missingSession, 1);
  assert.equal(card.rows[0].submittedAt, null);
  assert.equal(card.rows[0].state, "observed");
  assert.equal(card.periods[0].share, null);
  assert.equal(card.statusOnly.length, 1);
});

test("the provider history is confined to Flatkey and excluded peer entries cannot re-enter", () => {
  const row = {...candidate, target: "https://rackrate.org/", publisher: "submitdirs.com",
    source: null, sample: null, terms: null, status: "excluded", lane: null};
  assert.equal(coldSiteCard(report("rackrate.org", [row])).rows[0].followup, "excluded");
  assert.throws(() => coldSiteCard(report("rackrate.org", [{...row, status: "submitted"}])));
  assert.throws(() => coldSiteCard(report("rackrate.org", [{...row, status: "candidate"}])));
});

test("peer candidates require the exact homepage and historical deep links stay status-only", () => {
  for (const site of ["rackrate.org", "modelfit.cc", "rougecue.org"]) {
    const home = "https://" + site + "/";
    const row = {...candidate, target: home, sample: null};
    assert.equal(coldSiteCard(report(site, [row])).rows[0].target, home);
    for (const bad of [home+"models", home+"library?category=art", home+"?utm=1", "https://www."+site+"/"]) {
      assert.throws(() => coldSiteCard(report(site, [{...row, target: bad}])));
    }
    const prior = {...live, target: home+"models", sample: null};
    const card = coldSiteCard(report(site, [prior]));
    assert.equal(card.rows[0].followup, "status-only");
    assert.ok(card.rows[0].gaps.includes("target"));
    assert.equal(card.periods[0].share, null);
    assert.throws(() => coldSiteCard(report(site, [prior], [{...period, rows: [
      {...session, landing: "/models", target: prior.target, events: null},
    ]}])));
  }
  assert.equal(coldSiteCard(report()).rows[0].target, target);
});

test("a peer share requires a bound placement, exact landing, native total and a same-session proof", () => {
  const site = "rackrate.org";
  const home = "https://" + site + "/";
  const placement = {...live, target: home, sample: null};
  const row = {...session, target: home, landing: "/", events: null};
  const p = {...period, rows: [row]};
  const card = coldSiteCard(report(site, [placement], [p]));
  assert.equal(card.periods[0].share, 0.01);
  assert.equal(card.periods[0].targets[0].registrations, null);
  assert.ok(card.periods.slice(1).every(w => w.share === null));
  assert.throws(() => coldSiteCard(report(site, [{...placement, targetProof: null}], [p])));
  assert.throws(() => coldSiteCard(report(site, [placement], [{...p, sameSession: false}])));
  assert.equal(coldSiteCard(report(site, [placement], [{...p, rowSum: 99}])).periods[0].share, null);
});

test("daily BigQuery receipts bind to a verified review and show only the same-session aggregate", async t=>{
  const Module=require("node:module");
  const load=Module._load;
  const {workflowHash}=require("../src/lib/seo-workflow-state.ts");
  const {createHash}=require("node:crypto");
  const site="flatkey.ai";
  const prior=report(site,[live]);
  const stored={id:"SEO_COLD_SITE_REVIEW_V1:"+site+":"+prior.cutoff,
    payload:{report:prior,digest:workflowHash(prior)}};
  const records=[];
  const db={seoReportVersion:{
    findFirst:async ({where})=>where.id===stored.id?stored:records.find(r=>r.kind===where.kind && r.siteDomain===where.siteDomain)??null,
    findMany:async ({where})=>records.filter(r=>r.kind===where.kind && r.siteDomain===where.siteDomain && +r.periodEnd===+where.periodEnd),
    createMany:async ({data})=>({count:data.map(r=>records.push(structuredClone(r))).length}),
  }};
  t.mock.method(Module,"_load",function(id,...args){
    if(id==="server-only")return {};
    if(id==="../prisma")return {prisma:db};
    return load.call(this,id,...args);
  });
  const {readSessionReceipt,saveSessionReceipt,latestSessionCard}=require("../src/lib/services/cold-site-attribution.ts");
  const now=new Date("2027-01-05T07:00:00Z");
  const key={site,cutoff:"2026-12-28"};
  const sourceKey=createHash("sha256").update(JSON.stringify(["cold-directory",site,live.publisher])).digest("hex");
  const row={source:live.publisher,medium:"referral",campaign:null,landingPath:"/models/a",sourceKey,
    target:live.target,attribution:"placement",sessions:2,registrations:1,purchases:1,revenueUSD:17,
    publisher:live.publisher,placement:live.listing,providerCampaign:null};
  const result={...key,schema:"cold-site-attribution-v1",property:prior.property,timezone:prior.timezone,
    observedAt:"2027-01-05T03:00:00Z",quality:"complete",sourceSha256:hash("1"),resultSha256:hash("2"),querySha256:hash("3"),
    reviewDigest:hash("4"),reviewCutoff:prior.cutoff,assessmentDigest:stored.payload.digest,jobId:"flatkey-weekly-report:US.job_fixture",
    total:2,sessions:2,shareScope:"same-session-keyed-site",coverage:"known-placements",share:1,sourceOnly:0,unknown:0,
    unknownStarts:0,registrations:1,purchases:1,revenueUSD:17,rows:[row]};
  const body={...key,day:"2027-01-05",observedAt:result.observedAt,revision:1,previousDigest:null,result};
  const payload=data=>({record:{...data,digest:workflowHash(data)},expectedRevision:0});
  const args=payload(body);
  assert.equal(await latestSessionCard(site,db,now),null);
  const publisher="new-directory.org";
  const key2=createHash("sha256").update(JSON.stringify(["cold-directory",site,publisher])).digest("hex");
  const claim={sourceKey:key2,proof:hash("8")};
  const extra={...row,publisher,source:publisher,sourceKey:key2,target:"https://flatkey.ai/",
    landingPath:"/",placement:"https://new-directory.org/flatkey"};
  const withExtra=payload({...body,result:{...result,cyclePlacements:[claim],rows:[extra]}});
  await assert.rejects(saveSessionReceipt(withExtra,now,db));
  const cycleRow={site,publisher,key:key2,target:extra.target,entry:null,listing:extra.placement,
    status:"live",reasons:[],next:"closed",observedAt:"2026-12-29T03:00:00Z",
    sourceHash:hash("5"),evidenceHash:claim.proof,reservation:hash("6"),historyOnly:false,price:null,
    confirmedSubmission:true,publicationDate:"2026-12-27"};
  const cycle={schema:"cold-library-cycle-v1",day:"2026-12-29",observedAt:cycleRow.observedAt,
    inventory:hash("7"),rows:[cycleRow]};
  const library={schema:"cold-library-v1",asOf:cycle.observedAt,
    sourceHashes:Object.fromEntries(["ledger","supplement","invoice","history","preview","readback"].map(s=>[s,hash("a")])),
    sites:["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org","jev-llm.com","mochichatbot.com"].map((site,i)=>({
      site,policy:i?"free-first-value-review":"paid-review",
      counts:{directories:null,eligible:null,submitted:null,existing:null,verified:null,submittedLive:null,newLive:null,failed:null,ready:null,pending:null,excluded:null},
      verifiedRate:null,submissionRate:null,submittedLiveRate:null,holds:["missing-inventory","vendor-report-pending"],rows:[]})),
    submitDirs:{plan:"Pro",paidUsd:249,promised:105,paidDirectories:20,freeDirectories:85,verified:null,report:null,deduplicated:false,deliveryRate:null},
    submissionAllowed:false,sendAllowed:false,write:false,paymentAllowed:false,releaseAllowed:false,linkAllowed:false,badgeAllowed:false,
    cycle:{...cycle,digest:createHash("sha256").update(JSON.stringify(cycle)).digest("hex")}};
  const digest=createHash("sha256").update(JSON.stringify(library)).digest("hex");
  records.push({kind:"SEO_COLD_LIBRARY_V1",siteDomain:site,id:"SEO_COLD_LIBRARY_V1:000000000001",
    payload:{revision:1,report:{...library,digest},digest}});
  assert.equal((await saveSessionReceipt(withExtra,now,db)).status,"preview");
  await assert.rejects(saveSessionReceipt(payload({...body,result:{...result,cyclePlacements:[{...claim,proof:hash("9")}],rows:[extra]}}),now,db));
  records.pop();
  for(const patch of [{share:0.4},{total:4},{assessmentDigest:hash("0")},{rows:[row,row]},
    {rows:[{...row,target:"https://flatkey.ai/other"}]},{rows:[{...row,user_pseudo_id:"example"}]}]){
    await assert.rejects(saveSessionReceipt(payload({...body,result:{...result,...patch}}),now,db));
  }
  assert.equal((await saveSessionReceipt(args,now,db)).status,"preview");
  assert.equal((await readSessionReceipt(key,now,db)).record,null);
  const request={...args,commit:true,expectedDigest:args.record.digest};
  assert.equal((await saveSessionReceipt(request,now,db)).write,true);
  assert.equal((await saveSessionReceipt(request,now,db)).write,false);
  assert.deepEqual((await readSessionReceipt(key,now,db)).record,args.record);
  const card=await latestSessionCard(site,db,now);
  assert.equal(card.rows[0].landingPath,"/models/a");
  assert.equal(card.revenueUSD,17);
  assert.doesNotMatch(JSON.stringify(card),/sourceSha256|jobId|digest|user_pseudo_id|sourceKey/);
  assert.equal(await latestSessionCard("rackrate.org",db,now),null);
});

test("the four-site panel distinguishes pending evidence from a measured zero and isolates Flatkey outcomes",t=>{
  const Module=require("node:module");
  const load=Module._load;
  t.mock.method(Module,"_load",function(id,...args){
    if(id.endsWith(".module.css")) return {};
    return load.call(this,id,...args);
  });
  const {createElement}=require("react");
  const {renderToStaticMarkup}=require("react-dom/server");
  const {ColdSiteReviewPanel}=require("../src/components/ColdSiteReviewPanel.tsx");
  for(const site of Object.keys(coldTargets)){
    const review=coldSiteCard(report(site,[]));
    const render=session=>renderToStaticMarkup(createElement(ColdSiteReviewPanel,{review,session}));
    assert.match(render(),/同会话归因 · 待核/);
    const session={site,cutoff:"2026-12-28",quality:"partial",total:123,sessions:null,share:null,
      sourceOnly:1,unknown:0,unknownStarts:0,registrations:null,purchases:null,revenueUSD:null,rows:[
        {publisher:"example.org",source:"example.org",medium:"referral",campaign:null,landingPath:"/models/a",
          attribution:"source-only",sessions:1,registrations:null,purchases:null,revenueUSD:null}
      ]};
    const markup=render(session);
    assert.match(markup,/首次落地页/);
    assert.match(markup,/仅识别来源/);
    assert.match(markup,/overflow-wrap:anywhere/);
    assert.equal(markup.includes("收入（USD）"),site==="flatkey.ai");
    assert.match(render({...session,site:"elsewhere.org"}),/同会话归因 · 待核/);
    assert.match(render({...session,quality:"complete",sessions:0,share:0}),/0\.0000%/);
  }
});

test("the read-only adapter isolates invalid snapshots and exposes only verified display fields", async t => {
  const Module = require("node:module");
  const load = Module._load;
  const { workflowHash } = require("../src/lib/seo-workflow-state.ts");
  const db = { seoReportVersion: { findFirst: async ({where}) => {
    assert.equal(where.kind, "SEO_COLD_SITE_REVIEW_V1");
    return snapshots.get(where.siteDomain) ?? null;
  }}};
  t.mock.method(Module, "_load", function(id, ...args) {
    if (id === "server-only") return {};
    if (id === "../prisma") return { prisma: db };
    return load.call(this, id, ...args);
  });
  const { projectSiteReview, readSiteDashboards } = require("../src/lib/services/cold-site-dashboard.ts");
  const site = "rackrate.org";
  const homepage = "https://" + site + "/";
  const placement = {...live, target: homepage, sample: null};
  const raw = report(site, [placement]);
  const stored = {id: "SEO_COLD_SITE_REVIEW_V1:"+site+":"+raw.cutoff, payload:{report:raw, digest:workflowHash(raw)}};
  const now = new Date("2026-12-29T00:00:00Z");
  const card = projectSiteReview(site, stored, undefined, now);
  const flat=report("flatkey.ai",[{...placement,target:"https://flatkey.ai/"},live]);
  const legacy=projectSiteReview("flatkey.ai",{id:"SEO_COLD_SITE_REVIEW_V1:flatkey.ai:"+flat.cutoff,
    payload:{report:flat,digest:workflowHash(flat)}},undefined,now);
  assert.deepEqual(legacy.summary.knownTargets,["https://flatkey.ai/"]);
  assert.equal(legacy.summary.targetPages,1);
  assert.equal(legacy.rows.length,1);
  assert.equal(legacy.history[0].target,target);
  assert.equal(card.rows[0].bound, true);
  assert.equal(card.rows[0].share, null);
  assert.ok(card.periods.every(p => p.sessions === null && p.share === null));
  assert.doesNotMatch(JSON.stringify(card), /\.local|sourceRef|placementProof|targetProof|sourceSha256|readback/);
  assert.throws(() => projectSiteReview("modelfit.cc", stored, undefined, now));
  assert.throws(() => projectSiteReview(site, {...stored, id:"another"}, undefined, now));
  assert.throws(() => projectSiteReview(site, stored, undefined, new Date("2026-12-25T00:00:00Z")));
  const tampered = structuredClone(stored);
  tampered.payload.report.rows[0].targetProof = null;
  assert.throws(() => projectSiteReview(site, tampered, undefined, now));
  const snapshots = new Map([[site, stored], ["modelfit.cc", tampered]]);
  assert.deepEqual(await readSiteDashboards(undefined, db), [card]);
});

test("an independent native control stays separate from a discrepant source total", () => {
  const p = {...period, total:9357, sourceTotal:9418, rowSum:9606, unassigned:84,
    rows: [], complete:false, sameSession:false};
  const card = coldSiteCard(report(undefined, [live], [p]));
  assert.equal(card.periods[0].total, 9357);
  assert.equal(card.periods[0].sourceTotal, 9418);
  assert.equal(card.periods[0].rowSum, 9606);
  assert.equal(card.periods[0].share, null);
  assert.equal(card.periods[0].sessions, null);
  assert.equal(card.periods[0].state, "partial");
  const mismatched = coldSiteCard(report(undefined, [live], [{...period, sourceTotal: 99}]));
  assert.equal(mismatched.periods[0].share, null);
  assert.equal(mismatched.periods[0].targets[0].registrations, null);
});

test("site review confirmation is immutable and scoped to its exact site and cutoff", async t => {
  const Module = require("node:module");
  const load = Module._load;
  const records = new Map();
  const db = {$transaction: fn => fn(db), $executeRaw: async () => 1, seoReportVersion: {
    findFirst: async ({where}) => records.get(where.id) ?? null,
    createMany: async ({data:[row]}) => {
      if (records.has(row.id)) return {count:0};
      records.set(row.id, structuredClone(row));
      return {count:1};
    },
  }};
  t.mock.method(Module, "_load", function(id, ...args) {
    if (id === "server-only") return {};
    if (id === "../prisma") return {prisma:db};
    return load.call(this, id, ...args);
  });
  const file = require.resolve("../src/lib/services/cold-site-receipts.ts");
  delete require.cache[file];
  const { saveSiteReview, readSiteReviewReceipt } = require(file);
  const now = new Date("2026-12-29T00:00:00Z");
  const input = {report:report(), expectedRevision:0};
  const preview = await saveSiteReview(input, now);
  assert.equal(preview.status, "preview");
  assert.equal(records.size, 0);
  const confirm = {...input, commit:true, expectedDigest:preview.digest};
  await assert.rejects(saveSiteReview({...confirm, expectedDigest:hash("b")}, now), /source_conflict/);
  const results = await Promise.all([saveSiteReview(confirm, now), saveSiteReview(confirm, now)]);
  assert.equal(results.filter(r=>r.write).length, 1);
  assert.equal(records.size, 1);
  const key = {site:input.report.site, cutoff:input.report.cutoff};
  const saved = await readSiteReviewReceipt(key, now);
  assert.equal(saved.record.digest, preview.digest);
  assert.equal(saved.record.schema, "cold-site-evaluation-v1");
  assert.equal((await readSiteReviewReceipt({...key, site:"rackrate.org"}, now)).record, null);
  await assert.rejects(saveSiteReview({...input,report:{...input.report,sourceSha256:hash("c")}}, now), /revision_conflict/);
});

function controlFixture() {
  const { workflowHash } = require("../src/lib/seo-workflow-state.ts");
  const { shiftDay } = require("../src/lib/seo-date-range.ts");
  const sites = ["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"];
  const entries = sites.flatMap(site=>["2026-12-24","2026-12-26"].map(cutoff=>{
    const raw = report(site, []);
    const periods = [7,14,28].flatMap(days=>["current","previous"].map(period=>{
      const end = shiftDay(cutoff,period==="current"?0:-days);
      const quality = days===28 && period==="previous" ? "unknown" : "observed";
      return {days,period,end,start:shiftDay(end,1-days),total:47,rowSum:47,unassigned:null,quality,
        status:quality==="unknown"?"partial":"control-matched",sourceSha256:workflowHash([site,cutoff,days,period]),
        sessions:null,share:null};
    }));
    return {site,cutoff,property:raw.property,sourceTimezone:raw.sourceTimezone,periods,
      assessmentDigest:hash("a"),reviewDigest:hash("b")};
  }));
  const body = {schema:"cold-site-controls-v1",day:"2026-12-28",revision:1,sourceSha256:hash("a"),
    dashboardDigest:hash("d"),sites:entries,sessionShares:null,status:"partial",
    remoteWrite:false,releaseAllowed:false,paymentAllowed:false,submissionAllowed:false};
  const record = {...body,digest:workflowHash(body)};
  return { record, body, workflowHash };
}

test("the control overlay keeps two cutoffs, unknown native totals and the original placement ledger separate", t => {
  const Module = require("node:module");
  const load = Module._load;
  t.mock.method(Module,"_load",function(id,...rest){
    if(id==="server-only")return {};
    if(id==="../prisma")return {prisma:{}};
    return load.call(this,id,...rest);
  });
  const { projectDashboardControls } = require("../src/lib/services/cold-site-controls.ts");
  const { record, body, workflowHash } = controlFixture();
  const controls = projectDashboardControls(record,[{site:"rackrate.org",digest:hash("a")}]);
  assert.equal(controls.length,2);
  assert.ok(controls.every(c=>c.site==="rackrate.org" && c.periods.length===6));
  assert.equal(controls[0].periods[5].total,null);
  assert.equal(controls[0].periods[5].difference,null);
  assert.equal(controls[0].periods[5].rowSum,47);
  assert.ok(controls.every(c=>c.periods.every(p=>p.sessions===null && p.share===null)));
  assert.doesNotMatch(JSON.stringify(controls),/sourceSha256/);
  assert.deepEqual(projectDashboardControls(record,[{site:"rackrate.org",digest:hash("b")}]),[]);
  assert.throws(()=>projectDashboardControls({...record,digest:hash("e")},[]));
  const wrong = structuredClone(body);
  wrong.sites[0].periods[0].share = 0;
  assert.throws(()=>projectDashboardControls({...wrong,digest:workflowHash(wrong)},[]));
});

test("only an observed exact review matches site controls and only at its original cutoff", () => {
  const { projectDashboardControls } = require("../src/lib/services/cold-site-controls.ts");
  const { record } = controlFixture();
  const snapshot = record.sites[0];
  const observation = { ...snapshot.periods[0], state: "observed", sessions: 1, share: 1 / 47 };
  const view = { site: snapshot.site, cutoff: snapshot.cutoff, digest: snapshot.assessmentDigest };
  const project = row => projectDashboardControls(record, [{ ...view, periods: [row] }]);
  const both = project(observation);
  assert.equal(both[0].periods[0].share, 1 / 47);
  assert.equal(both[0].periods[0].sessions, 1);
  assert.equal(both[1].periods[0].share, null);
  for (const change of [{total:48}, {state:"partial"}, {start:"2026-12-12"}, {period:"previous"}]) {
    assert.equal(project({...observation,...change})[0].periods[0].share, null);
  }
  assert.equal(record.sites[0].periods[0].share, null);
});

test("controls require all four original assessment identities and immutable confirmation", async t => {
  const Module = require("node:module");
  const load = Module._load;
  const records = new Map();
  const db = {seoReportVersion: {
    findFirst: async ({where}) => records.get(where.id) ?? null,
    createMany: async ({data:[row]}) => {
      if (records.has(row.id)) return {count:0};
      records.set(row.id, structuredClone(row));
      return {count:1};
    },
  }};
  const { body, workflowHash } = controlFixture();
  const now = new Date("2026-12-29T00:00:00Z");
  for (const group of body.sites) {
    const source = {...report(group.site, []),cutoff:"2026-12-24"};
    const id = ["SEO_COLD_SITE_REVIEW_V1",group.site,source.cutoff].join(":");
    group.assessmentDigest = workflowHash(source);
    records.set(id,{id,payload:{report:source,digest:group.assessmentDigest}});
  }
  t.mock.method(Module, "_load", function(id,...args) {
    if (id === "server-only") return {};
    if (id === "../prisma") return {prisma:db};
    return load.call(this,id,...args);
  });
  for (const id of ["cold-site-controls","cold-site-receipts"]) {
    const file = require.resolve("../src/lib/services/"+id+".ts");
    const saved = require.cache[file];
    delete require.cache[file];
    t.after(() => { if (saved) require.cache[file] = saved; else delete require.cache[file]; });
  }
  const { saveSiteControls, readSiteControls } = require("../src/lib/services/cold-site-controls.ts");
  const input = { record:{...body,digest:workflowHash(body)}, expectedRevision:0 };
  const key = { day:body.day };
  assert.equal((await readSiteControls(key)).record,null);
  const wrong = structuredClone(body);
  wrong.sites[1].assessmentDigest = hash("f");
  await assert.rejects(saveSiteControls({...input,record:{...wrong,digest:workflowHash(wrong)}},now),/source_conflict/);
  const preview = await saveSiteControls(input,now);
  assert.equal(preview.status,"preview");
  assert.equal(records.size,4);
  const confirm = {...input,commit:true,expectedDigest:preview.record.digest};
  await assert.rejects(saveSiteControls({...confirm,expectedDigest:hash("b")},now),/source_conflict/);
  const results = await Promise.all([saveSiteControls(confirm,now),saveSiteControls(confirm,now)]);
  assert.equal(results.filter(r=>r.write).length,1);
  assert.equal(records.size,5);
  assert.deepEqual((await readSiteControls(key)).record,input.record);
  assert.equal((await readSiteControls({day:"2026-12-26"})).record,null);
  const other = {...body,sourceSha256:hash("e")};
  await assert.rejects(saveSiteControls({...input,record:{...other,digest:workflowHash(other)}},now),/revision_conflict/);
});

test("source-only traffic uses native totals even when channel sums disagree and never credits placements", () => {
  const { projectDashboardControls } = require("../src/lib/services/cold-site-controls.ts");
  const { body, workflowHash } = controlFixture();
  const group = body.sites[1];
  group.periods.forEach(p=>Object.assign(p,{total:10000,rowSum:9991,quality:"intraday",status:"partial"}));
  const record = {...body,digest:workflowHash(body)};
  const source = { schema:"flatkey-cold-start-native-source-share-v1",site:group.site,cutoff:group.cutoff,
    sourceSha256:hash("e"),controlDigest:record.digest,assessmentDigest:group.assessmentDigest,cohortSize:2,
    windows:group.periods.map((p,i)=>({start:p.start,end:p.end,controlSha256:p.sourceSha256,nativeSessions:p.total,
      matchedSessions:i===0?null:1,incompleteDates:1})) };
  const project = sourceObservation => {
    const value = {record,sourceObservation};
    return projectDashboardControls({...value,digest:workflowHash(value)},[{site:group.site,digest:group.assessmentDigest}]);
  };
  const [previous,current] = project(source);
  assert.ok(previous.periods.every(p=>!p.sourceObservation));
  assert.equal(current.periods[0].sourceObservation.observedSourceShare,null);
  assert.equal(current.periods[1].sourceObservation.observedSourceShare,1/10000);
  assert.ok(current.periods.every(p=>p.difference===9 && p.sessions===null && p.share===null));
  assert.doesNotMatch(JSON.stringify(current),/Sha256|Digest/);
  for (const change of [{nativeSessions:9991},{matchedSessions:0},{matchedSessions:10001},{incompleteDates:3},
    {controlSha256:source.windows[2].controlSha256},{start:"2026-01-01"}]) {
    const altered = structuredClone(source);
    Object.assign(altered.windows[0],change);
    assert.throws(()=>project(altered));
  }
  assert.throws(()=>project({...source,site:"rackrate.org"}));
  assert.throws(()=>project({...source,controlDigest:hash("f")}));
});
