"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {TARGETS, fieldData, labData, validateReceipt, parseArgs, acquireLock, collect} = require("../scripts/seo-loop/pagespeed-daily.cjs");

const day = "2026-12-23";
const clock = () => new Date(day + "T03:15:00.000Z");
const folder = root => path.join(root, day, "pagespeed");
const temporary = t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pagespeed-")));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
};
function fixture({url, strategy}, date = day, performance = .8) {
  return {requestedUrl: url, finalDisplayedUrl: url, fetchTime: date + "T03:01:00.000Z",
    lighthouseVersion: "13.6.0", configSettings: {formFactor: strategy, screenEmulation: {mobile: strategy === "mobile"}},
    categories: {performance: {score: performance, auditRefs: [{id: "unused-css-rules"}]},
      "best-practices": {score: 1, auditRefs: []}, seo: {score: 1, auditRefs: []}, accessibility: {score: 1, auditRefs: []}},
    audits: {"largest-contentful-paint": {numericValue: 2700}, "first-contentful-paint": {numericValue: 1500},
      "cumulative-layout-shift": {numericValue: .003}, "total-blocking-time": {numericValue: 0},
      "unused-css-rules": {score: .5, title: "Reduce unused CSS", displayValue: "10 KiB"}}};
}
const api = target => ({lighthouseResult: fixture(target), loadingExperience: {id: target.url,
  metrics: {CUMULATIVE_LAYOUT_SHIFT_SCORE: {percentile: 11}, INTERACTION_TO_NEXT_PAINT: {percentile: 245},
    EXPERIMENTAL_TIME_TO_FIRST_BYTE: {percentile: 802}}}});

test("only four owned homepages and two strategies run within the current Beijing slot", () => {
  assert.deepEqual(TARGETS.map(x => x.key), ["flatkey.ai:mobile", "flatkey.ai:desktop",
    "rackrate.org:mobile", "rackrate.org:desktop", "modelfit.cc:mobile", "modelfit.cc:desktop",
    "rougecue.org:mobile", "rougecue.org:desktop"]);
  const early = new Date(day + "T02:59:59Z");
  assert.throws(() => parseArgs([], early), /before_window/);
  assert.equal(parseArgs(["--manual"], early).day, day);
  assert.equal(parseArgs(["--day", day], clock()).day, day);
  for (const wrong of ["2026-12-22", "2026-12-24", "../../", "2026-02-31"]) {
    assert.throws(() => parseArgs(["--day", wrong], clock()), /invalid_day/);
  }
  assert.equal(parseArgs(["--day", "2026-12-22", "--verify"], clock()).verify, true);
  assert.throws(() => parseArgs(["--force"], clock()), /invalid_arguments/);
});

test("URL and origin field evidence never mix with lab data or imply zero", () => {
  const target = TARGETS[0], data = api(target);
  const field = fieldData(data, target.url), lab = labData(data.lighthouseResult, target, day, clock());
  assert.equal(field.scope, "url");
  assert.equal(field.metrics.cls.percentile, .11);
  assert.equal(field.metrics.inp.percentile, 245);
  assert.equal(field.metrics.ttfb.percentile, 802);
  assert.equal(field.metrics.lcp, null);
  assert.equal(lab.metrics.cls.numericValue, .003);
  assert.equal(lab.metrics.tbt.numericValue, 0);
  assert.equal(lab.metrics.inp, undefined);
  assert.equal(lab.audits[0].id, "unused-css-rules");
  data.loadingExperience.origin_fallback = true;
  data.originLoadingExperience = {id: "https://flatkey.ai", metrics: {LARGEST_CONTENTFUL_PAINT_MS: {percentile: 2100}}};
  assert.equal(fieldData(data, target.url).scope, "origin");
  assert.equal(fieldData(data, target.url).metrics.inp, null);
  assert.equal(fieldData(data, TARGETS[2].url).scope, "unavailable");
});

test("cross-site redirects, wrong device, old dates, failed loads and missing metrics are rejected", () => {
  const target = TARGETS[0];
  for (const mutate of [x => x.finalDisplayedUrl = TARGETS[2].url, x => x.configSettings.formFactor = "desktop",
    x => x.configSettings.screenEmulation.mobile = false, x => x.fetchTime = "2026-12-22T05:00:00Z",
    x => x.runtimeError = {code: "PAGE_HUNG"}, x => x.categories.performance.score = null,
    x => x.audits["total-blocking-time"].numericValue = null,
    x => x.audits["network-requests"] = {details: {items: [{resourceType: "Document", url: target.url, statusCode: 503}]}}]) {
    const input = fixture(target);
    mutate(input);
    assert.throws(() => labData(input, target, day, clock()), /pagespeed_/);
  }
});

test("competing processes respect the existing shared flock and closing the descriptor releases it", t => {
  const file = path.join(temporary(t), "collector.lock");
  fs.writeFileSync(file, "");
  const fd = acquireLock(file);
  try { assert.throws(() => acquireLock(file), /pagespeed_locked/); } finally { fs.closeSync(fd); }
  fs.closeSync(acquireLock(file));
});

test("no API calls are attempted, only failed devices retry, successes and history stay immutable", async t => {
  const root = temporary(t);
  let requests = 0, fallback = 0;
  const deps = {root, clock, api() { requests++; throw Error("pagespeed_http_429"); },
    local(target) { fallback++; if (target.key === TARGETS[5].key) throw Error("private error detail"); return fixture(target); }};
  const partial = await collect({day, manual: true}, deps);
  assert.equal(requests, 0);
  assert.equal(fallback, 8);
  assert.equal(partial.status, "partial");
  assert.equal(partial.summary.available, 7);
  assert.equal(partial.summary.fieldAvailable, 0);
  assert.equal(partial.results[5].error, "pagespeed_unavailable");
  const checked = await collect({day, verify: true}, deps);
  assert.equal(checked.status, "partial");
  assert.equal(requests, 0);
  const calls = [];
  deps.local = target => {calls.push(target.key); return fixture(target);};
  const full = await collect({day}, deps);
  assert.deepEqual(calls, [TARGETS[5].key]);
  assert.equal(full.status, "verified");
  assert.deepEqual(full.results[0], partial.results[0]);
  assert.equal(full.summary.fieldAvailable, 0);
  assert.equal((await collect({day}, deps)).reused, true);
  assert.equal(calls.length, 1);
  assert.equal(fs.readdirSync(folder(root)).filter(f => f.startsWith("manual-")).length, 1);
  assert.equal(fs.readdirSync(folder(root)).filter(f => f.startsWith("scheduled-")).length, 1);
});

test("restart reuses a completed device without a rollup and detects replaced or mismatched evidence", async t => {
  const root = temporary(t), first = TARGETS[0];
  fs.mkdirSync(folder(root), {recursive: true});
  const saved = path.join(folder(root), "flatkey.ai-mobile-lighthouse.json");
  fs.writeFileSync(saved, JSON.stringify(fixture(first)));
  const calls = [];
  const receipt = await collect({day}, {root, clock, local: target => {calls.push(target.key); return fixture(target);}});
  assert.equal(receipt.status, "verified");
  assert.equal(calls.length, 7);
  assert.equal(calls.includes(first.key), false);
  for (const mutate of [x => x.results.pop(), x => x.results[1] = x.results[0], x => x.results[0].site = "other.example",
    x => x.results[0].strategy = "desktop", x => x.releaseAllowed = true, x => x.results[0].sendAllowed = true,
    x => x.day = "2026-12-22", x => x.summary.fieldAvailable = 8, x => x.results[0].lab.categories.performance = .99]) {
    const copy = structuredClone(receipt);
    mutate(copy);
    assert.throws(() => validateReceipt(copy, day, folder(root), clock()), /pagespeed_/);
  }
  fs.appendFileSync(saved, " ");
  await assert.rejects(collect({day}, {root, clock, api}), /pagespeed_evidence_changed/);
});

test("regression uses prior-day matching source and Lighthouse version only", async t => {
  const root = temporary(t), prior = "2026-12-22";
  await collect({day: prior}, {root, clock: () => new Date(prior + "T03:15:00.000Z"),
    local: target => fixture(target, prior, 1)});
  const results = (await collect({day}, {root, clock, local: target => {
    const data = fixture(target);
    if (target.key === TARGETS[1].key) data.lighthouseVersion = "14.0.0";
    return data;
  }})).results;
  assert.equal(results[0].previousDay, prior);
  assert.equal(results[0].delta.performance, -.2);
  assert.equal(results[0].recheckSuggested, true);
  assert.equal(results[1].delta, null);
  assert.equal(results[1].recheckSuggested, false);
});


const {parseReport}=require("../scripts/seo-loop/pagespeed-field.cjs");
const review=(root,date,save)=>require("../scripts/seo-loop/performance-review.cjs").review(root,date,save,new Date(day+"T04:00:00Z"));
const webReport=()=>({
  url:"https://pagespeed.web.dev/analysis/https-flatkey-ai/abcdefgh?form_factor=mobile",
  checkedAt:day+"T03:18:00.000Z",
  tabs:[["smartphone\nMobile","true"],["computer\nDesktop","false"]],
  scopeTabs:[["This URL","true"],["Origin","false"]],
  text:["Report from Dec 23, 2026, 11:17:40 AM","This URL","Origin","Core Web Vitals Assessment:","Failed",
    "Largest Contentful Paint (LCP)","2.9 s","Interaction to Next Paint (INP)","280 ms","Cumulative Layout Shift (CLS)","0.11",
    "First Contentful Paint (FCP)","900 ms","Time to First Byte (TTFB)","1 s","Latest 28-day period",
    "Various mobile devices","Chrome UX Report","Diagnose performance issues"].join("\n")
});
test("field evidence binds the actual device, selected scope, exact page and both dates",t=>{
 const file=path.join(temporary(t),"official-mobile.json");
 const read=report=>{
   fs.writeFileSync(file,JSON.stringify(report));
   return parseReport(file,TARGETS[0],day,new Date(day+"T04:00:00Z"));
 };
 assert.equal(read(webReport()).metrics.fcp.percentile,900);
 const origin=webReport();
 origin.scopeTabs=[["This URL",false],["Origin",true]];
 assert.equal(read(origin).scope,"origin");
 for(const alter of [r=>r.url+="&form_factor=desktop", r=>r.url=r.url.replace("-ai/","-ai-example/"),
   r=>r.url=r.url.replace("web.dev","web.dev.example"),r=>r.url=r.url.replace("mobile","mobile2"),
   r=>r.tabs[0][1]="false",r=>r.tabs[1][1]="true",r=>r.scopeTabs=undefined,r=>r.scopeTabs[0][1]="false",
   r=>r.text=r.text.replace("Dec 23","Dec 22"),r=>r.text=r.text.replace("280 ms","—"),
   r=>r.checkedAt="invalid",r=>r.checkedAt=day+"T09:00:00Z",r=>r.text=r.text.replace("Failed","Passed"),
   r=>r.text=r.text.replace("0.11","0.11 ms"),r=>r.text=r.text.replace("mobile","desktop")]){
   const value=webReport();alter(value);assert.equal(read(value),null);
 }
});
test("a screenshot scope decision cannot outlive either evidence file",t=>{
 const root=temporary(t),stem=path.join(root,"official-mobile");
 const report=webReport();delete report.scopeTabs;
 fs.writeFileSync(stem+".json",JSON.stringify(report));fs.writeFileSync(stem+".png","test capture");
 const hash=ext=>require("node:crypto").createHash("sha256").update(fs.readFileSync(stem+ext)).digest("hex");
 fs.writeFileSync(stem+".scope.json",JSON.stringify({method:"screenshot",device:"mobile",url:TARGETS[0].url,
   scope:"url",reportHash:hash(".json"),pngHash:hash(".png")}));
 const parse=()=>parseReport(stem+".json",TARGETS[0],day,new Date(day+"T04:00:00Z"));
 assert.equal(parse().scope,"url");
 fs.appendFileSync(stem+".png","x");assert.equal(parse(),null);
 fs.writeFileSync(stem+".png","test capture");fs.appendFileSync(stem+".json"," ");assert.equal(parse(),null);
});
test("review uses later field evidence, does not alter the lab archive and de-duplicates follow-ups",async t=>{
 const root=temporary(t);
 await collect({day},{root,clock,local:target=>fixture(target)});
 const labFile=path.join(folder(root),"pagespeed.json"),prior=fs.readFileSync(labFile);
 const queue=path.join(folder(root),"repair-queue.json");
 fs.writeFileSync(path.join(folder(root),"official-mobile.json"),JSON.stringify(webReport()));
 const expected=review(root,day,false);
 assert.equal(fs.existsSync(queue),false);
 assert.equal(expected.checkedAt,webReport().checkedAt);
 assert.equal(expected.rows.filter(r=>r.field).length,1);
 assert.equal(expected.rows[0].field.inp,280);
 assert.ok(expected.rows[0].actions.includes("inp"));
 assert.equal(expected.rows[1].delta,null);
 assert.deepEqual(review(root,day,true),expected);
 const first=fs.readFileSync(queue,"utf8"),saved=JSON.parse(first);
 assert.equal(saved.releaseAllowed,false);
 assert.equal(saved.items.length,new Set(saved.items.map(r=>r.id)).size);
 assert.ok(saved.items.every(r=>r.recheckOn==="2026-12-24"));
 review(root,day,true);
 assert.equal(fs.readFileSync(queue,"utf8"),first);
 assert.deepEqual(fs.readFileSync(labFile),prior);
});
test("never use an older available baseline as yesterday",async t=>{
 const root=temporary(t),early="2026-12-21";
 await collect({day:early},{root,clock:()=>new Date(early+"T03:15:00Z"),local:target=>fixture(target,early,1)});
 const latest=await collect({day},{root,clock,local:target=>fixture(target)});
 assert.ok(latest.results.every(r=>r.previousDay===null && r.delta===null));
 assert.ok(review(root,day).rows.every(r=>r.delta===null));
});
