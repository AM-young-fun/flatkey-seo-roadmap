require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");
const Module = require("node:module");
const original = Module._load;
let cached;
Module._load = function(name, parent, ...args) {
  if (name === "next/navigation") return {useSearchParams:()=>new URLSearchParams("view=scope")};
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
Module._load = original;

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

test("the scope distinguishes Google supplements by source and Beijing capture date", () => {
  const period = "2026-12-01";
  const serp = {
    source:"google-free",period,checkedAt:"2026-12-04T18:00:00.000Z",evidenceId:"free:test",
    pages:Array.from({length:10},(_,i)=>({position:i+1,url:"https://rival.org/page/"+i})),
  };
  cached = {version:1, book:{items:[]}, scope:{period,targets:[{
    market:"US",language:"en",keyword:"ai gateway",url:"https://flatkey.ai/gateway",core:true,token:false,serp,
  }]}};
  const html = render(React.createElement(BacklinkWorkspace,{taskId:""}));
  assert.match(html,/Google 免费补查 · 2026-12-05/);
  assert.doesNotMatch(html,/缺完整前十回执/);
});
