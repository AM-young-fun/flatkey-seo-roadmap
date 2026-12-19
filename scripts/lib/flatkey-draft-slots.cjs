"use strict";
// Single-host admission for the two existing daily work sessions. This is not a server lease.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {capacity,editorialSlot}=require("./flatkey-delivery.cjs");
const calendar=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const sha=x=>crypto.createHash("sha256").update(x).digest("hex");
function describe(task,now){
  if(calendar.format(now)<"2026-12-18"||task.siteDomain!=="flatkey.ai"||
     !["blog","optimization"].includes(task.kind)||task.workClass==="internal_linking"||
     ["blocked","failed","published","verified","observing","approved","review_pending"].includes(task.status)||
     (task.kind!=="blog"&&task.pageType!=="blog"&&!/\/blogs?\//i.test(task.pageUrl||"")))return null;
  const slot=editorialSlot(task),date=calendar.format(now);
  if(!slot||!task.id||!task.keyword?.trim()||!Number.isFinite(Date.parse(task.dueAt))||Date.parse(task.dueAt)>now.getTime()||
     time.format(now)<"10:15"||!capacity(now).some(s=>s.date===date&&s.kind===slot.kind&&s.language===slot.language))return false;
  const loc=slot.language.slice(0,2);
  if(task.wordLanguage&&task.wordLanguage.split(/[-_]/)[0].toLowerCase()!==loc)return false;
  return {...slot,date,taskId:task.id,originalDueAt:task.dueAt,
    page:task.pageUrl?sha(task.pageUrl):null,query:sha(task.keyword),releaseAllowed:false};
}
function readSlot(file){
  try {const value=JSON.parse(fs.readFileSync(file,"utf8"));
    if(!value.taskId||!value.date||!value.language||!value.kind||!value.query||value.releaseAllowed!==false)throw Error("incomplete");
    return value;
  }catch(e){if(e.code==="ENOENT")return null;throw Error("draft_slot_needs_reconciliation");}
}
function getSlot(root,slot){return path.join(root,"seo-rank-loop","quality","draft-slots",slot.date,slot.language+"-"+slot.kind+".json");}
function compatible(prior,row){
  return !prior || prior.taskId===row.taskId&&prior.date===row.date&&prior.language===row.language&&prior.kind===row.kind&&
    prior.originalDueAt===row.originalDueAt&&prior.query===row.query&&(!prior.page||prior.page===row.page);
}
function otherLane(root,row){
  const latest=readSlot(getSlot(root,{...row,kind:row.kind==="new"?"refresh":"new"}));
  return latest&&((latest.page&&row.page===latest.page)||row.taskId===latest.taskId||row.query===latest.query);
}
function filterDrafts(input,root,now=new Date()){
  const assigned=new Map(),chosen=new Set(),deferred=[];
  const priority=t=>t.status==="drafting"?0:t.capacityClass==="authorized_hotspot_extra"?1:2;
  const jobs=input.candidates.map((row,i)=>({row,i,slot:describe(row.task,now)}));
  jobs.sort((a,b)=>priority(a.row.task)-priority(b.row.task)||a.i-b.i);
  for(const {slot,row,i} of jobs){
    if(slot===null){chosen.add(i);continue;}
    if(!slot){deferred.push({taskId:row.task.id,reason:"verify_draft_scope"});continue;}
    const file=getSlot(root,slot);
    const prior=readSlot(file);
    const collision=[...assigned.values()].some(r=>r.language===slot.language&&
       (r.kind===slot.kind||r.query===slot.query||r.taskId===slot.taskId||slot.page&&r.page===slot.page));
    if(collision||!compatible(prior,slot)||otherLane(root,slot)){
      deferred.push({taskId:row.task.id,reason:"daily_language_slot"});continue;
    }
    assigned.set(file,slot);chosen.add(i);
  }
  return {...input,candidates:input.candidates.filter((_,i)=>chosen.has(i)),draftDeferred:deferred};
}
function reserveDraft(task,root,now=new Date()){
  const row=describe(task,now);
  if(row===null)return;
  if(!row)throw Error("verify_draft_scope");
  const file=getSlot(root,row);
  const other=getSlot(root,{...row,kind:row.kind==="new"?"refresh":"new"});
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  // An exclusive lock covers both lanes so the same URL cannot consume both slots.
  const lock=path.join(path.dirname(file),row.language+".lock");
  try {fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==="EEXIST")throw Error("draft_slot_locked_check_owner");throw e;}
  try{
    const prior=readSlot(file);
    if(!compatible(prior,row)||otherLane(root,row))throw Error("daily_language_slot");
    if(!prior)fs.writeFileSync(file,JSON.stringify(row)+"\n",{flag:"wx",mode:0o600});
    if(!compatible(readSlot(file),row)||readSlot(other)?.taskId===row.taskId)throw Error("draft_slot_needs_reconciliation");
  }finally{fs.rmdirSync(lock);}
}
module.exports={filterDrafts,reserveDraft};
