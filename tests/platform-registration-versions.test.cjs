"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createHash}=require("node:crypto");
const {enrich}=require("../scripts/seo-loop/platform-receipts.cjs");

const day="2025-08-10";
const markets=["US","ES","BR","JP"].map(market=>({market,users:1,events:2}));
function report(start,end,observedAt="2025-08-10T04:00:00Z"){
  return {schema:"browser-ga4-registrations-v1",source:"Google Analytics 4 browser UI",
    property:"541304395",timeZone:"America/Los_Angeles",start,end,observedAt,
    channel:"^Organic Search$",host:"^(www\\.|console\\.)?flatkey\\.ai$",event:"^(sign_up|sign_up_success)$",
    reportedEvent:"sign_up_success",availablePercent:100,events:8,users:4,markets,
    days:markets.map(row=>({...row,date:"2025-08-05"}))};
}
function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"flatkey-registration-versions-"));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const folder=path.join(base,"browser-ga4"),root=path.join(base,"data");
  fs.mkdirSync(folder);fs.mkdirSync(root);
  const previous=report("2025-08-01","2025-08-07"),current=report("2025-08-02","2025-08-08");
  const original=path.join(folder,day+"-registration.json");
  fs.writeFileSync(original,JSON.stringify(previous));
  const save=(record,stamp=day)=>{
    const bytes=JSON.stringify(record);
    const file=path.join(folder,stamp+"-registration-"+createHash("sha256").update(bytes).digest("hex")+".json");
    fs.writeFileSync(file,bytes,{flag:"wx"});
    return file;
  };
  const load=cutoff=>{
    const knowledge={sourceDay:day,cutoff,status:"partial",releaseAllowed:false};
    enrich({knowledge},root,day);
    return knowledge.browserGa4;
  };
  return {load,save,previous,current,original};
}
test("same-day rolling windows and explicit zeros are versioned without changing the original",t=>{
  const {load,save,previous,current,original}=fixture(t);
  const extra={...previous,days:[...previous.days,{market:"ES",date:previous.end,events:0,users:0}]};
  save(extra); save(current);
  save({...current,observedAt:"2025-08-11T05:00:00Z"},"2025-08-11");
  assert.deepEqual(load(previous.end),extra);
  assert.deepEqual(load(current.end),current);
  assert.equal(load("2025-08-06"),undefined);
  assert.equal(fs.readFileSync(original,"utf8"),JSON.stringify(previous));
});
test("reject a tampered, misdated or symlinked browser receipt",t=>{
  const {load,save,current,original}=fixture(t);
  const file=save(current);
  fs.writeFileSync(file,JSON.stringify(current)+" ");
  assert.throws(()=>load(current.end),/invalid_browser_registrations/);
  fs.unlinkSync(file);
  fs.symlinkSync(original,file);
  assert.throws(()=>load(current.end),/invalid_source/);
  fs.unlinkSync(file);
  save({...current,observedAt:"2025-08-11T01:00:00Z"});
  assert.throws(()=>load(current.end),/invalid_browser_registrations/);
});
test("incompatible captures of the same period remain unresolved",t=>{
  const {load,save,previous}=fixture(t);
  const days=previous.days.map(row=>({...row,date:"2025-08-04"}));
  save({...previous,days});
  assert.throws(()=>load(previous.end),/conflicting_browser_registrations/);
});
