require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isSeoKeywordLanguage, isSeoKeywordWork, planningKeyword } = require("../src/lib/seo-keyword-scope.ts");
const { planningCalendar } = require("../src/lib/growth-quarter-display.ts");
const { prepareWorkflowMutation } = require("../src/lib/seo-workflow-state.ts");
const { workflowTaskSchema } = require("../src/lib/seo-workflow.ts");

test("keyword scope uses the actual language, permits regional tags, and rejects contradictions", () => {
  for (const tag of ["en", "pt-BR", "EN-gb", "es", "es-MX", "es_419", "en-Latn-US"]) assert.ok(isSeoKeywordLanguage(tag), tag);
  for (const tag of [null, undefined, "", "US", "BR", "English", "pt-PT", "ja", "en-XX", "es-bad", "es-US-extra"]) {
    assert.equal(isSeoKeywordLanguage(tag), false, String(tag));
  }
  assert.equal(planningKeyword({language:"en-GB", wordLanguage:"en"},"en"), true);
  assert.equal(planningKeyword({language:"es-ES", wordLanguage:"pt-BR"}), false);
  assert.equal(planningKeyword({language:"en", keyword:"料金"}), false);
  assert.equal(planningKeyword({language:"es", languageStatus:"mismatch"}), false);
  assert.equal(planningKeyword({country:"US"}), false);
});

test("same task classification covers hotspot, research and rebound work without sweeping in technical checks", () => {
  for (const task of [{keywordId:"k"}, {keyword:"GPU"}, {researchReview:{keyword:"GPU"}}, {id:"seo-hotspot:id"},
    {kind:"research",language:"en"}, {capacityClass:"authorized_hotspot_extra"}]) assert.ok(isSeoKeywordWork(task));
  assert.equal(isSeoKeywordWork({kind:"technical",keyword:"GPU"}), false);
  assert.equal(isSeoKeywordWork({kind:"research",language:null}), false);
});

test("only real same-version source receipts exempt a previously delivered localized page", () => {
  const { keywordScopePublications } = require("../src/lib/seo-keyword-scope.ts");
  const task = {id:"source",kind:"blog",siteDomain:"flatkey.ai",country:"JP",language:"ja",keyword:"価格",
    pageUrl:"https://flatkey.ai/ja/blog/gpu",contentVersion:"v2"};
  const source = {...task,id:"pub",kind:"source_blog",taskId:task.id,status:"verified"};
  const publications = keywordScopePublications([{kind:"publication", record:source}, {kind:"publication",record:{...source,status:"failed"}}]);
  assert.equal(publications.length,1);
  assert.equal(isSeoKeywordWork(task, publications),false);
  for (const patch of [{kind:"translation"}, {contentVersion:"v1"}, {keyword:"GPU"}, {taskId:"other"}, {language:"en"}]) {
    assert.equal(isSeoKeywordWork(task,[{...source,...patch}]),true);
  }
});
test("planning calendar scopes rows, scheduled deliveries and counts without touching the frozen history", () => {
  const rows = ["en", "es-ES", null, "pt-BR", "ja"].map((language, n) => ({language, keyword:"GPU "+n,
    researchDate:"2026-12-0"+(n+1), deliveryDate:n ? null : "2026-12-11",site:"modelfit.cc"}));
  const plan = {rows,scheduled:rows,satellite:{rows,siteCounts:{"modelfit.cc":5}},total:5};
  const result = planningCalendar(plan);
  assert.equal(result.total,2);
  assert.equal(result.deliveryPending,1);
  assert.equal(result.scheduled.length,2);
  assert.equal(result.satellite.siteCounts["modelfit.cc"],2);
  assert.deepEqual(result.days,["2026-12-01","2026-12-02"]);
  assert.equal(plan.rows.length,5);
  assert.equal(plan.total,5);
});

test("legacy non-English research can be read and stopped but cannot become fresh production or be relabeled", () => {
  const now = new Date("2026-12-16T02:00:00Z");
  const evidence = [{ label:"原有任务记录",url:"https://flatkey.ai/docs",observedAt:"2026-12-15T01:00:00Z"}];
  const old = workflowTaskSchema.parse({id:"legacy-1", weekStart:"2026-12-14", title:"原词待研究", siteDomain:"flatkey.ai",
    kind:"blog", country:"FR", language:"fr", business:"API", pageType:"blog",keyword:"prix de l’API",pageUrl:"https://flatkey.ai/fr/blog/test",
    owner:"负责人", dueAt:"2026-12-17T08:00:00Z", status:"planned", dependencies:[], evidence,
    nextAction:"原记录待核实", contentVersion:null, acceptanceCriteria:["确认原始需求"], approval:null, source:"human"});
  const previous = {kind:"task",record:{...old,version:1,recordedAt:now.toISOString(),updatedAt:now.toISOString()}};
  const save = patch => prepareWorkflowMutation({action:"save_task",requestId:"scope-test",expectedVersion:1,record:{...old,...patch}}, [previous], "human",now);
  for (const patch of [{status:"researching"},{status:"drafting"},{country:"US",language:"en"},
    {keyword:"autre recherche"}, {capacityClass:"authorized_hotspot_extra"}]) {
    assert.throws(()=>save(patch), {code:"keyword_language_scope"});
  }
  assert.equal(save({nextAction:"保留原有历史记录，暂停新增制作"}).record.status,"planned");
});

test("delivery of a researched scheduled original keeps its term while new selection stays scoped", () => {
  const now = new Date("2026-12-17T04:00:00Z");
  const evidence = [{label:"Original research",url:"https://flatkey.ai/docs",observedAt:"2026-11-28T01:00:00Z"}];
  const task = workflowTaskSchema.parse({id:"old-ready",weekStart:"2026-12-14",title:"原排期教程",siteDomain:"flatkey.ai",
    kind:"blog",country:"FR",language:"fr",business:"API",pageType:"blog",keyword:"utiliser une clé api gemini cli",
    pageUrl:"https://flatkey.ai/fr/blog/cli",owner:"AI",dueAt:"2026-12-17T10:30:00+08:00",status:"ready",
    dependencies:[],evidence,nextAction:"制作",contentVersion:null,acceptanceCriteria:["核原配置"],approval:null,source:"automation",
    research:{volume:20,kd:10,businessValue:3,exceptionReason:null,intent:"configure",observedAt:evidence[0].observedAt,evidence}});
  const previous={kind:"task",record:{...task,version:1,recordedAt:"2026-11-28T01:00:00Z",updatedAt:"2026-11-28T01:00:00Z"}};
  const plan={kind:"plan",record:{id:"existing-plan",weekStart:"2026-12-14",status:"scheduled",taskIds:[task.id]}};
  const save=(patch={},rows=[previous,plan])=>prepareWorkflowMutation({action:"save_task",requestId:"retained",expectedVersion:1,
    record:{...task,status:"drafting",...patch}},rows,"collector",now);
  assert.equal(save().record.status,"drafting");
  assert.equal(save({contentVersion:"sha256:"+"a".repeat(64)}).record.contentVersion,"sha256:"+"a".repeat(64));
  for(const patch of [{keyword:"autre recherche"},{country:"US",language:"en"},{pageUrl:"https://flatkey.ai/fr/blog/other"},
    {dueAt:"2026-12-18T10:30:00+08:00"},{topicId:"different"}])assert.throws(()=>save(patch),{code:"keyword_language_scope"});
  assert.throws(()=>save({},[previous]),{code:"keyword_language_scope"});
  assert.throws(()=>save({},[previous,{...plan,record:{...plan.record,status:"draft"}}]),{code:"keyword_language_scope"});
  assert.throws(()=>save({},[{...previous,record:{...previous.record,recordedAt:now.toISOString()}},plan]),{code:"keyword_language_scope"});
});
