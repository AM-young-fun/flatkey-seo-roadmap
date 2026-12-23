const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto"), fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {validMarketPages}=require("../scripts/lib/gsc-market-pages.cjs");
const {enrich}=require("../scripts/seo-loop/platform-receipts.cjs");
require("./register-ui-modules.cjs");
const {parsePlatformPanel}=require("../src/lib/platform-snapshot.ts");
const stamp="2025-09-10T01:02:00.000Z", start="2025-09-01", end="2025-09-07";
const report=()=>({schema:"browser-gsc-market-v1",source:"Google Search Console browser UI",
  property:"sc-domain:flatkey.ai",type:"Web",start,end,verifiedAt:stamp,
  days:["US","ES","BR","JP"].flatMap(market=>Array.from({length:7},(_,i)=>({
    market,date:"2025-09-0"+(i+1),observedAt:stamp,visibleRows:12,
    site:[8,101],pageView:[i===2?0:5,55],officialByPage:i<2?[5,55]:[8,106],
  })))});
const base={kind:"knowledge",status:"partial",final:end,sourceDay:"2025-09-09",releaseAllowed:false};
test("market pages require all country days, independent metrics, an exact property and closed dates",()=>{
  assert.ok(validMarketPages(report()));
  assert.ok(parsePlatformPanel({...base,browserGscPages:report()},"knowledge"));
  assert.ok(!validMarketPages(report(),Date.parse(stamp)-1));
  assert.equal(parsePlatformPanel({...base,final:"2025-09-06",browserGscPages:report()},"knowledge"),null);
  for(const edit of [
    p=>p.type="Image",p=>p.source="unknown",p=>p.property="sc-domain:example.com",p=>p.end="2025-09-09",
    p=>p.days.pop(),p=>p.days[0].market="GB",p=>p.days[0].date=p.days[1].date,p=>p.days[0].site=[1,null],
    p=>p.days[0].officialByPage=[1,2],p=>p.days[0].pageView=[1,2,3],p=>p.days[1].visibleRows=1000,
    p=>p.days[1].visibleRows=0,p=>p.days[0].observedAt="2025-09-08T00:02:00.000Z",
    p=>p.days[0].observedAt="2025-09-11T00:00:00.000Z",p=>p.days[0].raw="private",
  ]) {
    const doc=report();edit(doc);assert.equal(validMarketPages(doc),false,edit.toString());
    assert.equal(parsePlatformPanel({...base,browserGscPages:doc},"knowledge"),null);
  }
});
test("reject changed receipts and omit private files, unverified reports and future dates",t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"market-display-"));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const root=path.join(tmp,"data"),day="2025-09-10",dir=path.join(tmp,"browser-gsc-markets",day);
  fs.mkdirSync(root);fs.mkdirSync(dir,{recursive:true});
  const write=(name,data)=>{
    const bytes=JSON.stringify(data);
    fs.writeFileSync(path.join(dir,name),bytes);
    return crypto.createHash("sha256").update(bytes).digest("hex");
  };
  const input=report(),{property,source,type,verifiedAt}=input;
  const hashes={rows:"a".repeat(64),indicators:"b".repeat(64)},archiveHash="c".repeat(64);
  const screenHash=write("visible.json",{hashes,start,end,source,type,site:property,releaseAllowed:false});
  const doc={schema:"verified-browser-market-pages-v1",property,source,start,end,verifiedAt,screenHash,archiveHash,
    listDigest:hashes.rows,summaryDigest:hashes.indicators,matched:28,siteRows:336,releaseAllowed:false,
    records:input.days.map(d=>({...d,rowsHash:"f".repeat(64),archived:{path:"secret"}}))};
  const matchesSha256=write("matches.json",doc), panels={knowledge:{...base}};
  enrich(panels,root,day);assert.equal(panels.knowledge.browserGscPages,undefined);
  write("accepted.json",{schema:"browser-market-acceptance-v1",approval:"read-only",matchesSha256,sourceSha256:screenHash,archiveSha256:archiveHash});
  enrich(panels,root,"2025-09-09");assert.equal(panels.knowledge.browserGscPages,undefined);
  enrich(panels,root,day);assert.deepEqual(panels.knowledge,{...base,browserGscPages:input});
  doc.records[0].site[0]++;write("matches.json",doc);
  assert.throws(()=>enrich(panels,root,day),/invalid_page_proof/);
});
test("market table sums daily visible rows only and keeps the byPage control separate from the chart",()=>{
  require.extensions[".css"]=m=>{m.exports={};};
  const {Knowledge}=require("../src/components/PlatformKnowledgePage.tsx");
  const {createElement}=require("react"),{renderToStaticMarkup}=require("react-dom/server");
  const data={...base,browserGscPages:report()};
  const render=()=>renderToStaticMarkup(createElement(Knowledge,{data,initial:{tab:"rules"}}));
  const html=render();
  for(const label of ["点击/展示均一致天数","56 / 707","50 / 640","30 / 385","2 / 7","0 / 55","2025-09-07"])
    assert.ok(html.includes(label),label);
  delete data.browserGscPages;
  assert.doesNotMatch(render(),/点击\/展示均一致天数/);
});

test("a rolling report keeps the six overlapping days verbatim and rejects gaps or duplicates",()=>{
  const {roll}=require("../scripts/seo-loop/market-page-day.cjs");
  const before=report(),date="2025-09-08";
  const proof={day:"2025-09-10",date,verifiedAt:stamp,releaseAllowed:false,
    days:before.days.filter(d=>d.date===end).map(d=>({...d,date}))};
  const after=roll(before,proof);
  assert.equal(after.end,date);
  assert.equal(after.start,"2025-09-02");
  assert.deepEqual(after.days.slice(0,24),before.days.filter(d=>d.date!==start));
  assert.throws(()=>roll(before,{...proof,days:proof.days.slice(1)}));
  assert.throws(()=>roll(before,{...proof,days:proof.days.map(()=>proof.days[0])}));
  assert.throws(()=>roll(before,{...proof,date:"2025-09-09"}));
});
