"use strict";
// Explicit private import, never called by the snapshot builder. Reconcile an uncertain write by GET only.
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib"),crypto=require("node:crypto");
const endpoint="/api/seo/platform/snapshots";
const kinds=["competitors","knowledge","retirements"];
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
function check(b,msg){if(!b) throw Error(msg);}
function prepare(folder){
 const read=name=>{
  const file=path.join(folder,name+".json"),stat=fs.lstatSync(file);
  check(stat.isFile()&&stat.size<16*1024*1024,"invalid_file");
  return JSON.parse(fs.readFileSync(file,"utf8"));
 };
 const manifest=read("manifest"),panels={};
 check(manifest.version==="platform-v3"&&manifest.releaseAllowed===false&&manifest.failures.length===0,"manifest_not_ready");
 for(const key of kinds){
  const p=read(key),d=manifest.panels[key];
  check(p.kind===key&&p.releaseAllowed===false&&["partial","complete"].includes(p.status)&&
    ["version","status","sourceDay","checkedAt"].every(k=>d[k]===p[k])&&hash(p)===d.hash,"invalid_panel");
  panels[key]=p;
 }
 const digest=hash([manifest.day,...kinds.map(k=>manifest.panels[k].hash)]);
 const archive=zlib.gzipSync(JSON.stringify({manifest,panels})).toString("base64");
 check(archive.length<=3800000,"oversize");
 return {manifest,digest,archive};
}
function validate(r){
 check(Number.isSafeInteger(r?.revision)&&r.revision>=0&&r.releaseAllowed===false,"invalid_response");
 if(!r.revision)check(r.digest===null&&r.previous===null,"invalid_empty");
 else check(kinds.every(k=>/^[a-f0-9]{64}$/.test(r.panels?.[k]?.hash))&&
   hash([r.day,...kinds.map(k=>r.panels[k].hash)])===r.digest,"readback_mismatch");
 return r;
}
async function reconcile(options){
 const {api,folder,state,action="verify",expected,target,beforeWrite}=options;
 check(!("beforeWrite" in options)||typeof beforeWrite==="function","invalid_before_write");
 const rollback=action==="rollback";
 check(["verify","import","rollback"].includes(action),"invalid_action");
 const bundle=rollback?null:prepare(folder);
 const digest=rollback?target:bundle.digest;
 check(/^[a-f0-9]{64}$/.test(digest),"invalid_target");
 const read=async()=>validate(await api(endpoint));
 let before;
 if(rollback){
  const reply=await api(endpoint+"?recovery=1");
  check(reply?.verified===false&&reply.releaseAllowed===false&&reply.pointer?.revision>0&&
   /^[a-f0-9]{64}$/.test(reply.pointer.digest),"invalid_pointer");
  before=reply.pointer;
  if(before.digest===digest)before=await read();
 }else before=await read();
 const finish=(r,write)=>({status:r.digest===digest?"verified":"different",write,expectedDigest:digest,...r});
 const pending=path.join(state,"pending.json");
 function complete(record){
  const dest=path.join(state,"verified-"+record.revision+"-"+record.digest+".json");
  if(fs.existsSync(pending)){
   const prior=JSON.parse(fs.readFileSync(pending,"utf8"));
   check(prior.digest===record.digest&&prior.expected+1===record.revision&&
     prior.previous===record.previous&&prior.action===record.action&&
     typeof prior.operationId==="string"&&prior.operationId===record.operationId,"unreconciled_write");
   fs.renameSync(pending,path.join(state,"accepted-"+record.revision+"-"+record.digest+".json"));
  }
  if(!fs.existsSync(dest))fs.writeFileSync(dest,JSON.stringify(record),{flag:"wx",mode:0o600});
  return record;
 }
 if(before.digest===digest||action==="verify"){
  fs.mkdirSync(state,{recursive:true,mode:0o700});
  return before.digest===digest?complete(finish(before,false)):finish(before,false);
 }
 check(!fs.existsSync(pending),"unreconciled_write");
 check(Number.isSafeInteger(expected)&&before.revision===expected,"version_conflict");
 if(rollback)check(target===before.previous,"not_previous");
 if(beforeWrite){
  // Keep synchronous owner checks adjacent to the exclusive pending write.
  // A promise must settle before recording intent or calling the importer.
  const result=beforeWrite();
  const allowed=result===undefined||result===true?result:await result;
  check(allowed===undefined||allowed===true,"write_guard_denied");
 }
 fs.mkdirSync(state,{recursive:true,mode:0o700});
 const operationId=crypto.randomUUID();
 const command=rollback?{action,expected,target,operationId}:{action,expected,operationId,archive:bundle.archive};
 fs.writeFileSync(pending,JSON.stringify({operationId,action,expected,digest,previous:before.digest,at:new Date().toISOString()}),{flag:"wx",mode:0o600});
 try{await api(endpoint,command);}catch{/* Never retry a POST. Only an authenticated fresh read can close it. */}
 const after=await read();
 check(after.operationId===operationId&&after.action===action&&after.revision===expected+1&&after.digest===digest&&after.previous===before.digest,"write_unconfirmed");
 return complete(finish(after,true));
}
// Display observations are tied to one verified base. A server with no support
// for this mode must never see a normal import command, even if a query is lost.
async function reconcileObservations(options) {
 const {api,base,state}=options;
 check(base?.revision>0 && validate(base) && base.revision<=2147483646,"invalid_base");
 const binding=base.revision+"-"+base.digest;
 const pinned=async()=>{
  const current=validate(await api(endpoint));
  check(current.revision===base.revision&&current.digest===base.digest,"observation_base_changed");
 };
 await pinned();
 const bound=async(route,command)=>{
  check(route===endpoint||route===endpoint+"?recovery=1","invalid_route");
  const response=await api(endpoint+"?observations="+binding+(route===endpoint?"":"&recovery=1"),
   command?{observations:binding,command}:undefined);
  check(response?.observations===binding,"observation_binding_required");
  return response;
 };
 const result=await reconcile({...options,api:bound,state:path.join(state,"observations",binding)});
 await pinned();
 return result;
}
module.exports={prepare,validate,reconcile,reconcileObservations};
if(require.main===module)(async()=>{
 const [mode,source,expected,extra]=process.argv.slice(2);
 check(["--verify","--import","--rollback"].includes(mode)&&source&&!extra,"arguments");
 const action=mode.slice(2);
 check(mode==="--verify"?expected===undefined:/^(0|[1-9]\d*)$/.test(expected),"expected_revision_required");
 const root=path.resolve(__dirname,"../.."),state=path.join(root,".local/seo-rank-loop/platform-imports");
 const {api}=require(path.join(root,".local/seo-thursday-20261126/runtime.cjs"));
 const receipt=await reconcile({api,state,action,folder:source,expected:Number(expected),target:source});
 console.log(JSON.stringify(receipt));
 if(receipt.status!=="verified")process.exitCode=2;
})().catch(e=>{console.error(/^[a-z_]{1,50}$/.test(e.message)?e.message:"check_remote_readback_before_retry");process.exitCode=1;});
