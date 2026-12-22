const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {createHash} = require("node:crypto");
const {gzipSync} = require("node:zlib");
require("./register-ui-modules.cjs");
const {validRegistrations} = require("../scripts/lib/ga4-browser-registrations.cjs");
const {enrich,landingGaps} = require("../scripts/seo-loop/platform-receipts.cjs");
const {parsePlatformPanel} = require("../src/lib/platform-snapshot.ts");
const {decodePanels} = require("../src/lib/services/platform-store.ts");
const end = "2025-08-07", observedAt = "2025-08-09T18:00:00Z";
function report() {
  const markets = ["US","ES","BR","JP"].map(market => ({market,events:3,users:2}));
  return {
    schema:"browser-ga4-registrations-v1",source:"Google Analytics 4 browser UI",
    property:"541304395",timeZone:"America/Los_Angeles",start:"2025-08-01",end,observedAt,
    channel:"^Organic Search$",host:"^(www\\.|console\\.)?flatkey\\.ai$",event:"^(sign_up|sign_up_success)$",
    reportedEvent:"sign_up_success",availablePercent:100,events:12,users:7,markets,
    days:markets.flatMap(({market})=>[
      {market,date:"2025-08-02",events:2,users:2},
      {market,date:"2025-08-04",events:1,users:1},
      {market,date:end,events:0,users:0},
    ]),
  };
}
const knowledge = () => ({kind:"knowledge",version:"test-v1",sourceDay:"2025-08-09",
  checkedAt:"2025-08-09T06:00:00Z",cutoff:end,status:"partial",releaseAllowed:false,markets:[],stats:{},
  rules:{rules:[{id:"ga4-page-registrations",label:"GA4",status:"partial",actual:end,gaps:[]}]}});
test("accept distinct users across days and countries, reject invalid scopes, future, duplicate and private data",()=>{
  const doc = report();
  assert.ok(validRegistrations(doc));
  assert.ok(!validRegistrations(doc, Date.parse(observedAt)-1));
  for(const alter of [
    d=>d.source="API",d=>d.property="other",d=>d.host=".*",d=>d.channel=".*",d=>d.event=".*",
    d=>d.availablePercent=90,d=>d.timeZone="UTC",d=>d.start="2025-08-02",
    d=>d.observedAt="2025-08-08T05:00:00Z",d=>d.observedAt="2025-02-30T00:00:00Z",
    d=>d.markets[0].market="GB",d=>d.markets[1].market="US",d=>d.days.push({...d.days[0]}),
    d=>d.days[0].date="2025-07-31",d=>d.days[0].events=1,d=>d.days[0].users=-1,
    d=>d.markets[0].users=1,d=>d.users=9,d=>d.events=13,d=>d.users=1.5,d=>d.days[0].extra=true,
  ]) {
    const invalid=report(); alter(invalid);
    assert.equal(validRegistrations(invalid),false,alter.toString());
    assert.equal(parsePlatformPanel({...knowledge(),browserGa4:invalid},"knowledge"),null);
  }
  assert.equal(parsePlatformPanel({...knowledge(),cutoff:"2025-08-06",browserGa4:doc},"knowledge"),null);
  assert.ok(parsePlatformPanel(knowledge(),"knowledge"));
});
test("read only the dated browser receipt and the matching attribution rule, with no imputed days",t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"ga4-panel-"));
  t.after(()=>fs.rmSync(base,{force:true,recursive:true}));
  const root=path.join(base,"data"), folder=path.join(base,"browser-ga4");
  fs.mkdirSync(path.join(root,"2025-08-09"),{recursive:true});fs.mkdirSync(folder);
  const source={status:"partial",actual:end,reasons:["unverified-landing-host"],
    gaps:[["US",end],["all",end],["US","2025-08-01"]]};
  const panel=knowledge(), data={knowledge:panel};
  const snapshot={day:panel.sourceDay,version:panel.version,cutoff:end,releaseAllowed:false,sources:{"ga4-page-registrations":source}};
  fs.writeFileSync(path.join(root,panel.sourceDay,"knowledge-snapshot.json"),JSON.stringify(snapshot));
  const file=path.join(folder,"2025-08-10-registration.json");
  fs.writeFileSync(file,JSON.stringify(report()));
  enrich(data,root,panel.sourceDay);
  assert.equal(panel.browserGa4,undefined);
  assert.deepEqual(panel.rules.rules[0].gaps,[
    {scope:"ga4-pages:US",status:"partial",dates:["2025-08-01",end]},
    {scope:"ga4-pages:all",status:"partial",dates:[end]},
  ]);
  enrich(data,root,"2025-08-10");enrich(data,root,"2025-08-10");
  assert.deepEqual(panel.browserGa4,report());
  assert.equal(panel.rules.rules[0].status,"partial"); assert.equal(panel.sourceDay,"2025-08-09");
  assert.deepEqual(landingGaps({...source,actual:"2025-08-05"},end),[]);
  assert.throws(()=>landingGaps({...source,gaps:[["US","2025-07-30"]]},end),/invalid_landing_gap/);
  fs.writeFileSync(file,JSON.stringify({...report(),observedAt:"2025-08-08T17:00:00Z"}));
  assert.throws(()=>enrich(data,root,"2025-08-10"),/invalid_browser_registrations/);
});
test("production decoder accepts dated evidence without changing the panel source time and rejects evidence after generation",()=>{
  const k={...knowledge(),browserGa4:report()};
  const {version,sourceDay,checkedAt,status}=k;
  const shared={version,sourceDay,checkedAt,status,releaseAllowed:false,stats:{}};
  const panels={knowledge:k,retirements:{...shared,kind:"retirements",rows:[]},
    competitors:{...shared,kind:"competitors",sources:[],opportunities:[]}};
  const manifest={version:"platform-v3",day:"2025-08-10",generatedAt:observedAt,panels:{},failures:[],releaseAllowed:false};
  for(const [name,p] of Object.entries(panels)) manifest.panels[name]={version,sourceDay,checkedAt,status,
    hash:createHash("sha256").update(JSON.stringify(p)).digest("hex")};
  const decode=()=>decodePanels(gzipSync(JSON.stringify({manifest,panels})),new Date("2025-08-11T00:00:00Z"));
  assert.deepEqual(decode().panels.knowledge,k);
  manifest.generatedAt="2025-08-09T17:59:59Z";
  assert.throws(decode,/snapshot_mismatch/);
});
test("the rules tab shows report totals, explicit zero, missing dates, grouped gaps and legacy text",()=>{
  require.extensions[".css"]=m=>{m.exports={};};
  const {Knowledge}=require("../src/components/PlatformKnowledgePage.tsx");
  const {createElement}=require("react");
  const {renderToStaticMarkup}=require("react-dom/server");
  const data={...knowledge(),browserGa4:report()};
  data.rules.rules[0].gaps=["legacy",{scope:"ga4-pages:ES",status:"partial",dates:[end]}];
  const render=tab=>renderToStaticMarkup(createElement(Knowledge,{data,initial:{tab}}));
  const html=render("rules");
  for(const term of ["注册事件数","独立用户数","12 / 28","<b>7</b>","<b>12</b>","0 / 0","—","ga4-pages:ES","legacy",end,"落地页主机名尚未核实"])assert.ok(html.includes(term),term);
  assert.equal((html.match(/data-label="US">—/g)||[]).length,4);
  assert.doesNotMatch(render("brand"),/ga4-pages:ES|注册事件数/);
  delete data.browserGa4;
  assert.doesNotMatch(render("rules"),/注册事件数/);
});
