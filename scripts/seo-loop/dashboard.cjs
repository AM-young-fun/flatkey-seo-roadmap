"use strict";
// Read a stored internal report or publish to the authenticated first-party dashboard only.
const fs = require("node:fs");
const path = require("node:path");
const {createHash, randomUUID} = require("node:crypto");
const {parseEnv, isDeepStrictEqual} = require("node:util");

function parseArgs(args,today){
 const preview=args.includes('--preview')
 const values=args.filter(v=>v!=='--preview')
 const at=values.indexOf('--day')
 let day=today
 if(at>=0){
  day=values[at+1]
  values.splice(at,2)
  const stamp=Date.parse(day)
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day||
     day>=today||Date.parse(today)-stamp>119*86400000||values[0]!=='publish') throw Error("expected an earlier archive date for publish")
 }
 const [mode,...names]=values
 if(!((['read','queue'].includes(mode)&&!names.length)||(mode==='publish'&&names.length&&names.every(n=>/^[a-z0-9][a-z0-9-]*$/.test(n)))))throw Error("expected read, queue or publish <report names> [--day YYYY-MM-DD]")
 return {preview,day,mode,names,retry:day!==today}
}

const movement = name => /^movements(?:-|$)/.test(name);
function readFile(file) {
  try { return JSON.parse(fs.readFileSync(file,"utf8")); }
  catch { throw Error("missing or invalid " + path.basename(file)); }
}
function parts(file, day, first, prefix) {
  const manifest = readFile(file);
  if (manifest.day !== day || !Array.isArray(manifest.parts) || !manifest.parts.length ||
      manifest.parts.some((name,i) => name !== (i ? prefix+(i+1) : first))) {
    throw Error("invalid "+first+" batch");
  }
  return manifest;
}

function batches(dir, day, names, digests = new Map()) {
  const weekly = path.join(dir,"weekly-batches.json");
  const week = names.includes("weekly") && fs.existsSync(weekly)
    ? parts(weekly,day,"weekly","weekly-part-").parts : ["weekly"];
  const daily = names.includes("daily");
  let moves = [];
  if (daily || names.some(movement)) {
    const gap = path.join(dir,"daily-evidence-gap.json");
    if (fs.existsSync(gap) && readFile(gap).status !== "resolved") throw Error("unverified daily evidence");
    const file = path.join(dir,"movement-batches.json");
    const batch = parts(file,day,"movements","movements-");
    moves = batch.parts;
    if (names.some(n => movement(n) && !moves.includes(n))) throw Error("stale movements part");
    const inputs = ["daily",...moves];
    for (const name of inputs) {
      const source = path.join(dir,name+".json");
      if (batch.sha256 !== undefined) {
        if (!/^[a-f0-9]{64}$/.test(batch.sha256?.[name])) throw Error("incomplete movements digest");
        digests.set(name,batch.sha256[name]);
      } else if (fs.statSync(source).mtimeMs > fs.statSync(file).mtimeMs) {
        // Legacy manifests have no hashes. Never send an older generation.
        throw Error("stale movements batch");
      }
    }
  }
  // Even a zero-signal day has a new, empty first part. Never glob old shards.
  return [...new Set(names.flatMap(name => {
    if (name === "weekly") return week;
    if (name === "daily") return ["daily",...moves];
    if (movement(name)) return daily ? [] : moves;
    return [name];
  }))];
}

function retryAck(report,archive){
 // The archive omits rankings and the dedicated endpoint only serves the newest snapshot.
 if(report.rankings)throw Error("historical rankings require separate verification")
 const saved=archive.find(item=>item.id===report.id)
 if(!saved)return null
 const {version,read:_read,decisions:_decisions,...prior}=saved
 if(!isDeepStrictEqual(prior,report))throw Error("archive differs, review original version")
 return {id:report.id,version,changed:false}
}

function preflight(dir, {day,names,retry}) {
  const digests = new Map();
  const list = batches(dir,day,names,digests);
  const reportDay = "seo-loop-"+day.replaceAll("-","");
  function load(name) {
    const file = path.join(dir,name+".json");
    const bytes = fs.readFileSync(file);
    if (digests.has(name) && createHash("sha256").update(bytes).digest("hex") !== digests.get(name)) {
      throw Error("stale movements batch, regenerate from daily");
    }
    let report;
    try { report = JSON.parse(bytes); } catch { throw Error("invalid "+name+" report"); }
    if (report.day !== day || !(report.id === reportDay || report.id?.startsWith(reportDay+"-")) ||
        (name === "daily" && report.id !== reportDay) ||
        (movement(name) && report.id !== reportDay+"-"+name)) throw Error("wrong report date or id");
    return report;
  }
  if (digests.has("daily") && !names.includes("daily")) load("daily");
  // Check all parts before the first request. Publish exactly these bytes' contents.
  return list.map(name => {
    const report = load(name);
    if (retry && report.rankings) throw Error("historical rankings require separate verification");
    const body = {action:"publish",report};
    if (Buffer.byteLength(JSON.stringify(body)) > 3799999) throw Error("payload too large");
    return {name,body};
  });
}

function save(dir,preview,name,data) {
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const target = path.join(dir,(preview?"preview-":"")+name+".json");
  const tmp = target+".tmp-"+randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(data,null,2)+"\n", {mode:0o600,flag:"wx"});
    fs.renameSync(tmp,target);
  } finally {
    fs.rmSync(tmp,{force:true});
  }
}

const taskIdPattern = /^[a-zA-Z0-9_.:-]{1,160}$/;
function receiptFor(report, ack, data) {
  const check = data.reports.find(r => r.id === report.id);
  if (!check || ack.id !== report.id || ack.version !== check.version ||
      check.title !== report.title || check.day !== report.day ||
      (report.rankings?.length || 0) !== (check.rankings?.length || 0) ||
      !isDeepStrictEqual(check.actions,report.actions)) throw Error("readback mismatch");
  const taskLinks = data.taskLinks?.[report.id] ?? {};
  const actionIds = new Set(report.actions.map(a => a.id));
  if (typeof taskLinks !== "object" || Array.isArray(taskLinks) ||
      Object.entries(taskLinks).some(([key,id]) => !actionIds.has(key) ||
        typeof id !== "string" || !taskIdPattern.test(id))) throw Error("task links mismatch");
  const taskIds = [...new Set(Object.values(taskLinks))];
  return {id:ack.id,version:ack.version,changed:ack.changed,checkedAt:new Date().toISOString(),
    read:check.read,actions:check.actions.length,rankings:check.rankings?.length||0,
    taskLinks,linkedActions:Object.keys(taskLinks).length,taskIds,taskCount:taskIds.length};
}

function queueFor(day,data) {
  if (!Array.isArray(data?.work)) throw Error("missing work queue");
  const groups = {growth:0, delivery:0, models:0, hotfix:0};
  const seen = new Set();
  const work = data.work.map(({taskId,title,pageUrl,group,status,dueAt,signals}) => {
    if (typeof taskId !== "string" || !taskIdPattern.test(taskId) || seen.has(taskId) ||
        typeof title !== "string" || !title.trim() || !Object.hasOwn(groups,group) ||
        !["planned","researching"].includes(status) || !Number.isFinite(Date.parse(dueAt)) ||
        !(pageUrl === null || typeof pageUrl === "string" && pageUrl.startsWith("https://flatkey.ai/")) ||
        !Array.isArray(signals) || !signals.length) throw Error("invalid work queue");
    seen.add(taskId);
    groups[group]++;
    const details = signals.map(({id,kind,title,reason,next,taskId,reportId,day,window,decision,note}) => {
      if (![id,kind,title,reason,next,reportId,day,window].every(v => typeof v === "string" && v) ||
          !["pending","follow","observe","done"].includes(decision) || typeof note !== "string" ||
          !(taskId === null || typeof taskId === "string" && taskIdPattern.test(taskId))) throw Error("invalid work signal");
      return {id,kind,title,reason,next,taskId,reportId,day,window,decision,note};
    });
    return {taskId,title,pageUrl,group,status,dueAt,signals:details};
  });
  return {day,checkedAt:new Date().toISOString(),count:work.length,groups,work};
}

async function run(dir,options,call,log=console.log) {
  const {preview,day,mode,retry} = options;
  if (mode === "queue") {
    const queue = queueFor(day,await call("?work=1"));
    save(dir,preview,"work-queue",queue);
    log(JSON.stringify({day,count:queue.count,groups:queue.groups}));
    return;
  }
  if (mode === "read") {
    const data = await call("?archive=1");
    save(dir,preview,"dashboard-readback",data);
    log(JSON.stringify({unread:data.unread,latest:data.reports.slice(0,15).map(r=>[r.id,r.version,r.read,r.actions.length])}));
    return;
  }
  for (const {name,body} of preflight(dir,options)) {
    const {report} = body;
    const prior = retry ? retryAck(report,(await call("?archive=1")).reports) : null;
    const ack = prior || await call("",body);
    const query = report.rankings?.length ? "?rankings=1" : retry ? "?archive=1" : "";
    const receipt = receiptFor(report,ack,await call(query));
    save(dir,preview,name+"-ack",receipt);
    const {taskLinks:_links,taskIds:_ids,...summary} = receipt;
    log(JSON.stringify(summary));
  }
}

async function main(){
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
  const options = parseArgs(process.argv.slice(2),today);
  const dir = path.join(__dirname,"data",options.day);
  const url = (options.preview?'http://127.0.0.1:36417':'https://flatkey-seo-roadmap.vercel.app')+'/api/seo/loop';
  const token = options.preview ? process.env.SEO_LOOP_LOCAL_TEST_TOKEN :
    process.env.SEO_IMPORT_TOKEN || parseEnv(fs.readFileSync(path.join(__dirname,'../seo-analytics-sync.env'),'utf8')).SEO_PREVIEW_UPSTREAM_TOKEN;
  if (!token) throw Error("collector not configured");
  async function call(params,body){
    const result = await fetch(url+params,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},signal:AbortSignal.timeout(75000)});
    let data;
    try { data = await result.json(); } catch { throw Error(result.status+" invalid platform response"); }
    if (!result.ok) {
      const code = /^[a-z_]{1,60}$/.test(data?.code) ? data.code : "request_failed";
      throw Error(result.status+" "+code);
    }
    return data;
  }
  await run(dir,options,call);
}
module.exports={parseArgs,batches,retryAck,preflight,run};
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,220));process.exitCode=1});
