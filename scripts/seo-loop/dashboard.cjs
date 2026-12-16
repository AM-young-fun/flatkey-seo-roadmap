"use strict";
// Read a stored internal report or publish to the authenticated first-party dashboard only.
const fs=require('node:fs')
const path=require('node:path')
const {parseEnv,isDeepStrictEqual}=require("node:util")
const json=file=>JSON.parse(fs.readFileSync(file,"utf8"))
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
 if(!((mode==='read'&&!names.length)||(mode==='publish'&&names.length&&names.every(n=>/^[a-z0-9][a-z0-9-]*$/.test(n)))))throw Error("expected read or publish <report names> [--day YYYY-MM-DD]")
 return {preview,day,mode,names,retry:day!==today}
}
function batches(dir,day,names){
 const file=path.join(dir,'weekly-batches.json')
 if(!names.includes('weekly')||!fs.existsSync(file))return names
 const manifest=json(file)
 if(manifest.day!==day||!Array.isArray(manifest.parts)||!manifest.parts.length||
    manifest.parts.some((part,i)=>part!==(i?'weekly-part-'+(i+1):'weekly')))throw Error("invalid weekly batch")
 return [...new Set(names.flatMap(name=>name==='weekly'?manifest.parts:[name]))]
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
async function main(){
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date())
const {preview,day,mode,names,retry}=parseArgs(process.argv.slice(2),today)
const dir=path.join(__dirname,"data",day)
const url=(preview?'http://127.0.0.1:36417':'https://flatkey-seo-roadmap.vercel.app')+'/api/seo/loop'
const token=preview?process.env.SEO_LOOP_LOCAL_TEST_TOKEN:process.env.SEO_IMPORT_TOKEN||parseEnv(fs.readFileSync(path.join(__dirname,'../seo-analytics-sync.env'),'utf8')).SEO_PREVIEW_UPSTREAM_TOKEN
if(!token)throw Error("collector not configured")
async function call(params,body){
 const result=await fetch(url+params,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},signal:AbortSignal.timeout(75000)})
 const text=await result.text()
 if(!result.ok){let code='request_failed';try{const parsed=JSON.parse(text);code=(parsed.code||'')+' '+(parsed.message||'').slice(0,140)}catch{/* Preserve the HTTP status for non-JSON responses. */}throw Error(result.status+" "+code)}
 return JSON.parse(text)
}
function save(name,v){
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 fs.writeFileSync(path.join(dir,(preview?"preview-":"")+name+".json"),JSON.stringify(v,null,2)+"\n",{mode:0o600})
}
 if(mode==='read'){
   const data=await call('?archive=1')
   save("dashboard-readback",data)
   console.log(JSON.stringify({unread:data.unread,latest:data.reports.slice(0,15).map(r=>[r.id,r.version,r.read,r.actions.length])}))
   return
 }
 for(const name of batches(dir,day,names)){
  const report=json(path.join(dir,name+'.json'))
  const reportDay="seo-loop-"+day.replaceAll("-","")
  if(report.day!==day||!(report.id===reportDay||report.id.startsWith(reportDay+"-")))throw Error("wrong report date or id")
  const body={action:'publish',report}
  if(Buffer.byteLength(JSON.stringify(body))>3799999)throw Error("payload too large")
  const prior=retry?retryAck(report,(await call('?archive=1')).reports):null
  const ack=prior||await call("",body)
  const query=report.rankings?.length?"?rankings=1":retry?"?archive=1":""
  const {reports}=await call(query)
  const check=reports.find(r=>r.id===report.id)
  if(!check||ack.id!==report.id||ack.version!==check.version||check.title!==report.title||check.actions.length!==report.actions.length||
     report.rankings?.length&&check.rankings?.length!==report.rankings.length||
     !report.actions.every(a=>check.actions.some(b=>b.id===a.id&&b.taskId===a.taskId&&b.title===a.title)))throw Error("readback mismatch")
  const receipt={...ack,checkedAt:new Date().toISOString(),read:check.read,actions:check.actions.length,rankings:check.rankings?.length||0}
  save(name+"-ack",receipt)
  console.log(receipt)
 }
}
module.exports={parseArgs,batches,retryAck}
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,220));process.exitCode=1})
