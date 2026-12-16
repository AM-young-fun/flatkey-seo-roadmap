"use strict";
// Read only Flatkey's finalized search windows and session_start on the original GA4 property.
const fs = require("node:fs")
const path = require("node:path")
const {shift,requestFor} = require("./release-collect.cjs")
const prop = "541304395"
const site = "sc-domain:flatkey.ai"
const zone = "America/Los_Angeles"
const countries = {US:"usa",ES:"esp"}
const hosts = ["flatkey.ai","www.flatkey.ai","console.flatkey.ai"]
const currentDay = tz=>new Intl.DateTimeFormat("en-CA",{timeZone:tz}).format(new Date())
const exact = (fieldName,value)=>({filter:{fieldName,stringFilter:{matchType:"EXACT",value,caseSensitive:true}}})
const where = [ {filter:{fieldName:"hostName",inListFilter:{values:hosts,caseSensitive:false}}}, exact("eventName","session_start") ]
function gaRequest(startDate,endDate,omit){
  const expressions=[...where]
  if(omit)expressions.push({notExpression:exact("countryId","CN")})
  return {dateRanges:[{startDate,endDate}],dimensionFilter:{andGroup:{expressions}},
    metrics:[{name:"sessions"}],dimensions:[{name:"date"},{name:"sessionDefaultChannelGroup"}],limit:"10000"}
}
function select(report) {
  return report.actions.flatMap(item=>{
    const m=/^(.+) · (US|ES)$/.exec(item.title)
    if(!["点击下滑","点击增长","增长加推"].includes(item.kind)||!item.reason.startsWith("待核")||!item.reason.includes("缺行")||
      !m||!Object.hasOwn(countries,m[2])||!/^https:\/\/flatkey\.ai\/[^?#\s]*$/.test(item.url))return []
    return [{id:item.id,scope:"query-page-market",market:m[2],keyword:m[1],url:item.url}]
  })
}
async function main(){
  if(!require("./workday.cjs").canRun())return
  const day=currentDay("Asia/Shanghai"), dir=path.join(__dirname,"data",day),home=path.dirname(__dirname)
  const read=n=>JSON.parse(fs.readFileSync(path.join(dir,n+".json"),"utf8"))
  const gsc=read("gsc"),report=read("daily")
  const {end,cutoff}=gsc, start=shift(end,-13)
  if(report.day!==day||gsc.property!==site||gsc.gaps.length||end>cutoff||cutoff>shift(currentDay(zone),-1)||cutoff<shift(currentDay(zone),-2)||
     gsc.days.slice(-14).join(",")!==Array.from({length:14},(_,i)=>shift(start,i)).join(","))throw Error("invalid_window")
  const output=path.join(dir,"traffic-check.json")
  const prev=fs.existsSync(output)?read("traffic-check"):null
  const cache=prev?.day===day&&prev.end===end&&prev.property===prop&&prev.site===site?prev:null
  const runtime=path.join(home,"seo-local-collector-runtime")
  process.env.SEO_GOOGLE_SERVICE_ACCOUNT_JSON=fs.readFileSync(path.join(home,"google/flatkey-seo-reader.json"),"utf8")
  require(path.join(runtime,"scripts/server-seo-report-scalars.cjs")).bootstrap()
  const {getGoogleReadAccessToken}=require(path.join(runtime,"src/lib/google-read-auth.ts"))
  async function post(request,ga,prior){
    if(prior?.ok&&JSON.stringify(prior.request)===JSON.stringify(request))return prior
    const url=ga?"https://analyticsdata.googleapis.com/v1beta/properties/"+prop+":runReport":
     "https://www.googleapis.com/webmasters/v3/sites/"+encodeURIComponent(site)+"/searchAnalytics/query"
    const checkedAt=new Date().toISOString()
    try{
      const token=await getGoogleReadAccessToken("https://www.googleapis.com/auth/"+(ga?"analytics":"webmasters")+".readonly")
      const r=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(35000),
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(request)})
      if(!r.ok){await r.body?.cancel();return {request,checkedAt,ok:false,code:r.status}}
      return {request,checkedAt,ok:true,data:await r.json()}
    }catch{return {request,checkedAt,ok:false}}
  }
  const all=await post(gaRequest(start,end,false),true,cache?.all)
  const excludingCN=await post(gaRequest(start,end,true),true,cache?.excludingCN)
  const country={}
  for(const [side,startDate,endDate] of [["before",start,shift(end,-7)],["after",shift(end,-6),end]]){
    const request={startDate,endDate,dimensions:["country"],aggregationType:"byProperty",type:"web",dataState:"final",rowLimit:1000}
    country[side]=await post(request,false,cache?.country?.[side])
  }
  const queries={}
  for(const target of select(report)){
    const prior=cache?.queries[target.id]
    const before=await post(requestFor(target,start,shift(end,-7),false),false,prior?.before)
    const after=await post(requestFor(target,shift(end,-6),end,false),false,prior?.after)
    queries[target.id]={target,before,after}
  }
  const tmp=output+".tmp-"+process.pid
  fs.writeFileSync(tmp,JSON.stringify({day,site,property:prop,zone,start,end,all,excludingCN,queries,country}),{mode:0o600})
  fs.renameSync(tmp,output)
  console.log("GA4 and GSC",all.ok,excludingCN.ok,Object.keys(queries).length)
}
module.exports={select,gaRequest}
if(require.main===module)main().catch(e=>{console.error(e.code||e.name);process.exitCode=1})
