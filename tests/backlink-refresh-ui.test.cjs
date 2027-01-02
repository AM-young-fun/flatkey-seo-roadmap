require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");
const Module = require("node:module");
const original = Module._load;
let cached;
let query = "view=scope";
Module._load = function(name, parent, ...args) {
  if (name === "next/navigation") return {useSearchParams:()=>new URLSearchParams(query)};
  if (name === "react" && parent?.filename.endsWith("/BacklinkWorkspace.tsx")) {
    return {...React, useState: initial => {
      if (initial !== undefined || !cached) return React.useState(initial);
      const data=cached;
      cached=undefined;
      return React.useState(data);
    }};
  }
  if (name === "./PageHeader") return {PageHeader:() => null};
  if (name === "./BacklinkDetail") return {};
  if (name === "./UiSelect") return {UiSelect: () => null};
  if (name === "./SeoAnchor") return {SeoAnchor:"a"};
  if (name === "antd") return {Drawer: () => null, Modal: () => null, Input: props => React.createElement("input",{"aria-label":props["aria-label"]})};
  if (name.endsWith(".module.css")) return {__esModule:true,default:{}};
  return original.call(this,name,parent,...args);
};
const { BacklinkWorkspace } = require("../src/components/BacklinkWorkspace.tsx");
const { saveBacklinkOnce } = require("../src/lib/backlink-receipts.ts");
Module._load = original;

test("an unknown ledger response makes one read, never a second write or an inferred success", async()=>{
  for (const unavailable of [false,true]) {
    const operations=[];
    const result=await saveBacklinkOnce(async()=>{
      operations.push("POST");
      throw new TypeError("acknowledgement lost");
    },async()=>{
      operations.push("GET");
      if(unavailable)throw Error("unavailable");
      return {version:12};
    },false);
    assert.deepEqual(operations,["POST","GET"]);
    assert.equal(result.sent,undefined);
    assert.equal(result.checked?.version,unavailable ? undefined : 12);
  }
  let reads=0;
  const send=async()=>({version:12});
  const check=async()=>({version:13,reads:++reads});
  assert.equal((await saveBacklinkOnce(send,check,false)).checked.version,12);
  assert.equal((await saveBacklinkOnce(send,check,true)).checked.version,13);
  assert.equal(reads,1);
});

test("status links filter before pagination, retain the other counts and match row badges", t => {
  t.after(()=>{query="view=scope";});
  const row = {market:"US",category:"other",channel:"editorial",stage:"contacted",history:[],
    sourceUrl:"https://test.example/a",targetUrl:"https://flatkey.ai/gateway",keyword:"gateway",expenses:[]};
  const rows = Array.from({length:12},(_,i)=>({...row,id:"r"+i,name:"Regular"+i}));
  rows.push({...row,id:"b",name:"Returned",history:[{label:"跟进",note:"2026-01-02 12:34:56 北京时间 · Test · mail-0102/bounce-3 · 找不到地址"}]},
    {...row,id:"s",name:"Submission",channel:"free",watch:{checks:[],submittedAt:"2026-12-01"}});
  function view(search) {
    query=search;
    cached={version:1,book:{items:rows}};
    return render(React.createElement(BacklinkWorkspace,{taskId:""}));
  }
  const html=view("status=bounced");
  assert.match(html,/退信 · 共 1 条/);
  assert.match(html,/收件地址不可用/);
  assert.match(html,/已联系 <b>12<\/b>/);
  assert.match(html,/已投稿 <b>1<\/b>/);
  assert.match(html,/Returned/);
  assert.doesNotMatch(html,/Regular|Submission/);
  assert.match(view("status=submitted"),/Submission/);
  assert.doesNotMatch(view("status=contacted"),/Returned|Submission|Regular10/);
  assert.match(view("view=visits&status=bounced"),/退信 · 共 0 条/);
  assert.match(view("status=constructor"),/共 14 条/);
});

test("a refreshing backlink ledger keeps read navigation and filters interactive while blocking edits", () => {
  const view = () => render(React.createElement(BacklinkWorkspace,{taskId:""}));
  assert.match(view(), /正在读取外链台账/);
  cached = {version:1, book:{items:[]}};
  const html=view();
  assert.match(html,/正在刷新台账/);
  assert.doesNotMatch(html,/\binert=/);
  assert.match(html,/aria-pressed="true">选词与范围/);
  assert.match(html,/disabled=""[^>]*>.*新增来源/);
  assert.match(html,/<fieldset disabled=""[^>]*>.*添加西语核心词.*<\/fieldset>.*aria-label="搜索目标词"/);
});

test("the scope distinguishes Google supplements by source and Los Angeles capture date", () => {
  const period = "2026-12-01";
  const serp = {
    source:"google-free",period,checkedAt:"2026-12-04T18:00:00.000Z",evidenceId:"free:test",
    pages:Array.from({length:10},(_,i)=>({position:i+1,url:"https://rival.org/page/"+i})),
  };
  cached = {version:1, book:{items:[]}, scope:{period,targets:[{
    market:"US",language:"en",keyword:"ai gateway",url:"https://flatkey.ai/gateway",core:true,token:false,serp,
  }]}};
  const html = render(React.createElement(BacklinkWorkspace,{taskId:""}));
  assert.match(html,/Google 免费补查 · 2026-12-04/);
  assert.doesNotMatch(html,/缺完整前十回执/);
});

test("the selected Beijing week, stage and exact binding show only sanitized current reply evidence",t=>{
  t.after(()=>{query="view=scope";});
  const base={market:"ES",category:"other",channel:"editorial",stage:"replied",sourceUrl:"https://sample.example/post",
    targetUrl:"https://flatkey.ai/es/blog/api",keyword:"Precio + API",expenses:[],history:[
      {at:"2026-12-18T00:01:00Z",label:"已回复",note:"private mailbox text",receipt:{
        kind:"human",receivedAt:"2026-12-17T15:59:00Z",excerpt:"EUR 10",terms:"One link",quote:"EUR 10",proof:"a".repeat(64)}}]};
  query=new URLSearchParams({view:"all",country:"ES",term:base.keyword,target:base.targetUrl,reply:"human",
    planWeek:"2026-12-11",status:"replied"}).toString();
  cached={version:1,book:{items:[{...base,id:"a",name:"Article"},{...base,id:"b",name:"Mismatch",keyword:"precio + api"}]}};
  const html=render(React.createElement(BacklinkWorkspace,{taskId:""}));
  assert.match(html,/已回复 · 共 1 条/);
  assert.match(html,/人工回复 · 2026-12-17/);
  assert.match(html,/发布方条件 · <bdi>One link/);
  assert.match(html,/编辑报价 · EUR 10/);
  assert.match(html,/待审核金额/);
  assert.match(html,/审核后再回复/);
  assert.match(html,/href="\/competitors\?q=Precio\+%2B\+API&amp;country=ES&amp;site=flatkey.ai"/);
  assert.doesNotMatch(html,/Mismatch|private mailbox|aaaaaaaaaaa/);
});
test("the ledger exposes exactly six queues, including zeros, and never credits a missing publication",t=>{
  t.after(()=>{query="view=scope";});
  const base={market:"US",category:"other",channel:"editorial",stage:"live",sourceUrl:"https://sample.example/post",
    targetUrl:"https://flatkey.ai/blog/api",keyword:"API",expenses:[],history:[]};
  const source={version:2,book:{items:[{...base,id:"a",name:"MissingReceipt"},{...base,id:"b",name:"Validated",
    publication:{date:"2026-12-15",anchor:"API",rel:"editorial",url:base.sourceUrl}},
    {...base,id:"c",name:"OptedOut",stage:"closed",history:[{at:"2026-12-17T16:00:00Z",label:"退订",note:"SECRET"}]}]}};
  function view(q){query=q;cached=source;return render(React.createElement(BacklinkWorkspace,{taskId:""}));}
  const html=view("view=all&stage=waiting&country=US");
  assert.deepEqual([...html.matchAll(/data-queue="(\w+)"[^>]*>([^<]+) <span>(\d+)<\/span>/g)].map(m=>m.slice(1)),
    [["all","全部","3"],["contact","待联系","0"],["waiting","待回复","1"],["quote","待审核金额","0"],["returned","已退回","1"],["live","已上线","1"]]);
  assert.match(html,/MissingReceipt/);assert.doesNotMatch(html,/OptedOut|Validated|SECRET/);
  assert.doesNotMatch(view("view=live"),/MissingReceipt/);
  assert.match(view("view=all&stage=returned"),/OptedOut/);
  assert.doesNotMatch(view("view=all&stage=live&country=ES"),/Validated/);
});
