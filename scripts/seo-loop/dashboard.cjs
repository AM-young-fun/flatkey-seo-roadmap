"use strict";
// Read a stored internal report or publish to the authenticated first-party dashboard only.
const fs=require('node:fs')
const path=require('node:path')
const {parseEnv}=require("node:util")
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date())
const args=process.argv.slice(2)
const preview=args.includes('--preview')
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
const json=file=>JSON.parse(fs.readFileSync(file,"utf8"))
function save(name,v){
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 fs.writeFileSync(path.join(dir,(preview?"preview-":"")+name+".json"),JSON.stringify(v,null,2)+"\n",{mode:0o600})
}
async function main(){
 const [mode,...names]=args.filter(k=>!k.startsWith('--'))
 if(mode==='read'){
   const data=await call('?archive=1')
   save("dashboard-readback",data)
   console.log(JSON.stringify({unread:data.unread,latest:data.reports.slice(0,15).map(r=>[r.id,r.version,r.read,r.actions.length])}))
   return
 }
 if(mode!=='publish'||!names.length)throw Error("expected read or publish <report names>")
 for(const name of names){
  if(!/^[a-z0-9-]+$/.test(name))throw Error("invalid report name")
  const report=json(path.join(dir,name+'.json'))
  if(report.day!==day||!report.id.startsWith("seo-loop-"+day.replaceAll("-","")))throw Error("wrong report date")
  const body={action:'publish',report}
  if(Buffer.byteLength(JSON.stringify(body))>3799999)throw Error("payload too large")
  const ack=await call("",body)
  const query=report.rankings?.length?"?rankings=1":""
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
main().catch(e=>{console.error(e.message.slice(0,220));process.exitCode=1})
