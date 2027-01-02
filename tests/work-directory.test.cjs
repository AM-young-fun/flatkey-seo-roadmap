const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), Module = require("node:module"), ts = require("typescript");
require.extensions[".ts"] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}
}).outputText, file);
const directory = require("../src/lib/work-directory.ts");
const {workDirectory, backlinkDirectory, validDirectoryWeek} = directory;
const now = new Date("2026-12-20T10:00:00Z");
const task = {
  id: "pt-A", kind: "blog", status: "drafting", dueAt: "2026-12-17T16:00:00Z",
  updatedAt: "2026-12-18T05:00:00Z", siteDomain: "flatkey.ai", country: "BR", language: "pt-BR",
  keyword: "Gemini  API preço", pageUrl: "https://flatkey.ai/pt/blog/gemini", title: "Custos",
  topicId: "gem", business: "API", failureReason: "PRIVATE", nextAction: "PRIVATE"
};
const snapshot = (tasks, extra = {}) => ({
  tasks, issues: [], publications: [], historicalImports: [], optimizations: [], ...extra
});
const read = (tasks, week) => workDirectory(snapshot(tasks), new Map([["gem", "Gemini 4"]]), week, now);
const link = {
  id: "L", name: "Docs", keyword: "Gemini preço", market: "BR", channel: "free", category: "other",
  relatedKeywords: ["Gemini preço", "Gemini  preço", "gemini preço", "  ", "Gemini  preço", "H100"],
  sourceUrl: "https://example.org/docs?token=PRIVATE#PRIVATE", targetUrl: "https://flatkey.ai/pt/blog/gemini",
  contact: "PRIVATE", pitch: "PRIVATE", draft: "PRIVATE", history: [], stage: "candidate",
};
test("all work preserves exact identity, topic, language evidence, archival state and site boundaries", () => {
  const tasks = [task, {...task, id:"en", wordLanguage:"en-US", country:"US"},
    {...task, id:"none", keyword:null, topicId:null, country:null},
    {...task, id:"ja", language:"ja", country:"JP"}, {...task, id:"done", status:"verified"},
    {...task, id:"deleted", deletedAt:"2026-12-20"}, {...task, id:"unrelated", siteDomain:"example.org"},
    {...task, id:"product", channel:"product"}, {...task, id:"git", channel:"github"},
    {...task, id:"promotion", kind:"promotion"}];
  const before = JSON.stringify(tasks);
  const data = read(tasks);
  assert.equal(data.planWeek, "all");
  assert.equal(data.total, 5);
  const byId = id => data.rows.find(row => row.id === id);
  assert.equal(byId("pt-A").queryLanguage, undefined);
  assert.equal(byId("en").queryLanguage, "en-US");
  assert.equal(byId("pt-A").date, "2026-12-18");
  assert.equal(byId("pt-A").topic, "Gemini 4");
  assert.equal(byId("pt-A").intent, "价格与额度");
  assert.equal(byId("pt-A").business, "API");
  assert.deepEqual(byId("pt-A").keywords, [task.keyword]);
  assert.equal(byId("pt-A").done, false);
  assert.equal(byId("done").done, true);
  assert.equal(byId("ja").archived, true);
  assert.equal(byId("none").country, "?");
  assert.deepEqual(byId("none").keywords, []);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE/);
  assert.equal(JSON.stringify(tasks), before);
});
test("maintenance, loop follow-ups and ordinary reviews retain separate work types without withdrawn orders", () => {
  const review = {...task, kind:"review"};
  const tasks = [
    {...task, id:"refresh", kind:"optimization", workClass:"content_refresh"},
    {...task, id:"links", kind:"optimization", workClass:"internal_linking"},
    {...task, id:"tech", kind:"technical", workClass:"technical_seo"},
    {...review, id:"growth", loopWork:{group:"growth"}},
    {...review, id:"models", loopWork:{group:"models"}},
    {...review, id:"old", loopWork:{group:"delivery", withdrawn:true}, dueAt:"2026-11-19"},
    {...review, id:"withdrawn", loopWork:{group:"hotfix", withdrawn:true}},
    {...review, id:"plain"}
  ];
  for (const week of ["all", "2026-12-18", "2026-12-25"]) {
    const data = read(tasks, week);
    assert.deepEqual(Object.fromEntries(data.rows.map(row => [row.id, row.action])), {
      refresh:"旧文翻新", links:"主题内链", tech:"技术修复", growth:"增长与下跌", models:"模型验收", plain:"复查"
    });
    assert.ok(!data.menu.includes("2026-11-13"));
  }
  assert.equal(read(tasks,"past").total, 0);
});
test("task folders agree with keyword library categories and exact-market topic resolution", () => {
  const {buildLibrary} = require("../src/lib/keyword-library.ts");
  const topics = new Map([["gem","Gemini 4"],["other","Other"]]);
  const tasks = [
    task, {...task, id:"same", topicId:undefined}, {...task, id:"us", country:"US", topicId:undefined},
    {...task, id:"gpu", keyword:"H100 aluguel", business:"GPU", topicId:undefined},
    {...task, id:"one", keyword:"comparison", topicId:"gem"},
    {...task, id:"two", keyword:"comparison", topicId:"other", business:"GPU"}
  ];
  const source = {asOf:null,targets:[],topics:[...topics].map(([topicId,name]) => ({site:"flatkey.ai", topicId, name}))};
  const library = buildLibrary([],source,snapshot(tasks));
  const work = workDirectory(snapshot(tasks),topics,"all",now);
  for (const row of work.rows) {
    const matching = library.terms.find(t => t.text === row.keyword && t.country === row.country);
    assert.deepEqual([row.business,row.topic,row.intent], [matching.category,matching.topic,matching.intent]);
  }
  for (const [business,label] of [["CLOUD_GPU","GPU"], ["FLATKEY_API","API"]]) {
    assert.equal(read([{...task,business}]).rows[0].business, label);
  }
});
test("past Fridays, current and next week preserve original dates and forecast only eligible work", () => {
  const tasks = [task, {...task, id:"prior", dueAt:"2026-12-17T15:59:59Z"},
    {...task, id:"early", dueAt:"2026-12-03T15:59:59Z"},
    {...task, id:"done", status:"verified"}, {...task, id:"planned", dueAt:"2026-12-25"}];
  const all = read(tasks);
  assert.equal(all.total, 5);
  assert.ok(all.menu.includes("2026-12-11"));
  assert.ok(all.menu.includes("2026-11-27"));
  assert.equal(all.current, "2026-12-18");
  assert.equal(read(tasks,"past").total, 2);
  assert.deepEqual(read(tasks,"2026-12-11").rows.map(r => r.id), ["prior"]);
  assert.deepEqual(read(tasks,"2026-12-04").rows, []);
  assert.ok(read(tasks,"2026-12-04").menu.includes("2026-12-04"));
  const rollover = workDirectory(snapshot(tasks),new Map(),"2026-12-25",new Date("2026-12-24T16:00:00Z"));
  assert.equal(rollover.current,"2026-12-25");
  assert.ok(rollover.rows.some(row => row.id === task.id && row.carried));
  assert.equal(read(tasks,"2026-12-18").total, 2);
  const next = read(tasks,"2026-12-25");
  assert.deepEqual(next.rows.map(r => r.id), [task.id, "planned"]);
  assert.equal(next.rows[0].date, "2026-12-25");
  assert.equal(next.rows[0].original, "2026-12-18");
  assert.equal(next.rows[0].carried, true);
  assert.equal(next.rows[0].href, "/work/pt-A?planWeek=2026-12-25");
  assert.equal(read(tasks,"2027-01-01").total, 0);
});
test("follow-up checks link to the underlying task and never invent a query from its title", () => {
  const release = {...task, id:"release", taskId:task.id, publishedAt:"2026-12-10T17:25:00Z",
    status:"published", kind:"optimization", contentVersion:"v1"};
  const change = {id:"c", publicationId:release.id, changedAt:release.publishedAt, contentVersion:"v1"};
  const optimization = {...task, id:"fx", taskId:task.id, changes:[change], observations:[], baseline:{}};
  const result = workDirectory(snapshot([task], {publications:[release], optimizations:[optimization]}), new Map(), "all", now);
  const check = result.rows.find(r => r.id === "fx-7");
  assert.equal(check.action, "7 天复查");
  assert.equal(check.keyword, task.keyword);
  assert.equal(check.topic, "Gemini API");
  assert.match(check.href, /^\/work\/pt-A\?/);
  const removed = snapshot([{...task, loopWork:{withdrawn:true}}], {publications:[release], optimizations:[optimization]});
  assert.deepEqual(workDirectory(removed, new Map(), "all", now).rows, []);
});
test("unplanned links, precise term associations and closed records remain visible without outreach data", () => {
  const source = [link, link, {...link, id:"ES", market:"ES", category:"gateway", keyword:"Gemini precio",
    relatedKeywords:[], stage:"closed", history:[{at:"2026-12-10",label:"已关闭", note:"PRIVATE"}]},
    {...link, id:"live", stage:"live", publication:{url:"https://example.org/story?q=PRIVATE",date:"2026-12-18"}},
    {...link, id:"pending", stage:"contacted", watch:{submittedAt:"2026-12-18",checks:[]}},
    {...link, id:"unsafe", targetUrl:"javascript:bad()", sourceUrl:"https://PRIVATE@example.org/"}];
  const before = JSON.stringify(source);
  const data = backlinkDirectory(source,"all",now);
  assert.equal(data.total, 5);
  const [first, es, published, submitted, unsafe] = data.rows;
  assert.equal(first.date, "");
  assert.equal(first.queryLanguage, undefined);
  assert.equal(first.source, "https://example.org/docs");
  assert.deepEqual(first.keywords, ["Gemini preço", "Gemini  preço", "gemini preço", "H100"]);
  assert.deepEqual(first.associations, first.keywords.map(keyword => ({
    country:"BR", business:keyword === "H100" ? "GPU" : "API", keyword
  })));
  assert.deepEqual(es.associations, [{business:"API", country:"ES", keyword:"Gemini precio"}]);
  assert.equal(es.archived, true);
  assert.equal(es.done, false);
  // This legacy record has no anchor or rel, and its private URL cannot serve as a verified placement.
  assert.equal(published.done, false);
  assert.equal(published.flow.bucket,"waiting");
  assert.equal(published.flow.step,"上线验收");
  assert.equal(published.publishedUrl, "https://example.org/story");
  assert.equal(submitted.done, false);
  assert.equal(submitted.status, "已投稿");
  assert.equal(unsafe.source, undefined);
  assert.equal(unsafe.url, undefined);
  assert.equal(backlinkDirectory(source,"2026-12-04",now).total, 1);
  assert.equal(backlinkDirectory(source,"2026-12-18",now).total, 2);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE/);
  assert.equal(JSON.stringify(source), before);
});
test("only valid dated Fridays, the archive and all-time are allowed", () => {
  for (const value of ["past", "all", "2026-11-27", "2026-12-18", "2026-12-25"]) assert.ok(validDirectoryWeek(value, now));
  for (const value of ["", "2026-02-30", "2026-12-19", "2026-12-18T00:00Z", "2099-01-02"])
    assert.equal(validDirectoryWeek(value, now), false);
});
test("human-only endpoint isolates reads, tolerates unavailable topic metadata and guards private data", async () => {
  let actor="human", localPreview=true, fail=false;
  const reads = [];
  class WorkflowError extends Error { constructor(code, message, status) {super(message); this.status = status;} }
  const mocks = {
    "@/lib/seo-workflow-http": {authorizeWorkflow:async () => ({actor, localPreview}),
      workflowErrorResponse:e => new Response(null, {status:e.status || 503}), workflowHeaders:{"Cache-Control":"private, no-store"}},
    "@/lib/seo-workflow-state": {WorkflowError},
    "@/lib/work-directory": directory,
    "@/lib/services/platform-panels": {loadPanel: async()=>null},
    "@/lib/backlink-receipts": require("../src/lib/backlink-receipts.ts"),
    "@/lib/outreach-stats": require("../src/lib/outreach-stats.ts"),
    "@/lib/services/seo-workflow": {loadWorkflowSnapshot:async opts => {assert.ok(opts.allHistory); reads.push("work"); return snapshot([task]);}},
    "@/lib/services/backlinks": {directoryQuotes:async()=>[],weeklyBacklinks:async () => {reads.push("backlinks"); return {items:[link]};}},
    "@/lib/services/growth-hotspots": {loadSavedHotspotTopics:async () => {
      reads.push("topics");
      if (fail) throw Error("PRIVATE");
      return [{id:"gem", text:"Gemini 4", sites:[{siteDomain:"flatkey.ai"}]},
        {id:"gem", text:"PRIVATE", sites:[{siteDomain:"example.org"}]}];
    }}
  };
  const original = Module._load;
  let route;
  try {
    Module._load = (name,...args) => Object.hasOwn(mocks,name) ? mocks[name] : original.call(Module,name,...args);
    route = require("../src/app/api/seo/work-directory/route.ts");
  } finally { Module._load = original; }
  const get = (q="", headers={}) => route.GET(new Request("https://example.org/api/seo/work-directory?"+q, {headers}));
  assert.equal((await get("", {authorization:"Bearer fake"})).status, 403);
  actor="collector";
  assert.equal((await get()).status, 403);
  actor="human";
  for(const invalid of ["view=publish","planWeek=2026-12-20","view=work&view=backlinks","planWeek=all&planWeek=past"])
    assert.equal((await get(invalid)).status, 400);
  assert.deepEqual(reads, []);
  const links = await get("view=backlinks");
  assert.equal(links.headers.get("cache-control"), "private, no-store");
  const body = await links.json();
  assert.equal(body.total, 1);
  assert.equal(body.rows[0].statusCode, "candidate");
  assert.equal(body.rows[0].reply, "none");
  assert.doesNotMatch(JSON.stringify(body), /PRIVATE/);
  assert.deepEqual(reads, ["backlinks"]);
  assert.equal((await (await get("view=work")).json()).rows[0].topic, "Gemini API");
  assert.deepEqual(reads, ["backlinks", "work"]);
  localPreview=false;
  assert.equal((await (await get()).json()).rows[0].topic, "Gemini 4");
  fail=true;
  const partial = await (await get()).json();
  assert.equal(partial.warnings.length, 1);
  assert.equal(partial.rows[0].topic, "Gemini API");
  assert.doesNotMatch(JSON.stringify(partial), /PRIVATE/);
});

const {directoryView} = require("../src/lib/directory-view.ts");
test("writing links select only eligible blog orders, with today's execution gate and a separate week view",()=>{
  const {buildWeeks}=require("../scripts/lib/flatkey-weekly.cjs");
  const intake=require("./editorial-evidence.cjs");
  const start="2026-12-25",today="2026-12-29",clock=new Date(today+"T12:00:00+08:00");
  const make=(id,date,lane,kind,index)=>{
    const t={...task,id,kind,country:"US",language:"en",wordLanguage:"en",status:"ready",
      title:"Article "+id,keyword:"search "+id,pageUrl:"https://flatkey.ai/blog/"+id,
      dueAt:date+"T10:15:00+08:00",source:"automation",keywordId:"key-"+id,weekStart:"2026-12-28"};
    const order={id:"order-"+id,taskId:id,date,lane,index,country:"US",state:"assigned",type:"tutorial",
      title:t.title,pageUrl:t.pageUrl,keyword:t.keyword,queryLanguage:"en",sourceHash:"a".repeat(64)};
    order.intake=intake(order,"2026-12-25");
    return {t,order};
  };
  const entries=[make("first",today,"regular","blog",0),make("later","2026-12-30","regular","blog",0),
    make("rewrite",today,"refresh","optimization",3)];
  const tasks=entries.map(e=>e.t);
  const research={...entries[0].order,id:"research",state:"research",taskId:undefined,country:"BR",
    keyword:undefined,queryLanguage:undefined,pageUrl:undefined,intake:undefined};
  const plans=[{id:"week",status:"scheduled",version:1,weekStart:"2026-12-28",taskIds:tasks.map(t=>t.id),
    targets:{cadence:"growth",executionRange:{start,end:"2026-12-31"}}}];
  const agendas=[{start,version:1,orders:[...entries.map(e=>e.order),research]}];
  const directory=now=>{
    const flatkeyWeeks=buildWeeks({tasks,plans,agendas,now});
    const data=workDirectory(snapshot(tasks,{plans,flatkeyWeeks}),new Map(),start,now);
    data.rows.push({...data.rows.find(r=>r.id==="first"),id:"tool",taskChannel:"tool"});
    return data;
  };
  const data=directory(clock);
  const select=(query,source=data)=>directoryView(source,new URLSearchParams("view=plan&planWeek="+start+"&"+query)).rows.map(r=>r.id);
  assert.deepEqual(select("writing=new"),["first"]);
  assert.deepEqual(select("writing=refresh"),["rewrite"]);
  assert.deepEqual(select("writing=new&when=week"),["first","later"]);
  assert.deepEqual(select("stage=research"),["research"]);
  assert.deepEqual(select("stage=today").sort(),["first","rewrite"]);
  assert.deepEqual(select("stage=today&channel=refresh"),["rewrite"]);
  assert.deepEqual(select("stage=today",directory(new Date(today+"T10:14:00+08:00"))),[]);
  assert.deepEqual(select("stage=today",{...data,schedule:undefined}),[]);
  assert.deepEqual(select("stage=approval"),[]);
  const pendingReview = {...data, rows:data.rows.map(row=>({...row,verification:true})),
    schedule:{...data.schedule,approvalIds:["order-first"]}};
  assert.deepEqual(select("stage=approval",pendingReview),["first"]);
  const { overviewTasks } = require("../src/lib/directory-view.ts");
  for (const source of [data, pendingReview]) {
    const tasks = overviewTasks(source);
    for (const stage of ["today", "approval", "research"]) {
      assert.equal(tasks[stage], select("stage=" + stage, source).length);
    }
    assert.equal(tasks.researchTypes.length, 1);
    const [type] = tasks.researchTypes;
    assert.equal(type.count, select("stage=research&channel=" + type.channel, source).length);
  }
  assert.deepEqual(select("stage=approval",{...pendingReview,planWeek:"all"}),[]);
  assert.deepEqual(select("stage=all&channel=regular"),["first","later"]);
  assert.deepEqual(select("stage=all&channel=regular&search=research"),[]);
  const filtered=directoryView(data,new URLSearchParams("view=plan&stage=research&search=first"));
  assert.deepEqual(filtered.channelItems.map(r=>r.id),["research"]);
  assert.equal(filtered.counts.all,2);
  assert.equal(filtered.counts.research,1);
  const regular=directoryView(data,new URLSearchParams("view=plan&stage=research&search=first&channel=regular"));
  assert.deepEqual(regular.rows.map(r=>r.id),["research"]);
  assert.equal(regular.counts.pending,1);
  assert.deepEqual(regular.channelItems.map(r=>r.id),["research"]);
  assert.deepEqual(select("stage=research&channel=tool"),[]);
  assert.deepEqual(select("writing=new",directory(new Date(today+"T10:14:00+08:00"))),[]);
  assert.deepEqual(select("writing=new",{...data,schedule:undefined}),[]);
  assert.deepEqual(select("writing=new&when=week",{...data,rows:data.rows.map(r=>({...r,done:true}))}),[]);
  assert.ok(data.rows.find(r=>r.id==="research").gaps.includes("query"));
  assert.equal(data.schedule.summary.readyNew,2);
  assert.equal(data.schedule.summary.readyRefresh,1);
});
test("the week research target cannot fall back to all pending work or include expired and cancelled orders",()=>{
  const data=read([task],"2026-12-18");
  const source=data.rows[0];
  const ids=["review","research","expired","cancelled","done"];
  const slots=ids.map(id=>({order:{id,state:id==="review"?"review":"research"}}));
  const rows=ids.map(id=>({...source,id,done:id==="done",marker:{expired:id==="expired"}}));
  const scoped={...data,rows,schedule:{...data.schedule,summary:{research:1},slots,cancelledIds:["cancelled"]}};
  const result=directoryView(scoped,new URLSearchParams("view=plan&planWeek=2026-12-18&stage=research"));
  assert.equal(result.active,"research");
  assert.deepEqual(result.rows.map(row=>row.id),["research"]);
  assert.equal(result.counts.research,1);
  assert.equal(result.counts.all,3);
  assert.equal(result.counts.pending,2);
  assert.equal(result.counts.made,1);
  assert.equal(result.rows[0].productionStage,"pending");
  assert.deepEqual(directoryView(scoped,new URLSearchParams("view=plan&stage=pending")).rows.map(r=>r.id).sort(),["research","review"]);
  const { overviewTasks } = require("../src/lib/directory-view.ts");
  assert.equal(overviewTasks(scoped).research, 1);
  assert.ok(!directoryView(scoped,new URLSearchParams("stage=pending")).rows.some(row=>row.id==="research"));
  assert.equal(directoryView(scoped,new URLSearchParams("stage=check")).counts.research,1);
});
test("a legacy order link resolves one bound task only within the selected week",()=>{
  const {directoryRecord}=require("../src/lib/directory-view.ts");
  const orderId="ed-3bb81e75df53d9d2d85a1b30", id="seo-20261221-flatkey-us-uncensored-llm-api-pricing-comparison";
  const row={id,marker:{orderId}};
  assert.equal(directoryRecord([row],orderId,true),row);
  assert.equal(directoryRecord([row],id,true),row);
  assert.equal(directoryRecord([row],orderId,false),undefined);
  assert.equal(directoryRecord([row,{...row,id:"other"}],orderId,true),undefined);
  assert.equal(directoryRecord([row,{id:orderId}],orderId,true).id,orderId);
  assert.equal(directoryRecord([],id,true),undefined);
});
test("a cancelled task remains archived at its original date and cannot return via an active slot",()=>{
  const stopped={...task,title:"【用户已取消】巴西葡语产品页",status:"review_pending",kind:"landing",pageType:"tool"};
  const start="2026-12-25";
  const flatkeyWeeks=[{start,items:[{taskId:stopped.id,week:start,date:start,kind:"tool",reason:""}],
    slots:[{taskId:stopped.id,order:{id:"ed-order",taskId:stopped.id,pageUrl:stopped.pageUrl}}]}];
  const data=snapshot([stopped],{flatkeyWeeks});
  const before=JSON.stringify(data);
  const all=workDirectory(data,new Map(),"all",now);
  assert.equal(all.rows[0].status,"用户已取消");
  assert.equal(all.rows[0].date,"2026-12-18");
  assert.equal(all.rows[0].archived,true);
  assert.equal(directoryView(all,new URLSearchParams("stage=pending")).total,0);
  const next=workDirectory(data,new Map(),start,now);
  assert.deepEqual(next.rows,[]);
  assert.deepEqual(next.schedule.tools,[]);
  assert.deepEqual(next.schedule.cancelledIds,[stopped.id]);
  assert.equal(JSON.stringify(data),before);
  assert.ok(read([{...stopped,status:"verified"}]).rows[0].done);
});
test("directory selections retain the exact keyword association and never duplicate a source", () => {
  const data=backlinkDirectory([link], "all", now);
  const choose=filter=>directoryView(data,new URLSearchParams(filter));
  const root=choose({});
  assert.equal(root.total,1);
  assert.equal(root.counts.all,1);
  assert.deepEqual(root.tree[0].map(r=>[r.key,r.total]),[["BR",1]]);
  assert.deepEqual(choose({dir0:"BR"}).tree[1].map(r=>[r.key,r.total]).sort(),[["API",1],["GPU",1]]);
  const gpu=choose({dir0:"BR",dir1:"GPU",dir2:"H100"});
  assert.equal(gpu.rows[0].keyword,"H100");
  assert.equal(gpu.rows[0].business,"GPU");
  assert.equal(gpu.rows[0].country,"BR");
  assert.equal(gpu.tree[1][0].total,1);
  assert.equal(choose({dir0:"BR",dir1:"GPU",dir2:link.keyword}).rows.length,0);
  assert.equal(choose({dir0:"BR",dir1:"API",search:"H100"}).rows.length,0);
  assert.equal(choose({search:"h100"}).rows[0].business,"GPU");
  assert.equal(data.rows[0].keyword,link.keyword);
});
test("country opens work type, category, topic and intent with independent status counts", () => {
  const data=read([task,{...task,id:"complete",country:"US",status:"verified"}, {...task,id:"US",country:"US"}]);
  const params=new URLSearchParams({dir0:"US",dir1:"新博客",dir2:"API",dir3:"Gemini 4",dir4:"价格与额度",stage:"made"});
  const result=directoryView(data,params);
  assert.equal(result.path.length,5);
  assert.equal(result.counts.pending,1);
  assert.equal(result.counts.made,1);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].id,"complete");
  params.set("stage","pending");
  assert.equal(directoryView(data,params).total,2);
  params.set("search","missing");
  const empty=directoryView(data,params);
  assert.equal(empty.rows.length,0);
  assert.equal(empty.tree[4][0].total,0);
});

const contacted = {at:"2026-12-15T16:00:00Z",label:"已联系",note:"2026-12-12 · PRIVATE"};
const autoReply = {at:"2026-12-16T16:00:00Z",label:"跟进",note:"mail-1217/auto-1 · PRIVATE"};
const replied = {at:"2026-12-17T16:00:00Z",label:"已回复",note:"mail-1218/reply-1 · 编辑报价"};
const readLink = values => backlinkDirectory([{...link,stage:"contacted",history:[contacted],...values}],"all",now).rows[0];

test("directory binds quality and advice to the quoted placement and exposes neither proof nor private details",()=>{
  const sourceUrl="https://example.org/docs",target=link.targetUrl;
  const proof="f".repeat(64);
  const receipt={kind:"human",excerpt:"USD 80",quote:"USD 80",receivedAt:replied.at,proof};
  const quality={sourceUrl,target,score:85,reportProof:"PRIVATE"};
  const offer={...link,sourceUrl,stage:"replied",channel:"editorial",history:[{...replied,receipt},{...contacted,quality}]};
  const quote={id:offer.id,sourceUrl,target,quoteProof:proof,decision:"decline"};
  const row=(patch={},advice=quote)=>backlinkDirectory([{...offer,...patch}],"all",now,undefined,[advice]).rows[0];
  assert.equal(row().qualityScore,85);
  assert.equal(row().quoteDecision,"decline");
  assert.equal(row({}, {...quote,quoteProof:"e".repeat(64)}).quoteDecision,undefined);
  assert.equal(row({}, {...quote,id:"other"}).quoteDecision,undefined);
  for(const patch of [{sourceUrl:"https://another.org/"},{targetUrl:"https://flatkey.ai/pt/blog/other"}]){
    assert.equal(row(patch).qualityScore,undefined);
    assert.equal(row(patch).quoteDecision,undefined);
  }
  assert.doesNotMatch(JSON.stringify(row()), /PRIVATE|f{64}/);
});
test("all ledger codes have distinct labels and stable groups, including refusals, bounces and unconfirmed sends", () => {
  const {statusLabels, statusKeys} = require("../src/lib/backlink-status.ts");
  const watch = result => ({submittedAt:"2026-12-12", checks:[{date:"2026-12-18", result, note:"PRIVATE"}]});
  const note = outcome => ({history:[{...autoReply,outcome},contacted]});
  const scenarios = [
    ["candidate","pending",{stage:"candidate",history:[]}],
    ["materials","pending",{stage:"candidate",category:"gpu",history:[]}],
    ["pending","pending",{stage:"pending",history:[]}],
    ["approved","pending",{stage:"approved",history:[]}],
    ["limited","exception",{...note("limited"),stage:"approved"}],
    ["unconfirmed","exception",{...note("unconfirmed"),stage:"approved"}],
    ["contacted","waiting",{}],
    ["submitted","waiting",{watch:watch("waiting")}],
    ["replied","replied",{stage:"replied",history:[replied,contacted]}],
    ["auto","waiting",{history:[autoReply,contacted]}],
    ["found","verify",{watch:watch("found")}],
    ["rejected","rejected",{watch:watch("rejected")}],
    ["bounced","exception",note("bounced")],
    ["uncertain","exception",note("uncertain")],
    ["closed","closed",{stage:"closed"}],
    ["live","live",{stage:"live",publication:{date:"2026-12-18",url:"https://example.org/docs",anchor:"Example",rel:"editorial"}}],
  ];
  assert.deepEqual(scenarios.map(([key])=>key).sort(), [...statusKeys].sort());
  for (const [code,group,values] of scenarios) {
    const result = readLink(values);
    assert.equal(result.statusCode,code);
    assert.equal(result.status,statusLabels[code]);
    assert.equal(result.statusGroup,group);
    assert.equal(result.done,code==="live");
    assert.equal(result.reply,code==="replied"?"human":code==="auto"?"auto":"none");
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|mail-1217/);
  }
});

test("response metadata uses authoritative receipts and contact dates without revealing email bodies or free text", () => {
  const current = readLink({stage:"replied", history:[
    {at:"2026-12-19",label:"PRIVATE",note:"PRIVATE"},replied,autoReply,contacted
  ]});
  assert.equal(current.reply,"human");
  assert.equal(current.replyDate,"2026-12-18");
  assert.equal(current.replySummary,"编辑报价");
  assert.equal(current.contactDate,"2026-12-12");
  assert.equal(current.followUpDate,"2026-12-17");
  assert.deepEqual(current.history,[
    {date:"2026-12-18",label:"已回复"},{date:"2026-12-17",label:"自动回复"},{date:"2026-12-16",label:"已联系"}
  ]);
  assert.doesNotMatch(JSON.stringify(current),/PRIVATE|mail-1218|mail-1217/);
  const unstructured = readLink({stage:"replied",history:[{...replied,note:"未收到报价。PRIVATE mail-1218/reply-1 · 编辑报价"},contacted]});
  assert.equal(unstructured.reply,"human");
  assert.equal(unstructured.replySummary,undefined);
  const mention = readLink({history:[{...autoReply,note:"未见回复。PRIVATE mail-1217/auto-1"},contacted]});
  assert.equal(mention.reply,"none");
  assert.equal(mention.replyDate,undefined);
  assert.equal(mention.statusCode,"contacted");
  const legacy = readLink({stage:"replied",history:[]});
  assert.equal(legacy.reply,"human");
  assert.equal(legacy.replyDate,undefined);
  assert.equal(legacy.contactDate,undefined);
  assert.equal(legacy.replySummary,undefined);
});

test("visits, delivery errors and publication are separate from the last recorded reply", () => {
  const watch = {submittedAt:"2026-12-11",checks:[
    {date:"2026-12-14",result:"waiting",note:"PRIVATE"},
    {date:"2026-12-19",result:"found",url:"https://example.org/path?token=PRIVATE",note:"PRIVATE"}
  ]};
  const found = readLink({stage:"replied",history:[replied,contacted],watch,nextDate:"2026-12-21"});
  assert.equal(found.statusCode,"found");
  assert.equal(found.reply,"human");
  assert.equal(found.contactDate,"2026-12-11");
  assert.equal(found.checkDate,"2026-12-19");
  assert.equal(found.followUpDate,"2026-12-19");
  assert.equal(found.checkResult,"发现链接，待验收");
  assert.equal(found.publishedUrl,undefined);
  assert.equal(found.nextDate,undefined);
  assert.doesNotMatch(JSON.stringify(found), /PRIVATE/);
  const bounced = readLink({history:[{...autoReply,note:"mail-1217/bounce-1 · 找不到地址 PRIVATE"},contacted], nextDate:"2026-12-22"});
  assert.equal(bounced.reply,"none");
  assert.equal(bounced.nextDate,undefined);
  assert.equal(bounced.statusReason,"收件地址不可用");
  const auto = readLink({history:[autoReply,contacted],nextDate:"2026-12-22"});
  assert.equal(auto.reply,"auto");
  assert.equal(auto.replyDate,"2026-12-17");
  assert.equal(auto.nextDate,"2026-12-22");
  const closed = readLink({stage:"closed",history:[{at:"2026-12-20",label:"已关闭",note:"PRIVATE"},replied,contacted],
    publication:{url:"https://example.org/story?token=PRIVATE#PRIVATE", date:"2026-12-19"}});
  assert.equal(closed.reply,"human");
  assert.equal(closed.statusGroup,"closed");
  assert.equal(closed.done,false);
  assert.equal(closed.publishedUrl,"https://example.org/story");
  assert.equal(closed.publishedDate,"2026-12-19");
  const reopened = readLink({stage:"candidate",history:[{at:"2026-12-20",label:"待准备",note:"PRIVATE"},replied,contacted],watch});
  assert.equal(reopened.reply,"none");
  assert.equal(reopened.checkDate,undefined);
  assert.equal(reopened.contactDate,undefined);
  assert.ok(reopened.history.some(e=>e.label==="已回复"));
  const repeat = readLink({history:[contacted,replied]});
  assert.equal(repeat.reply,"none");
});

test("a backlink status belongs to one stage and the exact term in the selected country",()=>{
  const {backlinkIndex,linkKey,linkSummary}=require("../src/lib/directory-view.ts");
  const data=backlinkDirectory([link,{...link,id:"second",stage:"replied",history:[replied,contacted]},
    {...link,id:"third",stage:"contacted",history:[{...autoReply,outcome:"bounced"},contacted]},
    {...link,id:"other",market:"US"},{...link,id:"lower",keyword:"h100",relatedKeywords:[]}],"all",now);
  const rows=backlinkIndex(data.rows).get(linkKey("BR","H100"));
  assert.equal(rows.length,3);
  assert.deepEqual(linkSummary(rows).map(r=>r.label),["待准备","已回复","退信"]);
  const choose=stage=>directoryView(data,new URLSearchParams({dir0:"BR",term:"H100",stage}));
  const result=choose("replied");
  assert.deepEqual(result.rows.map(r=>[r.id,r.keyword,r.country]),[["second","H100","BR"]]);
  assert.equal(result.counts.all,3);
  assert.equal(result.counts.replied,1);
  assert.equal(result.counts.bounced,1);
  assert.equal(result.counts.pending,1);
  assert.equal(result.counts.archived,undefined);
  assert.equal(choose("closed").rows.length,0);
  assert.equal(choose("all").rows.length,3);
});

test("country, verbatim query, target path and status can be combined without leaking redacted parameters",()=>{
  const {directoryView}=require("../src/lib/directory-view.ts");
  const model="https://flatkey.ai/models/example",url="https://flatkey.ai/blog/example";
  const r={country:"US",keyword:"EXAMPLE",business:"API",name:"Test",date:"2026-12-18",statusCode:"submitted"};
  const data={view:"backlinks",rows:[{...r,id:"a",url:model},{...r,id:"b",url},{...r,id:"c",url:model,targetHidden:true},
    {...r,id:"d",url:model,country:"ES"},{...r,id:"e",url:model,keyword:"example"}]};
  const select=(params)=>directoryView(data,new URLSearchParams({dir0:"US",term:r.keyword,...params}));
  assert.deepEqual(select({target:model}).rows.map(r=>r.id),["a"]);
  assert.equal(select({target:model,stage:"live"}).rows.length,0);
  assert.equal(select({target:model,stage:"live"}).counts.submitted,1);
  assert.equal(select({dir1:"API",dir2:r.keyword}).tree[3].length,3);
  assert.deepEqual(select({dir1:"API",dir2:r.keyword,dir3:url}).rows.map(r=>r.id),["b"]);
});

test("retired model destinations remain searchable with original contact status",()=>{
  const original={...link,market:"US",keyword:"uncensored llm api",relatedKeywords:[],stage:"contacted",
    targetUrl:"https://flatkey.ai/models/deepseek-v4.1-1214-uncensored"};
  const data=backlinkDirectory([original,{...original,id:"exact",keyword:"deepseek v4.1 flash uncensored api"}],"all",now);
  assert.equal(data.rows[0].historicalTarget,true);
  assert.equal(data.rows[0].statusCode,"contacted");
  assert.equal(data.rows[1].historicalTarget,undefined);
});

test("current editorial week keeps today and upcoming work above past work and renders a readable technical comparison", () => {
  const {directoryView} = require("../src/lib/directory-view.ts");
  const days = ["2026-12-21","2026-12-22","2026-12-23","2026-12-24"];
  const slots = days.map(date=>({date,country:"US",lane:"refresh",index:3,language:"en-US",order:{
    id:"ed-"+date,date,country:"US",title:"A vs B "+date,state:"research",lane:"refresh",
    type:"comparison",comparison:"technical",index:3}}));
  const week = {start:"2026-12-18",end:"2026-12-24",dates:days,items:[],slots,summary:{},toolCap:2};
  const data = workDirectory(snapshot([],{flatkeyWeeks:[week]}),new Map(),week.start,new Date("2026-12-21T16:30:00Z"));
  const result=directoryView(data,new URLSearchParams("stage=research"));
  assert.equal(data.today,days[1]);
  assert.deepEqual(result.rows.map(r=>r.date),[days[1],days[2],days[3],days[0]]);
  assert.ok(result.rows.every(r=>r.articleType===require("../src/lib/editorial-labels.ts").editorialLabels.comparison));
  const links=directoryView({...data,view:"backlinks"},new URLSearchParams());
  assert.deepEqual(links.rows.map(r=>r.date),[...days].reverse());
});

test("opening and closing a backlink pins the loaded week without losing the filtered page",()=>{
  const {directoryUrl}=require("../src/lib/directory-view.ts");
  for (const planWeek of ["2026-12-18","all","past"]) {
    const scope={view:"backlinks",planWeek};
    const open=directoryUrl("https://test.invalid/backlinks?stage=pending&index=2",{record:"link:1"},scope);
    assert.deepEqual(Object.fromEntries(open.searchParams),{planWeek,stage:"pending",index:"2",record:"link:1"});
    const closed=directoryUrl(open.href,{record:""},scope);
    assert.deepEqual(Object.fromEntries(closed.searchParams),{planWeek,stage:"pending",index:"2"});
    for (const filter of [{dir0:"BR"},{term:"api gemini preço"},{search:"API"},{target:"https://flatkey.ai/pt"}]) {
      const next=directoryUrl("https://test.invalid/backlinks?index=2",filter,scope);
      assert.deepEqual(Object.fromEntries(next.searchParams),{planWeek,...filter});
    }
  }
  const work=directoryUrl("https://test.invalid/work",{record:"A"},{view:"work",planWeek:"all"});
  assert.equal(work.search,"?record=A");
});

test("overview trending blog link includes both planned channels without rapid or regular work",()=>{
 const rows=["planned_model_series","planned_hotspot","rapid_hotspot","regular"].map(channel=>({
   id:channel,marker:{channel},country:"US",name:channel,keyword:"word",business:"API",
   topic:"API",intent:"pricing",action:"review",date:"2026-12-21",original:"2026-12-21"
 }));
 const view=directoryView({view:"work",rows},new URLSearchParams("view=plan&channel=trending&stage=all"));
 assert.deepEqual(view.rows.map(row=>row.id).sort(),["planned_hotspot","planned_model_series"]);
});

test("typed schedule tabs include unmarked tasks and exclude carryovers and lookalike titles",()=>{
 const {directoryView,taskChannel}=require("../src/lib/directory-view.ts");
 const review={...task,id:"model",kind:"review",loopWork:{group:"models"}};
 const tasks=[review,{...review,id:"old",dueAt:"2026-12-20"},{...review,id:"fake",title:"模型验收",loopWork:{group:"growth"}}];
 const data=read(tasks.map((t,i)=>i===1?t:{...t,dueAt:"2026-12-25"}),"2026-12-25");
 const result=directoryView(data,new URLSearchParams("channel=models&stage=all"));
 assert.deepEqual(result.rows.map(row=>row.id),["model"]);
 assert.equal(taskChannel(result.rows[0]),"models");
 assert.equal(result.counts.all,1);
 assert.equal(directoryView(data,new URLSearchParams("channel=rapid_hotspot&stage=all")).rows.length,0);
});

test("mobile weekly directory keeps the return link in one full touch target",()=>{
  const components=require("node:path").resolve(__dirname,"../src/components");
  const css=fs.readFileSync(components+"/KeywordLibrary.module.css","utf8");
  const source=fs.readFileSync(components+"/WorkDirectory.tsx","utf8");
  assert.match(source,/className=\{s\.sub\}>\s*\{library\?<Link href=\{[^\n]*\/library\?planWeek=/);
  assert.match(source,/<details><summary>\{copy\.release\}<\/summary>\s*<p>\{l\.historyNote\}/);
  const target=css.match(/@media\s*\(max-width:545px\)\s*\{[^@]*?\.heading \.sub > a\{([^}]+)\}/);
  assert.ok(target,"weekly library return must not split into separate text fragments");
  for(const value of ["display:flex","width:fit-content","min-height:44px","white-space:nowrap"])
    assert.ok(target[1].includes(value),value);
});
