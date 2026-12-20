'use strict';

// Read-only production plan comparison. No claims, scanner runs or provider calls.
// --as-of YYYY-MM-DD selects business weeks only. Fact and file dates are always real.
const fs = require('node:fs');
const path = require('node:path');
const { isSeoPageFollowUp } = require("../../scripts/lib/seo-keyword-scope.cjs");
const { isSeoWorkday } = require('../../scripts/lib/seo-workday.cjs');
const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' });
function day(value) {
  const dt = new Date(value);
  return Number.isFinite(+dt) && value ? format.format(dt) : null;
}
function shift(date, n) {
  return new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
}
function selectWeeks(asOf) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(Date.parse(asOf)) || shift(asOf,0)!==asOf) throw Error('invalid date');
  const startFriday = shift(asOf, -((new Date(asOf+'T00:00:00Z').getUTCDay()+2)%7));
  return ['current','next'].map((role, i) => {
    const start = shift(startFriday, i*7);
    const workdays = Array.from({length:7},(_,k)=>shift(start,k)).filter(d=>isSeoWorkday(new Date(d+'T12:00:00+08:00')));
    return {role,start,end:shift(start,6),weekKeys:[shift(start,-4),shift(start,3)],workdays};
  });
}
function keep(row, keys) {
  return Object.fromEntries(keys.map(k=>[k,row[k]??null]));
}
function taskFields(t, publications=[]) {
  return {...keep(t,['id','version','contentVersion','siteDomain','keyword','keywordId','wordLanguage','topicId','pageUrl','pageType','language','country',
    'status','dueAt','kind','workClass','capacityClass','weekStart','updatedAt','dependencies','business','title']),
    pageFollowUp:isSeoPageFollowUp(t,publications),dueDate:day(t.dueAt)};
}
function group(list, key) {
  const tally = new Map();
  for (const x of list) {
    const k = String(x[key]??'unspecified');
    tally.set(k, (tally.get(k)??0)+1);
  }
  return Object.fromEntries(tally);
}
function counts(list) {
  return {total:list.length,byKind:group(list,'kind'),byCapacityClass:group(list,'capacityClass'),
    byWorkClass:group(list,'workClass'),byStatus:group(list,'status'),byDate:group(list,'dueDate')};
}
// Conservative failure messages. Never include raw HTTP bodies, environment or credentials.
function failure(e) {
  return String(e?.message??'').match(/^[45]\d\d\b/)?.[0] ??
    (e?.name==='TimeoutError' ? 'timeout' : 'unavailable');
}
function publications(snap,key) {
  return snap.publications.filter(r=>r.siteDomain==="flatkey.ai"&&!r.deletedAt&&["published","verified"].includes(r.status))
    .map(r=>({...keep(r,["id","siteDomain","taskId","country","keyword","kind","language","pageUrl","sourcePublicationId","publishedAt","contentVersion","status","runId","verifiedAt"]),
      ...(r.automaticWrite?.sourceId && r.automaticWrite.contentVersion===r.contentVersion?{cmsId:r.automaticWrite.sourceId}:{}),weekStart:key}));
}
// Only read the storage weeks of unresolved source publications, never old plans as new work.
async function localeWeeks(client,keys,today) {
  const results=[];
  for(const key of new Set(keys)){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||key>today||shift(key,0)!==key||new Date(key).getUTCDay()!==1)throw Error('invalid source week');
    try{
      const snap=await client.week(key);
      if(snap?.storage!=='database'||snap.weekStart!==key||!Array.isArray(snap.publications))throw Error('invalid snapshot');
      results.push({weekStart:key,publications:publications(snap,key)});
    }catch(e){results.push({weekStart:key,error:failure(e)});}
  }
  return results;
}
async function readWeeks(client, asOf) {
  const ranges = selectWeeks(asOf);
  const keys = [...new Set(ranges.flatMap(w=>w.weekKeys))];
  const buckets = await Promise.all(keys.map(async key=>{
    try {
      const snap = await client.week(key);
      if (snap?.storage!=='database' || snap.weekStart!==key || !Array.isArray(snap.tasks)) {
        return {key,error:'invalid_production_snapshot'};
      }
      return {key,generatedAt:snap.generatedAt??null,plan:snap.plan??null,tasks:snap.tasks,flatkeyWeeks:snap.flatkeyWeeks,
        publications:Array.isArray(snap.publications)?publications(snap,key):[],
        missingPublications:!Array.isArray(snap.publications)};
    } catch (e) { return {key,error:failure(e)}; }
  }));
  const allTasks = new Map();
  for (const {tasks=[],publications=[]} of buckets) {
    for(const t of tasks) if(t?.id && !t.deletedAt && (!allTasks.has(t.id) || t.version>allTasks.get(t.id).version)) {
      allTasks.set(t.id,taskFields(t,publications));
    }
  }
  const weeks=[];
  for(const range of ranges) {
    const issues=[];
    const entries=buckets.filter(b=>range.weekKeys.includes(b.key));
    for(const b of entries) if(b.error) issues.push({code:'bucket_read_failed',weekStart:b.key,reason:b.error});
    const matches=entries.map(b=>b.plan).filter(p=>p?.targets?.executionRange?.start===range.start &&
      p.targets.executionRange.end===range.end && ['scheduled','reviewed'].includes(p.status));
    // The storage key (Monday) is not enough to establish the correct Friday–Thursday plan.
    if(matches.length!==1) issues.push({code:'expected_one_executable_plan',ids:matches.map(p=>p.id)});
    const p=matches.length===1?matches[0]:null;
    const ids=Array.isArray(p?.taskIds)?p.taskIds:[];
    const taskIds=[...new Set(ids)];
    if(p && (!Array.isArray(p.taskIds) || taskIds.length!==ids.length)) issues.push({code:'invalid_or_duplicate_ids'});
    if(p && !taskIds.length) issues.push({code:'empty_plan'});
    const missing=taskIds.filter(id=>!allTasks.has(id));
    // If a bucket failed, leave the whole missing set visible rather than retrying it task by task.
    if(!entries.some(b=>b.error) && missing.length<=5) for(const id of missing) {
      try {
        const detail=await client.api(client.workflow+'?taskId='+encodeURIComponent(id));
        if(detail?.storage==='database' && detail.task?.id===id && !detail.task.deletedAt) allTasks.set(id,taskFields(detail.task));
      } catch (e) {issues.push({code:'task_read_failed',taskId:id,reason:failure(e)});}
    }
    const missingTaskIds=taskIds.filter(id=>!allTasks.has(id));
    if(missingTaskIds.length) issues.push({code:'unresolved_plan_tasks',count:missingTaskIds.length});
    const tasks=taskIds.map(id=>allTasks.get(id)).filter(Boolean).sort((a,b)=>String(a.dueAt).localeCompare(String(b.dueAt))||a.id.localeCompare(b.id));
    const outside=tasks.filter(t=>!t.dueDate||t.dueDate<range.start||t.dueDate>range.end);
    if(outside.length) issues.push({code:'task_outside_execution_range',taskIds:outside.map(t=>t.id)});
    const flatkeyTasks=tasks.filter(t=>t.siteDomain==='flatkey.ai');
    const gaps=Array.isArray(p?.gaps)?p.gaps:[];
    const projections=entries.map(b=>b.flatkeyWeeks?.find(w=>w.start===range.start&&w.end===range.end&&
      ["locale-workdays-v1","flatkey-editorial-v2"].includes(w.policy)&&w.releaseAllowed===false&&w.planIds?.includes(p?.id)));
    const projection=projections[0];
    const consistent=projection&&projections.every(w=>JSON.stringify(w)===JSON.stringify(projection));
    if(projections.some(Boolean)&&!consistent)issues.push({code:"flatkey_schedule_changed"});
    if(range.start>="2026-12-18"&&p?.targets?.maintenanceVersion&&!projections.some(Boolean))issues.push({code:"flatkey_schedule_unavailable"});
    const execution=consistent&&!issues.length?projection:null;
    // Carried originals can belong to the preceding Monday bucket. A missing
    // projection or task is not permission to fall back to the legacy totals.
    const scheduledFlatkeyTasks=[];
    for(const i of execution?.items||[])if(i.date&&!i.reason){
      let task=allTasks.get(i.taskId);
      if(!task&&i.original<range.start&&typeof client.api==="function"){
        try{
          const detail=await client.api(client.workflow+'?taskId='+encodeURIComponent(i.taskId));
          if(detail?.storage==='database'&&detail.task?.id===i.taskId&&!detail.task.deletedAt)task=taskFields(detail.task);
        }catch{ /* The missing original is recorded below. */ }
      }
      if(!task||task.dueDate!==i.original||task.siteDomain!=="flatkey.ai"){
        issues.push({code:"flatkey_original_unavailable",taskId:i.taskId});continue;
      }
      scheduledFlatkeyTasks.push({...task,executionDate:i.date,executionKind:i.kind,releaseAllowed:false});
    }
    // Quota gaps are facts about a plan, separate from whether the read succeeded.
    weeks.push({...range,planId:p?.id??null,version:p?.version??null,planStatus:p?.status??null,
      weekStart:p?.weekStart??null,updatedAt:p?.updatedAt??null,targets:p?.targets??null,quarterlyContent:p?.quarterlyContent??null,
      gaps,counts:{...counts(tasks),flatkey:counts(flatkeyTasks),declared:ids.length,missing:missingTaskIds.length},
      editorialOrders:issues.length?[]:(execution?.slots||[]).flatMap(s=>s.order&&!s.taskId?[s.order]:[]),
      flatkeyPlan:execution,scheduledFlatkeyTasks:issues.length?[]:scheduledFlatkeyTasks,
      taskIds,tasks,flatkeyTasks,missingTaskIds,issues,status:issues.length?'partial':'completed'});
  }
  const issues=weeks.flatMap(w=>w.issues.map(i=>({role:w.role,...i})));
  const crossed=weeks[0].taskIds.filter(id=>weeks[1].taskIds.includes(id));
  if(crossed.length) issues.push({code:'duplicate_across_business_weeks',taskIds:crossed});
  const sourcePublications=[...new Map(buckets.flatMap(b=>b.publications??[]).map(p=>[p.id,p])).values()];
  return {schemaVersion:2,publications:sourcePublications,status:issues.length?'partial':'completed',asOf,timeZone:'Asia/Shanghai',
    source:'GET /api/seo/workflow?week=YYYY-MM-DD',buckets:buckets.map(b=>({weekStart:b.key,generatedAt:b.generatedAt??null,
      planId:b.plan?.id??null,version:b.plan?.version??null,range:b.plan?.targets?.executionRange??null,
      count:b.tasks?.length??null,missingPublications:!!b.missingPublications,error:b.error??null})),weeks,issues};
}
function save(receipt) {
  const folder=path.join(__dirname,'data',receipt.runDate);
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const file=path.join(folder,'plans.json');
  const dated=path.join(folder,'plans-'+receipt.asOf+'-'+receipt.observedAt.replace(/[:.]/g,'-')+'.json');
  const raw=JSON.stringify(receipt,null,2)+'\n';
  // Preserve older good receipts. A failed read or alternate week cannot displace the daily result.
  let destination=file;
  if(fs.existsSync(file)) {
    let old;
    try {old=JSON.parse(fs.readFileSync(file,'utf8'));} catch {old=null;}
    if(!old || receipt.asOf!==receipt.runDate || (old.status==='completed' && receipt.status!=='completed')) {
      destination=dated;
    } else {
      const archive=path.join(folder,'plans-'+String(old.asOf).replace(/[^0-9-]/g,'')+'-'+String(old.observedAt).replace(/[^0-9TZ-]/g,'-')+'.json');
      if(!fs.existsSync(archive)) fs.linkSync(file,archive);
    }
  }
  const temp=destination+'.'+process.pid+'.tmp';
  fs.writeFileSync(temp,raw,{mode:0o600,flag:'wx'});
  fs.renameSync(temp,destination);
  return destination;
}
async function main() {
  const now=new Date(),args=process.argv.slice(2);
  const recheck=args[0]==='--locale-weeks'&&args.length>1;
  if(!recheck&&args.length && (args.length!==2 || args[0]!=='--as-of')) throw Error('invalid arguments');
  const asOf=recheck?day(now):args[1]??day(now);
  selectWeeks(asOf);
  let client;
  try {client=require('../seo-thursday-20261126/runtime.cjs');}
  catch {client={week:async()=>{throw Error('read client unavailable')}};}
  if(recheck){
    console.log(JSON.stringify(await localeWeeks(client,args.slice(1),asOf)));
    return;
  }
  const record=await readWeeks(client,asOf);
  record.startedAt=now.toISOString();
  record.observedAt=new Date().toISOString();
  record.runDate=day(record.observedAt);
  const file=save(record);
  console.log(JSON.stringify({file,status:record.status,observedAt:record.observedAt,asOf,
    weeks:record.weeks.map(w=>({role:w.role,start:w.start,end:w.end,id:w.planId,version:w.version,
      planStatus:w.planStatus,count:w.counts.total,flatkeyOriginals:w.counts.flatkey.total,flatkey:w.flatkeyPlan?.summary??null,gaps:w.gaps.length})),issues:record.issues}));
  if(record.status!=='completed') process.exitCode=2;
}
module.exports={selectWeeks,readWeeks,localeWeeks};
if(require.main===module) main().catch(()=>{console.error('Read-only audit failed. Usage: week-read.cjs [--as-of YYYY-MM-DD | --locale-weeks YYYY-MM-DD ...]');process.exitCode=1;});
