const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(root,'src',n.slice(2)):n,p,...r)};require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const now=new Date('2026-11-23T10:00:00Z');
function rawPage(task,total=2000){return{status_code:20000,tasks_error:0,tasks_count:1,cost:.1,tasks:[{id:'provider-'+task.offset,status_code:20000,cost:.1,data:{tag:task.tag,offset:task.offset,limit:task.limit},result:[{target:task.target,location_code:task.location_code,language_code:task.language_code,total_count:total,items_count:Math.min(task.limit,total-task.offset),items:Array.from({length:Math.min(task.limit,total-task.offset)},(_,i)=>({keyword_data:{keyword:'gpu pricing '+(task.offset+i),location_code:task.location_code,language_code:task.language_code},ranked_serp_element:{last_updated_time:'2026-11-20T00:00:00Z',serp_item:{type:'organic',rank_group:i%100+1,url:'https://flatkey.ai/blog/pricing'}}}))}]}]};}
async function fixture(fn){
 const records=new Map(),runs=new Map(),events=[],requests=[];let monthReserved=0,queue=Promise.resolve();
 const db={$executeRaw:async()=>1,seoWorkflowRecord:{findMany:async()=>[...records.values()].map(row=>({payload:row.payload})),findUnique:async({where})=>records.get(where.key)||null,create:async({data})=>{records.set(data.key,structuredClone(data));return data},updateMany:async({where,data})=>{const old=records.get(where.key);if(!old||old.version!==where.version)return{count:0};records.set(where.key,{...old,...structuredClone(data)});return{count:1}}},seoWorkflowEvent:{create:async({data})=>{events.push(data);return data}},dataForSeoConnection:{findUnique:async()=>({connectionVersion:3,encryptedCredentials:'fixture-encrypted'})},dataForSeoRun:{findUnique:async({where})=>runs.get(where.requestId)||null,aggregate:async()=>({_sum:{budgetCostMicros:monthReserved}}),create:async({data})=>{if(runs.has(data.requestId))throw Error('duplicate page');runs.set(data.requestId,{...structuredClone(data),createdAt:now});return data},update:async({where,data})=>{runs.set(where.requestId,{...runs.get(where.requestId),...structuredClone(data)});return runs.get(where.requestId)}}};
 db.$transaction=fn=>{const pending=queue.then(()=>fn(db));queue=pending.catch(()=>{});return pending;};
 const load=Module._load;Module._load=function(n,p,m){if(n==='server-only')return{};if(n==='@/lib/prisma')return{prisma:db};if(n==='@/lib/dataforseo-credentials')return{decryptDataForSeoCredentials:()=>({apiLogin:'fixture-login',apiPassword:'fixture-password'})};return load.call(this,n,p,m);};
 const source=path.join(root,'src/lib/services/growth-discovery.ts');delete require.cache[source];const oldFetch=global.fetch,oldStop=process.env.DISABLE_EXTERNAL_FETCH;delete process.env.DISABLE_EXTERNAL_FETCH;
 let responder=async task=>new Response(JSON.stringify(rawPage(task),null,1));global.fetch=async(url,options)=>{assert.equal(url,'https://api.dataforseo.com/v3/dataforseo_labs/google/ranked_keywords/live');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');const task=JSON.parse(options.body)[0];requests.push(task);return responder(task);};
 try{const api=require(source);const approve=async(id='worker',maxPages=2)=>{let r=await api.saveGrowthDiscovery({action:'prepare',id,expectedVersion:0,site:'flatkey.ai',country:'US',language:'en',limit:1000,maxPages},'collector',now);r=await api.saveGrowthDiscovery({action:'approve',id,expectedVersion:r.state.version,manifestHash:r.state.manifest.hash,maxCostMicros:r.state.manifest.maxCostMicros},'human',now);return r.state;};await fn({api,approve,records,runs,requests,events,setResponder:r=>{responder=r},setReserved:n=>{monthReserved=n}});}finally{global.fetch=oldFetch;Module._load=load;if(oldStop===undefined)delete process.env.DISABLE_EXTERNAL_FETCH;else process.env.DISABLE_EXTERNAL_FETCH=oldStop;delete require.cache[source];}
}
test('no approved discovery manifest makes zero provider requests and creates no page ledger',()=>fixture(async({api,requests,runs})=>{const r=await api.runGrowthDiscoveryCron({now});assert.equal(r.status,'AWAITING_REVIEWED_DISCOVERY_MANIFEST');assert.equal(r.paidRequests,0);assert.equal(requests.length,0);assert.equal(runs.size,0);}));
test('approved worker collects offset 0 then 1000 once, saves byte-for-byte raw receipts before normalized cursor progress',()=>fixture(async({api,approve,requests,runs})=>{
 await approve();const r=await api.runGrowthDiscoveryCron({now});assert.equal(r.status,'COMPLETE');assert.equal(r.paidRequests,2);assert.deepEqual(requests.map(t=>t.offset),[0,1000]);assert.equal(runs.size,2);
 for(const task of requests){const run=runs.get(task.tag);assert.equal(run.status,'COMPLETED');assert.equal(run.rawResponse,JSON.stringify(rawPage(task),null,1));assert.equal(run.normalized.rows[0].sourceSerpUpdatedAt,'2026-11-20T00:00:00.000Z');}
 const state=await api.loadGrowthDiscovery('worker');assert.equal(state.complete,true);assert.equal(state.nextPage,2);await api.runGrowthDiscoveryCron({now});assert.equal(requests.length,2);
}));
test('concurrent workers can only claim and submit one page',()=>fixture(async({api,approve,requests,setResponder})=>{
 await approve('concurrent',1);let release;const barrier=new Promise(resolve=>{release=resolve});let entered;const started=new Promise(resolve=>{entered=resolve});setResponder(async task=>{entered();await barrier;return new Response(JSON.stringify(rawPage(task,1000)))});
 const first=api.runGrowthDiscoveryCron({now});await started;const second=await api.runGrowthDiscoveryCron({now});assert.equal(second.paidRequests,0);assert.equal(requests.length,1);release();assert.equal((await first).status,'COMPLETE');assert.equal(requests.length,1);
}));
test('uncertain paid POST is marked UNKNOWN and never resubmitted by the next worker',()=>fixture(async({api,approve,requests,runs,setResponder})=>{
 await approve('unknown',1);setResponder(async()=>{throw Error('connection lost after possible acceptance')});const first=await api.runGrowthDiscoveryCron({now});assert.equal(first.paidRequests,1);assert.equal(first.status,'NEEDS_REVIEW');assert.equal([...runs.values()][0].status,'UNKNOWN');assert.equal([...runs.values()][0].rawResponse,undefined);const next=await api.runGrowthDiscoveryCron({now});assert.equal(next.paidRequests,0);assert.equal(requests.length,1);
}));
test('an anomalous supplier fee stops the worker, holds the actual cost and never increases the human-approved cap',()=>fixture(async({api,approve,requests,runs,setResponder})=>{
 await approve('fee_anomaly',1);setResponder(async task=>{const raw=rawPage(task,1000);raw.cost=.2;raw.tasks[0].cost=.2;return new Response(JSON.stringify(raw));});const r=await api.runGrowthDiscoveryCron({now});assert.equal(r.status,'NEEDS_REVIEW');assert.equal(r.paidRequests,1);const state=await api.loadGrowthDiscovery('fee_anomaly');assert.equal(state.manifest.maxCostMicros,132000);assert.equal([...runs.values()][0].actualCostMicros,200000);assert.equal([...runs.values()][0].budgetCostMicros,200000);assert.equal([...runs.values()][0].status,'UNKNOWN');await api.runGrowthDiscoveryCron({now});assert.equal(requests.length,1);
}));
test('raw page received before a worker interruption is replayed locally without another provider POST',()=>fixture(async({api,approve,runs,requests})=>{
 let state=await approve('cached',1);let claim=await api.saveGrowthDiscovery({action:'claim',id:state.id,expectedVersion:state.version,manifestHash:state.manifest.hash},'collector',now);const task=claim.request.body[0],run=runs.get(task.tag);run.rawResponse=JSON.stringify(rawPage(task,1000),null,1);run.status='RECEIVED';run.collectedAt=now;
 const r=await api.runGrowthDiscoveryCron({now});assert.equal(r.status,'COMPLETE');assert.equal(r.paidRequests,0);assert.equal(requests.length,0);
}));
test('approved page and original monthly fee caps stop the worker without expansion',()=>fixture(async({api,approve,setResponder,requests,setReserved,runs})=>{
 await approve('bounded',2);setResponder(async task=>new Response(JSON.stringify(rawPage(task,3000))));const partial=await api.runGrowthDiscoveryCron({now});assert.equal(partial.status,'APPROVED_PAGE_LIMIT_REACHED');assert.equal(partial.paidRequests,2);assert.deepEqual(requests.map(t=>t.offset),[0,1000]);const state=await api.loadGrowthDiscovery('bounded');assert.equal(state.complete,false);assert.equal(state.manifest.maxCostMicros,264000);await api.runGrowthDiscoveryCron({now});assert.equal(requests.length,2);
 // A fresh fixture is not needed to prove the claim layer itself rejects the
 // unchanged $5 month ceiling before any request or third page reservation.
 let other=await approve('monthly',1);setReserved(5000000);await assert.rejects(api.saveGrowthDiscovery({action:'claim',id:other.id,expectedVersion:other.version,manifestHash:other.manifest.hash},'collector',now),/月度/);assert.equal(runs.size,2);assert.equal(requests.length,2);
}));

function originalManifest(country,language){
 const id='legacy_'+country;
 const manifest=require('../src/lib/growth-discovery.ts').buildGrowthDiscoveryManifest({action:'prepare',id,expectedVersion:0,site:'flatkey.ai',country,language,limit:1000,maxPages:2},3,now);
 return {id,manifest,version:1,approval:null,pages:[],nextPage:0,complete:false,reason:'REVIEW_PENDING'};
}
test('a retired Labs locale cannot be prepared, renamed, approved, claimed or auto-started',()=>fixture(async({api,records,runs,requests,events})=>{
 for (const [country,language] of [['JP','ja'],['BR','pt-BR'],['FR','fr']]){
   const state=originalManifest(country,language);
   const row={version:1,payload:state};
   records.set('growth-discovery:'+state.id,row);
   const action={id:state.id,expectedVersion:1,manifestHash:state.manifest.hash};
   const prepare={action:'prepare',site:'flatkey.ai',id:state.id,expectedVersion:1,country,language,limit:1000,maxPages:2};
   const block={code:'discovery_language_scope'};
   await assert.rejects(api.saveGrowthDiscovery({...prepare,id:'new_'+country,expectedVersion:0},'collector',now),block);
   await assert.rejects(api.saveGrowthDiscovery({...prepare,country:'US',language:'en'},'collector',now),block);
   await assert.rejects(api.saveGrowthDiscovery({...action,action:'approve',maxCostMicros:state.manifest.maxCostMicros},'human',now),block);
   state.approval={actor:'human',hash:state.manifest.hash,maxCostMicros:state.manifest.maxCostMicros,approvedAt:now.toISOString()};
   state.reason='APPROVED';
   await assert.rejects(api.saveGrowthDiscovery({...action,action:'claim'},'collector',now),block);
   assert.deepEqual(await api.loadGrowthDiscovery(state.id),state);
 }
 assert.equal((await api.runGrowthDiscoveryCron({now})).paidRequests,0);
 assert.equal(requests.length,0);assert.equal(events.length,0);assert.equal(runs.size,0);
}));
test('a cached Japanese receipt settles once without a second page or any new charge',()=>fixture(async({api,records,runs,requests})=>{
 const state=originalManifest('JP','ja'),manifest=state.manifest;
 state.approval={actor:'human',hash:manifest.hash,maxCostMicros:manifest.maxCostMicros,approvedAt:now.toISOString()};
 const runId=manifest.pages[0].runId;
 state.pages=[{index:0,runId,offset:0,status:'CLAIMED',rawHash:null,returned:null,total:null,truncated:null,collectedAt:null,actualCostMicros:null}];
 state.reason='CLAIMED';
 records.set('growth-discovery:'+state.id,{version:1,payload:state});
 const task={tag:runId,target:'flatkey.ai',offset:0,limit:1000,location_code:2392,language_code:'ja'};
 const rawResponse=JSON.stringify(rawPage(task,2000));
 runs.set(runId,{requestId:runId,rawResponse,status:'RECEIVED',collectedAt:now,budgetCostMicros:132000});
 for(let cycle=0;cycle<2;cycle++)assert.equal((await api.runGrowthDiscoveryCron({now})).paidRequests,0);
 const result=await api.loadGrowthDiscovery(state.id);
 assert.equal(result.pages[0].status,'SAVED');
 assert.equal(result.pages[0].actualCostMicros,100000);
 assert.equal(result.nextPage,1);assert.equal(result.pages.length,1);assert.equal(result.complete,false);
 assert.equal(runs.get(runId).rawResponse,rawResponse);assert.equal(runs.size,1);assert.equal(requests.length,0);
}));
