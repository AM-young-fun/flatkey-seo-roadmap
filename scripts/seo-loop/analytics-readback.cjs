"use strict";
const {isDeepStrictEqual:same}=require("node:util");
const crypto=require("node:crypto");
// PostgreSQL JSONB can round the last binary digit when serializing a float.
// Never relax equality for a count, date, URL, query, evidence or any other metric.
function matchesPayload(actual,expected){
  if(same(actual,expected))return true;
  if(!actual || !["gsc-site","gsc-pages","gsc-page-queries"].includes(expected?.kind) || actual.kind!==expected.kind)return false;
  const copy=structuredClone(actual);
  const rows=x=>x.kind==="gsc-site"?[x]:x.rows;
  const a=rows(copy), b=rows(expected);
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++){
    const n=a[i]?.position,m=b[i]?.position;
    if(n===m)continue;
    const impressions=b[i].impressions;
    if(!Number.isFinite(n)||!Number.isFinite(m)||!Number.isSafeInteger(impressions)||impressions<1||
       Math.abs(n-m)>3*Number.EPSILON*Math.abs(m)||Math.abs(n-m)>1e-12||
       Math.round(n*impressions)!==Math.round(m*impressions))return false;
    a[i].position=m;
  }
  return same(copy,expected);
}
const canonical=obj=>Array.isArray(obj)?obj.map(canonical):obj && typeof obj==="object"?
  Object.fromEntries(Object.entries(obj).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):obj;
const hash=obj=>crypto.createHash("sha256").update(JSON.stringify(canonical(obj))).digest("hex");
async function verifyDays(kind,values,rows,read){
  const result=[];
  for(const r of values){
    const hits=rows.filter(x=>x.kind===kind && x.date===r.date);
    const out={kind,date:r.date,hash:hash(r),actual:hits[0]?.hash,status:"conflict"};
    if(hits.length===1 && hits[0].complete===r.complete){
      if(out.hash===out.actual)out.status="exact";
      else if(kind.startsWith("gsc-")){
        const full=await read(r.date);
        if(full.length===1 && full[0].kind===kind && full[0].date===r.date && full[0].complete===r.complete &&
           hash(full[0].payload)===out.actual && matchesPayload(full[0].payload,r))out.status="position_precision";
      }
    }
    result.push(out);
  }
  return result;
}
module.exports={matchesPayload,verifyDays};
