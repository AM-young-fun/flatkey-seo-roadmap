const assert = require("node:assert/strict"), { test } = require("node:test"), fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");
const root = path.resolve(__dirname, ".."), resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) { return resolve.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, parent, ...rest); };
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file);
const { workflowTaskHasProgress, workflowTaskSchema, workflowWeek, workflowWeekSchema } = require("../src/lib/seo-workflow.ts");
const { prepareWorkflowMutation, workflowSnapshot } = require("../src/lib/seo-workflow-state.ts");
const now = new Date("2026-11-10T10:00:00Z"), evidence = [{ label: "来源及验收", url: "https://flatkey.ai/docs", observedAt: "2026-11-09T01:00:00Z" }];
const approval = { kind: "explicit", approvedBy: "负责人", approvedAt: "2026-11-10T07:00:00Z", contentVersion: "v1", evidence };
const task = (patch = {}) => ({ id: "task-1", weekStart: "2026-11-09", title: "接口接入说明优化", brief: require("./fixtures/chinese-task-brief.cjs")(evidence), siteDomain: "flatkey.ai", kind: "landing", country: "US", language: "en", business: "API", pageType: "integration", keyword: "model api integration", pageUrl: "https://flatkey.ai/integrations/test", owner: "AI", dueAt: "2026-11-10T06:00:00Z", status: "ready", dependencies: [], evidence, nextAction: "制作", contentVersion: "v1", acceptanceCriteria: ["实际接口可运行"], research: { volume: 20, kd: 10, businessValue: 3, exceptionReason: null, intent: "integrate", observedAt: "2026-11-09T01:00:00Z", evidence }, approval: null, source: "automation", ...patch });
function save(record, all = [], action = "save_task", actor = "human", expectedVersion = 0, requestId = "request-1") { return prepareWorkflowMutation({ requestId, action, expectedVersion, record }, all, actor, now); }
const row = result => ({ kind: result.kind, record: result.record });
const strip = value => Object.fromEntries(Object.entries(value).filter(([key]) => !["version", "updatedAt", "recordedAt", "verificationRecordedAt"].includes(key)));
const approved = (patch = {}) => row(save(task({ status: "review_pending", approval: null, ...patch })));
function publication(patch = {}) { return { id: "pub-1", taskId: "task-1", approvalId: "approval-1", approvalItemId: "item-1", weekStart: "2026-11-09", runId: "BLOG-2026-11-10", siteDomain: "flatkey.ai", pageUrl: "https://flatkey.ai/integrations/test", country: "US", language: "en", keyword: "model api integration", contentVersion: "v1", title: "Integration", kind: "landing", sourcePublicationId: null, publishedAt: "2026-11-10T09:58:00Z", verifiedAt: null, status: "published", liveCheck: null, evidence, failureReason: null, ...patch }; }
function verified(patch = {}) { return publication({ status: "verified", verifiedAt: "2026-11-10T09:59:00Z", liveCheck: { checkedAt: "2026-11-10T09:59:00Z", httpStatus: 200, canonicalUrl: "https://flatkey.ai/integrations/test", language: "en", contentVersion: "v1", contentMatched: true, linksChecked: true, sourceReceipt: "deploy-123", evidence }, ...patch }); }
function grant(first, pages = [publication()], operation = first.record.kind === "optimization" ? "update" : "new") {
 const value={id:"approval-1",weekStart:"2026-11-09",siteDomain:"flatkey.ai",title:"Exact pages",requestedBy:"AI",submittedAt:"2026-11-10T06:00:00Z",status:"pending",supersedesApprovalIds:[],evidence,items:pages.map((page,index)=>({id:index===0?"item-1":"item-"+(index+1),taskId:first.record.id,operation,pageUrl:page.pageUrl,language:page.language,contentVersion:page.contentVersion,baseContentVersion:operation==="update"?"v0":null,changeSummary:"Exact content",beforeSummary:operation==="update"?"Old content":null,afterSummary:"New content",draftUrl:"https://flatkey.ai/preview",previewUrl:"https://staging-website.flatkey.ai/review",previewContentVersion:page.contentVersion,evidence:[...evidence,{label:"Desktop screenshot",url:"https://staging-website.flatkey.ai/review.jpg",observedAt:"2026-11-10T06:00:00Z"},{label:"Mobile screenshot",url:"https://staging-website.flatkey.ai/mobile.jpg",observedAt:"2026-11-10T06:00:00Z"}]})),decisions:[]};
 const pending=prepareWorkflowMutation({requestId:"approval-submit",action:"save_approval",expectedVersion:0,record:value},[first],"collector",new Date("2026-11-10T06:00:00Z"));
 return row(prepareWorkflowMutation({requestId:"approval-decide",action:"save_approval",expectedVersion:1,record:{...value,status:"approved",decisions:[{id:"decision-1",itemIds:value.items.map(item=>item.id),decision:"approved",decidedBy:"负责人",decidedAt:"2026-11-10T07:00:00Z",note:"Reviewed exact versions",evidence}]}},[first,row(pending)],"human",new Date("2026-11-10T07:00:00Z")));
}
const baseline = { capturedAt: "2026-11-09T01:00:00Z", periodStart: "2026-11-01", periodEnd: "2026-11-07", source: "GSC", sourceDate: "2026-11-08", timezone: "America/Los_Angeles", country: "US", device: "all", clicks: 0, impressions: 100, ctr: 0, averagePosition: 15, organicVisits: null, registrations: null, activation: null, payment: null, dataStatus: "complete", evidence };

test("working weeks are Monday-Sunday even across Friday reporting cutoff", () => {
  assert.equal(workflowWeek(new Date("2026-11-13T12:00Z")), "2026-11-09");
  assert.equal(workflowWeekSchema.safeParse("2026-11-13").success, false);
  assert.equal(workflowSnapshot([], { week: "next" }, "database", now).weekStart, "2026-11-16");
});
test("operational snapshots retain authorized tasks from prior weeks and resolve dependencies", () => {
  const prior = task({ id: "prior", weekStart: "2026-11-16", dueAt: "2026-11-20T06:00:00Z", dependencies: ["dependency"] });
  const excluded = task({ id: "excluded", weekStart: "2026-11-16" });
  const dependency = task({ id: "dependency", status: "verified" });
  const pastPlan = { weekStart: "2026-11-16", status: "scheduled", updatedAt: "2026-11-16T02:00:00Z", taskIds: ["prior"] };
  const draft = { weekStart: "2026-11-09", status: "draft", updatedAt: "2026-11-09T02:00:00Z", taskIds: ["dependency"] };
  const rows = [prior, excluded, dependency].map(record => ({ kind: "task", record }));
  rows.push(...[pastPlan, draft].map(record => ({ kind: "plan", record })));
  const snapshot = workflowSnapshot(rows, { allHistory: true, operational: true }, "database", new Date("2026-11-23T02:15:00Z"));
  assert.deepEqual(snapshot.tasks.map(record => record.id), ["prior"]);
  assert.deepEqual(snapshot.workWeek.overdueTaskIds, ["prior"]);
  assert.equal(snapshot.workWeek.dependencyStatuses.dependency, "verified");
});

test("an existing Codex task is tracked in the work list without entering the execution queue", () => {
  const id = "codex-thread:01a1e745-3d1e-77c0-b5ef-5a248d92cfe4";
  const record = task({ id, sourceRowId: id, weekStart: "2026-11-16", dueAt: "2026-11-17T06:00:00Z",
    kind: "technical", channel: "product", pageType: "technical", status: "drafting",
    country: null, language: null, keyword: null, research: null });
  assert.throws(() => save(record, [], "save_task", "collector"), { code: "task_scope_excluded" });
  const tracked = { kind: "task", record: { ...record, version: 1, updatedAt: "2026-11-17T07:00:00Z" } };
  const plan = { kind: "plan", record: { weekStart: record.weekStart, status: "scheduled", taskIds: [id] } };
  const checkAt = new Date("2026-11-17T07:00:00Z");
  const records = [tracked, plan];
  assert.deepEqual(workflowSnapshot(records, { operational: true, workList: true }, "database", checkAt).tasks.map(item => item.id), [id]);
  assert.deepEqual(workflowSnapshot(records, { operational: true }, "database", checkAt).tasks, []);
});

test("claiming a task does not count as progress and older clients preserve saved receipts", () => {
  const claim = row(save(task({ status: "drafting", contentVersion: null })));
  assert.equal(workflowTaskHasProgress(claim.record), false);
  const progress = { id: "commit-checkpoint", sessionId: "existing-session", observedAt: now.toISOString(),
    summary: "Preview built and tested", nextAction: "Review the existing preview", evidence };
  const checkpoint = row(save({ ...strip(claim.record), progress: [progress] }, [claim], "save_task", "collector", 1));
  assert.equal(workflowTaskHasProgress(checkpoint.record), true);
  const { progress: _, ...legacyRecord } = strip(checkpoint.record);
  const later = save({ ...legacyRecord, nextAction: "Review scheduled" }, [checkpoint], "save_task", "human", 2);
  assert.deepEqual(later.record.progress, [progress]);
  assert.throws(() => save({ ...legacyRecord, progress: [{ ...progress, summary: "Changed historical fact" }] },
    [checkpoint], "save_task", "collector", 2), /不能改写/);
});
test("country language and Chinese keyword mismatch fail without reassigning countries", () => {
  assert.equal(workflowTaskSchema.safeParse(task({ country: "BR", language: "es-ES" })).success, false);
  assert.equal(workflowTaskSchema.safeParse(task({ keyword: "便宜模型接口" })).success, false);
  assert.equal(workflowTaskSchema.safeParse(task({ country: "JP", language: "ja", keyword: "生成AI API" })).success, true);
});
test("volume/KD missing or below threshold need documented business exception", () => {
  const value = task(); value.research.volume = 0;
  assert.throws(() => save(value), /例外/);
  value.research.exceptionReason = "低量但已有企业采购询问";
  assert.equal(save(value).record.status, "ready");
  assert.throws(() => save(task({ research: null })), /关键词研究/);
});
test("dependencies must exist, be acyclic, and be verified before production", () => {
  assert.throws(() => save(task({ dependencies: ["missing"] })), /不存在/);
  const first = row(save(task({ id: "a", status: "planned" })));
  const second = row(save(task({ id: "b", keyword: "other term", status: "planned", dependencies: ["a"] }), [first]));
  assert.throws(() => save({ ...strip(first.record), dependencies: ["b"] }, [first, second], "save_task", "human", 1), /循环/);
  assert.throws(() => save({ ...strip(second.record), status: "drafting" }, [first, second], "save_task", "human", 1), /前置任务/);
});
test("stale writers cannot overwrite reviewed human fields or bypass version checks", () => {
  const first = row(save(task({ source: "human" })));
  assert.throws(() => save({ ...strip(first.record), owner: "other" }, [first], "save_task", "collector", 1), /人工确认/);
  assert.throws(() => save(strip(first.record), [first], "save_task", "human", 0), /其他任务/);
});
test("new task approved status requires a real page approval and legacy approval fields cannot be newly forged", () => {
  for (const actor of ["collector", "human"]) for (const kind of ["explicit", "standing_new_blog"]) {
    assert.throws(() => save(task({ kind: "blog", status: "approved", approval: { ...approval, kind } }), [], "save_task", actor), /只保留历史/);
  }
  assert.throws(() => save(task({ status: "approved", approval: null })), /逐页审批/);
  assert.throws(() => save(task({ kind: "technical", status: "approved", approval: null })), /逐页审批/);
  const first=approved(), access=grant(first);
  assert.equal(save({...strip(first.record),status:"approved"},[first,access],"save_task","collector",1).record.status,"approved");
  const historical={...first,record:{...first.record,status:"approved",approval}};
  assert.equal(save(strip(historical.record),[historical],"save_task","human",1).record.status,"approved");
  assert.throws(()=>save({...strip(historical.record),contentVersion:"v2"},[historical],"save_task","human",1),/逐页审批/);
});
test("a task cannot count as live solely because its draft was approved", () => {
  const first = approved();
  assert.throws(() => save({ ...strip(first.record), status: "verified" }, [first], "save_task", "human", 1), /发布记录/);
  assert.throws(() => save(publication(), [row(save(task()))], "record_publication"), /尚未批准|缺少已提交/);
});
test("verified publications require matching canonical, language, content, receipt and time", () => {
  const first = approved();
  assert.throws(() => save({ ...verified(), liveCheck: null }, [first], "record_publication"), /验收上线/);
  const value = verified(); value.liveCheck.canonicalUrl = "https://flatkey.ai/elsewhere";
  assert.throws(() => save(value, [first], "record_publication"), /不匹配/);
  assert.throws(() => save(verified({ publishedAt: "2026-12-01T01:00:00Z", verifiedAt: "2026-12-01T02:00:00Z", liveCheck: { ...verified().liveCheck, checkedAt: "2026-12-01T02:00:00Z" } }), [first], "record_publication"), /未来/);
});
test("publish and first verification are distinct immutable receipt times", () => {
  const first = approved(), access = grant(first), published = row(save(publication(), [first, access], "record_publication"));
  assert.equal(published.record.verificationRecordedAt, null);
  const later = prepareWorkflowMutation({ requestId: "verify-1", action: "record_publication", expectedVersion: 1, record: verified() }, [first, access, published], "collector", new Date("2026-11-11T01:00:00Z"));
  assert.equal(later.record.publishedAt, "2026-11-10T09:58:00Z");
  assert.equal(later.record.verificationRecordedAt, "2026-11-11T01:00:00.000Z");
  assert.equal(later.record.recordedAt, published.record.recordedAt);
  assert.throws(() => save({ ...strip(later.record), verifiedAt: "2026-11-10T09:59:30Z" }, [first, access, row(later)], "record_publication", "human", 2), /不可撤写/);
});
test("same canonical/content version cannot double count under a different receipt ID", () => {
  const first = approved(), access = grant(first), existing = row(save(verified(), [first, access], "record_publication"));
  assert.throws(() => save(verified({ id: "pub-duplicate" }), [first, access, existing], "record_publication"), /已有发布记录|已有上线版本/);
});
test("source and translation counts are separate and translations require source linkage", () => {
  const first = approved({ kind: "blog", pageType: "blog" });
  const ptPage=verified({language:"pt-BR",pageUrl:"https://flatkey.ai/pt/integrations/test",contentVersion:"v1-pt"});
  const access=grant(first,[publication(),ptPage]);
  const source = row(save(verified({ kind: "source_blog" }), [first,access], "record_publication"));
  const translation = verified({ id: "translation-1", approvalItemId:"item-2", kind: "translation", country: null, keyword: null, language: "pt-BR", pageUrl: "https://flatkey.ai/pt/integrations/test", sourcePublicationId: "pub-1", contentVersion: "v1-pt", liveCheck: { ...verified().liveCheck, canonicalUrl: "https://flatkey.ai/pt/integrations/test", language: "pt-BR", contentVersion: "v1-pt" } });
  const translated = row(save(translation, [first, access, source], "record_publication"));
  const snapshot = workflowSnapshot([first, source, translated], {}, "database", now);
  assert.equal(snapshot.summary.verifiedSourceBlogs, 1); assert.equal(snapshot.summary.verifiedTranslations, 1);
  assert.throws(() => save({ ...translation, sourcePublicationId: "missing" }, [first, access], "record_publication"), /关联同任务/);
});
test("optimization baseline cannot be overwritten; a draft is never a live optimization", () => {
  const first = approved({ kind: "optimization" });
  const record = { id: "opt-1", taskId: "task-1", weekStart: "2026-11-09", siteDomain: "flatkey.ai", pageUrl: "https://flatkey.ai/integrations/test", country: "US", language: "en", keyword: "model api integration", status: "review_pending", objective: "Improve integration instructions", baseline, changes: [], observations: [], evidence };
  const optimization = row(save(record, [first], "save_optimization"));
  assert.throws(() => save({ ...record, baseline: { ...baseline, clicks: 10 } }, [first, optimization], "save_optimization", "human", 1), /不可覆盖/);
  assert.throws(() => save({ ...record, status: "verified" }, [first, optimization], "save_optimization", "human", 1), /不能计为上线/);
  assert.equal(workflowSnapshot([first, optimization], {}, "database", now).summary.optimizedPages, 0);
});
test("reviewed weekly plan declares gaps instead of reducing fixed output targets", () => {
  const plan = { id: "plan-2026-11-16", weekStart: "2026-11-16", title: "Next week", status: "reviewed", taskIds: [], owner: "AI", preparedAt: now.toISOString(), reviewedAt: now.toISOString(), reviewedBy: "AI verified", targets: { landing: 5, apiBlogs: 10, gpuBlogs: 25, optimizedPages: 5, blogLanguages: {en:14,ja:7,"pt-BR":7,"es-ES":7} }, gaps: [], evidence, notes: "" };
  assert.throws(() => save(plan, [], "save_plan"), /还缺/);
  plan.gaps = Object.entries({...plan.targets,blogLanguages:undefined,blogEn:14,blogJa:7,blogPt:7,blogEs:7}).filter(([,count])=>typeof count==="number").map(([category, count]) => ({ category, count, reason: "缺研究证据" }));
  assert.equal(save(plan, [], "save_plan").record.targets.landing, 5);
});
test("page history spans working weeks and unresolved issues stay visible", () => {
  const first = approved();
  const issue = row(save({ id: "issue-1", weekStart: "2026-11-02", siteDomain: "flatkey.ai", pageUrl: first.record.pageUrl, title: "缺证据", category: "content", priority: "P2", status: "open", owner: "AI", taskId: "task-1", firstSeenAt: "2026-11-02T01:00:00Z", impact: "旧页待证据", nextAction: "核实", evidence, resolvedAt: null, resolutionEvidence: [] }, [], "save_issue"));
  const snapshot = workflowSnapshot([first, issue], { week: "next", pageUrl: first.record.pageUrl }, "database", now);
  assert.equal(snapshot.tasks.length, 1); assert.equal(snapshot.issues.length, 1); assert.equal(snapshot.plan, null);
});
test("same keyword page country cannot create duplicate weekly production tasks", () => {
  const first = row(save(task()));
  assert.throws(() => save(task({ id: "task-copy", keyword: "MODEL  API INTEGRATION" }), [first]), /已有任务/);
});

test("daily plans accept the new quotas, and reject duplicate daily Flatkey landings and excess cluster landings", () => {
  const targets = { cadence: "daily", landing: 7, clusterLanding: 2, apiBlogs: 9, gpuBlogs: 26, optimizedPages: 14,
    blogLanguages: { en: 14, ja: 7, "pt-BR": 7, "es-ES": 7 } };
  const ready = (id, domain, path) => row(save(task({ id, siteDomain: domain, keyword: id, pageUrl: "https://" + domain + "/" + path, pageType: "landing" })));
  const first = ready("flatkey-1", "flatkey.ai", "a"), second = ready("flatkey-2", "flatkey.ai", "b");
  const clusters = ["rackrate.org", "modelfit.cc", "rackrate.org"].map((domain, i) => ready("cluster-" + i, domain, "new"));
  const plan = (tasks, clusterGap) => ({
    id: "daily-plan", weekStart: "2026-11-09", title: "Daily cadence", status: "scheduled", taskIds: tasks.map(t => t.record.id),
    owner: "AI", preparedAt: now.toISOString(), reviewedAt: null, reviewedBy: null, evidence, notes: "", targets,
    gaps: Object.entries({ landing: 6, apiBlogs: 9, gpuBlogs: 26, optimizedPages: 14, blogEn: 14, blogJa: 7, blogPt: 7, blogEs: 7, clusterLanding: clusterGap })
      .filter(([, count]) => count).map(([category, count]) => ({ category, count, reason: "No qualified candidate" })),
  });
  const valid = [first, ...clusters.slice(0, 2)];
  assert.equal(save(plan(valid, 0), valid, "save_plan").record.targets.cadence, "daily");
  const duplicate = [first, second, ...clusters.slice(0, 2)];
  assert.throws(() => save(plan(duplicate, 0), duplicate, "save_plan"), { code: "plan_daily_landing_quota" });
  const excess = [first, ...clusters];
  assert.throws(() => save(plan(excess, 0), excess, "save_plan"), { code: "plan_cluster_landing_quota" });
});

test("new content plans use statutory workdays and exclude traffic-only sites", () => {
  const make = (weekStart, days, tasks = []) => {
    const targets = { cadence: "workdays", landing: days, clusterLanding: Math.min(2, days), apiBlogs: days, gpuBlogs: days * 4,
      optimizedPages: days * 2, blogLanguages: { en: days * 2, ja: days, "pt-BR": days, "es-ES": days } };
    return { id: "workday-plan", weekStart, title: "Workday schedule", status: "scheduled", taskIds: tasks.map(t => t.record.id),
      owner: "AI", preparedAt: now.toISOString(), reviewedAt: null, reviewedBy: null, targets, evidence, notes: "",
      gaps: Object.entries({ landing: days, clusterLanding: targets.clusterLanding, apiBlogs: days, gpuBlogs: days * 4,
        optimizedPages: days * 2, blogEn: days * 2, blogJa: days, blogPt: days, blogEs: days }).map(([category, count]) => ({ category, count, reason: "No qualified candidate" })) };
  };
  const normalWeek = "2026-11-09";
  assert.equal(save(make(normalWeek, 5), [], "save_plan").record.targets.gpuBlogs, 20);
  assert.throws(() => save(make(normalWeek, 7), [], "save_plan"), { code: "plan_workday_targets" });
  const weekend = { kind: "task", record: task({ kind: "blog", dueAt: "2026-11-14T06:00:00Z" }) };
  assert.throws(() => save(make(normalWeek, 5, [weekend]), [weekend], "save_plan"), { code: "plan_content_nonworkday" });
  const mochi = { kind: "task", record: task({ siteDomain: "mochichatbot.com", kind: "technical" }) };
  assert.throws(() => save(make(normalWeek, 5, [mochi]), [mochi], "save_plan"), { code: "plan_monitor_only_site" });
  const makeupWeek = "2026-09-14";
  const makeup = { kind: "task", record: task({ weekStart: makeupWeek, dueAt: "2026-09-20T06:00:00Z" }) };
  assert.throws(() => save(make(makeupWeek, 5, [makeup]), [makeup], "save_plan"), { code: "plan_content_nonworkday" });
});

test("next-week landing capacity transfers to RackRate and ModelFit without rewriting historical quotas", () => {
  const weekStart = "2026-11-23";
  const targets = { cadence: "workdays", landing: 0, clusterLanding: 7, apiBlogs: 7, gpuBlogs: 18,
    optimizedPages: 10, blogLanguages: { en: 10, ja: 5, "pt-BR": 5, "es-ES": 5 } };
  const plan = (tasks = [], patch = {}) => ({ id: "cluster-only-plan", weekStart, title: "两站落地页排期", status: "scheduled",
    taskIds: tasks.map(t => t.record.id), owner: "AI", preparedAt: now.toISOString(), reviewedAt: null, reviewedBy: null,
    targets: { ...targets, ...patch }, evidence, notes: "", gaps: Object.entries({ apiBlogs: 7, gpuBlogs: 18, optimizedPages: 10,
      blogEn: 10, blogJa: 5, blogPt: 5, blogEs: 5, clusterLanding: 7 }).map(([category, count]) => ({ category, count, reason: "证据未通过先留缺口" })) });
  assert.equal(save(plan(), [], "save_plan").record.targets.clusterLanding, 7);
  assert.throws(() => save(plan([], { landing: 5, clusterLanding: 2 }), [], "save_plan"), { code: "plan_workday_targets" });
  const landing = (id, siteDomain) => ({ kind: "task", record: task({ id, siteDomain, weekStart,
    pageUrl: `https://${siteDomain}/new-${id}`, dueAt: "2026-11-23T06:00:00Z", keyword: id }) });
  const seven = Array.from({ length: 7 }, (_, i) => landing("site-page-" + i, i % 2 ? "rackrate.org" : "modelfit.cc"));
  assert.equal(save(plan(seven), seven, "save_plan").record.taskIds.length, 7);
  const eight = [...seven, landing("excess", "rackrate.org")];
  assert.throws(() => save(plan(eight), eight, "save_plan"), { code: "plan_cluster_landing_quota" });
  const flatkey = landing("flatkey-stopped", "flatkey.ai");
  assert.throws(() => save(plan([flatkey]), [flatkey], "save_plan"), { code: "plan_landing_site" });
  assert.throws(() => save(flatkey.record), { code: "flatkey_new_landing_stopped" });
  assert.equal(save({ ...flatkey.record, status: "researching" }).record.status, "researching");
});

// The user-facing Chinese brief is independent from target page language and executor instructions.
test("Chinese task briefs survive saves without changing original research or instructions", () => {
 const original = task({ nextAction: "按原英文稿制作页面", research: { ...task().research, intent: "API integration" } });
 const first = save(original);
 const brief = { ...require("./fixtures/chinese-task-brief.cjs")(evidence), reason: "历史 GSC 有 67 次曝光但没有点击，需核查摘要是否回答目标查询，不能仅凭数据确定原因。", plan: "先对照搜索结果核对标题和首屏，再补充直接回答并按同口径观察。" };
 const updated = save({ ...strip(first.record), brief }, [row(first)], "save_task", "collector", 1, "brief-request");
 assert.deepEqual(updated.record.brief, brief);
 assert.deepEqual(updated.record.research, first.record.research);
 assert.equal(updated.record.nextAction, original.nextAction);
 assert.equal(updated.record.language, "en");
 const { brief: _brief, ...legacyUpdate } = strip(updated.record);
 const legacySaved = save(legacyUpdate, [row(updated)], "save_task", "collector", 2, "legacy-brief-request");
 assert.deepEqual(legacySaved.record.brief, brief);
 assert.equal(workflowTaskSchema.safeParse({ ...original, brief: { reason: "volume 100 KD 0", plan: "Improve page" } }).success, false);
 assert.equal(workflowTaskSchema.safeParse(original).success, true);
});


test("automatic task creation requires Chinese evidence, a specific problem and verifiable changes", () => {
 const auto = record => save(record, [], "save_task", "collector");
 const valid = task();
 assert.equal(auto(valid).record.language, "en");
 for (const patch of [
   { brief: undefined },
   { title: "Optimize the GPU page" },
   { brief: { ...valid.brief, reason: "月搜索量100，KD为0，业务价值为2分。" } },
   { brief: { ...valid.brief, problem: "优化页面提高排名" } },
   { brief: { ...valid.brief, evidence: undefined } },
   { brief: { ...valid.brief, actions: [{ target: "页面首屏", change: "补充具体规格与用途的直接回答", verify: "提高排名" }] } },
   { brief: { ...valid.brief, plan: "日本語で標準 Attention と比較し、シーケンス長や精度をそろえて検証する。" } },
 ]) assert.throws(() => auto(task(patch)), error => error.code === "task_brief_incomplete", JSON.stringify(patch));
});

test("legacy progress survives but automatic promotion, rescheduling and brief regression require the new standard", () => {
 const legacy = row(save(task({ brief: undefined, status: "planned" })));
 const write = patch => save({ ...strip(legacy.record), ...patch }, [legacy], "save_task", "collector", 1, "legacy-promote");
 assert.equal(write({ nextAction: "继续按原任务补充来源证据" }).record.status, "planned");
 assert.throws(() => write({ status: "ready" }), error => error.code === "task_brief_incomplete");
 assert.throws(() => write({ dueAt: "2026-11-11T06:00:00Z" }), error => error.code === "task_brief_incomplete");
 const current = row(save(task()));
 assert.throws(() => save({ ...strip(current.record), brief: { reason: "搜索量100，KD0", plan: "提高页面排名" } }, [current], "save_task", "collector", 1, "regression"), error => error.code === "task_brief_incomplete");
});

test("formal scheduling checks newly included tasks without blocking unchanged historical plans", () => {
 const legacy = row(save(task({ brief: undefined })));
 const targets = { cadence: "focused", landing: 3, apiBlogs: 0, gpuBlogs: 20, optimizedPages: 14, blogLanguages: { en: 5, ja: 5, "pt-BR": 5, "es-ES": 5 } };
 const plan = { id: "brief-plan", weekStart: "2026-11-09", title: "候选计划", status: "draft", taskIds: [legacy.record.id], owner: "AI", preparedAt: now.toISOString(), reviewedAt: null, reviewedBy: null, targets, evidence, notes: "", gaps: Object.entries({ landing: 2, gpuBlogs: 20, optimizedPages: 14, blogEn: 5, blogJa: 5, blogPt: 5, blogEs: 5 }).map(([category,count]) => ({ category,count,reason:"缺少已核实候选" })) };
 const draft = row(save(plan, [legacy], "save_plan"));
 assert.throws(() => save({ ...strip(draft.record), status: "scheduled" }, [legacy, draft], "save_plan", "collector", 1, "schedule"), error => error.code === "plan_task_brief_incomplete");
 const historical = { kind: "plan", record: { ...draft.record, status: "scheduled" } };
 assert.equal(save({ ...strip(historical.record), notes: "只补充运行说明" }, [legacy,historical], "save_plan", "collector", 1, "historical-update").record.status, "scheduled");
 const qualified = row(save(task({ id: "qualified" })));
 const addition = { ...strip(historical.record), taskIds: [...historical.record.taskIds, qualified.record.id], gaps: plan.gaps.map(gap => gap.category === "landing" ? {...gap,count:1} : gap) };
 assert.equal(save(addition, [legacy,qualified,historical], "save_plan", "collector", 1, "add-qualified").record.taskIds.length,2);
});

test("approved landing update records optimization without changing original task kind", () => {
  const first = approved();
  const page = verified({kind: "optimization"});
  const decision = grant(first, [page], "update");
  const result = save(page, [first, decision], "record_publication", "collector");
  assert.equal(result.record.kind, "optimization");
  assert.equal(first.record.kind, "landing");
  assert.throws(() => save(verified(), [first, decision], "record_publication", "collector"), {code: "publication_operation_mismatch"});
});
test("landing update exception requires exact update approval and never applies to other task kinds", () => {
  const first = approved();
  const page = verified({kind: "optimization"});
  assert.throws(() => save(page, [first, grant(first)], "record_publication", "collector"), {code: "publication_kind_mismatch"});
  assert.throws(() => save(page, [first], "record_publication", "collector"));
  const blog = {kind: "task", record: {...first.record, kind: "blog", pageType: "article"}};
  assert.throws(() => save(page, [blog, grant(blog, [page], "update")], "record_publication", "collector"), {code: "publication_kind_mismatch"});
  const decision = grant(first, [page], "update");
  assert.throws(() => save({...page, contentVersion: "unapproved"}, [first, decision], "record_publication", "collector"));
  assert.throws(() => save({...page, pageUrl: "https://flatkey.ai/other"}, [first, decision], "record_publication", "collector"));
});

test("Uncensored has two independent slots on each project workday", () => {
  const { isSeoExtraCapacity, seoExtraCapacityProblem, UNCENSORED_EXTRA, WEEKLY_GROWTH_EXTRA } = require("../src/lib/seo-extra-capacity.ts");
  const extra = (id, date, capacityClass = UNCENSORED_EXTRA) => ({ id, dueAt: date + "T14:15:00+08:00", kind: "blog", capacityClass });
  const schedule = rows => seoExtraCapacityProblem(rows, new Set(rows.map(row => row.id)), new Set(rows.map(row => row.id)));
  const firstDay = [extra("one", "2026-12-21"), extra("two", "2026-12-21")];
  const followingDay = [extra("four", "2026-12-22"), extra("five", "2026-12-22")];
  assert.equal(isSeoExtraCapacity(UNCENSORED_EXTRA), true);
  assert.equal(schedule([...firstDay, ...followingDay, extra("regular", "2026-12-21", "routine"),
    extra("weekly-growth", "2026-12-21", WEEKLY_GROWTH_EXTRA)]), null);
  assert.match(schedule([...firstDay, extra("three", "2026-12-21")]), /两篇/);
  assert.match(schedule([extra("weekend", "2026-12-19")]), /工作日/);
  assert.match(schedule([extra("already-one", "2026-12-21", WEEKLY_GROWTH_EXTRA),
    extra("already-two", "2026-12-21", WEEKLY_GROWTH_EXTRA)]), /一个上涨加推/);
});
