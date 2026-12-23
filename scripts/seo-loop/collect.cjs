// Read-only catalog, sitemap and GSC final observations. No paid API endpoint.
const fs=require('node:fs'), path=require('node:path'), {parseEnv}=require('node:util'), {setTimeout:sleep}=require('node:timers/promises')
const home=path.resolve(__dirname,'../../.local'),privateLoop=path.join(home,'seo-rank-loop')
const day=tz=>new Intl.DateTimeFormat('en-CA',{timeZone:tz}).format(new Date())
const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)
const stamp=()=>new Date().toISOString(), today=day('Asia/Shanghai'), cutoff=shift(day('America/Los_Angeles'),-1)
const dir=path.join(privateLoop,'data',today),cache=path.join(privateLoop,'gsc-final')
for(const x of [dir,cache])fs.mkdirSync(x,{recursive:true,mode:0o700})
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
function save(file,data){const tmp=file+'.'+process.pid;fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600});fs.renameSync(tmp,file)}
const known=new Set(['flatkey.ai','flatkey-seo-roadmap.vercel.app'])
async function get(url,params={}){
 if(!known.has(new URL(url).hostname)||!url.startsWith('https://'))throw Error('origin')
 for(let i=0;i<3;i++){
  try{
   const res=await fetch(url,{...params,redirect:'error',signal:AbortSignal.timeout(45000)})
   if(!res.ok){await res.body?.cancel();throw Error('HTTP_'+res.status)}
   return res
  }catch(e){if(i===2||/^HTTP_4(?!29)/.test(e.message))throw e;await sleep(900*2**i)}
 }
}
const fresh=process.argv.includes('--refresh')
async function catalog(){
 const file=path.join(dir,'catalog.json')
 if(!fresh&&fs.existsSync(file))return
 const token=process.env.SEO_IMPORT_TOKEN||parseEnv(fs.readFileSync(path.join(home,'seo-analytics-sync.env'),'utf8')).SEO_PREVIEW_UPSTREAM_TOKEN
 if(!token)throw Error('no_credentials')
 const result=await (await get('https://flatkey-seo-roadmap.vercel.app/api/seo/growth?view=all-keyword-overview',{headers:{Authorization:'Bearer '+token}})).json()
 const rows=result.targets.filter(t=>t.site==='flatkey.ai')
 if(!rows.length||!result.generatedAt)throw Error('catalog_empty')
 save(file,{readAt:stamp(),generatedAt:result.generatedAt,targets:rows})
 console.log('Platform targets',rows.length,'SERP ranked',rows.filter(t=>t.rankSource==='serp'&&t.rank>0).length)
}
async function sitemaps(){
 const file=path.join(dir,'sitemap.json')
 if(!fresh&&fs.existsSync(file))return
 const loc=async u=>[...(await (await get(u)).text()).matchAll(/<loc>\s*([^<>]+?)\s*<\/loc>/g)].map(m=>m[1].replaceAll('&amp;','&'))
 const index=await loc('https://flatkey.ai/sitemap.xml')
 const children=index.filter(x=>/^https:\/\/flatkey[.]ai\/sitemaps\/[a-zA-Z0-9/_-]+\.xml$/.test(x))
 if(!children.length||children.length!==index.length||children.length>50)throw Error('sitemap_index')
 const urls=new Set(), counts={}
 for(const u of children){const entries=await loc(u);if(!entries.length)throw Error('empty_sitemap')
 for(const x of entries)if(x.startsWith('https://flatkey.ai/'))urls.add(x)
 counts[u]=entries.length}
 save(file,{readAt:stamp(),counts,urls:[...urls].sort()})
 console.log('Sitemap',children.length,urls.size)
}
async function gsc(){
 const browser=require('../../scripts/seo-loop/browser-source.cjs')
 const property='sc-domain:flatkey.ai'
 const {fetchGscDateCoverage}=require('../../scripts/seo-loop/browser-analytics.cjs').create()
 const dates=await fetchGscDateCoverage(shift(cutoff,-60),cutoff,{property,aggregation:'byProperty'})
 const end=Object.keys(dates).sort().at(-1)
 if(!end||!dates[shift(end,-27)])throw Error('incomplete_window')
 const start=shift(end,-27)
 const days=[],gaps=[]
 // Retain the original 28-day ledger and an independent, equally long comparison period.
 const historyOnly=process.argv.includes('--history-only')
 if(historyOnly&&read(path.join(dir,'gsc.json')).end!==end)throw Error('different_final_day')
 const historyStart=shift(end,-55), historyEnd=shift(start,-1)
 async function period(first,last,days,gaps){
 for(let d=first;d<=last;d=shift(d,1)){
   if(!dates[d]){gaps.push(d);continue}
   const file=path.join(cache,d+'.json')
   if(fs.existsSync(file)&&(!fresh||d<shift(end,-2))){
    const v=read(file)
    if(v.date===d&&v.startDate===d&&v.endDate===d&&v.aggregationType==='byPage'&&v.complete===true&&v.property===property&&v.type==='web'&&v.dataState==='final'&&v.dimensions.join(',')==='country,page,query'){days.push(d);continue}
   }
   const req={startDate:d,endDate:d,type:'web',dataState:'final',aggregationType:'byPage',dimensions:['country','page','query'],rowLimit:25000}
   const rows=[],seen=new Set();let complete=false,sourceHash,observedAt
   for(let i=0;i<50000;i+=25000){
    const v=browser.gsc(property,{...req,startRow:i})
    sourceHash=v.sourceHash;observedAt=v.observedAt
    if(v.responseAggregationType!=='byPage')throw Error('wrong_aggregation')
    for(const r of v.rows||[]){
     const k=JSON.stringify(r.keys)
     if(seen.has(k)||r.keys?.length!==3||!r.keys.every(s=>typeof s==='string'&&s.length>0)||!Number.isFinite(r.position)||r.position<=0||!Number.isSafeInteger(r.impressions)||r.impressions<1||!Number.isSafeInteger(r.clicks)||r.clicks<0)throw Error('invalid_row')
     seen.add(k);rows.push(r)
    }
    if((v.rows||[]).length<25000){complete=true;break}
   }
   if(!complete)gaps.push(d)
   else days.push(d)
   if(fs.existsSync(file)){
     const old=read(file)
     if(!old.complete||!require('node:util').isDeepStrictEqual(old.rows,rows))throw Error('browser_archive_conflict')
   }else save(file,{date:d,observedAt,source:'browser-export',sourceHash,property,...req,complete,rows})
 }
 }
 if(!historyOnly){
 await period(start,end,days,gaps)
 save(path.join(dir,'gsc.json'),{readAt:stamp(),property,start,end,cutoff,days,gaps})
 console.log('Final days',start,end,days.length,'cutoff',cutoff,'gaps',gaps)
 if(gaps.length)throw Error('missing_days')
 }
 const before=[],missing=[]
 try { await period(historyStart,historyEnd,before,missing) }
 catch { for(let d=historyStart;d<=historyEnd;d=shift(d,1))if(!before.includes(d)&&!missing.includes(d))missing.push(d) }
 save(path.join(dir,'gsc-before.json'),{readAt:stamp(),property,start:historyStart,end:historyEnd,cutoff,days:before,gaps:missing})
 console.log('Comparison dates',historyStart,historyEnd,before.length,'gaps',missing.length)
 if(!historyOnly && before.length===28 && days.length===28){
   const file=path.join(dir,'gsc-ranges.json')
   const prior=fs.existsSync(file)?read(file):null
   const ranges=[]
   for(const [period,startDate,endDate] of [['before',historyStart,historyEnd],['after',start,end]]){
    for(const country of ['usa','esp']){
     const request={startDate,endDate,type:'web',dataState:'final',aggregationType:'byPage',dimensions:['country','page','query'],rowLimit:25000,
       dimensionFilterGroups:[{filters:[{dimension:'country',operator:'equals',expression:country}]}]}
     const saved=prior?.ranges?.find(r=>r.period===period&&r.country===country&&r.property===property&&r.complete&&r.status==='ok'&&
        !r.sourceRowsSha256&&r.rows?.length===r.sourceRowCount&&JSON.stringify(r.request)===JSON.stringify(request))
     if(saved&&prior.day===today&&prior.property===property){ranges.push(saved);continue}
     const meta={country,period,property,request,observedAt:stamp()}
     try {
       const v=browser.gsc(property,request)
       Object.assign(meta,{source:'browser-export',sourceHash:v.sourceHash,observedAt:v.observedAt})
       const rows=v.rows??[]
       if(v.responseAggregationType!=='byPage'||!Array.isArray(rows)||rows.length>=request.rowLimit)throw Error('partial_range')
       ranges.push({...meta,status:'ok',complete:true,rows,sourceRowCount:rows.length})
     }catch{
       ranges.push({...meta,status:'unavailable',complete:false})
     }
    }
   }
   if (!prior||ranges.every(r=>r.complete))save(file,{schemaVersion:1,day:today,property,timeZone:'America/Los_Angeles',ranges})
   else save(path.join(dir,'gsc-ranges-partial-'+Date.now()+'.json'),{schemaVersion:1,day:today,property,timeZone:'America/Los_Angeles',ranges})
   console.log('Final market periods',ranges.filter(r=>r.complete).length,'/4')
 }
 if(historyOnly&&missing.length)throw Error('missing_comparison_dates')
}
;(async()=>{
 const jobs=process.argv.includes('--history-only')?{gsc}:{catalog,sitemaps,gsc}
 for(const [name,fn] of Object.entries(jobs)){
  try{await fn()}catch(e){const m=/^[A-Za-z_0-9]{1,45}$/.test(e.message)?e.message:(e.cause?.code||e.name);console.error(name,m);process.exitCode=1}
 }
})()
