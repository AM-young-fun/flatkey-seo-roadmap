const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(root,'src',n.slice(2)):n,p,...r)};require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const now=new Date('2026-11-23T10:00:00Z');
function rawPage(task,total=2000){return{status_code:20000,tasks_error:0,tasks_count:1,cost:.1,tasks:[{id:'provider-'+task.offset,status_code:20000,cost:.1,data:{tag:task.tag,offset:task.offset,limit:task.limit},result:[{target:task.target,location_code:task.location_code,language_code:task.language_code,total_count:total,items_count:Math.min(task.limit,total-task.offset),items:Array.from({length:Math.min(task.limit,total-task.offset)},(_,i)=>({keyword_data:{keyword:'gpu pricing '+(task.offset+i),location_code:task.location_code,language_code:task.language_code},ranked_serp_element:{last_updated_time:'2026-11-20T00:00:00Z',serp_item:{type:'organic',rank_group:i%100+1,url:'https://flatkey.ai/blog/pricing'}}}))}]}]};}
async function fixture(fn){
 const records=new Map(),runs=new Map(),events=[],requests=[];let monthReserved=0,queue=Promise.resolve();
 const db={$executeRaw:async()=>1,seoWorkflowRecord:{findMany:async()=>{throw Error("batch selection forbidden")},findUnique:async({where})=>records.get(where.key)||null,create:async({data})=>{records.set(data.key,structuredClone(data));return data},updateMany:async({where,data})=>{const old=records.get(where.key);if(!old||old.version!==where.version)return{count:0};records.set(where.key,{...old,...structuredClone(data)});return{count:1}}},seoWorkflowEvent:{findUnique:async({where})=>events.find(e=>e.requestId===where.requestId),create:async({data})=>{events.push(data);return data}},dataForSeoConnection:{findUnique:async()=>({siteDomain:"flatkey.ai",connectionVersion:3,encryptedCredentials:'fixture-encrypted'})},dataForSeoRun:{findUnique:async({where})=>runs.get(where.requestId)||null,aggregate:async()=>({_sum:{budgetCostMicros:monthReserved}}),create:async({data})=>{if(runs.has(data.requestId))throw Error('duplicate page');runs.set(data.requestId,{...structuredClone(data),createdAt:now});return data},update:async({where,data})=>{runs.set(where.requestId,{...runs.get(where.requestId),...structuredClone(data)});return runs.get(where.requestId)}}};
 db.$transaction=fn=>{const pending=queue.then(()=>fn(db));queue=pending.catch(()=>{});return pending;};
 let human=false;
 const load=Module._load;Module._load=function(n,p,m){if(n==='next/headers')return{cookies:async()=>({get:()=>({value:human})})};
 if(n==='@/lib/auth')return{isAuthEnabled:()=>true,isValidAuthToken:async v=>v};
 if(n==='@/lib/seo-analytics-access')return{privateAnalyticsHeaders:{'Cache-Control':'private, no-store'}};
 if(n==='@/lib/services/ranking-coverage-access')return{authorizeSavedRankingCoverage:async r=>r.headers.get('authorization')==='Bearer fixture'};
 if(n==='@/lib/ranking-import')return{readImportJson:async r=>r.json()};
 if(n==='server-only')return{};if(n==='@/lib/prisma')return{prisma:db};if(n==='@/lib/dataforseo-credentials')return{decryptDataForSeoCredentials:()=>({apiLogin:'fixture-login',apiPassword:'fixture-password'})};return load.call(this,n,p,m);};
 const source=path.join(root,'src/lib/services/growth-discovery.ts');delete require.cache[source];const oldFetch=global.fetch,oldStop=process.env.DISABLE_EXTERNAL_FETCH;delete process.env.DISABLE_EXTERNAL_FETCH;
 let responder=async task=>new Response(JSON.stringify(rawPage(task),null,1));global.fetch=async(url,options)=>{assert.equal(url,'https://api.dataforseo.com/v3/dataforseo_labs/google/ranked_keywords/live');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).length,1);const task=JSON.parse(options.body)[0];requests.push(task);return responder(task);};
 const route=path.join(root,'src/app/api/seo/growth/discovery/route.ts');
 delete require.cache[route];
 try{
   const api=require(source),{POST}=require(route);
   const post=(body,headers={},asHuman=false)=>{
     human=asHuman;
     return POST(new Request('https://test.invalid/api/seo/growth/discovery',{method:'POST',headers:{authorization:'Bearer fixture',...headers},body:JSON.stringify(body)}));
   };
   const approved=async(country='US',periodKey='2026-11-17',approve=true)=>{
     const id='period_'+periodKey+'_'+country;
     const {state}=await api.saveGrowthDiscovery({action:'prepare',id,expectedVersion:0,site:'flatkey.ai',country,language:country==='US'?'en':'es-ES',periodKey,limit:1000,maxPages:1},'collector',now);
     const spec={id,manifestHash:state.manifest.hash,maxCostMicros:132000};
     if(approve)await api.saveGrowthDiscovery({action:'approve',...spec,expectedVersion:1},'human',now);
     return{action:'executeApprovedFirstPage',...spec,expectedVersion:2};
   };
   const execute=(cmd,time=now)=>api.executeApprovedFirstPage(cmd,'collector',time);
   await fn({api,approved,execute,post,records,runs,events,requests,db,setReserved:n=>{monthReserved=n},setResponder:r=>{responder=r}});
 }finally{
   global.fetch=oldFetch;Module._load=load;
   if(oldStop===undefined)delete process.env.DISABLE_EXTERNAL_FETCH;else process.env.DISABLE_EXTERNAL_FETCH=oldStop;
   delete require.cache[source];delete require.cache[route];
 }
}
test('only an authenticated collector with no Origin may submit exact fields, no approval by collector',async t=>{
 t.mock.timers.enable({apis:['Date'],now:now.getTime()});
 await fixture(async({api,post,approved,requests,runs,events})=>{
   const cmd=await approved();
   for(const [headers,human] of [[{authorization:''},false],[{origin:''},false],[{origin:'https://test.invalid'},false],[{origin:'https://test.invalid'},true],[{},true]])
     assert.equal((await post(cmd,headers,human)).status,403);
   await assert.rejects(api.executeApprovedFirstPage(cmd,'human',now),{code:'collector_required'});
   assert.equal((await post({...cmd,action:'approve'})).status,403);
   for(const diff of [{extra:true},{expectedVersion:'2'},{maxCostMicros:131999},{maxCostMicros:132001},{id:'period_2026-11-17_BR'},{id:'other'},{manifestHash:'X'}])
     assert.equal((await post({...cmd,...diff})).status,400);
   assert.equal(requests.length,0);assert.equal(runs.size,0);assert.equal(events.length,2);
   const r=await post(cmd);
   assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
   assert.deepEqual(await r.json(),{status:'SAVED',paidRequests:1,complete:false});
   assert.equal((await post(cmd)).status,403);assert.equal(requests.length,1);
 });
});
test('exact ES first page ignores older US, synchronizes a concurrent duplicate and never advances after truncation',()=>fixture(async({approved,execute,requests,records,runs,events})=>{
 const us=await approved(),es=await approved('ES');
 const results=await Promise.allSettled([execute(es),execute(es)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.deepEqual(results.find(r=>r.status==='fulfilled').value,{status:'SAVED',paidRequests:1,complete:false});
 assert.equal(records.get('growth-discovery:'+us.id).version,2);
 const saved=records.get('growth-discovery:'+es.id).payload;
 assert.equal(saved.reason,'APPROVED_PAGE_LIMIT_REACHED');assert.equal(saved.pages[0].truncated,true);
 assert.equal(runs.size,1);assert.equal(events.length,6);
 const ledger=runs.get('discovery-2026-11-17-flatkey-ai-ES');
 assert.equal(ledger.status,'COMPLETED');assert.equal(ledger.actualCostMicros,100000);
 assert.equal(ledger.budgetCostMicros,132000);assert.ok(ledger.rawResponse);
 assert.equal(requests.length,1);assert.equal(requests[0].tag,ledger.requestId);
 assert.equal(requests[0].limit,1000);assert.equal(requests[0].offset,0);
 assert.equal(requests[0].target,'flatkey.ai');
 await assert.rejects(execute({...es,expectedVersion:saved.version}));
}));
test('missing, mismatched, expired, unapproved, or not-yet-due original approvals cannot reserve a page',()=>fixture(async({approved,execute,requests,runs,records,events})=>{
 const cmd=await approved(),row=records.get('growth-discovery:'+cmd.id);
 await assert.rejects(execute(await approved('ES','2026-11-17',false)));
 await assert.rejects(execute(await approved('US','2026-12-01')),{code:'discovery_not_due'});
 await assert.rejects(execute(cmd,new Date(now.getTime()+86400000)));
 for(const patch of [{id:'period_2026-11-03_US'},{expectedVersion:3},{manifestHash:'0'.repeat(64)}])await assert.rejects(execute({...cmd,...patch}));
 const state=structuredClone(row.payload),a=state.approval;
 for(const patch of [{id:'drift'},{version:3},{reason:'REVIEW_PENDING'},{complete:true},{nextPage:1},{pages:[{status:'UNKNOWN'}]},
   {approval:null},...['unparseable','2026-11-22T00:00:00Z','2026-11-24T00:00:00Z'].map(approvedAt=>({approval:{...a,approvedAt}})),
   {approval:{...a,actor:'collector'}},{approval:{...a,hash:'0'.repeat(64)}},{approval:{...a,maxCostMicros:132001}}]){
   row.payload={...state,...patch};await assert.rejects(execute(cmd));
 }
 row.payload=state;
 const event=events[1];
 event.requestHash='0'.repeat(64);await assert.rejects(execute(cmd),{code:'discovery_approval_changed'});
 assert.equal(requests.length,0);assert.equal(runs.size,0);
}));
test('modified period, site, language, cursor, scope, page identity or cap fails even with a recomputed hash',()=>fixture(async({approved,execute,requests,records,runs})=>{
 const {collectionHash}=require('../src/lib/growth-collection.ts'),cmd=await approved(),state=records.get('growth-discovery:'+cmd.id).payload;
 const {hash:_hash,...m}=state.manifest,page=m.pages[0];
 for(const diff of [{periodKey:undefined},{periodKey:'2026-11-03'},{id:'period_2026-11-17_ES'},{site:'rackrate.org'},{language:'es-ES'},{country:'JP'},{limit:999},{maxPages:2},{maxCostMicros:132001},
   ...[{offset:1},{index:1},{runId:'wrong'},{maxCostMicros:132001}].map(p=>({pages:[{...page,...p}]}))]){
   const changed={...m,...diff},manifestHash=collectionHash(changed);
   state.manifest={...changed,hash:manifestHash};state.approval.hash=manifestHash;
   await assert.rejects(execute({...cmd,manifestHash}));
 }
 assert.equal(requests.length,0);assert.equal(runs.size,0);
}));
test('emergency stop, monthly cap, connection change and existing UNKNOWN ledger prevent a second request',()=>fixture(async({approved,execute,requests,runs,setReserved,db})=>{
 const cmd=await approved();
 process.env.DISABLE_EXTERNAL_FETCH='true';await assert.rejects(execute(cmd),{code:'discovery_stopped'});delete process.env.DISABLE_EXTERNAL_FETCH;
 setReserved(4868001);await assert.rejects(execute(cmd),{code:'discovery_budget'});setReserved(4868000);
 const get=db.dataForSeoConnection.findUnique;db.dataForSeoConnection.findUnique=async()=>({connectionVersion:4});
 await assert.rejects(execute(cmd),{code:'discovery_connection_changed'});db.dataForSeoConnection.findUnique=get;
 runs.set('discovery-2026-11-17-flatkey-ai-US',{status:'UNKNOWN'});
 await assert.rejects(execute(cmd),{code:'discovery_page_exists'});assert.equal(requests.length,0);
}));
test('pre-submit readback checks exact live claim, connection, ledger, body and reserved cost',async()=>{
 for(const [table,diff] of [['seoWorkflowRecord',{id:'other'}],['seoWorkflowRecord',{approval:null}],['dataForSeoConnection',{siteDomain:'other'}],
    ...[{requestId:'other'},{connectionVersion:4},{requestJson:[]},{budgetCostMicros:132001},{estimatedCostMicros:1},{rawResponse:''}].map(p=>['dataForSeoRun',p])]){
   await fixture(async({approved,execute,requests,db,runs})=>{
     const cmd=await approved(),get=db[table].findUnique;let claimReads=0;
     db[table].findUnique=async q=>{
       const r=await get(q);
       if(!r||!runs.size)return r;
       if(table==='seoWorkflowRecord')return q.select&&r.status==='PAGE_CLAIMED'&&++claimReads===2?{...r,payload:{...r.payload,...diff}}:r;
       return{...r,...diff};
     };
     assert.deepEqual(await execute(cmd),{status:'NEEDS_REVIEW',paidRequests:0,complete:false});
     assert.equal(requests.length,0);await assert.rejects(execute(cmd));
   });
 }
});
test('network ambiguity, malformed raw and over-budget receipts remain UNKNOWN without another POST',async()=>{
 for(const responder of [async()=>{throw Error('offline')},async()=>new Response('{'),async task=>new Response(JSON.stringify({...rawPage(task),cost:0.2}))]){
   await fixture(async({approved,execute,requests,runs,setResponder})=>{
     const cmd=await approved();setResponder(responder);
     assert.deepEqual(await execute(cmd),{status:'UNKNOWN',paidRequests:1,complete:false});
     await assert.rejects(execute(cmd));assert.equal(requests.length,1);
     assert.equal([...runs.values()][0].status,'UNKNOWN');
   });
 }
});
test('one verified non-truncated response can be complete exactly on the monthly boundary',()=>fixture(async({approved,execute,requests,setResponder,setReserved})=>{
 setReserved(4868000);setResponder(async task=>new Response(JSON.stringify(rawPage(task,3))));
 assert.deepEqual(await execute(await approved()),{status:'SAVED',paidRequests:1,complete:true});assert.equal(requests.length,1);
}));
