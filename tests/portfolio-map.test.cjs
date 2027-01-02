const test=require("node:test");
const assert=require("node:assert/strict");
const React=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
require("./register-ui-modules.cjs");
require.extensions[".css"]=module=>{module.exports={};};
const {PortfolioView}=require("../src/components/PortfolioView.tsx");
const {legacy,siteId}=require("../src/lib/portfolio.ts");
const {list}=require("../src/lib/services/portfolio.ts");

const monitors=["jev-llm.com","mochichatbot.com"];
const flatkey=siteId("flatkey.ai");
const link=id=>`href="/portfolio?site=${id}"`;
const db={seoWorkflowRecord:{findMany:async()=>[]}};
const read=(site,domains=legacy().map(s=>s.domain))=>list(
  {domains,manage:true,ingest:false,grants:[]},site,new Date("2027-01-02T00:00:00Z"),db
);

// Seed the fetched response and map controls for a server render. No effects run.
function render(data,{query="",status="",language="",parent="",flow=false}={}) {
  const state=[data,"","",null,false,false,query,status,language,parent,flow];
  const useState=React.useState;
  const mock=test.mock.method(React,"useState",initial=>useState(state.length?state.shift():initial));
  try {
    return renderToStaticMarkup(React.createElement(PortfolioView,{site:data.selected?.id}));
  } finally { mock.mock.restore(); }
}
const nodes=html=>[...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map(m=>m[1]);

test("Flatkey has five unique linked children, only three with an operating child role",async()=>{
  const data=await read();
  const before=structuredClone(data);
  const html=render(data);
  assert.equal(html.match(/<section /g).length,1);
  assert.doesNotMatch(html,/仅历史监测/);
  const group=html.match(/<section [^>]*aria-label="flatkey.ai"[^>]*>.*?<ul>(.*?)<\/ul>/s)[1];
  assert.equal(group.match(/<li>/g).length,5);
  assert.equal(group.match(/data-role="child"/g).length,3);
  assert.equal(group.match(/data-role="monitor"/g).length,2);
  for(const site of data.sites) assert.equal(html.split(link(site.id)).length,2,site.domain);
  for(const domain of monitors) {
    const item=group.split("</li>").find(row=>row.includes(link(siteId(domain))));
    assert.ok(item.includes(`<strong>${domain}</strong><span>卫星站</span>`));
    assert.match(item,/data-role="monitor".*data-state="monitoring">仅检测<\/span>/);
  }
  assert.deepEqual(data,before);
});

test("repeated site IDs count once while separate verified referrals remain distinct",async()=>{
  const data=await read();
  data.sites.push(...structuredClone(data.sites));
  const event={from:siteId("modelfit.cc"),to:flatkey,at:"2027-01-01T12:00:00Z"};
  data.flow.push(event,{...event,at:"2027-01-01T12:05:00Z"});
  assert.equal(nodes(render(data)).length,6);
  assert.deepEqual(nodes(render(data,{status:"monitoring"})),["flatkey.ai",...monitors]);
  assert.equal(render(data,{flow:true}).match(/ → /g).length,2);
});

test("search and native parent, status and language filters keep context and exclude other branches",async()=>{
  const data=await read();
  data.sites.push({...data.sites[0],id:"other",domain:"other.example"});
  const both=render(data,{status:"monitoring",parent:flatkey});
  assert.equal(both.match(/<select /g).length,3);
  assert.match(both,/<option value="monitoring" selected="">仅检测<\/option>/);
  assert.deepEqual(nodes(both),["flatkey.ai",...monitors]);
  assert.deepEqual(nodes(render(data,{query:"  MOCHIchAt ",parent:flatkey,status:"monitoring"})),["flatkey.ai",monitors[1]]);
  assert.deepEqual(nodes(render(data,{query:"仅检测"})),["flatkey.ai",...monitors]);
  assert.deepEqual(nodes(render(data,{parent:"other"})),["other.example"]);
  assert.deepEqual(nodes(render(data,{status:"monitoring",parent:"other"})),[]);
  assert.deepEqual(nodes(render(data,{status:"monitoring",language:"en"})),[]);
  assert.deepEqual(nodes(render(data,{parent:flatkey,language:"en"})),["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]);
});

test("monitor detail links back to the visible main without modifying history or granting operations",async()=>{
  for(const domain of monitors) {
    const data=await read(siteId(domain));
    const before=structuredClone(data);
    const html=render(data);
    assert.ok(html.includes(`<h1>${domain}</h1>`));
    assert.match(html,/卫星站<\/span><span [^>]*data-state="monitoring">仅检测<\/span>/);
    assert.ok(html.includes(link(flatkey)));
    assert.doesNotMatch(html,/变更主站|今日新增|<button/);
    assert.deepEqual(data,before);
    assert.equal(data.selected.role,"monitor");
    assert.equal(data.selected.parent,null);
    assert.deepEqual(data.selected.relations,[{parent:null,since:null}]);
    assert.deepEqual(data.selected.permissions,[]);
    assert.equal(data.selected.quota,null);
    assert.equal(data.selected.jobs,null);
  }
});

test("a restricted view never fabricates a hidden main or grants access to a sibling",async()=>{
  const scope=[monitors[0]];
  for(const site of [undefined,siteId(monitors[0])]) {
    const html=render(await read(site,scope));
    assert.match(html,/jev-llm\.com/);
    assert.doesNotMatch(html,/flatkey\.ai|mochichatbot\.com|仅历史监测/);
    assert.ok(!html.includes(link(flatkey)));
  }
});

test("the referral tab renders only recorded events and never synthesizes traffic from the tree",async()=>{
  const data=await read();
  assert.match(render(data,{flow:true}),/暂无数据/);
  const event={from:siteId("rackrate.org"),to:flatkey,at:"2027-01-01T12:00:00Z"};
  data.flow.push(event);
  const html=render(data,{flow:true,parent:flatkey});
  assert.equal(html.match(/ → /g).length,1);
  assert.ok(html.includes(event.at) && html.includes(link(event.from)) && html.includes(link(flatkey)));
  assert.doesNotMatch(html,/jev-llm\.com|mochichatbot\.com/);
  assert.match(render(data,{flow:true,status:"monitoring"}),/暂无数据/);
  assert.deepEqual(data.flow,[event]);
});
