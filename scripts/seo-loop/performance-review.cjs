"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { shift } = require("../lib/keyword-day.cjs");
const { validateReceipt } = require("./pagespeed-daily.cjs");

const checks = {
  images: ["image-delivery-insight","uses-optimized-images","offscreen-images"],
  blocking: ["render-blocking-insight","render-blocking-resources","unused-css-rules"],
  scripts: ["unused-javascript","legacy-javascript-insight","mainthread-work-breakdown"],
  cache: ["cache-insight","uses-long-cache-ttl"],
  response: ["document-latency-insight","server-response-time"]
};
function summarize(row) {
  const base = { site: row.site, device: row.strategy };
  if (row.status !== "available") return {...base, lab:null, field:null, actions:["retry"]};
  const {lab, field} = row;
  const metric = key => lab.metrics[key].numericValue;
  const sample = key => field.metrics[key]?.percentile ?? null;
  const actions = new Set();
  for(const [key, limit] of Object.entries({lcp:2500, cls:.1, inp:200, fcp:1800, ttfb:800})) {
    if (sample(key)>limit) actions.add(key==="ttfb"?"response":key);
  }
  for(const [key,limit] of Object.entries({lcp:2500,cls:.1,tbt:200,fcp:1800})) {
    if (metric(key)>limit) actions.add(key);
  }
  for (const [action,ids] of Object.entries(checks)) {
    if (lab.audits.some(a=>a.category==="performance" && ids.includes(a.id))) actions.add(action);
  }
  if (!actions.size && lab.categories.performance<.9) actions.add("review");
  return {...base,lab:{source:row.source==="Lighthouse local"?"local":"psi",version:lab.lighthouseVersion,
    score:Math.round(lab.categories.performance*100),lcp:Math.round(metric("lcp")),fcp:Math.round(metric("fcp")),
    cls:metric("cls"),tbt:Math.round(metric("tbt"))},
    field:field.scope==="unavailable"?null:{scope:field.scope,lcp:sample("lcp"),inp:sample("inp"),
      cls:sample("cls"),fcp:sample("fcp"),ttfb:sample("ttfb")},actions:[...actions]};
}
function project(receipt, previous) {
  const day = receipt.day;
  const rows = receipt.results.map(row=>{
    const current = summarize(row);
    const prior = previous?.day===shift(day,-1) && previous.results.find(x=>x.key===row.key);
    const before = prior && summarize(prior);
    const comparable = before?.lab && current.lab && before.lab.source===current.lab.source &&
      before.lab.version===current.lab.version;
    const delta = comparable ? current.lab.score-before.lab.score : null;
    if (delta!==null && delta<=-5 && !current.actions.includes("review")) current.actions.unshift("review");
    const recurring = comparable ? current.actions.filter(a=>before.actions.includes(a)) : [];
    // An absent audit, missing field sample or change in measurement method is not proof of recovery.
    return {...current,delta,recurring};
  });
  const checkedAt=new Date(Math.max(Date.parse(receipt.finishedAt),
    ...receipt.results.map(r=>Date.parse(r.field?.checkedAt || receipt.finishedAt)))).toISOString();
  return {day,checkedAt,rows};
}
function review(root, day, persist=false, now=new Date()) {
  if(!/^\d{4}-\d\d-\d\d$/.test(day) || shift(day,0)!==day)throw Error("invalid_day");
  const load = date=>{
    const folder=path.join(root,date,"pagespeed");
    const file=path.join(folder,"pagespeed.json");
    if(!fs.existsSync(file))return null;
    const receipt=validateReceipt(JSON.parse(fs.readFileSync(file)),date,folder,now);
    return require("./pagespeed-field.cjs").attachFields(receipt,folder,now);
  };
  const today=load(day);
  if(!today)throw Error("pagespeed_receipt_missing");
  let previous=null;
  try {previous=load(shift(day,-1));} catch { /* Ignore invalid baselines. */ }
  const report=project(today,previous);
  if(persist){
    const items=[];
    for(const row of report.rows)for(const action of row.actions){
      items.push({id:[row.site,row.device,action].join(":"),site:row.site,device:row.device,action,
        recurring:row.recurring.includes(action),recheckOn:shift(day,1)});
    }
    items.sort((a,b)=>Number(b.recurring)-Number(a.recurring));
    const file=path.join(root,day,"pagespeed","repair-queue.json");
    const data=JSON.stringify({day,checkedAt:report.checkedAt,releaseAllowed:false,sendAllowed:false,items},null,2);
    if(!fs.existsSync(file)||fs.readFileSync(file,"utf8")!==data){
      const tmp=file+"."+crypto.randomUUID();
      fs.writeFileSync(tmp,data,{flag:"wx",mode:0o600});
      fs.renameSync(tmp,file);
    }
  }
  return report;
}
module.exports={project,review};
