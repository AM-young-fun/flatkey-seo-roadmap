const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
require("./register-ui-modules.cjs");

// Each transaction writes to a separate in-memory store. Nothing here loads
// Prisma, contacts a server, or reads a token.
let state, failAt;
const copy = structuredClone;
const rows = (db, kind) => [...db.rows.values()].filter(r => r.kind === kind);
function client(db) {
  return {
    seoReportVersion:{
      async findFirst(){return copy(db.signal||null)},
      async createMany({data}){db.signal=copy(data[0]);return {count:1}}
    },
    async $executeRaw(parts) {
      assert.match(parts.join(""), /pg_advisory_xact_lock/);
      db.locked = true;
    },
    seoWorkflowRecord: {
      async create({data}) {
        assert.ok(db.locked);
        if(data.kind===failAt)throw Error("intake write failed");
        assert.ok(!db.rows.has(data.key));db.rows.set(data.key,copy(data));return copy(data);
      },
      async findUnique({ where }) { return copy(db.rows.get(where.key)); },
      async findMany({ where }) {
        assert.equal(where.siteDomain, "flatkey.ai");
        const all = rows(db, where.kind).filter(row => row.siteDomain === where.siteDomain);
        if (where.kind === "seo_loop") return copy(all.filter(row => row.recordId >= where.recordId.gte && row.recordId < where.recordId.lt));
        assert.equal(where.kind, "task");
        if (where.recordId?.in) return copy(all.filter(row => where.recordId.in.includes(row.recordId)));
        if (where.recordId?.startsWith && where.status?.in)
          return copy(all.filter(row => row.recordId.startsWith(where.recordId.startsWith) && where.status.in.includes(row.status)));
        assert.ok(db.locked);
        return copy(all.filter(row => where.OR.some(match => row.recordId.startsWith(match.recordId.startsWith))).reverse());
      },
      async createMany({ data, skipDuplicates }) {
        const inserts = Array.isArray(data) ? data : [data];
        for (const row of inserts) {
          if (row.kind === "task") assert.ok(db.locked);
          if (row.kind === failAt) return { count: 0 };
          if (skipDuplicates && db.rows.has(row.key)) return { count: 0 };
          assert.ok(!db.rows.has(row.key));
          db.rows.set(row.key, copy(row));
        }
        return { count: inserts.length };
      },
      async updateMany({ where, data }) {
        if (where.kind === "task") assert.ok(db.locked);
        const prior = db.rows.get(where.key);
        if (where.kind === failAt || !prior || prior.version !== where.version) return { count: 0 };
        Object.assign(prior, copy(data));
        return { count: 1 };
      },
      async upsert({ where, create, update }) {
        if (failAt === "rankings") throw Error("rank write failed");
        const prior = db.rows.get(where.key);
        db.rows.set(where.key, copy(prior ? {...prior, ...update} : create));
      },
    },
    seoWorkflowEvent: {
      async createMany({ data }) {
        assert.ok(db.locked);
        if (failAt === "events") throw Error("event write failed");
        for (const event of data) {
          assert.ok(db.rows.has(event.recordKey));
          assert.equal(db.rows.get(event.recordKey).version, event.version);
          assert.ok(!db.events.has(event.requestId));
          db.events.set(event.requestId, copy(event));
        }
        return { count:data.length };
      },
    },
  };
}

const prisma = {
  get seoWorkflowRecord() { return client(state).seoWorkflowRecord; },
  async $transaction(callback) {
    const db = copy(state);
    const result = await callback(client(db));
    db.locked = false;
    state = db;
    return result;
  },
};
const load = Module._load;
Module._load = function(name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/prisma"||name==="../prisma") return { prisma };
  if (name === "./services/import-tokens") return { authenticateImportToken: async req => req.headers.get("authorization") === "Bearer fixture" };
  if (name === "./seo-analytics-access") return {
    analyticsLocalPreview: () => false, privateAnalyticsHeaders: {},
    authorizeAnalyticsRead: async req => req.headers.has("x-fixture-session"),
  };
  return load.call(this, name, ...args);
};
const { GET, POST } = require("../src/app/api/seo/loop/route.ts");
const { updateSeoLoop, listSeoLoop, listLoopWork } = require("../src/lib/services/seo-loop.ts");
const { workScopes, prepareLoopWork } = require("../src/lib/seo-loop-work.ts");
const { prepareWorkflowMutation, workflowSnapshot } = require("../src/lib/seo-workflow-state.ts");
const { workflowTaskSchema } = require("../src/lib/seo-workflow.ts");
const { saveSignal } = require("../src/lib/services/seo-signals.ts");
const { ctrReport } = require("../src/lib/ctr-work.ts");
const { matchingCtr } = require("../src/lib/ctr-match.ts");
const { editorialTaskType } = require("../src/lib/seo-workflow-list.ts");
Module._load = load;

const now = new Date("2026-12-16T08:00:00Z");
const day = "2026-12-16", tomorrow = "2026-12-17";
const url = "https://flatkey.ai/blog/api-pricing";
const loss = {id:"loss", kind:"点击下滑", title:"api pricing · US", reason:"点击从 17 到 5", next:"核对搜索意图", url, taskId:null};
const gain = {...loss, id:"gain", kind:"增长加推", title:"api cost · US", reason:"展示翻倍"};
const issue = (actions=[loss], stamp=day, suffix="") => ({
  id:"seo-loop-"+stamp.replaceAll("-", "")+suffix, day:stamp, title:"定稿数据", summary:"变化", window:"前后七天", actions, sections:[],
});
const payload = report => ({report, decisions:{}, publishedAt:now.toISOString()});
const publish = report => updateSeoLoop(false, {action:"publish", report});
const decision = (version, item, value, report=issue()) => updateSeoLoop(false, {
  action:"decision", id:report.id, version, actionId:item.id, decision:value, note:"已核 " + item.id,
});
const tasks = () => rows(state,"task").map(r => r.payload);
test("MCP signal commit and the linked growth task roll back together, then recover and replay exactly",async()=>{
  const pair={country:"US",path:"/blog/api-pricing",query:"API pricing",impressions:400,clicks:0,position:8,
    queryLanguage:"en",visits:null,pairVerified:true,finalityConfirmed:false,validThrough:null,results:[],hypotheses:[],gaps:[],
    comparison:{intent:"intent",titleSnippet:"snippet",structure:"structure",technical:"check",internalLinks:"check"}};
  const input={expectedRevision:0,report:{day,observedAt:now.toISOString(),site:"flatkey.ai",releaseAllowed:false,channel:"ctr",
    source:"a".repeat(64),start:"2026-11-17",end:"2026-12-14",items:[pair]}};
  failAt="events";
  await assert.rejects(saveSignal(input),/event write failed/);
  assert(!state.signal);assert.equal(tasks().length,0);
  failAt="content_work_intake_v1";
  await assert.rejects(saveSignal(input),/intake write failed/);
  assert(!state.signal);assert.equal(state.rows.size,0);
  failAt=null;
  const ack=await saveSignal(input);
  assert.equal(ack.tasks[0].id,tasks()[0].id);assert.equal(ack.tasks[0].status,"researching");
  assert.equal(ack.revision,1);assert.equal(ack.taskChanged,true);
  const intake=rows(state,"content_work_intake_v1")[0].payload;
  assert.equal(intake.originalTaskId,tasks()[0].id);assert.equal(intake.primary,null);
  assert(intake.sources.some(s=>s.ref.includes("#")));assert.equal(intake.claimed,false);
  const again=await saveSignal(input);
  assert.equal(again.taskChanged,false);assert.deepEqual(again.tasks,ack.tasks);
  assert.equal(tasks().length,1);assert.equal(state.events.size,1);
});
test("CTR scans resume the original page review, include every query and keep replays idempotent",async()=>{
  const item={country:"US",path:"/blog/api-pricing",query:"API pricing",impressions:400,clicks:0,position:8,
    pairVerified:true,comparison:{intent:"intent",titleSnippet:"snippet",structure:"structure"}};
  const scan={day,start:"2026-11-17",end:"2026-12-14",items:[item,{...item,query:"free API pricing",pairVerified:false}]};
  const row={country:"US",keyword:"api pricing",url};
  assert.equal(matchingCtr(row,scan.items),0);
  for(const patch of [{country:"ES"},{url:url+"-other"},{keyword:"api key"}])assert.equal(matchingCtr({...row,...patch},scan.items),-1);
  await publish(issue());
  const old=tasks()[0];
  const r=ctrReport(scan);
  assert((await publish(r)).changed);
  assert.equal(tasks().length,1);
  const work=tasks()[0];
  assert.equal(work.id,old.id);assert.equal(work.owner,old.owner);
  assert.equal(work.status,"researching");assert.equal(work.loopWork.signals.length,3);
  assert(!((await publish(r)).changed));
  assert.equal(tasks()[0].version,work.version);
  await publish(ctrReport({...scan,day:tomorrow}));
  assert.equal(tasks().length,1);assert.equal(tasks()[0].loopWork.signals.length,3);
});
test("a first CTR hit creates one actionable review, never a publication",async()=>{
  const r=ctrReport({day,start:"2026-11-17",end:"2026-12-14",items:[{country:"US",query:"API pricing",path:"/blog/api-pricing",
    impressions:400,clicks:1,position:9,comparison:{intent:"test",titleSnippet:"test",structure:"test"}}]});
  await publish(r);
  assert.equal(tasks().length,1);assert.equal(tasks()[0].kind,"review");assert.equal(tasks()[0].status,"researching");
  assert.equal(rows(state,"publication").length,0);
});
const reports = () => rows(state,"seo_loop");
const env = { NODE_ENV:process.env.NODE_ENV, VERCEL_ENV:process.env.VERCEL_ENV };
beforeEach(t=>{
  t.mock.timers.enable({apis:["Date"],now});
  state = {rows:new Map(), events:new Map(), locked:false};
  failAt = null;
  process.env.NODE_ENV = "production";
  delete process.env.VERCEL_ENV;
});
afterEach(()=>{
  for (const [key,v] of Object.entries(env)) {
    if (v === undefined) delete process.env[key];
    else process.env[key] = v;
  }
});

test("same-page signals merge, independent locale and destination remain separate, next workday skips weekends", ()=>{
  const es = {...gain, id:"es", url:"https://flatkey.ai/es/blog/precios", title:"precios API · ES"};
  const data = payload(issue([loss,gain,es]));
  const scopes = workScopes(data);
  assert.deepEqual(scopes.map(s=>s.actions.length), [2,1]);
  const friday = new Date("2026-12-18T11:00:00Z");
  const { work } = prepareLoopWork(scopes[1], data, undefined, friday);
  const task = work.record;
  assert.equal(task.language,"es-ES");
  assert.equal(task.country,"ES");
  assert.equal(task.dueAt,"2026-12-21T14:15:00+08:00");
  assert.equal(task.keyword,null);
  assert.equal(task.keywordId,null);
  assert.equal(task.contentVersion,null);
  assert.equal(editorialTaskType(task),"growth");
  assert.equal(task.kind,"review");
  for (const changed of [{keyword:"paid expansion"}, {kind:"promotion"}, {contentVersion:"approved"}])
    assert.ok(!workflowTaskSchema.safeParse({...task,...changed}).success);
  assert.throws(()=>prepareWorkflowMutation(work.mutation,[],"collector",friday), {code:"loop_work_managed"});
});

test("Brazilian CTR review follows its own target, without attaching a production allowance",async()=>{
  const br={...loss,kind:"点击率",id:"ctr-br",url:"https://flatkey.ai/pt/blog/gemini-api-pricing",title:"custo api gemini · BR"};
  const data=payload(issue([br,{...br,id:"ctr-br-second",title:"preço gemini · BR"}]));
  assert.equal(workScopes(data).length,1);
  const {work}=prepareLoopWork(workScopes(data)[0],data,undefined,now);
  const task=work.record;
  assert.deepEqual([task.country,task.language,task.kind,task.keyword,task.contentVersion],["BR","pt-BR","review",null,null]);
  assert.deepEqual(task.loopWork.signals.map(s=>s.title),[br.title,"preço gemini · BR"]);
  assert.ok(task.acceptanceCriteria.join(" ").includes("90"));
  assert.ok(task.nextAction.includes("10"));
  assert.equal((await publish(data.report)).changed,true);
  await publish(data.report);
  assert.equal(tasks().length,1);
  assert.equal(tasks()[0].pageUrl,br.url);
  assert.equal(workScopes(payload(issue([{...br,title:"日本語 · BR"}]))).length,0);
  assert.equal(workScopes(payload(issue([{...br,url:"https://flatkey.ai/ja/blog/gemini"}]))).length,0);
});

test("an explicit market on a language mismatch remains a technical review",()=>{
  const item={...loss,kind:"技术检查",title:"preço · BR",reason:"实际命中其他语言页",url:"https://flatkey.ai/ru/blog/gemini"};
  const data=payload(issue([item]));
  const {work}=prepareLoopWork(workScopes(data)[0],data,undefined,now);
  assert.equal(work.record.country,"BR");
  assert.equal(work.record.language,"pt-BR");
  assert.equal(work.record.kind,"review");
  assert.equal(work.record.keyword,null);
});

test("daily research, paid activity, outreach, external links and non-target languages never enter review",()=>{
  for (const suffix of ["-weekly","-weekly-part-2","-backlinks","-outreach","-promotion","-paid"])
    assert.deepEqual(workScopes(payload(issue([loss],day,suffix))),[],suffix);
  for (const changed of [{kind:"付费查询"},{kind:"外链投稿"},{kind:"热点 · 研究"},{url:null},{url:"https://flatkey.ai/ja/blog/video"}])
    assert.deepEqual(workScopes(payload(issue([{...loss,...changed}]))),[]);
});

test("delivery, media checks and hot tool checks remain in separate queues, without reissuing verified actions",()=>{
  for (const [suffix,kind,group] of [["-locales-2","热点 · 多语交付","delivery"],["-models-part-2","模型示例 · 视频","models"],["-hotspot-astra","热点 · 工具验收","hotfix"]]) {
    const report = issue([{...loss,kind},{...gain,kind:"热点 · 已验收"}],day,suffix);
    assert.deepEqual(workScopes(payload(report)).map(s=>s.group),[group]);
  }
  const media = {...loss, url:null, kind:"模型示例 · 图像"};
  const key = item=>workScopes(payload(issue([item],day,"-models")))[0].key;
  assert.equal(key(media),key({...media,url}));
});

test("a publication creates one visible review and event per page, never a production claim, and retries are no-ops", async()=>{
  const report = issue([loss,gain]);
  assert.equal((await publish(report)).changed,true);
  const [task] = tasks();
  assert.deepEqual(task.loopWork.signals.map(s=>s.id),["gain","loss"]);
  assert.equal(task.status,"planned");
  assert.deepEqual((await listSeoLoop(false,"archive")).taskLinks[report.id],{gain:task.id,loss:task.id});
  const stored = [{kind:"task",record:task}];
  const board = workflowSnapshot(stored,{operational:true,workList:true},"database",now);
  assert.equal(board.tasks[0].id,task.id);
  assert.equal(workflowSnapshot(stored,{operational:true},"database",now).tasks.length,0);
  assert.equal((await publish(report)).changed,false);
  await updateSeoLoop(false,{action:"read",id:report.id,version:1,read:true});
  assert.equal(state.events.size,1);
  assert.equal(tasks().length,1);
  assert.equal(tasks()[0].version,1);
});

test("one decision changes only the targeted signal, every signal needs evidence before closing, then a new issue gets a new identity",async()=>{
  const report = issue([loss,gain]);
  await publish(report);
  const first = tasks()[0].id;
  await decision(1,gain,"follow");
  await decision(2,loss,"done");
  assert.equal(tasks()[0].status,"researching");
  assert.equal(tasks()[0].loopWork.signals.find(s=>s.id===gain.id).decision,"follow");
  await decision(3,gain,"done");
  assert.equal(tasks()[0].status,"verified");
  await assert.rejects(decision(3,gain,"observe"),{code:"version_conflict"});
  await publish({...report,summary:"订正摘要"});
  assert.equal(tasks().length,1);
  await publish(issue([{...loss,reason:"新的下跌原因"}],tomorrow));
  assert.equal(tasks().length,2);
  assert.equal(tasks()[0].id,first);
  assert.equal(tasks()[0].status,"verified");
  assert.equal(tasks()[1].status,"planned");
  assert.notEqual(first,tasks()[1].id);
});

test("cross-day refresh retains original due date and human note and rejects a historical decision",async()=>{
  await publish(issue());
  await decision(1,loss,"observe");
  const original = tasks()[0];
  await publish(issue([{...loss,reason:"本期点击继续下滑"}],tomorrow));
  assert.equal(tasks().length,1);
  const [updated] = tasks();
  assert.equal(updated.id,original.id);
  assert.equal(updated.dueAt,original.dueAt);
  assert.equal(updated.loopWork.signals[0].note,"已核 loss");
  assert.equal(updated.loopWork.signals[0].day,tomorrow);
  const after = copy(state);
  await assert.rejects(decision(2,loss,"done"),{code:"older_work_item"});
  assert.deepEqual(state,after);
});

test("correcting a report replaces stale evidence instead of appending duplicate signals", async()=>{
  await publish(issue([loss,gain]));
  await publish(issue([{...loss,reason:"修正口径"}]));
  assert.deepEqual(tasks()[0].loopWork.signals.map(s=>s.reason),["修正口径"]);
  assert.deepEqual(reports()[0].payload.taskLinks,{loss:tasks()[0].id});
});

test("only a valid original task can be linked, and its approved content is never overwritten",async()=>{
  const taskId = "original";
  const key = "task:"+taskId;
  const report = issue([{...loss,taskId}]);
  await assert.rejects(publish(report),{code:"task_not_found"});
  const original = {key,kind:"task",recordId:taskId,version:7,siteDomain:"flatkey.ai",payload:{id:taskId,title:"原生产任务",status:"approved"}};
  state.rows.set(key,copy(original));
  await publish(report);
  assert.deepEqual(state.rows.get(key),original);
  assert.equal(tasks()[1].loopWork.signals[0].taskId,taskId);
  assert.notEqual(reports()[0].payload.taskLinks.loss,taskId);
  assert.equal(state.events.size,1);
});

test("replaying a legacy receipt adds its task link once without changing read state or previous notes", async()=>{
  const report = issue();
  const key = "seo_loop:"+report.id;
  const saved = {...payload(report),decisions:{loss:{decision:"observe",note:"此前已核"}}};
  state.rows.set(key,{key,kind:"seo_loop",recordId:report.id,siteDomain:"flatkey.ai",payload:saved,version:3,status:"read"});
  assert.equal((await publish(report)).version,4);
  const current = state.rows.get(key);
  assert.equal(current.status,"read");
  assert.equal(current.payload.publishedAt,saved.publishedAt);
  assert.equal(tasks()[0].loopWork.signals[0].note,"此前已核");
  assert.equal((await publish(report)).changed,false);
  assert.equal(state.events.size,1);
});

test("failed writes to event log, rank details or report roll back all work, including stale task versions",async()=>{
  const report = {...issue(),rankings:[{keyword:"api",market:"US",url,rank:2,position:3,impressions:20,clicks:4,source:"GSC",checkedAt:null,prior:null}]};
  for (failAt of ["events","rankings","seo_loop"]) {
    await assert.rejects(publish(report));
    assert.equal(state.rows.size,0);
    assert.equal(state.events.size,0);
  }
  failAt=null;
  await publish(report);
  const before = copy(state);
  failAt="task";
  await assert.rejects(decision(1,loss,"observe"),{code:"version_conflict"});
  assert.deepEqual(state,before);
});

test("unsanctioned visitors, collectors deciding on work, preview writes and human publishers never create a task",async()=>{
  const origin = "https://workspace.invalid";
  const send = (body,headers)=>POST(new Request(origin+"/api/seo/loop",{method:"POST",headers,body:JSON.stringify(body)}));
  const body = {action:"publish",report:issue()};
  const auth = {authorization:"Bearer fixture"};
  const foreign = {action:"publish",report:issue([{...loss,url:"https://flatkey.ai.example.org/blog/foreign"}])};
  assert.equal((await send(foreign,auth)).status,400);
  assert.equal((await send(body,{})).status,401);
  assert.equal((await send(body,{origin,"x-fixture-session":"user"})).status,403);
  assert.equal((await send({action:"decision",id:body.report.id,version:1,actionId:loss.id,decision:"done",note:"已复核"},auth)).status,403);
  process.env.VERCEL_ENV="preview";
  assert.equal((await send(body,auth)).status,403);
  assert.equal(state.rows.size,0);
  assert.equal(state.events.size,0);
});

test("the work API lists only open internal reviews, and requires a session or token", async()=>{
  const request = headers => GET(new Request("https://workspace.invalid/api/seo/loop?work=1", {headers}));
  const fetchWork = async()=>{
    const response = await request({"x-fixture-session":"user"});
    assert.equal(response.status,200);
    return (await response.json()).work;
  };
  await publish(issue());
  assert.equal((await request({})).status,401);
  const [item] = await fetchWork();
  assert.equal(item.taskId,tasks()[0].id);
  assert.equal(item.signals[0].reason,loss.reason);
  await decision(1,loss,"follow");
  assert.equal((await fetchWork())[0].status,"researching");
  await decision(2,loss,"done");
  assert.deepEqual(await fetchWork(),[]);
});

test("a new day for one query does not block handling an unresolved sibling from the prior report", async()=>{
  await publish(issue([loss,gain]));
  await publish(issue([{...loss,reason:"点击进一步减少"}],tomorrow));
  await decision(1,gain,"done");
  const signals = tasks()[0].loopWork.signals;
  assert.equal(signals.find(s=>s.id===gain.id).decision,"done");
  assert.equal(signals.find(s=>s.id===loss.id).day,tomorrow);
  assert.equal(tasks()[0].status,"researching");
  await decision(1,loss,"done",issue([loss],tomorrow));
  assert.equal(tasks()[0].status,"verified");
});

test("withdrawing every signal on a page preserves the audit trail and allows reactivation on new evidence", async()=>{
  await publish(issue());
  const original = tasks()[0];
  await publish(issue([]));
  const [withdrawn] = tasks();
  assert.equal(withdrawn.status,"blocked");
  assert.ok(withdrawn.loopWork.withdrawn);
  assert.equal(withdrawn.id,original.id);
  assert.equal(withdrawn.version,original.version+1);
  assert.deepEqual((await listLoopWork(false)).work,[]);
  const stored = [{kind:"task",record:withdrawn}];
  assert.equal(workflowSnapshot(stored,{operational:true},"database",now).tasks.length,0);
  assert.equal(workflowSnapshot(stored,{operational:true,workList:true},"database",now).tasks.length,0);
  assert.equal((await publish(issue([]))).changed,false);
  await publish(issue([{...loss, reason:"新数据已定稿"}],tomorrow));
  assert.equal(tasks().length,1);
  const [active] = tasks();
  assert.equal(active.id,original.id);
  assert.ok(!active.loopWork.withdrawn);
  assert.equal(active.loopWork.signals[0].reason,"新数据已定稿");
  assert.equal((await listLoopWork(false)).work[0].taskId,original.id);
  assert.equal(state.events.size,3);
});

test("moving the corrected destination retires only the superseded page and leaves unrelated work intact",async()=>{
  const other = {...gain,url:"https://flatkey.ai/es/blog/precios"};
  await publish(issue([loss,other]));
  const original = tasks().find(task=>task.pageUrl===url);
  const sibling = tasks().find(task=>task.pageUrl===other.url);
  const moved = {...loss,url:"https://flatkey.ai/blog/api-charges"};
  await publish(issue([moved,other]));
  const pending = (await listLoopWork(false)).work;
  assert.equal(pending.length,2);
  assert.ok(tasks().find(task=>task.id===original.id).loopWork.withdrawn);
  assert.deepEqual(tasks().find(task=>task.id===sibling.id),sibling);
  assert.equal(pending.find(task=>task.pageUrl===moved.url).taskId,reports()[0].payload.taskLinks.loss);
});

test("new catalog details are mandatory right away, independent of blog slots and media production",async()=>{
  const stamp=Date.now();
  const actions=Array.from({length:9},(_,i)=>({...loss,kind:"官网验收 · 模型详情",id:"live-"+i,
    title:"vendor/model-"+i,url:"https://flatkey.ai/models/vendor~2Fmodel-"+i}));
  const report=issue(actions,day,"-models-3");
  await publish(report);
  assert.equal(tasks().length,9);
  for (const task of tasks()){
    assert.equal(task.loopWork.group,"models");
    assert.equal(task.kind,"review");
    assert.equal(task.status,"researching");
    assert.equal(task.keyword,null);
    assert.ok(Date.parse(task.dueAt)>=stamp && Date.parse(task.dueAt)<=Date.now());
    assert.match(task.nextAction,/模型详情 MCP/);
    assert.doesNotMatch(task.nextAction,/每页七/);
  }
  const first=tasks().map(t=>[t.id,t.dueAt]);
  await publish(report);
  assert.deepEqual(tasks().map(t=>[t.id,t.dueAt]),first);
  const wrong=issue([{...actions[0],url:"https://flatkey.ai/models/other"}],day,"-models-4");
  assert.throws(()=>workScopes(payload(wrong)),/型号/);
});

test("blog verification remains source-only, including legacy multilingual report recovery",async()=>{
 for(const kind of ["博客原版核验","多语交付"]){
   await publish(issue([{...loss,kind,url:"https://flatkey.ai/es/blog/original"}],day,"-locales"));
   const t=tasks()[0];
   assert.equal(t.loopWork.group,"delivery");
   assert.match(t.nextAction,/不得翻译或补译/);
   assert.doesNotMatch(t.acceptanceCriteria.join(""),/十种语言/);
 }
});
