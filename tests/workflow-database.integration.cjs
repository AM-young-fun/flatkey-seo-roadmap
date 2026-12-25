const { test, before, after } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");
const root = path.resolve(__dirname, "..");
if (!process.env.SEO_TEST_DATABASE_URL || !/^postgres(?:ql)?:\/\/[^@]+@(?:localhost|127\.0\.0\.1):\d+\/seo_workflow_test(?:\?|$)/.test(process.env.SEO_TEST_DATABASE_URL)) throw Error("An isolated local seo_workflow_test database is required");
process.env.DATABASE_URL = process.env.SEO_TEST_DATABASE_URL;
const resolve = Module._resolveFilename, load = Module._load;
Module._resolveFilename = function(name, parent, ...rest) { return resolve.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, parent, ...rest); };
Module._load = function(name, ...rest) { return name === "server-only" ? {} : load.call(this, name, ...rest); };
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file);
const { prisma } = require("../src/lib/prisma.ts");
const { saveWorkflowMutation, loadWorkflowSnapshot, loadWorkflowTaskDetail, mutateWorkflowClaim } = require("../src/lib/services/seo-workflow.ts");
const { buildSeoDigest } = require("../src/lib/seo-digest.ts");
const { saveSeoDigest, claimDigest, beginDigestAttempt, finishDigestAttempt } = require("../src/lib/services/seo-digest.ts");
const { workflowWeek } = require("../src/lib/seo-workflow.ts");
const { getSeoReportingControl, setSeoReportingControl } = require("../src/lib/services/seo-reporting-control.ts");
const { SEO_REPORT_GROUP, SEO_REPORT_ROBOT } = require("../src/lib/seo-digest.ts");
const now = new Date(), stamp = now.toISOString(), weekStart = workflowWeek(now), nonce = Date.now().toString();
const evidence = [{ label: "Local integration fixture only", artifact: "/private/tmp/seo-workflow-fixture", observedAt: stamp }];
after(() => prisma.$disconnect());
before(async () => { await prisma.seoReportVersion.deleteMany({ where: { kind: "REPORTING_CONTROL" } }); });
const controlCommand = (version, enabled = true) => ({ enabled, expectedVersion: version, protocolVersion: 2, destination: SEO_REPORT_GROUP, robotCode: SEO_REPORT_ROBOT, reason: "Isolated database fixture only; never sends a message" });

test("real PostgreSQL reporting switch defaults off, ignores environment bypass and serializes audited changes", async () => {
 process.env.SEO_UNIFIED_REPORTING_ENABLED = "true";
 assert.equal((await getSeoReportingControl()).enabled, false);
 await assert.rejects(claimDigest("absent", "fixture"), /尚未切换/);
 const commands = await Promise.allSettled(["import-token", "admin-session"].map(actor => setSeoReportingControl(controlCommand(0), actor)));
 assert.equal(commands.filter(result => result.status === "fulfilled").length, 1);
 assert.equal(commands.find(result => result.status === "rejected").reason.code, "version_conflict");
 assert.equal((await getSeoReportingControl()).version, 1);
 assert.equal(await prisma.seoReportVersion.count({ where: { kind: "REPORTING_CONTROL" } }), 1);
});

test("real PostgreSQL serializes request replay and preserves optimistic versions", async () => {
 const record = { id: "db-task-" + nonce, weekStart, title: "本地工作流测试", brief: require("./fixtures/chinese-task-brief.cjs")(evidence), siteDomain: "flatkey.ai", kind: "research", country: "US", language: "en", business: "API", pageType: "other", keyword: "model api", pageUrl: null, owner: "integration-test", dueAt: stamp, status: "planned", dependencies: [], evidence, nextAction: "只运行本地测试", contentVersion: null, acceptanceCriteria: ["不调用生产接口"], research: null, approval: null, source: "automation" };
 const command = { requestId: "db-save-" + nonce, action: "save_task", expectedVersion: 0, record };
 const values = await Promise.all(Array.from({ length: 5 }, () => saveWorkflowMutation(command, "collector")));
 assert.equal(values.filter(value => !value.replay).length, 1);
 assert.equal(await prisma.seoWorkflowEvent.count({ where: { requestId: command.requestId } }), 1);
 await assert.rejects(saveWorkflowMutation({ ...command, record: { ...record, title: "conflicting retry" } }, "collector"), /同一请求编号/);
 await assert.rejects(saveWorkflowMutation({ ...command, requestId: "db-stale-" + nonce, record: { ...record, nextAction: "stale update" } }, "collector"), error => error.code === "version_conflict");
 const snapshot = await loadWorkflowSnapshot({ week: weekStart });
 assert.equal(snapshot.tasks.find(task => task.id === record.id).version, 1);
});
test("real PostgreSQL permits one owner per scheduled stage, fences expired owners", async () => {
 const runId = "db-run-" + nonce, stage = "INTEGRATION_TEST", scheduledFor = stamp;
 const command = { action: "claim", runId, stage, scheduledFor, leaseSeconds: 30 };
 const results = await Promise.all(["a", "b", "c"].map(owner => mutateWorkflowClaim({ ...command, owner })));
 assert.equal(results.filter(result => result.acquired).length, 1);
 const first = await prisma.seoWorkflowLease.findUniqueOrThrow({ where: { runId } });
 await prisma.seoWorkflowLease.update({ where: { runId }, data: { leaseUntil: new Date(0) } });
 const second = await mutateWorkflowClaim({ ...command, owner: "new-owner" });
 assert.equal(second.fencingToken, first.fencingToken + 1);
 await assert.rejects(mutateWorkflowClaim({ ...command, action: "renew", owner: first.owner, fencingToken: first.fencingToken }), /失效/);
 await assert.rejects(mutateWorkflowClaim({ ...command, action: "complete", owner: "new-owner", fencingToken: second.fencingToken, status: "completed", evidence }), /先保存/);
});
test("real PostgreSQL task details only return linked records, including cross-week supersession", async () => {
 const target = "detail-target-" + nonce, dependency = "detail-dependency-" + nonce;
 const approvalId = "detail-approval-" + nonce;
 const row = (kind, id, body, date = weekStart) => ({
   kind, key: kind + ":" + id, recordId: id, weekStart: date, version: 1, status: "ready",
   payload: { id, weekStart: date, ...body },
 });
 const records = [
   row("task", target, { dependencies: [dependency] }),
   row("task", dependency, { dependencies: [] }, "2026-11-09"),
   row("approval", approvalId, { items: [{ id: "item-one", taskId: target, language: "en" }], supersedesApprovalIds: [] }),
   row("approval", "detail-replacement-" + nonce, { items: [{ taskId: "unrelated" }], supersedesApprovalIds: [approvalId] }),
   row("approval", "detail-other-" + nonce, { items: [{ taskId: "unrelated" }], supersedesApprovalIds: [] }),
   row("publication", "detail-publication-" + nonce, { taskId: target }),
   row("optimization", "detail-opt-" + nonce, { taskId: target }),
   row("optimization", "detail-other-opt-" + nonce, { taskId: "unrelated" }),
 ];
 try {
   await prisma.seoWorkflowRecord.createMany({ data: records });
   const result = await loadWorkflowTaskDetail(target);
   assert.equal(result.task.id, target);
   assert.deepEqual(result.dependencies.map(row => row.id), [dependency]);
   assert.deepEqual(result.approvals.map(row => row.id), [approvalId, "detail-replacement-" + nonce]);
   assert.deepEqual(result.publications.map(row => row.id), ["detail-publication-" + nonce]);
   assert.deepEqual(result.optimizations.map(row => row.id), ["detail-opt-" + nonce]);
   await assert.rejects(loadWorkflowTaskDetail("missing-" + nonce), error => error.code === "task_not_found" && error.status === 404);
 } finally {
   await prisma.seoWorkflowRecord.deleteMany({ where: { key: { in: records.map(row => row.key) } } });
 }
});
test("actual notification ledger rejects concurrent send and any retry after unknown delivery", async () => {
 process.env.SEO_UNIFIED_REPORTING_ENABLED = "true";
 const testNow = new Date("2026-11-09T10:01:00Z");
 const report = buildSeoDigest({ date: "2026-11-09", now: testNow, publications: [], optimizations: [], observations: [], effects: [], priorities: [], issues: ["Local integration fixture, never sent"], runNotes: [], publicationCoverage: "missing", optimizationCoverage: "missing" });
 await saveSeoDigest(report);
 await prisma.seoDigestDelivery.deleteMany({ where: { id: "seo-digest-delivery:daily:2026-11-09" } });
 const claims = await Promise.allSettled([claimDigest(report.id, "one", testNow), claimDigest(report.id, "two", testNow)]);
 assert.equal(claims.filter(result => result.status === "fulfilled").length, 1);
 const claim = claims.find(result => result.status === "fulfilled").value;
 const stored = await prisma.seoDigestDelivery.findUniqueOrThrow({ where: { id: claim.id } });
 let control = await getSeoReportingControl();
 await setSeoReportingControl(controlCommand(control.version, false), "admin-session");
 await assert.rejects(beginDigestAttempt(claim.id, stored.claimedBy, claim.fencingToken), /尚未切换/);
 control = await getSeoReportingControl();
 await setSeoReportingControl(controlCommand(control.version, true), "admin-session");
 await beginDigestAttempt(claim.id, stored.claimedBy, claim.fencingToken);
 await assert.rejects(beginDigestAttempt(claim.id, stored.claimedBy, claim.fencingToken), /已过期或已使用/);
 const binding = { reportId: report.id, reportHash: report.hash, destination: claim.destination, robotCode: claim.robotCode };
 await finishDigestAttempt({ ...binding, id: claim.id, owner: stored.claimedBy, fencingToken: claim.fencingToken, status: "UNKNOWN", errorCode: "simulated timeout" }, testNow);
 await assert.rejects(claimDigest(report.id, "third", testNow), /禁止重复发送/);
 assert.equal((await prisma.seoDigestDelivery.findUniqueOrThrow({ where: { id: claim.id } })).status, "UNKNOWN");
 const reconcile = { ...binding, id: claim.id, owner: stored.claimedBy, fencingToken: claim.fencingToken, status: "DELIVERED", processQueryKey: "local-fixture-receipt" };
 await assert.rejects(finishDigestAttempt({ ...reconcile, reportHash: "0".repeat(64) }, testNow), /状态已变化/);
 await assert.rejects(finishDigestAttempt({ ...reconcile, destination: "wrong-group" }, testNow), /状态已变化/);
 await finishDigestAttempt(reconcile, testNow);
 assert.equal((await finishDigestAttempt(reconcile, testNow)).replay, true);
 await assert.rejects(claimDigest(report.id, "fourth", testNow), /当天该类报告已发送/);
});

test("approved weekly and daily reports have separate cross-node locks and enforce their LA windows", async () => {
 process.env.SEO_UNIFIED_REPORTING_ENABLED="true";
 const { saveReviewedSeoDigest }=require("../src/lib/services/seo-reviewed-digest.ts");
 const { reviewedTextHash }=require("../src/lib/seo-reviewed-digest.ts");
 const date="2026-11-20", early=new Date("2026-11-19T08:29:00Z");
 const friday=new Date("2026-11-20T10:00:00Z");
 const base={date,publications:[],optimizations:[],observations:[],effects:[],priorities:[],issues:["Isolated fixture only"],runNotes:[],publicationCoverage:"missing",optimizationCoverage:"missing"};
 async function review(snapshot,at) {
  return saveReviewedSeoDigest({action:"save_reviewed",kind:"weekly",date:snapshot.date,baseReportId:snapshot.id,
   baseReportHash:snapshot.hash,reportPeriod:snapshot.reportPeriod,text:snapshot.text,textSha256:reviewedTextHash(snapshot.text),
   sourceEvidenceSha256:reviewedTextHash(JSON.stringify(snapshot.reportPeriod)),approvedAt:at.toISOString()},at);
 }
 const weekly=buildSeoDigest({...base,kind:"weekly",now:friday});
 const daily=buildSeoDigest({...base,kind:"daily",now:friday});
 const draft=buildSeoDigest({...base,date:"2026-11-19",kind:"weekly",now:early});
 await Promise.all([weekly,daily,draft].map(saveSeoDigest));
 const ids=["seo-digest-delivery:weekly:"+date,"seo-digest-delivery:daily:"+date,"seo-digest-delivery:weekly:"+draft.date];
 await prisma.seoDigestDelivery.deleteMany({where:{id:{in:ids}}});
 await assert.rejects(claimDigest(weekly.id,"unreviewed",friday),/先批准/);
 const preliminary=await review(draft,early);
 await assert.rejects(claimDigest(preliminary.id,"early",early),/00:30/);
 assert.equal(await prisma.seoDigestDelivery.count({where:{id:{in:ids}}}),0);
 const reviewed=await review(weekly,friday);
 assert.notEqual(reviewed.readyAfter,daily.readyAfter);
 const [a,b]=await Promise.all([claimDigest(reviewed.id,"weekly",friday),claimDigest(daily.id,"daily",friday)]);
 assert.notEqual(a.id,b.id);assert.equal(a.id,ids[0]);assert.equal(b.id,ids[1]);
 await assert.rejects(claimDigest(reviewed.id,"duplicate",friday),/禁止重复发送/);
});

test("PostgreSQL serializes human decisions, duplicate publishing and withdrawal after preflight", async () => {
 const { workflowApprovalStatus } = require("../src/lib/seo-workflow.ts");
 const { checkWorkflowApprovalRequest } = require("../src/lib/services/seo-workflow.ts");
 const id="approval-db-"+nonce, taskId="approval-task-"+nonce, pageUrl="https://flatkey.ai/blog/approval-"+nonce;
 const task={id:taskId,weekStart,title:"数据库版本审核测试",brief:require("./fixtures/chinese-task-brief.cjs")(evidence),siteDomain:"flatkey.ai",kind:"blog",country:"US",language:"en",business:"API",pageType:"blog",keyword:"model api approval "+nonce,pageUrl,owner:"test",dueAt:stamp,status:"review_pending",dependencies:[],evidence,nextAction:"核对准确稿件版本",contentVersion:"v1",acceptanceCriteria:["核对精确版本"],research:{volume:10,kd:10,businessValue:3,exceptionReason:null,intent:"model API",observedAt:stamp,evidence},approval:null,source:"automation"};
 // Use the same human-reviewed tutorial path as workflow-approval.test.cjs.
 // A regular CMS blog must not be sent through this approval workflow.
 const { approvalItemNeedsHuman }=require("../src/lib/seo-workflow.ts");
 assert.equal(approvalItemNeedsHuman({taskId,pageUrl},[task]),false);
 task.pageType="tutorial";
 assert.equal(approvalItemNeedsHuman({taskId,pageUrl},[task]),true);
 const save=(expectedVersion=0)=>saveWorkflowMutation({requestId:taskId,action:"save_task",expectedVersion,record:task},"collector");
 await assert.rejects(save(),{code:"growth_target_identity_required"});
 task.keywordId="db-keyword-"+nonce;
 task.topicId="db-topic-"+nonce;
 await assert.rejects(save(),{code:"growth_research_incomplete"});
 const serpResults=Array.from({length:10},(_,index)=>"https://example.org/local-review/"+index);
 const quality=Object.fromEntries(["intent","keywordsAndAlt","experience","links","behavior","algorithmAndManual","eeat"]
  .map(name=>[name,"Isolated integration check for "+name]));
 task.researchReview={country:task.country,language:task.language,keyword:task.keyword,reviewedAt:stamp,serpResults,
  openedResults:serpResults.slice(0,5),duplicateTaskIds:[],duplicateCheckedAt:stamp,quality,evidence};
 await assert.rejects(save(),{code:"quarter_content_membership_required"});
 // The original fixture represents an already committed order. Check that a new order
 // fails first, then exercise the continuation under its actual stored version.
 const original=await saveWorkflowMutation({requestId:taskId+"-research",action:"save_task",expectedVersion:0,
  record:{...task,status:"researching",contentVersion:null}},"collector");
 const planId="existing-"+nonce;
 await prisma.seoWorkflowRecord.create({data:{kind:"plan",key:"plan:"+planId,recordId:planId,weekStart,version:1,status:"scheduled",
  payload:{id:planId,weekStart,status:"scheduled",version:1,taskIds:[taskId],committedTaskIds:[taskId]}}});
 await assert.rejects(save(original.record.version),{code:"growth_target_membership"});
 // Exercise an existing formal direction in the isolated database only.
 await prisma.seoSite.upsert({where:{domain:task.siteDomain},create:{domain:task.siteDomain,name:"fixture"},update:{}});
 await prisma.topic.create({data:{id:task.topicId,text:"API pricing research "+nonce,type:"MAIN",createdAt:new Date("2026-11-01T00:00:00Z")}});
 await prisma.siteTopic.create({data:{siteDomain:task.siteDomain,topicId:task.topicId}});
 await prisma.keyword.create({data:{id:task.keywordId,text:task.keyword}});
 await prisma.siteKeyword.create({data:{siteDomain:task.siteDomain,keywordId:task.keywordId,topicId:task.topicId,pool:"FORMAL"}});
 const resumed=await save(original.record.version);
 assert.equal(resumed.record.version,original.record.version+1);
 const item={id:"en",taskId,operation:"new",pageUrl,language:"en",contentVersion:"v1",baseContentVersion:null,changeSummary:"Full new page",beforeSummary:null,afterSummary:"Reviewed full page",draftUrl:null,previewUrl:"https://staging-website.flatkey.ai/review",previewContentVersion:"v1",reviewContent:"Full isolated test draft",reviewFormat:"text",beforeContent:null,evidence:[...evidence,{label:"Desktop screenshot",url:"https://staging-website.flatkey.ai/review.jpg",observedAt:"2026-11-10T06:00:00Z"},{label:"Mobile screenshot",url:"https://staging-website.flatkey.ai/mobile.jpg",observedAt:"2026-11-10T06:00:00Z"}]};
 // A multilingual submission cannot reuse an original. The second decision must
 // apply to a separate, independently stored article in the same market.
 const blocked={id,weekStart,siteDomain:"flatkey.ai",title:"Two exact pages",requestedBy:"fixture",submittedAt:stamp,status:"pending",items:[item,{...item,id:"ja",language:"ja",pageUrl:pageUrl+"-ja",contentVersion:"v1-ja",previewContentVersion:"v1-ja"}],decisions:[],supersedesApprovalIds:[],evidence};
 await assert.rejects(saveWorkflowMutation({requestId:id+"-translation",action:"save_approval",expectedVersion:0,record:blocked},"collector"),{code:"blog_single_language"});
 const otherId=taskId+"-other", otherUrl=pageUrl+"-other", otherKeyword="service cost "+nonce;
 const other={...resumed.record,id:otherId,version:1,pageUrl:otherUrl,keywordId:task.keywordId+"-other",keyword:otherKeyword,
  researchReview:{...task.researchReview,keyword:otherKeyword},title:"独立页面审核测试"};
 await prisma.keyword.create({data:{id:other.keywordId,text:otherKeyword}});
 await prisma.siteKeyword.create({data:{siteDomain:task.siteDomain,keywordId:other.keywordId,topicId:task.topicId,pool:"FORMAL"}});
 await prisma.seoWorkflowRecord.create({data:{kind:"task",key:"task:"+otherId,recordId:otherId,weekStart,version:1,status:other.status,payload:other}});
 const pending={...blocked,items:[item,{...item,id:"other",taskId:otherId,pageUrl:otherUrl}]};
 await saveWorkflowMutation({requestId:id+"-submit",action:"save_approval",expectedVersion:0,record:pending},"collector");
 const decided={...pending,status:"approved",decisions:[{id:"approve",itemIds:["en","other"],decision:"approved",decidedBy:"Human fixture",decidedAt:new Date().toISOString(),note:"Reviewed exact local fixture",evidence}]};
 await assert.rejects(saveWorkflowMutation({requestId:id+"-forged",action:"save_approval",expectedVersion:1,record:decided},"collector"),/负责人登录/);
 const choices=await Promise.allSettled([1,2].map(index=>saveWorkflowMutation({requestId:id+"-review-"+index,action:"save_approval",expectedVersion:1,record:decided},"human")));
 assert.equal(choices.filter(result=>result.status==="fulfilled").length,1);
 assert.equal(choices.find(result=>result.status==="rejected").reason.code,"version_conflict");
 const preflight=await checkWorkflowApprovalRequest({approvalId:id,itemId:"en",taskId,pageUrl,language:"en",contentVersion:"v1"});
 assert.equal(preflight.allowed,true);assert.equal(preflight.storage,"database");assert.equal(preflight.request.pageUrl,pageUrl);
 const publication={id:id+"-pub",taskId,approvalId:id,approvalItemId:"en",weekStart,runId:"review-run-"+nonce,siteDomain:"flatkey.ai",pageUrl,country:"US",language:"en",keyword:task.keyword,contentVersion:"v1",title:task.title,kind:"source_blog",sourcePublicationId:null,publishedAt:new Date().toISOString(),verifiedAt:null,status:"published",liveCheck:null,evidence,failureReason:null};
 const publications=await Promise.allSettled([1,2].map(index=>saveWorkflowMutation({requestId:id+"-publish-"+index,action:"record_publication",expectedVersion:0,record:{...publication,id:publication.id+index}},"collector")));
 assert.equal(publications.filter(result=>result.status==="fulfilled").length,1);
 const otherCheck={approvalId:id,itemId:"other",taskId:otherId,pageUrl:otherUrl,language:"en",contentVersion:"v1"};
 assert.equal((await checkWorkflowApprovalRequest(otherCheck)).allowed,true);
 const withdrawal={...decided,decisions:[...decided.decisions,{id:"withdraw-other",itemIds:["other"],decision:"withdrawn",decidedBy:"Human fixture",decidedAt:new Date().toISOString(),note:"Withdraw after preflight",evidence}]};
 withdrawal.status=workflowApprovalStatus(withdrawal.decisions,withdrawal.items);
 await saveWorkflowMutation({requestId:id+"-withdraw",action:"save_approval",expectedVersion:2,record:withdrawal},"human");
 await assert.rejects(checkWorkflowApprovalRequest(otherCheck),/撤回/);
 await assert.rejects(saveWorkflowMutation({requestId:id+"-late-publish",action:"record_publication",expectedVersion:0,record:{...publication,id:id+"-other-pub",taskId:otherId,approvalItemId:"other",pageUrl:otherUrl,keyword:otherKeyword,title:other.title,publishedAt:new Date().toISOString()}},"collector"),/撤回/);
 const history=await prisma.seoWorkflowEvent.findMany({where:{recordKey:"approval:"+id},orderBy:{version:"asc"}});
 assert.deepEqual(history.map(row=>row.version),[1,2,3]);assert.equal(history[1].payload.decisions[0].decision,"approved");
});


test("GA4 business imports are idempotent and read back exact interval/source evidence", async () => {
 const { saveBusinessAnalytics, loadBusinessAnalytics } = require("../src/lib/services/seo-business-analytics.ts");
 const row={version:1,siteDomain:"flatkey.ai",propertyId:"541304395",source:"google-api",start:"2026-11-01",end:"2026-11-07",timezone:"America/Los_Angeles",country:"JP",scope:"session-organic-search",observedAt:"2026-11-09T12:00:00Z",distinctOverWholePeriod:true,complete:true,reasons:[],rows:[{event:"gpu_rental_success",events:12,users:7}]};
 const receipts=await Promise.all(Array.from({length:5},()=>saveBusinessAnalytics(row)));
 assert.ok(receipts.every(receipt=>receipt.id===receipts[0].id && receipt.stored));
 assert.equal(await prisma.seoReportVersion.count({where:{id:receipts[0].id}}),1);
 const loaded=await loadBusinessAnalytics(row.start,row.end);
 assert.equal(loaded.find(value=>value.country==="JP").rows[0].users,7);
 await assert.rejects(saveBusinessAnalytics({...row,source:"invented"}));
});

test("real PostgreSQL reconciles the exact revenue parent, concurrent behavior appends and independent readback",async()=>{
 const {saveSignal,readSignal,readTrafficReports}=require("../src/lib/services/seo-signals.ts");
 const {signalDigest}=require("../src/lib/seo-signals.ts");
 const {shiftDay}=require("../src/lib/seo-date-range.ts");
 const date=(d,zone)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone}).format(d);
 const zone="America/Los_Angeles";
 const day=date(now,"Asia/Shanghai"), cutoff=shiftDay(date(now,zone),-1);
 function startOfDay(d){
   const laHour=new Intl.DateTimeFormat("en-CA",{timeZone:zone,hour:"2-digit",hourCycle:"h23"});
   const at=[7,8].map(h=>d+"T0"+h+":00:00Z").find(x=>laHour.format(new Date(x))==="00");
   assert.ok(at);return at;
 }
 const common={day,cutoff,observedAt:stamp,site:"flatkey.ai",releaseAllowed:false,reportingZone:zone};
 const peers=["jev-llm.com","mochichatbot.com","modelfit.cc","rackrate.org","rougecue.org"].map((site,i)=>({
  site,sessions:null,source:null,at:null,sourceTimezone:i===2||i===3?"Asia/Shanghai":zone,
  method:null,freshness:null,reason:"missing_aligned_window"}));
 const windows=[0,-7].map((n,i)=>{
   const end=shiftDay(cutoff,n),start=shiftDay(end,-6);
   const organic=i?null:{events:2,payers:1,micros:1234567,at:stamp,source:"f".repeat(64),currency:"USD",freshness:"observed"};
   return {start,end,intervalStart:startOfDay(start),intervalEnd:startOfDay(shiftDay(end,1)),landing:null,peers,organic,all:null};
 });
 const traffic={...common,windows,channel:"module-traffic",source:"a".repeat(64),scope:"ga4-organic-landing-purchase-v1"};
 const behavior={...common,channel:"behavior",scope:"flatkey-aggregate-behavior-v1",source:"b".repeat(64),gaSource:"c".repeat(64),
   trafficSource:traffic.source,claritySource:null,researchOnly:true,sessionJoin:false,attributedRegistrations:null,
   attributedRevenue:null,checkout:null,clarity:[],weeks:windows.map(({start,end,organic})=>({start,end,
    signup:{events:2,users:1,micros:0,paths:null},purchase:organic?{events:2,users:1,micros:1234567,paths:null}:null}))};
 const submit=report=>saveSignal({report,expectedRevision:0});
 await assert.rejects(submit(behavior),/source_conflict/);
 const parent=await submit(traffic);
 assert.equal(parent.revision,1);
 const wrong=structuredClone(behavior);wrong.weeks[0].purchase.micros++;
 await assert.rejects(submit(wrong),/source_conflict/);
 const attempts=await Promise.all([submit(behavior),submit(behavior)]);
 assert.ok(attempts.every(r=>r.revision===1&&r.digest===signalDigest(behavior)));
 const record=await readSignal(day,"behavior");
 assert.deepEqual(record.report,behavior);
 assert.equal(record.digest,signalDigest(behavior));
 const archive=await readTrafficReports(windows[1].start,cutoff);
 assert.equal(archive.length,1);assert.deepEqual(archive[0],traffic);
 const alternate={...behavior,source:"e".repeat(64)};
 await assert.rejects(submit(alternate),/revision_conflict/);
 assert.equal((await readSignal(day,"module-traffic")).digest,parent.digest);
});
