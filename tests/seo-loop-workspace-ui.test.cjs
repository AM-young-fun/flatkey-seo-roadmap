const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
require("./register-ui-modules.cjs");

let query, payload;
const buttons = [];
const original = Module._load;
Module._load = function (name, parent, ...args) {
  if (name === "next/navigation") return { useSearchParams: () => query };
  if (name === "@/components/AppLink") return { __esModule: true, default: ({prefetch: _prefetch, ...props}) => React.createElement("a",props) };
  if (name.endsWith(".module.css")) return new Proxy({}, { get: (_, key) => key === "__esModule" ? false : String(key) });
  const real = original.call(this, name, parent, ...args);
  if (!parent?.filename.endsWith("/LoopWorkspace.tsx")) return real;
  if (name === "react") return { ...real, useState: initial => real.useState(initial === null ? payload : initial) };
  if (name === "react/jsx-runtime") {
    const capture = method => (type, props, key) => {
      if (type === "button") buttons.push(props);
      return real[method](type, props, key);
    };
    return { ...real, jsx: capture("jsx"), jsxs: capture("jsxs") };
  }
  return real;
};
const { LoopWorkspace } = require("../src/components/LoopWorkspace.tsx");
Module._load = original;

const home = "https://flatkey.ai/";
const reports = Array.from({ length:13 }, (_,i) => ({
  id:"seo-loop-202612" + (16-i).toString().padStart(2,"0"), day:"2026-12-16", version:1,
  title:"测试回执 " + (i+1), read:false, summary:"观察中", sections:[], actions:[], decisions:{},
}));
function render(params, data) {
  buttons.length = 0;
  query = new URLSearchParams(params);
  payload = data && { full:params.view === "rankings", data:{ reports:data, unread:data.length } };
  return renderToStaticMarkup(React.createElement(LoopWorkspace));
}

test("same-page ranking and follow-up links use an exact URL even for the home page", () => {
  const urls = [home, home+"tools/"];
  const rankings = urls.map((url,i) => ({ url, keyword:i?"tool query":"home query", market:"US", rank:i?5:null, source:i?"SERP":"GSC" }));
  const actions = urls.map((url,i) => ({ url, id:String(i), title:i?"工具跟进":"首页跟进", kind:"复查" }));
  const data = [{ ...reports[0], rankings, actions }];
  const ranking = render({view:"rankings",pageUrl:home}, data);
  assert.match(ranking,/home query/);
  assert.match(ranking,/0 个实查词 · 0 个排名页/);
  assert.doesNotMatch(ranking,/tool query/);
  assert.match(ranking,/查看全部/);
  const work = render({view:"work",pageUrl:home}, data);
  assert.match(work,/首页跟进/);
  assert.doesNotMatch(work,/工具跟进/);
  assert.match(render({view:"rankings",q:"query"}, data),/home query[\s\S]*tool query/);
});

test("expanding an inbox entry and paging are independent of team read receipts", async t => {
  const request = t.mock.method(globalThis, "fetch", () => { throw Error("Unexpected network write"); });
  const html = render({view:"inbox"}, reports);
  assert.match(html,/1 \/ 2/);
  assert.doesNotMatch(html,/测试回执 13/);
  assert.match(html,/aria-label="标为已读 测试回执 1"/);
  await buttons.find(b => b["aria-expanded"] === false).onClick();
  await buttons.find(b => b["aria-label"] === "下一页").onClick();
  assert.equal(request.mock.callCount(),0);
});

test("rules are available offline and data views use the loading skeleton", () => {
  const rules = render({view:"rules"}, null);
  assert.match(rules,/制作与复查规则/);
  assert.doesNotMatch(rules,/刷新结果|data-page-loading/);
  assert.match(render({view:"work"}, null),/data-page-loading="local"/);
});

test("follow-ups can be narrowed to ranking evidence even with many locale tasks", () => {
  const actions = [{ id:"one", title:"首页跟进", kind:"点击下滑" }];
  const copies = [{ id:"two", title:"翻译复查", kind:"多语交付" }];
  const html = render({view:"work"}, [{...reports[0], actions}, {...reports[0],id:reports[0].id+"-locales",actions:copies}]);
  assert.match(html, /排名与流量 · 1 项/);
  assert.match(html, /多语言交付 · 1 项/);
  assert.match(html, /按事项/);
});
