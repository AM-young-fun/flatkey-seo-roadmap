"use strict";
const {createHash}=require("node:crypto");
const {current}=require("./flatkey-signals.cjs");
const date=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(t);
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==="object"?
 Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const hash=v=>createHash("sha256").update(JSON.stringify(stable(v))).digest("hex");
const fields=["id","sourceHash","date","country","lane","index","keyword","pageUrl","queryLanguage",
 "title","type","model","intake","story","originalDate","carriedFrom","carryHash"];
const subject=order=>hash(Object.fromEntries(fields.map(k=>[k,order[k]])));
// Stored only by the reviewed business admission, never by a writer claim.
function qualification(order,review,version){
 return {subjectHash:subject(order),sourceHash:order.sourceHash,date:order.date,checkedAt:review.checkedAt,
  reviewer:review.reviewer,author:review.author,reviewHash:review.reviewHash,evidenceHash:review.evidenceHash,
  proposalHash:review.proposalHash,version,claimAllowed:false,releaseAllowed:false};
}
function futureQualified(order,now=new Date()){
 const p=order?.advanceQualification;
 if(!p||order.state!=="research"||order.runId||order.taskId||order.manualRecovery||!order.intake||
   order.date<=date(now)||p.date!==order.date||p.sourceHash!==order.sourceHash||p.subjectHash!==subject(order)||
   p.claimAllowed!==false||p.releaseAllowed!==false||!(p.version>0)||!p.reviewer||!p.author||
   p.reviewer.normalize("NFKC").toLowerCase()===p.author.normalize("NFKC").toLowerCase()||
   !Number.isFinite(Date.parse(p.checkedAt))||Date.parse(p.checkedAt)>+now||
   [p.subjectHash,p.sourceHash,p.reviewHash,p.evidenceHash,p.proposalHash].some(v=>!/^([a-f0-9]{64})$/.test(v))||
   new Set([p.sourceHash,p.reviewHash,p.evidenceHash,p.proposalHash]).size!==4)return false;
 if(order.story&&!current(order,new Date(order.date+"T10:15:00+08:00")))return false;
 return true;
}
module.exports={qualification,futureQualified,subject};
