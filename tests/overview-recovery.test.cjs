"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
require("./register-ui-modules.cjs");
const {nativePreviewReadback,nativeOrganicChanges} = require("../src/lib/native-preview.ts");
const {moduleArchive,selectObservations} = require("../src/lib/behavior-display.ts");
const {signalSchema,signalDigest} = require("../src/lib/seo-signals.ts");
const now = new Date("2026-12-29T03:30:00Z");
const hash = "a".repeat(64);
const fields = {day:"2026-12-29",channel:"native-preview",site:"flatkey.ai",
  observedAt:"2026-12-29T03:09:41.444Z",source:hash,releaseAllowed:false,
  date:"2026-12-27",timezone:"America/Los_Angeles"};
const record = {report:{...fields,sites:[
  {site:"flatkey.ai",property:"541304395",ga4Timezone:fields.timezone,rows:[
    {metric:"totalSessions",observedAt:fields.observedAt,source:hash,sessions:10,quality:"observed",coverage:100,sampled:false}
  ]},
  {site:"rackrate.org",property:"558899190",ga4Timezone:"Asia/Shanghai",rows:[
    {metric:"organicSessions",observedAt:fields.observedAt,source:hash,sessions:null,quality:"empty",coverage:100,sampled:false}
  ],search:{property:"https://rackrate.org/",type:"web",observedAt:fields.observedAt,source:hash,
    clicks:0,impressions:8,position:22,status:"partial"}},
  {site:"modelfit.cc",property:"558978062",ga4Timezone:"Asia/Shanghai",rows:[]},
  {site:"rougecue.org",property:"565596386",ga4Timezone:fields.timezone,rows:[]}
]},revision:1,digest:hash};

test("native readback retains the source and independent empty, missing and zero states",()=>{
  const view = nativePreviewReadback(record,now);
  assert.equal(view.evidence.revision,1);
  assert.equal(view.evidence.digest,hash);
  assert.equal(view.evidence.sites[0].organicSessions,null);
  assert.equal(view.evidence.sites[1].organicSessions.quality,"empty");
  assert.equal(view.preview.sites[1].rows[0].sessions,null);
  assert.equal(view.evidence.sites[1].search.ctr,0);
  assert.equal(view.evidence.sites[2].search,null);
  assert.equal(view.preview.sites[0].rows[0].source,undefined);
  assert.equal(nativePreviewReadback(record,new Date("2026-12-29T03:00Z")).evidence,null);
  assert.equal(nativePreviewReadback(null,now).preview,null);
});


test("organic change requires matching site, consecutive days and daily observations, including a real zero",()=>{
  const current = structuredClone(record);
  const organic = {...current.report.sites[0].rows[0],metric:"organicSessions",sessions:0};
  current.report.sites[0].rows.push(organic);
  const prior = structuredClone(current);
  prior.report.date = "2026-12-26";
  prior.report.sites[0].rows[1].sessions = 4;
  prior.report.sites.reverse();
  assert.deepEqual(nativeOrganicChanges(current,prior,now),
    [{site:"flatkey.ai",date:"2026-12-26",sessions:4,delta:-4}]);
  assert.deepEqual(nativeOrganicChanges(current,null,now),[]);
  organic.quality = "intraday";
  assert.deepEqual(nativeOrganicChanges(current,prior,now),[]);
  organic.quality = "observed";
  prior.report.date = "2026-12-25";
  assert.deepEqual(nativeOrganicChanges(current,prior,now),[]);
});

const parent = {
  day:"2026-12-25", cutoff:"2026-12-23", observedAt:"2026-12-25T03:20:00Z",source:hash,
  windows:[{start:"2026-12-17",end:"2026-12-23",peers:[],landing:null,all:null,organic:null},
    {start:"2026-12-10",end:"2026-12-16",peers:[],landing:null,all:null,organic:null}]
};
const behavior = {day:parent.day,cutoff:parent.cutoff,observedAt:parent.observedAt,gaSource:hash,
  trafficSource:hash,clarity:[],weeks:parent.windows.map(({start,end})=>({start,end,purchase:null,signup:{events:1}}))};

test("the separately dated archive requires exact windows and a matching companion",()=>{
  const archive=moduleArchive([{parent,record:behavior}],"2026-12-27");
  assert.equal(archive.end,"2026-12-23");
  assert.equal(archive.behavior.weeks[0].signup.events,1);
  assert.equal(moduleArchive([{parent,record:behavior}],"2026-12-22"),null);
  assert.equal(moduleArchive([{parent,record:{...behavior,trafficSource:"b".repeat(64)}}],"2026-12-27").behavior,null);
  assert.equal(moduleArchive([{parent:{...parent,windows:parent.windows.slice(0,1)}}],"2026-12-27"),null);
  assert.equal(selectObservations([{parent,record:behavior}],"2026-12-21","2026-12-27",true).parent,null);
});
test("current Clarity and previous traffic coexist with their respective dates",()=>{
  const today={...behavior,cutoff:"2026-12-24",gaSource:null,trafficSource:null,weeks:[],clarity:[{key:"site:all"}]};
  const selected=selectObservations([{record:today,parent:null},{parent,record:behavior}],"2026-12-18","2026-12-24",true);
  assert.equal(selected.parent.cutoff,parent.cutoff);
  assert.equal(selected.behavior.cutoff,today.cutoff);
  assert.equal(selected.behavior.weeks.length,0);
});

test("independent private four-site replay matches stored revision and digest",{
  skip:!process.env.SEO_RECOVERY_EVIDENCE
},()=>{
  const root=process.env.SEO_RECOVERY_EVIDENCE;
  const raw=fs.readFileSync(path.join(root,"native-preview-readback.json"));
  const verified=JSON.parse(fs.readFileSync(path.join(root,"native-preview-verified-v1.json")));
  const receipt=JSON.parse(raw).result.structuredContent;
  assert.equal(createHash("sha256").update(raw).digest("hex"),verified.source);
  const report=signalSchema.parse(receipt.record.report);
  assert.equal(signalDigest(report),verified.digest);
  assert.equal(receipt.record.revision,verified.revision);
  const view=nativePreviewReadback(receipt.record,now);
  assert.equal(view.preview.date,verified.cutoff);
  assert.deepEqual(view.preview.sites.map(site=>site.site),verified.sites);
  assert.deepEqual(view.preview.sites.map(site=>site.rows.map(row=>row.sessions)),[[1903,181],[8,null],[10,null],[3,null]]);
  assert.deepEqual(view.preview.sites.map(site=>site.search.clicks),[127,0,0,0]);
  assert.deepEqual(view.preview.sites.map(site=>site.search.impressions),[18828,8,122,1]);
  assert.deepEqual(view.evidence.sites.map(site=>site.organicSessions.quality),["observed","empty","empty","empty"]);
});

test("the original platform snapshot retains all diagnostics including repeated IDs", {
  skip:!process.env.SEO_RECOVERY_EVIDENCE
},()=>{
  const {readback} = require("../scripts/seo-loop/analytics-readback-review.cjs");
  const local = path.resolve(process.env.SEO_RECOVERY_EVIDENCE,"../../../../..");
  const result = readback(local,"2026-12-29");
  assert.equal(result.diagnostics.length,104);
  assert.equal(result.counts["site-coverage"],12);
  assert.equal(result.counts["page-coverage"],50);
  assert.equal(result.counts.unclassified,undefined);
  assert.equal(result.diagnostics.filter(r=>r.id==="ga4-site").length,2);
  assert.equal(result.verified.landingRegistrations,0);
  assert.equal(result.verified.landingSessions,7);
  assert.equal(result.verified.marketSessions,4);
  assert.equal(result.verified.trafficDays,4);
  assert.equal(result.write,false);
});
