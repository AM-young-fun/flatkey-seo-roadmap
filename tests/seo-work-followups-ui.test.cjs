const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
require.extensions[".css"] = m => { m.exports = {}; };
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const Module = require("node:module");
const originalLoad = Module._load;
let detail, listQuery, listRequest;
Module._load = function(name, parent, ...args) {
  if (name === "next/navigation") return { useSearchParams: () => listQuery };
  if (name === "@/components/AppLink") return { __esModule: true, default: ({prefetch:_prefetch,...props}) => React.createElement("a", props) };
  if (parent?.filename.endsWith("/SeoWorkWorkspace.tsx")) {
    if (name === "./useSeoCountry") return { useSeoCountry: () => ["all"] };
    if (name === "./UiSelect") return { UiSelect: () => null };
    if (name === "./useSeoAnalytics") return { shanghaiStamp: value=>value, useSeoRead: url => {
      if (url?.includes("workList=1")) listRequest = new URLSearchParams(url.split("?")[1]);
      return { data: url?.includes("taskId=") ? detail : null };
    } };
    if (name === "./useFeedbackRouter") return { useFeedbackRouter: () => ({}) };
    if (name === "./useActionFeedback") return { useActionFeedback: () => ({}) };
    if (name === "./AppLink") return { __esModule: true, default: props => React.createElement("a", props) };
  }
  return originalLoad.call(this, name, parent, ...args);
};
const { saveLoopDecision, WorkTaskPage, SeoWorkWorkspace } = require("../src/components/SeoWorkWorkspace.tsx");
Module._load = originalLoad;

const action = { id:"signal-a", title:"tokens", reason:"-12%", kind:"点击下滑", next:"核实", url:"https://flatkey.ai/a", taskId:"source-1" };
const report = { id:"seo-loop-20261216-movements", day:"2026-12-16", window:"7d", version:4, actions:[action], decisions:{} };
const data = { reports:[report], taskLinks:{ [report.id]:{ [action.id]:"task-a" } } };
const signal = { ...action, reportId:report.id, day:report.day, window:report.window, decision:"pending", note:"" };
const task = { id:"task-a", pageUrl:action.url };
const save = () => saveLoopDecision(task, signal, "follow", " 复核 ");
test("reads exact report then uses decision only and verifies the returned record", async t => {
  const requests = [];
  t.mock.method(globalThis,"fetch",async (url,opts) => {
    requests.push([url,opts]);
    if (!opts.method) return Response.json(data);
    return Response.json({unread:2,reports:[{ ...report, decisions:{ [action.id]:{ decision:"follow",note:"复核" } } }]});
  });
  assert.equal(await save(),2);
  assert.equal(requests.length,2);
  for (const [url] of requests) assert.equal(url,"/api/seo/loop?archive=1&reportId="+report.id);
  assert.deepEqual(JSON.parse(requests[1][1].body),{action:"decision",id:report.id,version:4,actionId:action.id,decision:"follow",note:"复核"});
});
test("changed evidence, ownership, destination and decisions never post", async t => {
  let current;
  const mock=t.mock.method(globalThis,"fetch",async () => Response.json(current));
  for (current of [
    {reports:[]},
    {...data,taskLinks:{}},
    ...[{window:"28d"},{actions:[{...action,url:null}]},{actions:[{...action,reason:"new"}]},
      {decisions:{[action.id]:{decision:"observe",note:"new"}}}].map(change=>({reports:[{...report,...change}]})),
  ]) await assert.rejects(save,/已更新/);
  assert.equal(mock.mock.callCount(),6);
});
test("optimistic conflicts and missing receipt never indicate completion",async t => {
  let status=409;
  t.mock.method(globalThis,"fetch",async (_,opts)=>Response.json(data,{status:opts.method?status:200}));
  await assert.rejects(save,/已更新/);
  status=200;
  await assert.rejects(save,/无法确认/);
});

test("four follow-up types render their evidence and original production link without editing the production order", () => {
  for (const [group, label] of Object.entries({ growth:"增长与下跌", delivery:"多语交付", models:"模型验收", hotfix:"热点验收" })) {
    detail = { task:{ ...task, loopWork:{ group, signals:[signal] }, title:"测试", acceptanceCriteria:["验收说明"] } };
    const html=renderToStaticMarkup(React.createElement(WorkTaskPage, { taskId:task.id, listHref:"/work" }));
    for (const text of [label,"-12%","验收说明","保存跟进","/work/source-1",report.id]) assert.ok(html.includes(text),text);
    assert.doesNotMatch(html,/删除任务|审核任务/);
  }
});

function list(query) {
  listQuery = new URLSearchParams(query);
  const html = renderToStaticMarkup(React.createElement(SeoWorkWorkspace));
  return { html, params:listRequest };
}
test("work drill-down selects the keyword library with one current page and accessible follow-up controls", () => {
  const {html,params} = list("");
  assert.match(html,/href="\/library"[^>]*aria-current="page"[^>]*>[\s\S]*?>总词库<\/span>/);
  assert.equal(html.match(/aria-current="page"/g).length, 1);
  assert.match(html,/aria-label="打开主导航"/);
  assert.equal(html.match(/aria-controls="work-list-results"/g).length, 4);
  assert.match(html,/id="work-list-results"/);
  assert.equal(params.get("range"),"week");
});
test("shortcuts include next-week reviews by default even with inherited content filters", () => {
  for (const type of ["growth","delivery","models","hotfix"]) {
    const {html,params} = list("taskType="+type+"&language=en&business=GPU&site=flatkey.ai&q=cost&status=completed");
    for (const [key,value] of Object.entries({taskType:type,range:"all",language:"all",business:"all",
      site:"flatkey.ai",q:"cost",status:"completed",operational:"1",workList:"1"})) assert.equal(params.get(key),value);
    assert.match(html,/全部日期/);
    assert.equal(html.match(/aria-pressed="true"/g).length,1);
  }
  const content = list("taskType=blog-create&language=en&business=GPU");
  assert.equal(content.params.get("range"),"week");
  assert.equal(content.params.get("business"),"GPU");
  assert.equal(content.params.get("language"),"en");
});
test("explicit date selections and the legacy next-week link survive follow-up filtering", () => {
  for (const range of ["all","week","month","nextWeek"]) {
    assert.equal(list("taskType=delivery&range="+range).params.get("range"),range);
  }
  assert.equal(list("taskType=models&week=next").params.get("range"),"nextWeek");
  const {html,params} = list("taskType=growth&range=custom&rangeStart=2026-12-11&rangeEnd=2026-12-17");
  assert.match(html,/2026-12-11 — 2026-12-17/);
  assert.equal(params.get("range"),"custom");
  assert.equal(params.get("rangeStart"),"2026-12-11");
  assert.equal(params.get("rangeEnd"),"2026-12-17");
});

test("the full task page never offers a planned destination as a live page or a preview",()=>{
  const pageUrl="https://flatkey.ai/blog/uncensored-llm-api";
  const order={id:"assigned",siteDomain:"flatkey.ai",kind:"blog",pageType:"blog",keyword:"uncensored llm api",pageUrl,
    title:"API",country:"US",language:"en",status:"ready",dueAt:"2026-12-22T14:15:00+08:00",dependencies:[],
    evidence:[{label:"target",url:pageUrl+"#section"}],nextAction:"Legacy instruction",acceptanceCriteria:["Legacy check"],
    artifactUrl:pageUrl+"?preview=1",brief:{plan:"Legacy plan",reason:"Verified need"}};
  const show=(patch={},publications=[])=>{
    detail={task:{...order,...patch},dependencies:[],approvals:[],publications,optimizations:[]};
    return renderToStaticMarkup(React.createElement(WorkTaskPage,{taskId:order.id,listHref:"/work"}));
  };
  const receipt={taskId:order.id,siteDomain:"flatkey.ai",pageUrl,status:"verified",publishedAt:"2026-06-01T00:00Z"};
  for(const change of [{pageUrl:"https://flatkey.ai/models/example"},{taskId:"other"},{status:"draft"},{publishedAt:"2999-12-01T00:00Z"}]) {
    const html=show({},[{...receipt,...change}]);
    assert.ok(html.includes("计划页 · 尚未验收"));
    assert.match(html,/博客逐单核验后发布.*当前排期.*独立审核.*至少 90 分.*正式 CMS.*桌面端和移动端.*站点地图/);
    assert.doesNotMatch(html,/仅制稿|等待发布指令|先提交测试预览/);
    assert.ok(html.includes("Verified need"));
    assert.ok(!html.includes('href="'+pageUrl));
    assert.doesNotMatch(html,/查看已上线页面数据/);
    assert.match(html,/<details[^>]*><summary>原单方案与验收要求（历史记录）<\/summary>[^]*?Legacy check<\/li><\/ul><\/details>/);
    assert.match(html,/<summary>原始执行指令（历史记录）<\/summary>[^]*?Legacy instruction/);
  }
  const preview="https://staging-website.flatkey.ai/blog/uncensored-llm-api";
  assert.ok(show({artifactUrl:preview}).includes('href="'+preview+'"'));
  for(const html of [show({},[receipt]),show({status:"verified"}),show({kind:"optimization"}),show({siteDomain:"other.ai"})]) {
    assert.ok(html.includes('href="'+pageUrl+'"'));
    assert.ok(html.includes("查看已上线页面数据"));
    assert.doesNotMatch(html,/计划页 · 尚未验收/);
  }
  const tool=show({kind:"landing",pageType:"tool",pageUrl:"https://flatkey.ai/tools/budget",artifactUrl:null,evidence:[]});
  assert.match(tool,/先提交测试预览/);
  assert.match(tool,/官网预发布环境.*用户对该版本的批准/);
  assert.doesNotMatch(tool,/博客逐单核验后发布/);
  for (const [country,language,prefix] of [["US","en-US",""],["BR","pt-BR","/pt"],["ES","es-ES","/es"]]) {
    const changes={kind:"optimization",country,language,pageUrl:"https://flatkey.ai"+prefix+"/blog/refresh"};
    assert.match(show(changes),/博客逐单核验后发布/);
    assert.doesNotMatch(show({...changes,status:"verified"}),/博客逐单核验后发布/);
  }
  assert.match(show({country:"JP",language:"ja",pageUrl:"https://flatkey.ai/ja/blog/example"}),/归档语种博客只读/);
  assert.match(show({language:"pt-BR"}),/核实前暂停发布/);
  assert.doesNotMatch(show({siteDomain:"other.ai"}),/博客逐单核验后发布/);
  const cancelled=show({title:"【用户已取消】巴西葡语产品页",kind:"landing",pageType:"tool",status:"review_pending",dueAt:"2026-12-04T11:45:00+08:00"});
  assert.match(cancelled,/用户已取消，原单和交付记录保留供查阅/);
  assert.doesNotMatch(cancelled,/先提交测试预览|博客逐单核验后发布|提交验收/);
  assert.doesNotMatch(tool,/href="https:\/\/flatkey.ai\/tools\/budget|查看已上线页面数据|仅制稿/);
});
