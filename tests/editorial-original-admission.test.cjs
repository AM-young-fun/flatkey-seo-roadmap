"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { prepareAgenda, agendaReceipt, confirmedAdvanceAdmission } = require("../src/lib/editorial-agenda.ts");
const { workflowHash: hash } = require("../src/lib/seo-workflow-state.ts");
const { signalDigest } = require("../src/lib/seo-signals.ts");
const { buildWeeks } = require("../scripts/lib/flatkey-weekly.cjs");
const intake = require("./editorial-evidence.cjs");

const start = "2026-12-25";
const workDay = "2026-12-30";
const now = new Date("2026-12-30T10:30:00Z");
const observed = "2026-12-30T09:00:00Z";
const flags = { localIntentVerified: true, uniqueIntent: true, factsVerified: true, targetVerified: true };

function fixture({ country = "JP", date = "2026-12-28", lane = "regular", template = false,
  changeRefresh, changeOrder, changeGroup, catchUpDay, slotIndex } = {}) {
  const plan = { id: "test-plan", version: 43, weekStart: "2026-12-28", status: "scheduled", taskIds: [],
    targets: { cadence: "growth", executionRange: { start, end: "2026-12-31" } } };
  const index = slotIndex ?? (lane === "regular" ? 0 : lane === "extra" ? 1 : country === "JP" ? 3 : 4);
  const keyword = {JP:"推論速度",US:"inference latency",ES:"latencia",BR:"latência"}[country];
  const queryLanguage = {JP:"ja",US:"en",ES:"es-ES",BR:"pt-BR"}[country];
  const pageUrl = "https://flatkey.ai/" + (country === "US" ? "" : queryLanguage.slice(0,2)+"/") + "blog/latency";
  const title = country === "JP" ? "推論時間の測り方" : "Measuring request duration";
  const topicBinding = lane === "regular" ? { keywordId: "keyword-1", topicId: "topic-1" } : undefined;
  const priorTemplate = template ? { id: "ed-old", sourceHash: hash("old") } : undefined;
  const old = { start, version: 10, orders: [], researchPool: template ? [{ ...priorTemplate, date, country,
    index, lane, state: "research", type: "template", model: "original-model", title: "Original template" }] : [] };
  const calendarHash = hash("calendar");
  const report = { day: workDay, observedAt: observed, source: hash("source"), channel: "keyword-plan",
    site: "flatkey.ai", releaseAllowed: false, week: start, calendarHash,
    rows: [{ date, country, lane, index, keyword, target: pageUrl, topic: "Topic", origin: "TopicMap", note: "Note" }] };
  let refresh;
  if(lane==="refresh"){
    const priorResearch=country==="JP"?undefined:{id:"ed-other",sourceHash:hash("other")};
    if(priorResearch)old.researchPool=[{...priorResearch,date,country,index,lane,state:"research",
      type:"glossary",title:"Other topic",keyword:"other",pageUrl:pageUrl.replace("latency","other")}];
    const group={primary:keyword,country,language:queryLanguage,intent:"Compare API options",
      secondary:[{query:"secondary",need:"Compare the same options",source:"https://example.com",sourceHash:hash("other-term")}]};
    report.rows[0].keywordGroup=group;
    changeGroup?.(report.rows[0]);
    const byPage=hash("page"),byQuery=hash("query");
    refresh={priorResearch,keywordId:"keyword-1",languageHash:hash("language"),
      cms:{id:"article-1",version:"e".repeat(64),url:pageUrl,language:queryLanguage.slice(0,2),
        checkedAt:observed,readbackHash:hash("cms"),backupHash:hash("backup")},
      native:{country,rawQuery:keyword,url:pageUrl,start:"2026-12-01",end:"2026-12-28",queryLanguage:"unknown",
        status:"research_only",releaseAllowed:false,byPage,byQuery,clicks:0,impressions:9,position:25.3,
        coverage:[["query",byPage,10,11],["page",byQuery,1,1]].map(([breakdown,source,visibleRows,total])=>
          ({breakdown,source,visibleRows,observedAt:observed,finality:"unknown",status:"partial",fullInventory:false,
            pagination:{first:1,last:visibleRows,total}}))}};
    changeRefresh?.(refresh);
  }
  const keywordPlan = { revision: 3, digest: signalDigest(report) };
  const graph = { plans: [plan], publications: [], tasks: [], keywordPlan: { ...keywordPlan, report } };
  const identity = { date, country, lane, index, keyword, queryLanguage, pageUrl, topicBinding };
  const agendaHash = hash(old);
  const order = { ...identity, id: "ed-" + hash(identity).slice(0, 24), type: "tutorial", title, state: "research" };
  delete order.topicBinding;
  if (lane === "extra") order.story = { ...flags, kind: "planned_hotspot", originCountry: country,
    origin: "vendor", sourceUrl: "https://platform.openai.com/docs/guides/latency",
    observedAt: observed, expiresAt: "2027-01-01T09:00:00Z", marketHash: hash("market"), researchHash: hash("research") };
  order.intake = intake(order, observed);
  changeOrder?.(order);
  const binding = { identity, plan: keywordPlan, agendaHash, calendarHash, priorTemplate, refresh,
    ...(catchUpDay && {catchUpDay}) };
  const sourceHash = hash({ market: country, title, model: null, query: keyword, queryLanguage, pageUrl,
    source: "topic", review: "research-only", outputHash: hash(binding),
    ...(refresh && {cmsId:refresh.cms.id,bodySha256:refresh.cms.version,slug:"latency",language:refresh.cms.language}) });
  order.intake.duplicateCheckHash = hash({id:order.id,sourceHash});
  const proposalHash = hash({ ...binding, proposal: order });
  order.sourceHash = sourceHash;
  const review = { ...flags, checkedAt: "2026-12-30T09:30:00Z", reviewer: "reviewer", author: "writer",
    independent: true, verdict: "pass", orderId: order.id, sourceHash, proposalHash, languageVerified: true,
    distinctIntent: true, marketHash: order.intake.sourceReceipt, duplicateCheckHash: order.intake.duplicateCheckHash,
    reviewHash: hash("review"), evidenceHash: hash("evidence") };
  const op = { action: "admitOriginal", start, version: 10, planId: plan.id, planVersion: plan.version,
    agendaHash, calendarHash, workDay, checkedAt: now.toISOString(), keywordPlan, order, topicBinding, priorTemplate, refresh, review,
    ...(catchUpDay && {catchUpDay}) };
  const prepare = patch => {
    const value = { ...op, ...patch, requestId: "" };
    const { expectedDigest: _expectedDigest, ...rest } = value;
    return prepareAgenda({ ...value, requestId: "admit-" + hash(rest) }, [old], graph, now);
  };
  return { old, graph, op, prepare };
}

test("a carried future refresh is reviewed in place and preserves its original identity",()=>{
 for(const country of ["US","ES","BR","JP"]){
  const {old,op,prepare,graph}=fixture({country,date:"2026-12-31",lane:"refresh",slotIndex:country==="US"?3:undefined});
  const {intake:_intake,...source}=op.order;
  const retained={...source,carriedFrom:"2026-12-18",originalDate:"2026-12-24",carryHash:hash("carry")};
  old.orders.push(retained);
  op.agendaHash=hash(old);
  op.retainedOrder={id:retained.id,sourceHash:retained.sourceHash,orderHash:hash(retained),carryReason:"Preserved source requires current qualification"};
  op.qualificationVersion=1;
  const {sourceHash:_sourceHash,...proposal}=op.order;
  const {date,country:market,lane,index,keyword,queryLanguage,pageUrl}=op.order;
  const identity={date,country:market,lane,index,keyword,queryLanguage,pageUrl,topicBinding:op.topicBinding};
  op.review.proposalHash=hash({identity,plan:op.keywordPlan,agendaHash:op.agendaHash,
    calendarHash:op.calendarHash,priorTemplate:op.priorTemplate,refresh:op.refresh,
    retainedOrder:op.retainedOrder,proposal});
  const result=prepare();
  assert.equal(result.orders.length,1);
  assert.equal(result.orders[0].id,retained.id);
  assert.equal(result.orders[0].carryHash,retained.carryHash);
  assert.equal(result.orders[0].originalDate,retained.originalDate);
  assert.equal(result.orders[0].sourceHash,retained.sourceHash);
  assert.deepEqual(result.orders[0].intake,op.order.intake);
  assert.equal(result.orders[0].state,"research");
  assert.equal(result.orders[0].advanceQualification.claimAllowed,false);
  assert.equal(result.orders[0].advanceQualification.releaseAllowed,false);
  assert.equal(require("../scripts/lib/editorial-advance-qualification.cjs").futureQualified(result.orders[0],now),true);
  assert.equal(buildWeeks({...graph,agendas:[result],now})[0].summary.readyRefresh,1);
  assert.throws(()=>prepare({retainedOrder:{...op.retainedOrder,orderHash:hash("changed")}}));
  assert.throws(()=>prepare({order:{...op.order,keyword:"changed original"}}));
  assert.throws(()=>prepare({order:{...op.order,pageUrl:op.order.pageUrl+"-other"}}));
  retained.runId="active-owner";
  assert.throws(()=>prepare());
 }
});

test("a pricing carry requires its stored original draft and review before same-ID admission",()=>{
 const {old,op,graph,prepare}=fixture({country:"BR",date:"2026-12-31",lane:"extra"});
 op.order.model="original-model";
 op.order.type="pricing";
 const {intake:_intake,story:_story,keyword:_keyword,pageUrl:_url,queryLanguage:_language,...source}=op.order;
 const retained={...source,carriedFrom:"2026-12-18",originalDate:"2026-12-24",carryHash:hash("pricing-carry")};
 old.orders.push(retained);
 op.agendaHash=hash(old);
 const proof={sourceHash:retained.sourceHash,carryHash:retained.carryHash,
   draftHash:hash("prior-draft"),reviewHash:hash("prior-review")};
 graph.retainedPricing=new Map([[retained.id,proof]]);
 op.retainedOrder={id:retained.id,sourceHash:retained.sourceHash,orderHash:hash(retained),carryReason:"Preserved source requires current qualification",
   pricingOriginal:{draftHash:proof.draftHash,reviewHash:proof.reviewHash,queryVerified:true,targetVerified:true}};
 op.qualificationVersion=1;
 const {sourceHash:_hash,...proposal}=op.order;
 const {date,country,lane,index,keyword,queryLanguage,pageUrl}=op.order;
 const identity={date,country,lane,index,keyword,queryLanguage,pageUrl,topicBinding:op.topicBinding};
 op.review.proposalHash=hash({identity,plan:op.keywordPlan,agendaHash:op.agendaHash,calendarHash:op.calendarHash,
   priorTemplate:op.priorTemplate,refresh:op.refresh,retainedOrder:op.retainedOrder,proposal});
 const saved=prepare();
 assert.equal(saved.orders.length,1);
 assert.equal(saved.orders[0].id,retained.id);
 assert.equal(saved.orders[0].model,retained.model);
 assert.equal(saved.orders[0].originalDate,retained.originalDate);
 assert.equal(saved.orders[0].keyword,op.order.keyword);
 graph.retainedPricing=new Map();
 assert.throws(()=>prepare());
 graph.retainedPricing=new Map([[retained.id,{...proof,draftHash:hash("different-draft")}]]);
 assert.throws(()=>prepare());
 graph.retainedPricing=new Map([[retained.id,proof]]);
 assert.throws(()=>prepare({order:{...op.order,model:"replacement-model"}}));
});

test("an advance-qualified refresh requires today's preflight and a fresh duplicate check at claim",()=>{
 const {op,graph,prepare}=fixture({country:"BR",date:"2026-12-31",lane:"refresh"});
 op.qualificationVersion=1;
 const saved=prepare(),order=saved.orders[0],clock=new Date("2026-12-31T10:30:00+08:00");
 const claim={action:"claim",start:saved.start,version:saved.version,requestId:"advance-claim",
  id:order.id,sourceHash:order.sourceHash,runId:"day-writer",keyword:order.keyword,
  queryLanguage:order.queryLanguage,pageUrl:order.pageUrl,evidenceHash:hash("day-preflight"),
  checkedAt:clock.toISOString(),intake:{...order.intake,duplicateCheckHash:hash("day-duplicate-scope")},...flags};
 const run=patch=>prepareAgenda({...claim,...patch},[saved],graph,clock);
 assert.throws(()=>run({checkedAt:"2026-12-30T23:00:00+08:00"}));
 assert.throws(()=>run({checkedAt:"2026-12-31T10:14:59+08:00"}));
 assert.throws(()=>run({intake:order.intake}));
 assert.throws(()=>run({evidenceHash:order.advanceQualification.evidenceHash}));
 const accepted=run({});
 assert.equal(accepted.orders[0].state,"drafting");
 assert.equal(accepted.orders[0].runId,claim.runId);
 assert.equal(accepted.orders[0].intake.duplicateCheckHash,claim.intake.duplicateCheckHash);
});

function advanceRetainedFixture(lane="refresh"){
 const f=fixture({country:lane==="refresh"?"JP":"BR",date:"2026-12-31",lane});
 const {old,op,graph}=f,clock=new Date("2027-01-04T10:30:00+08:00"),at="2027-01-04T10:00:00+08:00";
 old.start=op.start="2027-01-01";old.researchPool=[];op.order.date="2027-01-05";
 graph.plans[0].weekStart="2027-01-04";
 graph.plans[0].targets.executionRange={start:op.start,end:"2027-01-07"};
 const report=graph.keywordPlan.report;report.day=op.workDay="2027-01-04";report.week=op.start;report.observedAt=new Date(at).toISOString();report.rows[0].date=op.order.date;
 op.checkedAt=clock.toISOString();op.review.checkedAt="2027-01-04T10:20:00+08:00";op.order.intake.observed=at;
 if(op.refresh){
  delete op.refresh.priorResearch;op.refresh.cms.checkedAt=at;
  op.refresh.native.coverage.forEach(c=>c.observedAt=at);op.order.type="pricing";
 }
 if(op.order.story){
  op.order.story.observedAt=at;op.order.story.expiresAt="2027-01-07T23:00:00Z";
  op.order.model="retained-model";op.order.type="pricing";
 }
 op.keywordPlan={revision:3,digest:signalDigest(report)};graph.keywordPlan={...op.keywordPlan,report};
 const {intake:_i,...raw}=op.order,source={...raw};
 if(lane==="extra"){delete source.keyword;delete source.queryLanguage;delete source.pageUrl;delete source.story;}
 const retained={...source,carriedFrom:"2026-12-25",originalDate:"2026-12-31",carryHash:hash("original-carry")};
 old.orders=[retained];op.agendaHash=hash(old);op.qualificationVersion=1;
 op.retainedOrder={id:retained.id,sourceHash:retained.sourceHash,orderHash:hash(retained),carryReason:"Preserved source requires current qualification"};
 if(lane==="extra"){
  op.retainedOrder.pricingOriginal={draftHash:hash("original-draft"),reviewHash:hash("original-price-review"),queryVerified:true,targetVerified:true};
  graph.retainedPricing=new Map([[retained.id,{sourceHash:retained.sourceHash,carryHash:retained.carryHash,
   draftHash:op.retainedOrder.pricingOriginal.draftHash,reviewHash:op.retainedOrder.pricingOriginal.reviewHash}]]);
 }
 const {sourceHash:_hash,...proposal}=op.order;
 const {date,country,lane:kind,index,keyword,queryLanguage,pageUrl}=op.order;
 const identity={date,country,lane:kind,index,keyword,queryLanguage,pageUrl,topicBinding:op.topicBinding};
 op.review.proposalHash=hash({identity,plan:op.keywordPlan,agendaHash:op.agendaHash,calendarHash:op.calendarHash,
  priorTemplate:op.priorTemplate,refresh:op.refresh,retainedOrder:op.retainedOrder,proposal});
 op.requestId="admit-"+hash({...op,requestId:""});
 const saved=prepareAgenda(op,[old],graph,clock),committed={...op,expectedDigest:hash(saved)};
 const event={version:saved.version,requestHash:hash(committed),payload:{input:committed,saved}};
 graph.advanceAdmission=confirmedAdvanceAdmission([event],op.start,op.order.id);
 const order=saved.orders[0],claimClock=new Date("2027-01-06T10:30:00+08:00"),claim={action:"claim",start:op.start,version:saved.version,
  requestId:"next-day-claim",catchUpDay:"2027-01-06",id:order.id,runId:"writer-next-workday",sourceHash:order.sourceHash,
  keyword:order.keyword,queryLanguage:order.queryLanguage,pageUrl:order.pageUrl,checkedAt:claimClock.toISOString(),evidenceHash:hash("fresh-claim"),
  intake:{...order.intake,duplicateCheckHash:hash("fresh-duplicates")},...flags};
 return{old,op,graph,saved,order,event,claim,claimClock};
}

test("confirmed advance regular resolves its server-created TopicMap binding without altering the submitted proposal",()=>{
 const {op,prepare}=fixture({country:"JP",date:"2026-12-31"});
 const value={...op,qualificationVersion:1,requestId:""};
 value.requestId="admit-"+hash({...value,requestId:""});
 const saved=prepare({qualificationVersion:1}),input={...value,expectedDigest:hash(saved)};
 const event={version:saved.version,requestHash:hash(input),payload:{input,saved}};
 const result=confirmedAdvanceAdmission([event],saved.start,op.order.id);
 assert.deepEqual(result.order,saved.orders[0]);assert.equal(result.order.topicBinding.version,saved.version);
 assert.equal(result.input.order.topicBinding,undefined);
 const changed=structuredClone(event);changed.payload.saved.orders[0].topicBinding.topicId="other-topic";
 changed.payload.input.expectedDigest=hash(changed.payload.saved);changed.requestHash=hash(changed.payload.input);
 assert.throws(()=>confirmedAdvanceAdmission([changed],saved.start,op.order.id));
});

test("confirmed future retained refresh remains claimable on a later workday with original source history",()=>{
 const f=advanceRetainedFixture(),{saved,graph,claim,claimClock,order,event}=f;
 const {carriedFrom:_from,carryHash:_carry,originalDate:_date,intake:_i,advanceQualification:_q,...prior}=order;
 const archived={start:order.carriedFrom,version:22,orders:[],researchPool:[{...prior,date:order.originalDate}]};
 const run=(patch={},g=graph)=>prepareAgenda({...claim,...patch},[archived,saved],g,claimClock);
 const accepted=run().orders[0];assert.equal(accepted.state,"drafting");assert.equal(accepted.date,"2027-01-05");
 assert.equal(accepted.originalDate,"2026-12-31");assert.equal(accepted.carryHash,order.carryHash);
 assert.throws(()=>run({}, {...graph,advanceAdmission:undefined}));
 assert.throws(()=>run({checkedAt:"2027-01-05T23:00:00+08:00"}));
 assert.throws(()=>run({intake:order.intake}));assert.throws(()=>run({pageUrl:order.pageUrl+"-other"}));
 assert.throws(()=>run({}, {...graph,plans:[]}));
 assert.throws(()=>confirmedAdvanceAdmission([{...event,requestHash:hash("tampered")}],saved.start,order.id));
 assert.throws(()=>confirmedAdvanceAdmission([event,event],saved.start,order.id));
});

test("a carried pricing extra refreshes only its still-current original story and unchanged reviewed draft",()=>{
 const {saved,graph,claim,claimClock,order,op}=advanceRetainedFixture("extra");
 const fresh={story:{...order.story,observedAt:"2027-01-06T10:16:00+08:00",marketHash:hash("fresh-market"),researchHash:hash("fresh-research")},
  review:{...flags,taskId:order.id,sourceHash:order.sourceHash,checkedAt:"2027-01-06T10:25:00+08:00",verdict:"pass",independent:true,score:95,
   draftHash:op.retainedOrder.pricingOriginal.draftHash,evidenceHash:claim.evidenceHash,formatHash:hash("fresh-price-format"),reviewHash:hash("fresh-price-review")}};
 const request={...claim,advancePricing:fresh,intake:{...claim.intake,observed:fresh.story.observedAt,sourceReceipt:fresh.story.marketHash}};
 const run=(patch={},g=graph)=>prepareAgenda({...request,...patch},[saved],g,claimClock);
 const accepted=run().orders[0];assert.equal(accepted.state,"drafting");assert.equal(accepted.date,order.date);
 assert.equal(accepted.story.marketHash,fresh.story.marketHash);assert.equal(accepted.carryHash,order.carryHash);
 assert.equal(saved.orders[0].story.marketHash,order.story.marketHash);
 assert.throws(()=>run({advancePricing:undefined}));
 assert.throws(()=>run({}, {...graph,advanceAdmission:undefined}));
 assert.throws(()=>run({advancePricing:{...fresh,story:{...fresh.story,sourceUrl:"https://platform.openai.com/docs/other"}}}));
 assert.throws(()=>run({advancePricing:{...fresh,story:{...fresh.story,expiresAt:"2027-01-08T23:00:00Z"}}}));
 assert.throws(()=>run({advancePricing:{...fresh,review:{...fresh.review,draftHash:hash("another-draft")}}}));
 assert.throws(()=>run({advancePricing:{...fresh,review:{...fresh.review,reviewHash:op.retainedOrder.pricingOriginal.reviewHash}}}));
});

test("a new original fills only its native slot, using the actual work date and a matching preview", () => {
  const { old, graph, op, prepare } = fixture();
  const before = structuredClone(old);
  const saved = prepare();
  assert.deepEqual(before, old);
  assert.equal(saved.orders.length, 1);
  assert.equal(saved.orders[0].date, "2026-12-28");
  assert.equal(saved.orders[0].id, op.order.id);
  assert.equal(saved.orders[0].state, "research");
  assert.equal(saved.orders[0].topicBinding.version, 11);
  assert.deepEqual(prepare({ expectedDigest: agendaReceipt(saved).hash }), saved);
  assert.throws(() => prepare({ expectedDigest: hash("stale") }));
  assert.equal(buildWeeks({ ...graph, agendas: [saved], now })[0].summary.readyNew, 0);
});

test("a different future subject preserves the model template and remains research until day-of review", () => {
  const { old, op, graph, prepare } = fixture({ country: "US", date: "2026-12-31", template: true });
  const saved = prepare();
  assert.deepEqual(saved.researchPool, old.researchPool);
  assert.notEqual(saved.orders[0].id, old.researchPool[0].id);
  assert.throws(() => prepare({ priorTemplate: undefined }));
  assert.throws(() => prepare({ priorTemplate: { ...op.priorTemplate, sourceHash: hash("other") } }));
  assert.throws(() => prepareAgenda({ action: "claim", id: op.order.id, sourceHash: op.order.sourceHash,
    version: 11, start, requestId: "premature", runId: "writer", keyword: op.order.keyword,
    pageUrl: op.order.pageUrl, queryLanguage: op.order.queryLanguage, intake: op.order.intake,
    evidenceHash: hash("new"), checkedAt: now.toISOString(), ...flags }, [saved], graph, now));
});

test("the hotspot path requires an exact fresh local story and does not consume rapid capacity", () => {
  const { op, prepare } = fixture({ lane: "extra" });
  assert.equal(prepare().orders[0].lane, "extra");
  for (const delta of [{type:"troubleshooting"}, {intake:{...op.order.intake,intent:"Different reader intent"}},
    {story:{...op.order.story,researchHash:hash("unreviewed")}}]) {
    assert.throws(() => prepare({order:{...op.order,...delta}}));
  }
  for (const change of [{ originCountry: "BR" }, { kind: "rapid_hotspot" }, { expiresAt: observed }]) {
    assert.throws(() => prepare({ order: { ...op.order, story: { ...op.order.story, ...change } } }));
  }
});

test("stale plans, different source or reviewer, occupied slots and pending work block admission", () => {
  const { op, old, graph, prepare } = fixture();
  for (const patch of [{ workDay: "2026-12-29" }, { agendaHash: hash("bad") }, { calendarHash: hash("bad") },
    { keywordPlan: { ...op.keywordPlan, revision: 2 } }, { topicBinding: undefined },
    { order: { ...op.order, id: "ed-" + "b".repeat(24) } }, { order: { ...op.order, queryLanguage: "en" } },
    { review: { ...op.review, reviewer: "WRITER" } }, { review: { ...op.review, independent: false } },
    { review: { ...op.review, proposalHash: hash("bad") } }, { review: { ...op.review, languageVerified: false } }]) {
    assert.throws(() => prepare(patch));
  }
  graph.publications.push({ siteDomain: "flatkey.ai", pageUrl: op.order.pageUrl, status: "published" });
  assert.throws(() => prepare());
  graph.publications.pop();
  old.orders.push({ ...op.order, id: "ed-retained", title: "Retained" });
  assert.throws(() => prepare({ agendaHash: hash(old) }));
});

test("an archived original without a model template cannot be replaced by a new ID", () => {
  const { old, prepare, op } = fixture();
  old.researchPool.push({ ...op.order, id: "ed-original", title: "Original", type: "glossary" });
  assert.throws(() => prepare({ agendaHash: hash(old) }));
});

test("refresh admission preserves historical research and the existing CMS version in all three markets",()=>{
  for(const country of ["ES","BR","JP"]){
    const {old,op,graph,prepare}=fixture({country,date:"2026-12-31",lane:"refresh"});
    const before=structuredClone(old);
    const saved=prepare();
    assert.deepEqual(old,before);
    assert.deepEqual(saved.researchPool,old.researchPool);
    assert.deepEqual(saved.orders.map(({advanceQualification:_,...order})=>order),[op.order]);
    assert.equal(saved.orders[0].state,"research");
    assert.equal(saved.orders[0].intake.currentVersion,op.refresh.cms.version);
    assert.equal(buildWeeks({...graph,agendas:[saved],now})[0].summary.readyRefresh,0);
    assert.deepEqual(prepare({expectedDigest:agendaReceipt(saved).hash}),saved);
    assert.throws(()=>prepare({expectedDigest:hash("stale")}));
    assert.throws(()=>prepare({refresh:{...op.refresh,languageHash:hash("changed")}}));
    assert.throws(()=>prepare({order:{...op.order,intake:{...op.order.intake,intent:"Another intent"}}}));
    assert.throws(()=>prepareAgenda({...op,requestId:"repeat"},[saved],graph,now),{code:"agenda_conflict"});
  }
});

test("a distinct same-week refresh fills a vacant slot and preserves any unrelated research",()=>{
  for(const [country,date] of [["US","2026-12-25"],["JP",workDay],["BR","2026-12-28"],["ES",workDay]]){
    const {old,graph,op,prepare}=fixture({country,date,lane:"refresh",catchUpDay:workDay});
    const before=structuredClone(old);
    const saved=prepare();
    assert.deepEqual(old,before);
    assert.deepEqual(saved.orders,[op.order]);
    assert.deepEqual(saved.researchPool,old.researchPool);
    assert.equal(saved.orders[0].date,date);
    assert.equal(saved.orders[0].state,"research");
    assert.equal(saved.orders[0].runId,undefined);
    assert.equal(saved.orders[0].taskId,undefined);
    assert.ok(!old.researchPool.some(o=>o.id===op.order.id||o.sourceHash===op.order.sourceHash));
    assert.deepEqual(prepare({expectedDigest:hash(saved)}),saved);
    for(const change of [{catchUpDay:undefined},{catchUpDay:"2026-12-29"},{catchUpDay:"2026-12-31"},
      {checkedAt:workDay+"T10:14:59+08:00"},{workDay:"2026-12-29"},{expectedDigest:hash(old)},
      {review:{...op.review,checkedAt:"2026-12-29T10:00:00Z"}},
      {refresh:{...op.refresh,originalSource:{market:country}}},
      {refresh:{...op.refresh,native:{...op.refresh.native,byPage:op.refresh.native.byQuery}}}]) {
      assert.throws(()=>prepare(change));
    }
    assert.throws(()=>prepareAgenda({...op,requestId:"repeat"},[saved],graph,now),{code:"agenda_conflict"});
    const holder={...op.order,id:"ed-holder",title:"Competing work",date:"2026-12-31",state:"held"};
    for(const change of [{},{state:"drafting"},{state:"research"},{carriedFrom:"2026-12-18"}]){
      assert.throws(()=>prepareAgenda({...op,requestId:"repeat"},
        [{...old,orders:[{...holder,...change}]}],graph,now));
    }
    graph.tasks.push({id:"pending",siteDomain:"flatkey.ai",status:"drafting",country,keyword:"secondary"});
    assert.throws(()=>prepare());
    graph.tasks.pop();
    if(old.researchPool.length){
      const prior=old.researchPool[0];
      assert.throws(()=>prepare({refresh:{...op.refresh,priorResearch:undefined}}));
      for(const change of [{pageUrl:op.order.pageUrl},{keyword:op.order.keyword},{id:op.order.id},
        {sourceHash:op.order.sourceHash},{state:"held"},{runId:"existing"}]){
        old.researchPool=[{...prior,...change}];
        assert.throws(()=>prepare({agendaHash:hash(old)}));
      }
    }
  }
  assert.throws(()=>fixture({country:"US",date:"2026-12-31",lane:"refresh",catchUpDay:workDay}).prepare());
  assert.throws(()=>fixture({country:"US",date:"2026-12-24",lane:"refresh",catchUpDay:workDay}).prepare());
  assert.throws(()=>fixture({country:"US",date:"2026-12-29",lane:"regular",catchUpDay:workDay}).prepare());
});

test("an overdue refresh can restore only the exact archived order and original CMS version",()=>{
  const {old,graph,op,prepare}=fixture({country:"US",date:"2026-12-29",lane:"refresh"});
  const {order,refresh,review}=op;
  const {intake:proof,...archived}=order;
  const originalSource={market:order.country,title:order.title,query:order.keyword,queryLanguage:order.queryLanguage,
    pageUrl:order.pageUrl,slug:"latency",language:"en",cmsId:refresh.cms.id,bodySha256:refresh.cms.version};
  archived.id="ed-1234567890abcdef12345678";
  archived.sourceHash=hash(originalSource);
  old.researchPool=[archived];
  const restored={...archived,intake:proof};
  const priorResearch={id:archived.id,sourceHash:archived.sourceHash};
  const recovered={...refresh,priorResearch,originalSource};
  const submit=(change={})=>{
    const value={...op,catchUpDay:workDay,order:restored,refresh:recovered,agendaHash:hash(old),...change};
    const {sourceHash,...proposal}=value.order;
    const identity={date:order.date,country:order.country,lane:order.lane,index:order.index,
      keyword:order.keyword,queryLanguage:order.queryLanguage,pageUrl:order.pageUrl};
    const proposalHash=hash({identity,plan:op.keywordPlan,agendaHash:value.agendaHash,
      calendarHash:op.calendarHash,refresh:value.refresh,proposal});
    return prepare({...value,review:{...review,orderId:value.order.id,sourceHash,proposalHash}});
  };
  const saved=submit();
  assert.deepEqual(saved.orders,[restored]);
  assert.deepEqual(saved.researchPool,[]);
  assert.deepEqual(old.researchPool,[archived]);
  assert.deepEqual(submit({expectedDigest:hash(saved)}),saved);
  for(const change of [{catchUpDay:undefined},{catchUpDay:order.date},{expectedDigest:hash(old)},
    {order:{...restored,id:order.id}},{order:{...restored,type:"pricing"}},
    {refresh:{...recovered,originalSource:undefined}},{refresh:{...recovered,priorResearch:undefined}},
    {refresh:{...recovered,originalSource:{...originalSource,bodySha256:hash("old")}}},
    {refresh:{...recovered,cms:{...refresh.cms,id:"other"}}},
    {refresh:{...recovered,native:{...refresh.native,byPage:refresh.native.byQuery}}}]) {
    assert.throws(()=>submit(change));
  }
  graph.tasks.push({id:archived.id,siteDomain:"flatkey.ai",status:"ready",pageUrl:order.pageUrl});
  assert.throws(()=>submit());
  graph.tasks.pop();
  old.researchPool.push({...archived,id:"ed-second",sourceHash:hash("different")});
  assert.throws(()=>submit());
  old.researchPool=[{...archived,pageUrl:"https://flatkey.ai/blog/unrelated"}];
  assert.throws(()=>submit());
  const bytes=JSON.stringify({...originalSource,score:39}).replace('"score":39','"score":39.0');
  const sourceHash=require("node:crypto").createHash("sha256").update(bytes).digest("hex");
  old.researchPool=[{...archived,sourceHash}];
  const raw={order:{...restored,sourceHash},
    refresh:{...recovered,priorResearch:{...priorResearch,sourceHash},originalSource:bytes}};
  assert.deepEqual(submit(raw).orders,[raw.order]);
  assert.throws(()=>submit({...raw,refresh:{...raw.refresh,originalSource:JSON.parse(bytes)}}));
});

test("a newly signed refresh must still match the CMS, both native directions and the registered group",()=>{
  const options={country:"BR",date:"2026-12-31",lane:"refresh"};
  for(const changeRefresh of [
    r=>{delete r.priorResearch},r=>{r.priorResearch.sourceHash=hash("changed")},
    r=>{r.cms.id="different"},r=>{r.cms.version=hash("changed")},r=>{r.cms.language="es"},
    r=>{r.native.start="2026-12-02"},r=>{r.native.byPage=r.native.byQuery},
    r=>{r.native.start="2026-12-03";r.native.end="2026-12-30"},
    r=>{r.native.coverage[0].source=r.native.byQuery},r=>{r.native.coverage[0].visibleRows=11},
    r=>{r.native.coverage[0].finality="final"},r=>{r.native.coverage[0].fullInventory=true},
    r=>{r.native.rawQuery="wrong"},r=>{r.native.url=r.cms.url+"/other"},
  ])assert.throws(()=>fixture({...options,changeRefresh}).prepare());
  for(const changeGroup of [
    row=>{delete row.keywordGroup},row=>{row.keywordGroup.intent="Other"},
    row=>{row.keywordGroup.language="es-ES"},row=>{row.keywordGroup.secondary[0].query=row.keyword},
  ])assert.throws(()=>fixture({...options,changeGroup}).prepare());
  assert.throws(()=>fixture({...options,changeOrder:o=>{o.intake.inSitemap=false}}).prepare());
  assert.throws(()=>fixture({...options,changeOrder:o=>{o.intake.source="GSC Web final"}}).prepare());
  assert.throws(()=>fixture({...options,date:workDay}).prepare());
});

test("refresh admission rejects a competing task, unresolved publication or stale CMS receipt",()=>{
  const {graph,op,prepare}=fixture({country:"JP",date:"2026-12-31",lane:"refresh"});
  const same={siteDomain:"flatkey.ai",pageUrl:op.order.pageUrl};
  graph.tasks.push({...same,id:"older",status:"published"});
  assert.equal(prepare().orders.length,1);
  graph.tasks[0].status="drafting";
  assert.throws(()=>prepare());
  graph.tasks.pop();
  graph.publications.push({...same,status:"unknown"});
  assert.throws(()=>prepare());
  graph.publications[0].status="verified";
  graph.publications[0].automaticWrite={sourceId:op.refresh.cms.id,contentVersion:hash("other")};
  assert.throws(()=>prepare());
  graph.publications[0].automaticWrite.contentVersion=op.refresh.cms.version;
  assert.equal(prepare().orders.length,1);
  const receipt=graph.publications[0].automaticWrite;
  receipt.contentVersion="sha256:"+op.refresh.cms.version;
  assert.equal(prepare().orders.length,1);
  receipt.sourceId="other-cms-id";
  assert.throws(()=>prepare());
  receipt.sourceId=op.refresh.cms.id;
  for(const version of ["sha256:"+hash("other"),"sha256:sha256:"+op.refresh.cms.version,
    "sha1:"+op.refresh.cms.version,"sha256:"+op.refresh.cms.version+" "]) {
    receipt.contentVersion=version;
    assert.throws(()=>prepare());
  }
});

test("a verified link edit advances only its historical publication and preserves its original receipt",()=>{
  const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");
  const before="bc1b68b24f742811e0718a2cea916df7da9e7754cb9e26195a077ae1485ec4b3";
  const taskId="seo-20261207-flatkey-br-remover-modelo-ollama-sem-desinstalar";
  const record={id:taskId+":translation:es",taskId,siteDomain:"flatkey.ai",version:1,status:"verified",
    publishedAt:"2026-12-07T10:58:01.199105+08:00",
    pageUrl:"https://flatkey.ai/es/blog/remover-modelo-ollama-sem-desinstalar",
    automaticWrite:{sourceId:"f3234a13-268d-49e7-ac84-6525014bc0f0",contentVersion:"sha256:"+before}};
  assert.equal(publicationBodyVersion(record),"45f993bd3f0f92447d035af5342416c58c39010c322f20237a8fc77889414378");
  assert.equal(record.automaticWrite.contentVersion,"sha256:"+before);
  for(const delta of [{version:2},{status:"published"},{pageUrl:"other"},{siteDomain:"other"},
    {taskId:"other"},{id:"other"},{publishedAt:"2026-12-09T12:00:00Z"},
    {automaticWrite:{...record.automaticWrite,sourceId:"other"}}]){
    assert.equal(publicationBodyVersion({...record,...delta}),before);
  }
});

test("a matching page or original body alone cannot advance the Japanese CUDA publication",()=>{
  const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");
  const before="a2b61b198065e4f3496e689d37d99714ddc0eddd1fd2470ec0b9f68a63b4f34a";
  const record=Object.freeze({siteDomain:"flatkey.ai",id:"unrelated",taskId:"different",
    version:1,status:"verified",country:"JP",language:"ja",
    pageUrl:"https://flatkey.ai/ja/blog/cuda-version-check-process-environment",
    automaticWrite:Object.freeze({sourceId:"other",contentVersion:"sha256:"+before})});
  assert.equal(publicationBodyVersion(record),before);
  assert.equal(publicationBodyVersion({...record,automaticWrite:undefined}),null);
  assert.equal(record.automaticWrite.contentVersion,"sha256:"+before);
});

test("a matching ES price page and before-image cannot advance an unrelated publication",()=>{
  const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");
  const before="3c097e8f4db1aac503f535f0628ed7f99e92212fcb567cea335d8a6171ccf6dc";
  const record={siteDomain:"flatkey.ai",id:"unrelated",taskId:"unrelated",version:1,
    status:"verified",country:"ES",language:"es",publishedAt:"2026-11-30T04:03:23Z",
    pageUrl:"https://flatkey.ai/es/blog/precio-claude-code-suscripcion-o-api",
    automaticWrite:{sourceId:"unrelated",contentVersion:"sha256:"+before}};
  assert.equal(publicationBodyVersion(record),before);
  assert.equal(publicationBodyVersion({...record,status:"published"}),before);
});

test("the approved January 1 ES revision resolves only the exact immutable publication",
  {skip:!process.env.SEO_ES_PRICE_PUBLICATION_EVIDENCE},()=>{
    const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");
    const archive=JSON.parse(require("node:fs").readFileSync(process.env.SEO_ES_PRICE_PUBLICATION_EVIDENCE,"utf8"));
    const record=archive.publications.find(p=>p.pageUrl===
      "https://flatkey.ai/es/blog/precio-claude-code-suscripcion-o-api");
    const before=record.automaticWrite.contentVersion.replace(/^sha256:/,"");
    const original=structuredClone(record);
    assert.equal(publicationBodyVersion(record),
      "2d2fc07096ea30fcb16016de3ed17058ea4c20aaa9444af6fa05474fb62d6214");
    for(const key of ["id","taskId","version","siteDomain","status","country","language","pageUrl","publishedAt"]){
      assert.equal(publicationBodyVersion({...record,[key]:"changed"}),before);
    }
    assert.equal(publicationBodyVersion({...record,
      automaticWrite:{...record.automaticWrite,sourceId:"changed"}}),before);
    const unknown="a".repeat(64);
    assert.equal(publicationBodyVersion({...record,
      automaticWrite:{...record.automaticWrite,contentVersion:"sha256:"+unknown}}),unknown);
    assert.deepEqual(record,original);
  });

test("the two complete approved release lineages preserve every publication identity guard",
  {skip:!process.env.SEO_APPROVED_REVISION_EVIDENCE_DIRECTORY},()=>{
    const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");
    const fs=require("node:fs"),path=require("node:path");
    const expected={9:"621c41580d5ed544860b9a386cf66d0accd58c97e09c18b3116b5a49b9d7dc7a",
      10:"e3ff0dc75c85df7a5b725d03a4f48d20279537754249491f7a0188485dbfceea"};
    for(const [n,after] of Object.entries(expected)){
      const archive=JSON.parse(fs.readFileSync(path.join(
        process.env.SEO_APPROVED_REVISION_EVIDENCE_DIRECTORY,"page-"+n+".json"),"utf8"));
      const record=archive.publications[0],original=structuredClone(record);
      const before=record.automaticWrite.contentVersion.replace(/^sha256:/,"");
      assert.notEqual(before,after);
      assert.equal(publicationBodyVersion(record),after);
      for(const key of ["id","taskId","version","siteDomain","status","country","language","pageUrl","publishedAt"]){
        assert.equal(publicationBodyVersion({...record,[key]:"changed"}),before);
      }
      assert.equal(publicationBodyVersion({...record,
        automaticWrite:{...record.automaticWrite,sourceId:"changed"}}),before);
      const unknown="a".repeat(64);
      assert.equal(publicationBodyVersion({...record,
        automaticWrite:{...record.automaticWrite,contentVersion:"sha256:"+unknown}}),unknown);
      assert.deepEqual(record,original);
    }
  });

test("an exact verified Japanese CUDA archive resolves only its own revision",
  {skip:!process.env.SEO_CUDA_PUBLICATION_EVIDENCE},()=>{
    const {publicationBodyVersion}=require("../src/lib/editorial-publication-version.ts");
    const archive=JSON.parse(require("node:fs").readFileSync(process.env.SEO_CUDA_PUBLICATION_EVIDENCE,"utf8"));
    const record=archive.publications.find(p=>p.country==="JP" && p.language==="ja");
    const before=record.automaticWrite.contentVersion.replace(/^sha256:/,"");
    const after="9c6d0fe98b20c686fa9cb07ae56b7b411efa5e24cd53894504f5c63db62a0158";
    assert.notEqual(before,after);
    assert.equal(publicationBodyVersion(record),after);
    for(const key of ["id","taskId","version","siteDomain","status","country","language","pageUrl","publishedAt"]){
      assert.equal(publicationBodyVersion({...record,[key]:"other"}),before);
    }
    assert.equal(publicationBodyVersion({...record,automaticWrite:{...record.automaticWrite,sourceId:"other"}}),before);
    const newer="c".repeat(64);
    assert.equal(publicationBodyVersion({...record,automaticWrite:{...record.automaticWrite,contentVersion:newer}}),newer);
    assert.equal(record.automaticWrite.contentVersion.replace(/^sha256:/,""),before);
  });

test("a day-of claim cannot silently replace an admitted refresh's original version",()=>{
  const {op,graph,prepare}=fixture({country:"BR",date:"2026-12-31",lane:"refresh"});
  const saved=prepare();
  const replace={action:"replace",start,version:saved.version,planId:op.planId,planVersion:op.planVersion,
    requestId:"replacement",orders:[]};
  assert.deepEqual(prepareAgenda(replace,[saved],graph,now).orders,saved.orders);
  const next=new Date("2026-12-31T06:30:00Z");
  const claim={action:"claim",id:op.order.id,sourceHash:op.order.sourceHash,version:saved.version,start,
    requestId:"claim-1",runId:"writer",keyword:op.order.keyword,pageUrl:op.order.pageUrl,
    queryLanguage:op.order.queryLanguage,evidenceHash:hash("new"),checkedAt:next.toISOString(),...flags};
  for(const delta of [{currentVersion:hash("changed")},{originalCmsId:"different"},{intent:"New intent"}]){
    assert.throws(()=>prepareAgenda({...claim,intake:{...op.order.intake,...delta}},[saved],graph,next));
  }
  assert.equal(prepareAgenda({...claim,intake:op.order.intake},[saved],graph,next).orders[0].state,"drafting");
});

function catchUpRefresh(country = "JP", changeOrder) {
  const {op, graph, prepare} = fixture({country, date:"2026-12-25", lane:"refresh", catchUpDay:workDay, changeOrder});
  const saved = prepare();
  graph.refreshAdmission = structuredClone({...op, expectedDigest:hash(saved)});
  const order = saved.orders[0];
  const catchUpDay = "2026-12-31";
  const clock = new Date(catchUpDay + "T10:15:00+08:00");
  const claim = {action:"claim", start, version:saved.version, requestId:"catch-up-refresh",
    catchUpDay, checkedAt:clock.toISOString(), runId:"refresh-writer", evidenceHash:hash("fresh-evidence"),
    id:order.id, sourceHash:order.sourceHash, keyword:order.keyword, pageUrl:order.pageUrl,
    queryLanguage:order.queryLanguage, intake:{...order.intake, duplicateCheckHash:hash("current-calendar")}, ...flags};
  return {op, graph, saved, order, clock, claim};
}

for(const country of ["US","JP"]){
  test(`a same-week ${country} tutorial refresh can claim its admitted original with a new duplicate check`,()=>{
    const {op, graph, saved, order, clock, claim} = catchUpRefresh(country);
    const before = structuredClone(saved);
    assert.notEqual(claim.intake.duplicateCheckHash, order.intake.duplicateCheckHash);
    const claimed = prepareAgenda(claim, [saved], graph, clock);
    assert.deepEqual(saved, before);
    assert.equal(claimed.version, saved.version + 1);
    assert.deepEqual(claimed.researchPool, saved.researchPool);
    assert.deepEqual(claimed.orders, [{...op.order, state:"drafting", runId:claim.runId, updatedAt:clock.toISOString(),
      evidenceHash:claim.evidenceHash, intake:claim.intake}]);
    assert.throws(()=>prepareAgenda({...claim, version:claimed.version}, [claimed], graph, clock));
  });
}

test("refresh catch-up requires the exact admitted operation and its preserved research",()=>{
  const {saved, graph, clock, claim, op} = catchUpRefresh("US");
  const reject = (refreshAdmission, ledger = saved, label) =>
    assert.throws(()=>prepareAgenda(claim, [ledger], {...graph, refreshAdmission}, clock), label);
  reject(undefined);
  for(const change of [
    {version:saved.version}, {start:"2026-12-18"}, {planVersion:op.planVersion+1},
    {catchUpDay:undefined}, {workDay:"2026-12-29",catchUpDay:"2026-12-29"},
    {order:{...op.order, id:"ed-other"}}, {order:{...op.order, sourceHash:hash("other")}},
    {order:{...op.order, intake:claim.intake}}, {review:{...op.review, orderId:"ed-other"}},
    {refresh:{...op.refresh, cms:{...op.refresh.cms, version:hash("changed")}}},
    {refresh:{...op.refresh, priorResearch:undefined}},
    {refresh:{...op.refresh, priorResearch:{...op.refresh.priorResearch, sourceHash:hash("changed")}}},
  ]) reject({...op, ...change}, saved, Object.keys(change).join(","));
  const [prior] = saved.researchPool;
  for(const change of [{id:"ed-unrelated"}, {sourceHash:hash("changed")}, {keyword:op.order.keyword},
    {pageUrl:op.order.pageUrl}, {runId:"busy"}, {state:"held"}]){
    reject(op, {...saved, researchPool:[{...prior, ...change}]});
  }
  reject(op, {...saved, researchPool:[prior, {...prior, id:"ed-unrelated", sourceHash:hash("other")}]});
});

test("refresh catch-up requires the current workday, original week and opening time",()=>{
  const {saved, graph, clock, claim} = catchUpRefresh();
  const early = new Date(clock.getTime() - 1);
  const nextWeek = new Date("2027-01-04T10:15:00+08:00");
  for(const patch of [{catchUpDay:undefined}, {catchUpDay:workDay}, {catchUpDay:"2027-01-01"},
    {checkedAt:now.toISOString()}, {checkedAt:early.toISOString()},
    {checkedAt:new Date(clock.getTime()+1).toISOString()}]){
    assert.throws(()=>prepareAgenda({...claim, ...patch}, [saved], graph, clock));
  }
  assert.throws(()=>prepareAgenda({...claim, checkedAt:early.toISOString()}, [saved], graph, early));
  assert.throws(()=>prepareAgenda({...claim, catchUpDay:"2027-01-04", checkedAt:nextWeek.toISOString()},
    [saved], graph, nextWeek));
});

test("refresh catch-up permits only the duplicate proof to change in the reviewed intake",()=>{
  const {saved, graph, clock, claim, order} = catchUpRefresh();
  const reject = (patch, ledger = saved) =>
    assert.throws(()=>prepareAgenda({...claim, ...patch}, [ledger], graph, clock));
  reject({intake:undefined});
  reject({}, {...saved, orders:[{...order, intake:undefined}]});
  for(const change of [{originalCmsId:"other-cms"}, {currentVersion:hash("new-body")},
    {intent:"Different intent"}, {sourceReceipt:hash("different-receipt")}, {source:"Other market source"},
    {observed:"2026-12-30T09:01:00Z"}, {country:"US"}, {language:"en"}, {raw:"other"},
    {target:"https://flatkey.ai/ja/blog/other"}, {inSitemap:false}, {cmsMatches:0},
    {duplicateCheckHash:order.intake.duplicateCheckHash}, {duplicateCheckHash:order.intake.sourceReceipt},
    {duplicateCheckHash:order.sourceHash}]){
    reject({intake:{...claim.intake, ...change}});
  }
  for(const change of [{sourceHash:hash("another-order")}, {queryLanguage:"en"}, {keyword:"other"},
    {pageUrl:"https://flatkey.ai/ja/blog/other"}, {evidenceHash:order.sourceHash}]){
    reject(change);
  }
});

test("refresh catch-up rejects overlapping work, archived identities and existing attempts",()=>{
  const {saved, graph, clock, claim, order} = catchUpRefresh();
  const reject = (ledger = saved, current = graph) =>
    assert.throws(()=>prepareAgenda(claim, [ledger], current, clock));
  const other = {...order, id:"ed-other", sourceHash:hash("other"), title:"Other", date:workDay,
    keyword:"different", pageUrl:"https://flatkey.ai/ja/blog/other"};
  for(const change of [{id:order.id}, {taskId:order.id}, {date:order.date}, {pageUrl:order.pageUrl},
    {keyword:order.keyword}, {runId:claim.runId}, {reviewRun:claim.runId}]){
    reject({...saved, researchPool:[{...other, ...change}]});
  }
  reject({...saved, orders:[order, {...other, state:"drafting", pageUrl:order.pageUrl}]});
  for(const change of [{taskId:"existing"}, {runId:"existing"}, {draftHash:hash("draft")},
    {evidenceHash:hash("old-evidence")}, {reviewRun:"previous-review"}, {state:"held"},
    {state:"delivered"}, {type:"glossary"}, {glossaryApproval:{reviewer:"reviewer"}},
    {manualRecovery:true}, {priorRefresh:{taskId:"prior"}}, {carriedFrom:"2026-12-18"}]){
    reject({...saved, orders:[{...order, ...change}]});
  }
  reject(saved, {...graph, tasks:[{id:order.id}]});
  reject(saved, {...graph, plans:[{...graph.plans[0], taskIds:[order.id]}]});
  reject(saved, {...graph, publications:[{taskId:order.id, status:"verified"}]});
  reject(saved, {...graph, tasks:[{id:"pending", siteDomain:"flatkey.ai", status:"drafting",
    pageUrl:order.pageUrl}]});
});

test("refresh catch-up rejects an unresolved publication on the same page",()=>{
  const {saved, graph, clock, claim, order} = catchUpRefresh();
  const publication = {id:"unresolved", siteDomain:"flatkey.ai", status:"drafting", pageUrl:order.pageUrl};
  assert.throws(()=>prepareAgenda(claim, [saved], {...graph, publications:[publication]}, clock));
});

test("a reviewed glossary still cannot enter tutorial refresh catch-up",()=>{
  const {saved, graph, clock, claim} = catchUpRefresh("JP", order=>{ order.type="glossary"; });
  assert.throws(()=>prepareAgenda(claim, [saved], graph, clock));
});

test("a refresh catch-up cannot use bind to revive an archived row",()=>{
  const {saved, graph, clock, claim, order, op} = catchUpRefresh();
  const {start, version, id, sourceHash, keyword, pageUrl, queryLanguage, catchUpDay} = claim;
  const bind = {action:"bind", requestId:"bind-refresh", start, version, id, sourceHash, keyword,
    pageUrl, queryLanguage, catchUpDay, planId:op.planId, planVersion:op.planVersion, intake:claim.intake};
  const archived = {...order};
  delete archived.intake;
  assert.throws(()=>prepareAgenda(bind, [{...saved, orders:[], researchPool:[archived]}], graph, clock));
});

test("the stored refresh event must match its own request, version, digest and saved order",()=>{
  const {confirmedRefreshAdmission,agendaInput}=require("../src/lib/editorial-agenda.ts");
  const {op,saved,order}=catchUpRefresh();
  const input=agendaInput.parse({...op,requestId:"admit-"+hash({...op,requestId:""}),expectedDigest:hash(saved)});
  const record={version:saved.version,requestHash:hash(input),payload:{input,saved}};
  const verify=events=>confirmedRefreshAdmission(events,start,order.id);
  assert.deepEqual(verify([record]),input);
  for(const invalid of [[],[record,record],[{...record,requestHash:hash("wrong")}],
    [{...record,version:saved.version+1}],[{...record,payload:{input}}],
    [{...record,payload:{input,saved:{...saved,orders:[]}}}]]){
    assert.throws(()=>verify(invalid));
  }
  const changed={...input,expectedDigest:hash("different")};
  assert.throws(()=>verify([{...record,requestHash:hash(changed),payload:{input:changed,saved}}]));
  assert.throws(()=>confirmedRefreshAdmission([record],start,"different"));
});

function nativeFixture(country, changeFilter) {
  const language=country==="ES"?"es-ES":"ja";
  const query=country==="ES"?"eliminar modelos de ollama":"b200 b300 違い";
  const sourceHash=hash("page");
  const {old,op,graph,prepare}=fixture({country,date:"2026-12-31",lane:"refresh",changeGroup:row=>{
    const params=new URLSearchParams({
      resource_id:"sc-domain:flatkey.ai",time_granularity:"DAY",start_date:"20261201",end_date:"20261228",
      breakdown:"query",country:country==="ES"?"esp":"jpn",metrics:"CLICKS,IMPRESSIONS,CTR,POSITION",
      page:"!"+row.target,
    });
    changeFilter?.(params);
    row.keywordGroup.secondary[0]={query,sourceHash,need:"Same intent",
      source:"https://search.google.com/search-console/performance/search-analytics?"+params};
  }});
  const secondary={query,language,sourceHash,impressions:5,languageVerified:true,sameIntent:true,noCompetingAssociation:true};
  op.review.secondaryReview=[secondary];
  op.requestId="admit-"+hash({...op,requestId:""});
  return {old,op,graph,prepare,secondary};
}

test("a native secondary needs the reviewed query, positive count and exact page-side GSC filter",()=>{
  for(const country of ["ES","JP"]){
    const {op,graph,prepare,secondary}=nativeFixture(country);
    assert.deepEqual(prepare().orders.map(({advanceQualification:_,...order})=>order),[op.order]);
    assert.throws(()=>prepare({review:{...op.review,secondaryReview:undefined}}));
    for(const patch of [{impressions:0},{query:"different"},{language:"en"},{sourceHash:op.refresh.native.byQuery},
      {sameIntent:false},{languageVerified:false},{noCompetingAssociation:false}]){
      assert.throws(()=>prepare({review:{...op.review,secondaryReview:[{...secondary,...patch}]}}));
    }
    graph.tasks.push({siteDomain:"flatkey.ai",keyword:secondary.query,status:"blocked"});
    assert.throws(()=>prepare());
    for(const change of [
      q=>q.set("country","usa"),q=>q.set("page","!https://flatkey.ai/blog/other"),
      q=>q.set("breakdown","page"),q=>q.set("end_date","20261227"),
      q=>q.set("resource_id","sc-domain:other.example"),q=>q.append("country","esp"),
      q=>q.set("query","!other"),
    ])assert.throws(()=>nativeFixture(country,change).prepare());
  }
});

test("the authenticated editorial route distinguishes an absent secondary from any existing ownership",async t=>{
  const env={...process.env};
  t.after(()=>{process.env=env;});
  process.env.NODE_ENV="production";
  process.env.VERCEL_ENV="production";
  process.env.DATABASE_URL="postgresql://unused";
  t.mock.timers.enable({apis:["Date"],now:+now});
  const Module=require("node:module");
  const load=Module._load;
  const {op,old,graph,prepare,secondary}=nativeFixture("ES");
  const rows=[
    {query:op.order.keyword,active:true,keywordId:op.refresh.keywordId,language:op.order.queryLanguage,
      assignments:[],tasks:[],orders:[]},
    {query:secondary.query,active:false,keywordId:null,language:null,assignments:[],tasks:[],orders:[]},
  ];
  let globalMatches=[],nativeQueries=[secondary.query];
  let writes=0;
  const tx={
    $executeRaw:async()=>{},
    seoWorkflowEvent:{findUnique:async()=>null,create:async()=>{writes++;}},
    seoWorkflowRecord:{findMany:async()=>[{kind:"plan",payload:graph.plans[0]},
      {kind:"flatkey_editorial_v2",payload:old}],updateMany:async()=>{writes++;return {count:1};}},
    keyword:{findMany:async({where})=>{assert.deepEqual(where.text.in,nativeQueries);return globalMatches;}},
  };
  t.mock.method(Module,"_load",function(name,...args){
    if(name==="server-only")return {};
    if(name==="@/lib/prisma")return {prisma:{$transaction:fn=>fn(tx)}};
    if(name==="@/lib/services/import-tokens")return {authenticateImportToken:async()=>true};
    if(name==="@/lib/services/seo-signals")return {readSignal:async()=>graph.keywordPlan};
    if(name==="@/lib/services/editorial-topics")return {editorialTopicLookup:async(_tx,queries)=>{
      assert.deepEqual(queries,rows.map(r=>r.query));
      return {siteActive:true,rows};
    }};
    return load.call(this,name,...args);
  });
  const {POST}=require("../src/app/api/seo/workflow/editorial/route.ts");
  const post=body=>POST(new Request("https://seo.example/api/seo/workflow/editorial?preview=1",{
    method:"POST",headers:{authorization:"Bearer test"},body:JSON.stringify(body),
  }));
  const preview=await post(op);
  assert.equal(preview.status,200);
  assert.deepEqual(await preview.json(),{...agendaReceipt(prepare()),requestId:op.requestId,preview:true,write:false});
  const original=rows[1];
  for(const delta of [{keywordId:"inactive"},{active:true,keywordId:"owned",language:"es-ES"},
    {language:"en"},{assignments:[{}]},{orders:[{}]},{tasks:[{}]}]){
    rows[1]={...original,...delta};
    assert.equal((await post(op)).status,409);
  }
  rows[1]={...original,active:true,keywordId:"existing-member",languageStatus:"missing"};
  const approval={actor:"human",scope:"same-order-native-secondary-only",siteDomain:"flatkey.ai",
    keywordId:"existing-member",query:secondary.query,language:secondary.language,orderId:op.order.id,
    nativeSourceHash:secondary.sourceHash,evidenceHash:op.review.evidenceHash,proposalHash:op.review.proposalHash,
    confirmedAt:observed,reference:"original-user-confirmation",quote:"Confirm the exact word language for this original only."};
  secondary.member={keywordId:approval.keywordId,languageConfirmation:approval,confirmationHash:hash(approval)};
  const signed=()=>({...op,requestId:"admit-"+hash({...op,requestId:""})});
  nativeQueries=[];
  assert.equal((await post(signed())).status,200);
  const memberRow=rows[1];
  for(const patch of [{active:false},{keywordId:"changed"},{keywordId:null},{language:"en"},
    {languageStatus:"conflicting"},{languageStatus:"unverified"},{languageStatus:"inactive"},
    {languageStatus:undefined},{tasks:[{status:"verified"}]},{orders:[{id:"other"}]},
    {assignments:[{active:false}]}]){
    rows[1]={...memberRow,...patch};assert.equal((await post(signed())).status,409,JSON.stringify(patch));
  }
  rows[1]=memberRow;
  for(const patch of [{keywordId:"changed"},{query:"other"},{language:"en"},{orderId:"other"},
    {nativeSourceHash:hash("changed")},{evidenceHash:hash("changed")},{proposalHash:hash("changed")},
    {confirmedAt:"2027-01-01T00:00:00Z"}]){
    const bad={...approval,...patch};secondary.member={keywordId:approval.keywordId,languageConfirmation:bad,confirmationHash:hash(bad)};
    assert.equal((await post(signed())).status,422,JSON.stringify(patch));
  }
  secondary.member={keywordId:approval.keywordId};
  assert.equal((await post(signed())).status,409);
  rows[1]={...memberRow,language:secondary.language,languageStatus:"verified"};
  assert.equal((await post(signed())).status,200);
  // A valid language may not mask a conflicting or unverifiable second source.
  rows[1].languageStatus="conflicting";assert.equal((await post(signed())).status,409);
  delete secondary.member;nativeQueries=[secondary.query];rows[1]=original;
  globalMatches=[{id:"unattached"}];
  assert.equal((await post(op)).status,409);
  globalMatches=[];
  rows[0].active=false;
  assert.equal((await post(op)).status,409);
  // Preserve a genuinely absent, independently reviewed GSC primary on its
  // exact carried original; do not manufacture an active Keyword record.
  const {intake:_intake,...raw}=op.order;
  const retained={...raw,carriedFrom:"2026-12-18",originalDate:"2026-12-24",carryHash:hash("native-primary-carry")};
  old.orders=[retained];old.researchPool=[];op.agendaHash=hash(old);op.qualificationVersion=1;
  delete op.refresh.priorResearch;op.refresh.keywordId=null;op.refresh.nativePrimary=true;
  op.retainedOrder={id:retained.id,sourceHash:retained.sourceHash,orderHash:hash(retained),carryReason:"Preserved GSC original needs fresh qualification"};
  const {sourceHash:_sourceHash,...proposal}=op.order;
  const {date,country,lane,index,keyword,queryLanguage,pageUrl}=op.order;
  op.review.proposalHash=hash({identity:{date,country,lane,index,keyword,queryLanguage,pageUrl,topicBinding:op.topicBinding},
   plan:op.keywordPlan,agendaHash:op.agendaHash,calendarHash:op.calendarHash,priorTemplate:op.priorTemplate,
   refresh:op.refresh,retainedOrder:op.retainedOrder,proposal});
  op.requestId="admit-"+hash({...op,requestId:""});
  rows[0]={query:keyword,active:false,keywordId:null,language:null,assignments:[],tasks:[],orders:[{id:retained.id}]};
  nativeQueries=[secondary.query,keyword];
  assert.equal((await post(op)).status,200);
  rows[0].keywordId="existing-inactive";assert.equal((await post(op)).status,409);rows[0].keywordId=null;
  globalMatches=[{id:"global-existing-primary"}];assert.equal((await post(op)).status,409);
  globalMatches=[];rows[0].orders=[{id:"another-original"}];assert.equal((await post(op)).status,409);
  assert.equal(writes,0);
});
