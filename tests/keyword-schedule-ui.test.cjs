const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
require.extensions[".css"]=m=>{m.exports={};};
const {createElement}=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {parse}=require("next/dist/compiled/node-html-parser");
const {KeywordSchedule}=require("../src/components/KeywordSchedule.tsx");
const week="2026-12-25",asOf="2026-12-30T05:00:00Z";
const days=[25,28,29,30,31].map(n=>"2026-12-"+n);
const markets=["US","ES","BR","JP"];
const rows=days.flatMap((date,d)=>markets.flatMap((country,m)=>{
  const paired=(m+d)%2===0;
  return (paired?[0,1,2,3]:[0,1,3,4]).map(index=>({
    date,country,index,lane:index===0?"regular":index<3?"extra":"refresh",keyword:country+" "+date+" "+index,
    topic:"topic",origin:"TopicMap",note:"",stage:"proposed",
  }));
}));
const render=items=>parse(renderToStaticMarkup(createElement(KeywordSchedule,{plan:{week,asOf,rows:items}})));

test("weekly positions show keywords independently from writing and approval, with day and market filters",()=>{
  const view=render(rows);
  assert.equal(view.querySelector("strong").text,"80");
  assert.equal(view.querySelectorAll("li").length,80);
  assert.equal(view.querySelectorAll('[data-stage="proposed"]').length,80);
  assert.equal(view.querySelectorAll("section a, section form").length,0);
  const buttons=view.querySelectorAll('button[aria-pressed]');
  assert.equal(buttons.length,6);
  assert.deepEqual(buttons.slice(1).map(b=>b.querySelector("time").getAttribute("datetime")),days);
  assert.ok(buttons.slice(1).every(b=>b.text.includes("16 / 16")));
  assert.equal(view.querySelectorAll('select[aria-label="市场"] option').length,5);
  assert.deepEqual(view.querySelectorAll('select[aria-label="工作类型"] option').slice(1).map(n=>n.text),
    ["常规原创 · 20","计划热点 · 30","原页更新 · 30"]);
  assert.ok(view.querySelector('input[type="search"][aria-label]'));
  const links=view.querySelectorAll("nav a").map(a=>new URL(a.getAttribute("href").replaceAll("&amp;","&"),"https://example.org"));
  assert.ok(links.every(u=>u.pathname==="/library"&&u.searchParams.get("view")==="plan"&&u.searchParams.get("planWeek")===week));
  assert.deepEqual(links.map(u=>u.searchParams.get("writing")||u.searchParams.get("stage")),["new","refresh","preapproved","check"]);
  assert.ok(links.slice(0,2).every(u=>u.searchParams.get("when")==="week"));
});

test("blank slots stay vacant, and review, preapproval and work in progress keep their own statuses",()=>{
  const plan=rows.map((row,i)=>i===0?{...row,stage:"vacant",keyword:""}:i===1?{...row,stage:"held",note:"review"}:
    i===2?{...row,stage:"drafting"}:i===3?{...row,stage:"preapproved",target:"https://flatkey.ai/blog/test"}:row);
  const view=render(plan);
  assert.equal(view.querySelector("strong").text,"79");
  assert.equal(view.querySelectorAll('button[aria-pressed]')[1].querySelector("b").text,"15 / 16");
  assert.equal(view.querySelectorAll('[data-stage="proposed"]').length,76);
  for(const [stage,label] of Object.entries({vacant:"空位",held:"暂挂待审",drafting:"制作中",preapproved:"预审通过"}))
    assert.equal(view.querySelector('[data-stage="'+stage+'"]').text,label);
  assert.match(view.querySelector("ul").text,/https:\/\/flatkey.ai\/blog\/test/);
  assert.match(view.querySelector("ul").text,/review/);
  assert.equal(view.querySelectorAll("li a, li button").length,0);
});
