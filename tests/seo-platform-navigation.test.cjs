require("./register-ui-modules.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");

const originalLoad = Module._load;
let route = "/opportunities", read = {};
Module._load = function (name, parent, ...rest) {
  if (name === "next/navigation") return { usePathname: () => route };
  if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
  if (name.endsWith("/PageHeader")) return { PageHeader: () => React.createElement("header") };
  if (name === "./GrowthGoalSummary") return { GrowthDirectionReview: () => null };
  if (name === "./useSeoAnalytics") return { useSeoRead: () => read };
  if (name === "./AppLink") return { __esModule: true, default: "a" };
  if (name === "./UiSelect") return { UiSelect: () => React.createElement("select") };
  if (name === "./SeoAnchor") return { SeoAnchor: "a" };
  return originalLoad.call(this, name, parent, ...rest);
};
const ErrorPage = require("../src/app/error.tsx").default;
const { RouteLoading } = require("../src/components/RouteLoading.tsx");
const { ConfirmedKeywordTargets } = require("../src/components/ConfirmedKeywordTargets.tsx");
Module._load = originalLoad;

test("resource failures allow a full reload without a broken segment retry or an automatic loop", () => {
  const page = message => render(React.createElement(ErrorPage, { error: new Error(message), reset() {} }));
  assert.match(page("Render error"), /<header.*重试.*重新加载页面.*返回总览/);
  for (const message of ["Failed to load chunk /_next/assets", "Loading chunk 232 failed", "Failed to fetch dynamically imported module"]) {
    assert.match(page(message), /页面资源.*重新加载页面.*返回总览/);
    assert.doesNotMatch(page(message), /重试/);
  }
  route = "/login";
  assert.doesNotMatch(page("Loading chunk"), /<header|返回总览/);
  assert.doesNotMatch(render(React.createElement(RouteLoading)), /<header/);
  route = "/opportunities";
});

test("confirmed targets retain controls on first read and block stale actions during a page change", () => {
  const view = () => render(React.createElement(ConfirmedKeywordTargets, { initial: {site: "all", language: "all", search: ""} }));
  assert.match(view(), /<header.*每周计划.*搜索关键词.*正在读取目标词/);
  read = { previousData: { pagination:{page:1, total:60, pageCount:2}, markets:[], sites:[], incomplete:[], rows:[] } };
  assert.match(view(), /正在更新目标词.*inert="".*下一页/);
  read = { error: "网络异常" };
  assert.match(view(), /role="alert".*网络异常.*重试/);
  assert.doesNotMatch(view(), /当前筛选没有/);
});
