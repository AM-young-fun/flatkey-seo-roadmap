"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
require("./register-ui-modules.cjs");
require.extensions[".css"] = module => { module.exports = {}; };
const { DailySeoWorkItems } = require("../src/components/DailySeoWorkItems.tsx");
const { cadenceInLA } = require("../src/lib/reporting-clock.ts");
const { flowTabs } = require("../src/lib/backlink-flow.ts");

const render = props => renderToStaticMarkup(createElement(DailySeoWorkItems, props));
function catalog(html) {
  const rows = html.matchAll(/<li><h3>([^<]+)<\/h3><span>([^<]+)<\/span><p>([^<]+)<\/p><\/li>/g);
  return new Map(Array.from(rows, ([, name, slot, text]) => [name, { slot, text }]));
}
const rows = catalog(render({}));

test("the six updated items retain the original slots and remain informational when paused", () => {
  assert.equal(rows.size, 44);
  const paused = render({ checkedDay: "2026-12-25", jobs: [{ label: "素材发现", status: "paused" }] });
  assert.match(paused, /已暂停1项，包括素材发现/);
  assert.deepEqual(catalog(paused), rows);
  assert.doesNotMatch(paused, /<button|<form|<a /);
  for (const name of ["PageSpeed 性能检查", "DataForSEO 排名覆盖", "集群站点免费冷启动", "外链回复核对"]) {
    assert.equal(rows.get(name).slot, cadenceInLA("每天 11:00"));
  }
  assert.equal(rows.get("工具研究与页面制作").slot, cadenceInLA("工作日 10:15、12:15、16:15、20:15"));
  assert.equal(rows.get("Prompt 导入预检").slot, cadenceInLA("工作日 10:30"));
});

test("tool languages and PageSpeed coverage keep production limits separate from monitoring", () => {
  const tool = rows.get("工具研究与页面制作").text;
  assert.match(tool, /工作日最多.*1 个工具的 1 种语言页面.*每周最多新增 2 个独立工具/);
  assert.match(tool, /研究和监测.*十种语言.*页头只列当前页面可用的语言/);
  const speed = rows.get("PageSpeed 性能检查").text;
  assert.match(speed, /手机和桌面.*导航.*公开二级及更深层页面.*每页所有可用语种/);
  assert.match(speed, /首页只监测，不改动/);
  assert.match(speed, /诊断.*修复.*回归.*发布.*复测.*失败.*恢复/);
});

test("the six outreach tabs, rates and directory evidence stay distinct", () => {
  const outreach = rows.get("外链回复核对").text;
  assert.ok(outreach.includes(Object.values(flowTabs).join("、")));
  assert.match(outreach, /发布方去重.*确认送达.*为分母.*人工回复率须高于 10%/);
  assert.match(outreach, /上线成功率.*通过验收.*自动回复.*退信.*送达待核/);
  const cold = rows.get("集群站点免费冷启动").text;
  assert.match(cold, /六站.*Flatkey.*审报价.*其他五站.*免费.*不交换链接或徽章.*不自动投稿或付款/);
  assert.match(cold, /SubmitDirs.*已付金额.*承诺数量.*逐项报告.*去重未完成.*交付量待核/);
});

test("the paid rank check and create-only Prompt import keep their pauses", () => {
  const ranks = rows.get("DataForSEO 排名覆盖").text;
  assert.match(ranks, /14 天.*起算日.*期次 ID.*国家.*语种.*保持暂停.*不发起付费请求/);
  const prompt = rows.get("Prompt 导入预检").text;
  assert.match(prompt, /来源.*使用许可.*版本.*十种语言.*缺少凭证.*停止导入/);
  assert.match(prompt, /仅允许新增.*禁止覆盖.*保持暂停.*不自动导入/);
});
