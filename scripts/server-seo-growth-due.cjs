"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const origin="https://flatkey-seo-roadmap.vercel.app";
async function collectGrowthDueReview({credential,fetchImpl=fetch,now=new Date()}){
 if(!credential)throw Error("missing_growth_due_credential");
 const api=async(route,method="GET")=>{const r=await fetchImpl(origin+route,{method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(90000),headers:{Authorization:"Bearer "+credential}});const x=await r.json();if(!r.ok)throw Error(`growth_due_http_${r.status}`);return x;};
 const due=await api("/api/seo/growth/collection/due","POST");if(due.paidRequests!==0)throw Error("unexpected_paid_due_result");
 const readback=[];
 if(due.serp){const r=await api("/api/seo/growth/collection?periodKey="+encodeURIComponent(due.periodKey));if(r.paidRequests!==0||r.state?.version!==due.serp.version||r.state?.manifest?.hash!==due.serp.manifestHash)throw Error("growth_due_serp_readback_changed");readback.push({scope:"SERP",periodKey:due.periodKey,version:r.state.version,manifestHash:r.state.manifest.hash,maxCostMicros:r.state.manifest.maxCostMicros});}
 for(const s of due.labs??[]){const r=await api("/api/seo/growth/discovery?id="+encodeURIComponent(s.id));if(r.paidRequests!==0||r.state?.version!==s.version||r.state?.manifest?.hash!==s.manifestHash)throw Error("growth_due_labs_readback_changed");readback.push({scope:"LABS",id:s.id,version:r.state.version,manifestHash:r.state.manifest.hash,maxCostMicros:r.state.manifest.maxCostMicros});}
 return{observedAt:now.toISOString(),due,readback,paidRequests:0,complete:due.status!=="NEEDS_REVIEW"&&due.status!=="CADENCE_REVIEW_REQUIRED"};
}
async function main(){const option=name=>process.argv.find(x=>x.startsWith("--"+name+"="))?.slice(name.length+3);let credential=process.env.SEO_IMPORT_TOKEN;const settings=option("settings");if(!credential&&settings){const{tokenFile}=JSON.parse(await fs.readFile(settings,"utf8"));const st=await fs.lstat(tokenFile);if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077))throw Error("collector_token_file_permissions");credential=(await fs.readFile(tokenFile,"utf8")).trim();}const result=await collectGrowthDueReview({credential}),out=path.resolve(option("out")??".local/seo-growth-due-review.json");await fs.mkdir(path.dirname(out),{recursive:true,mode:0o700});await fs.writeFile(out,JSON.stringify(result,null,2)+"\n",{mode:0o600});console.log(JSON.stringify({output:out,status:result.due.status,periodKey:result.due.periodKey,prepared:result.due.prepared,notificationNeeded:result.due.notificationNeeded??false,paidRequests:0}));if(!result.complete)process.exitCode=1;}
module.exports={collectGrowthDueReview};if(require.main===module)main().catch(e=>{console.error(e.code??e.message);process.exitCode=1});
