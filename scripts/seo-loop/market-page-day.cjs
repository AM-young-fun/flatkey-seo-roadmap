"use strict";
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const {validDay,shift}=require("../lib/keyword-day.cjs");
const {validMarketPages}=require("../lib/gsc-market-pages.cjs");
const codes={US:"usa",ES:"esp",BR:"bra",JP:"jpn"};
const hash=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
const bj=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(new Date(t));
function check(ok){if(!ok)throw Error("invalid_market_day");}
const pair=r=>[r.clicks,r.impressions];
function pageTable(rows,field){
  check(rows.length>0&&rows.length<1000);
  const table=rows.map(r=>{
    const url=new URL(r[field]);
    check(["http:","https:"].includes(url.protocol)&&/(^|\.)flatkey\.ai$/.test(url.hostname)&&!url.username&&!url.password);
    check(pair(r).every(v=>Number.isSafeInteger(v)&&v>=0));
    return [decodeURI(r[field]),...pair(r)];
  });
  check(new Set(table.map(r=>r[0])).size===table.length);
  return JSON.stringify(table.sort((a,b)=>a[0]<b[0]?-1:1));
}
function compareDay(bytes,controls,date,day){
  const doc=JSON.parse(bytes), observedAt=new Date(doc.observedAt).toISOString();
  check(validDay(date)&&doc.schema==="flatkey-gsc-browser-single-day-pages-v1"&&doc.property==="sc-domain:flatkey.ai"&&
    doc.date===date&&doc.window.start===date&&doc.window.end===date&&doc.window.timeGranularity==="DAY"&&
    doc.breakdown==="page"&&doc.source.startsWith("Google Search Console UI export CSV")&&bj(observedAt)===day&&doc.markets.length===4);
  return Object.entries(codes).map(([market,code])=>{
    const m=doc.markets.find(r=>r.market===market), {p,site}=controls[market];
    const url=new URL(m.sourceUrl), params=url.searchParams;
    check(m.date===date&&m.countryCode===code&&m.rowCount===m.rows.length&&url.origin==="https://search.google.com"&&
      params.get("resource_id")===doc.property&&params.get("country")===code&&params.get("breakdown")==="page"&&
      ["start_date","end_date"].every(k=>params.get(k)===date.replaceAll("-",""))&&
      p.property===doc.property&&p.date===date&&["totals_mismatch","reconciled"].includes(p.completeness)&&
      pageTable(m.rows,"page")===pageTable(p.pages,"url"));
    check(pair(site).every(v=>Number.isSafeInteger(v)&&v>=0)&&pair(p.totals).every(v=>Number.isSafeInteger(v)&&v>=0));
    const pageView=[0,1].map(i=>m.rows.reduce((sum,r)=>sum+pair(r)[i],0));
    check(pageView.every((v,i)=>v===pair(m)[i]&&v<=pair(p.totals)[i]));
    return {market,date,observedAt,visibleRows:m.rowCount,site:pair(site),pageView,officialByPage:pair(p.totals)};
  });
}
function saveDay(folder,bytes,controls,date,day){
  const days=compareDay(bytes,controls,date,day);
  const record={date,day,verifiedAt:new Date().toISOString(),sourceHash:hash(bytes),
    controlHash:hash(JSON.stringify(controls)),days,releaseAllowed:false};
  const raw=Buffer.from(JSON.stringify(record));
  const dir=path.join(folder,"daily");
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(dir,date+"-"+hash(raw)+".json"),raw,{mode:0o600,flag:"wx"});
  return record;
}
function roll(report,proof){
  check(validMarketPages(report)&&proof.date===shift(report.end,1)&&proof.releaseAllowed===false&&
    proof.days.length===4&&proof.days.every(r=>r.date===proof.date&&bj(r.observedAt)===proof.day));
  const next={...report,start:shift(report.start,1),end:proof.date,verifiedAt:proof.verifiedAt,
    days:[...report.days.filter(r=>r.date!==report.start),...proof.days]};
  check(validMarketPages(next));
  return next;
}
function extend(panel,folder,day){
  const dir=path.join(folder,"daily");
  if(!fs.existsSync(dir)||!panel.browserGscPages)return;
  const files=fs.readdirSync(dir);
  while(panel.browserGscPages.end<panel.final){
    const date=shift(panel.browserGscPages.end,1);
    const selected=files.filter(f=>f.startsWith(date+"-")&&/^[0-9-]{11}[a-f0-9]{64}\.json$/.test(f));
    if(!selected.length)break;
    check(selected.length===1);
    const file=path.join(dir,selected[0]);
    check(fs.lstatSync(file).isFile());
    const bytes=fs.readFileSync(file);
    check(date+"-"+hash(bytes)+".json"===selected[0]);
    const proof=JSON.parse(bytes);
    check(validDay(proof.day)&&validDay(proof.date)&&proof.date===date);
    if(proof.day>day||bj(proof.verifiedAt)>day)break;
    check(/^[a-f0-9]{64}$/.test(proof.controlHash));
    const raw=path.resolve(folder,"../../browser-gsc",proof.day,date+"-single-day-full-pages.json");
    check(fs.lstatSync(raw).isFile()&&hash(fs.readFileSync(raw))===proof.sourceHash);
    panel.browserGscPages=roll(panel.browserGscPages,proof);
  }
}
module.exports={compareDay,saveDay,roll,extend};
