const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(root,'src',n.slice(2)):n,p,...r)};require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const{buildGrowthDiscoveryManifest,approvedDiscoveryPageRequest}=require('../src/lib/growth-discovery.ts');const{buildApprovedRankedKeywordsPage,normalizeApprovedRankedKeywordsPage}=require('../src/lib/dataforseo-labs.cjs');const now=new Date('2026-11-23T10:00:00Z');
const command=(id='aux_US')=>({action:'prepare',id,expectedVersion:0,site:'flatkey.ai',country:'US',language:'en',limit:1000,maxPages:2});
const rawPage=(tag,offset,total=2000,count=1000)=>({status_code:20000,tasks_error:0,tasks_count:1,cost:.1,tasks:[{id:'provider-'+offset,status_code:20000,cost:.1,data:{tag,offset,limit:1000},result:[{target:'flatkey.ai',location_code:2840,language_code:'en',total_count:total,items_count:count,items:Array.from({length:count},(_,i)=>({keyword_data:{keyword:'gpu pricing '+(offset+i),location_code:2840,language_code:'en'},ranked_serp_element:{last_updated_time:'2026-11-20T00:00:00Z',serp_item:{type:'organic',rank_group:i%100+1,url:'https://flatkey.ai/blog/pricing'}}}))}]}]});
test('explicit maxPages freezes 0/1000 offsets and full cap; neither a query locale nor a page request grants spend',()=>{
 const m=buildGrowthDiscoveryManifest(command(),3,now);assert.deepEqual(m.pages.map(p=>p.offset),[0,1000]);assert.equal(m.maxCostMicros,264000);
 const s={id:m.id,version:1,manifest:m,approval:null,pages:[],nextPage:0,complete:false,reason:'REVIEW_PENDING'};assert.throws(()=>approvedDiscoveryPageRequest(s,now),/批准/);
 s.approval={actor:'human',hash:m.hash,maxCostMicros:m.maxCostMicros,approvedAt:now.toISOString()};assert.equal(approvedDiscoveryPageRequest(s,now).task.offset,0);s.nextPage=2;assert.equal(approvedDiscoveryPageRequest(s,now),null);
 assert.throws(()=>buildGrowthDiscoveryManifest({...command(),country:'SG',language:'en'},3,now),/禁止回落/);
 const sg=buildApprovedRankedKeywordsPage(1000,'gd-sg-1',{site:'flatkey.ai',country:'SG',language:'zh-CN',offset:1000});assert.equal(sg.location_code,2702);assert.equal(sg.language_code,'zh-CN');assert.equal(sg.offset,1000);
});
test('page normalization binds offset/tag and preserves provider total, truncation and original SERP update date',()=>{
 const a=normalizeApprovedRankedKeywordsPage(rawPage('gd-test-0',0),{runId:'gd-test-0',collectedAt:now.toISOString(),limit:1000,scope:{site:'flatkey.ai',country:'US',language:'en',offset:0}});assert.equal(a.totalMatchingCount,2000);assert.equal(a.returnedItems,1000);assert.equal(a.truncated,true);assert.equal(a.rows[0].sourceSerpUpdatedAt,'2026-11-20T00:00:00.000Z');
 const b=normalizeApprovedRankedKeywordsPage(rawPage('gd-test-1',1000),{runId:'gd-test-1',collectedAt:now.toISOString(),limit:1000,scope:{site:'flatkey.ai',country:'US',language:'en',offset:1000}});assert.equal(b.requestedOffset,1000);assert.equal(b.truncated,false);
 assert.throws(()=>normalizeApprovedRankedKeywordsPage(rawPage('gd-test-1',0),{runId:'gd-test-1',collectedAt:now.toISOString(),limit:1000,scope:{site:'flatkey.ai',country:'US',language:'en',offset:1000}}),/offset/);
});
test('unknown totals, short pages, changed total and approved-page exhaustion never claim a complete domain capture',()=>{
 const m=buildGrowthDiscoveryManifest(command(),3,now),state={id:m.id,version:3,manifest:m,approval:{actor:'human',hash:m.hash,maxCostMicros:m.maxCostMicros,approvedAt:now.toISOString()},pages:[{status:'SAVED'}],nextPage:1,complete:false,reason:'SHORT_PAGE'};
 assert.throws(()=>approvedDiscoveryPageRequest(state,now),/短页/);assert.throws(()=>approvedDiscoveryPageRequest({...state,reason:'TOTAL_CHANGED'},now),/总量变化/);
 assert.equal(approvedDiscoveryPageRequest({...state,nextPage:2,reason:'APPROVED_PAGE_LIMIT_REACHED'},now),null);assert.equal(state.complete,false);
 const raw=rawPage('gd-test-0',0);raw.tasks[0].result[0].total_count=null;assert.throws(()=>normalizeApprovedRankedKeywordsPage(raw,{runId:'gd-test-0',collectedAt:now.toISOString(),limit:1000,scope:{site:'flatkey.ai',country:'US',language:'en',offset:0}}),/counts/);
});
test('reviewed pagination reserves each approved page once, durably stores raw receipts/cursor and never fetches or exceeds page/month caps',async()=>{
 const records=new Map(),runs=new Map();let monthReserved=0;
 const db={$executeRaw:async()=>1,seoWorkflowRecord:{findUnique:async({where})=>records.get(where.key)||null,create:async({data})=>{records.set(data.key,structuredClone(data));return data},updateMany:async({where,data})=>{const old=records.get(where.key);if(!old||old.version!==where.version)return{count:0};records.set(where.key,{...old,...structuredClone(data)});return{count:1}}},seoWorkflowEvent:{create:async()=>({})},dataForSeoConnection:{findUnique:async()=>({connectionVersion:3})},dataForSeoRun:{findUnique:async({where})=>runs.get(where.requestId)||null,aggregate:async()=>({_sum:{budgetCostMicros:monthReserved}}),create:async({data})=>{runs.set(data.requestId,structuredClone(data));return data},update:async({where,data})=>{runs.set(where.requestId,{...runs.get(where.requestId),...structuredClone(data)});return data}}};db.$transaction=async fn=>fn(db);
 const load=Module._load;Module._load=function(n,p,m){if(n==='server-only')return{};if(n==='@/lib/prisma')return{prisma:db};return load.call(this,n,p,m)};const fetch=global.fetch;global.fetch=async()=>{throw Error('No provider request authorized in this test')};
 try{const{saveGrowthDiscovery}=require('../src/lib/services/growth-discovery.ts');
  let r=await saveGrowthDiscovery(command(),'collector',now),s=r.state;const approve=()=>({action:'approve',id:s.id,expectedVersion:s.version,manifestHash:s.manifest.hash,maxCostMicros:s.manifest.maxCostMicros});await assert.rejects(saveGrowthDiscovery(approve(),'collector',now),/真实登录/);r=await saveGrowthDiscovery(approve(),'human',now);s=r.state;
  const claim=()=>({action:'claim',id:s.id,expectedVersion:s.version,manifestHash:s.manifest.hash});r=await saveGrowthDiscovery(claim(),'collector',now);s=r.state;assert.equal(r.maySubmit,true);assert.equal(r.request.body[0].offset,0);assert.equal(r.paidRequests,0);await assert.rejects(saveGrowthDiscovery(claim(),'collector',now),/前页回执/);assert.equal(runs.size,1);
  r=await saveGrowthDiscovery({action:'receipt',id:s.id,expectedVersion:s.version,manifestHash:s.manifest.hash,page:0,collectedAt:now.toISOString(),raw:rawPage(s.manifest.pages[0].runId,0)},'collector',now);s=r.state;assert.equal(s.nextPage,1);assert.equal(s.complete,false);assert.equal(runs.get(s.pages[0].runId).normalized.rows[0].sourceSerpUpdatedAt,'2026-11-20T00:00:00.000Z');
  r=await saveGrowthDiscovery(claim(),'collector',now);s=r.state;assert.equal(r.request.body[0].offset,1000);r=await saveGrowthDiscovery({action:'receipt',id:s.id,expectedVersion:s.version,manifestHash:s.manifest.hash,page:1,collectedAt:now.toISOString(),raw:rawPage(s.manifest.pages[1].runId,1000)},'collector',now);s=r.state;assert.equal(s.complete,true);assert.equal(s.nextPage,2);assert.equal(runs.size,2);r=await saveGrowthDiscovery(claim(),'collector',now);assert.equal(r.request,null);assert.equal(r.maySubmit,false);assert.equal(runs.size,2);
  const completeVersion=s.version;r=await saveGrowthDiscovery({action:'receipt',id:s.id,expectedVersion:s.version,manifestHash:s.manifest.hash,page:0,collectedAt:now.toISOString(),raw:rawPage(s.manifest.pages[0].runId,0)},'collector',now);assert.equal(r.state.version,completeVersion);assert.equal(r.state.nextPage,2);assert.equal(r.state.complete,true,'same receipt cannot rewind the saved cursor');
  const original={action:'prepare',id:'period_2026-12-01_US',expectedVersion:0,site:'flatkey.ai',country:'US',language:'en',limit:1000,maxPages:1,periodKey:'2026-12-01'},at=new Date('2026-12-09T09:00:00Z'),originalId='discovery-2026-12-01-flatkey-ai-US';
  runs.set(originalId,{status:'UNKNOWN'});await assert.rejects(saveGrowthDiscovery(original,'collector',at),/原期次账本/);assert.equal(records.has('growth-discovery:'+original.id),false);runs.delete(originalId);
  r=await saveGrowthDiscovery(original,'collector',at);s=r.state;r=await saveGrowthDiscovery(approve(),'human',at);s=r.state;r=await saveGrowthDiscovery(claim(),'collector',at);s=r.state;assert.equal(r.request.requestId,originalId);assert.equal(r.request.body[0].offset,0);assert.equal(r.request.maxCostMicros,132000);
  r=await saveGrowthDiscovery({action:'receipt',id:s.id,expectedVersion:s.version,manifestHash:s.manifest.hash,page:0,collectedAt:at.toISOString(),raw:rawPage(originalId,0)},'collector',at);s=r.state;assert.equal(s.reason,'APPROVED_PAGE_LIMIT_REACHED');assert.equal(s.complete,false);assert.equal(s.pages[0].truncated,true);assert.equal((await saveGrowthDiscovery(claim(),'collector',at)).request,null);runs.delete(originalId);
  r=await saveGrowthDiscovery(command('budget_blocked'),'collector',now);s=r.state;r=await saveGrowthDiscovery(approve(),'human',now);s=r.state;monthReserved=5000000;await assert.rejects(saveGrowthDiscovery(claim(),'collector',now),/月度/);assert.equal(runs.size,2);
 }finally{global.fetch=fetch;Module._load=load;}
});


test('all four historical hashes remain valid while only English and Spanish can reserve a new first page',()=>{
 const at=new Date('2026-12-09T09:00:00Z');let total=0;
 for(const [country,language] of [['US','en'],['JP','ja'],['ES','es-ES'],['BR','pt-BR']]){
  const c={action:'prepare',id:`period_2026-12-01_${country}`,expectedVersion:0,site:'flatkey.ai',country,language,limit:1000,maxPages:1,periodKey:'2026-12-01'};
  const m=buildGrowthDiscoveryManifest(c,3,at);total+=m.maxCostMicros;
  assert.equal(m.pages[0].runId,`discovery-2026-12-01-flatkey-ai-${country}`);assert.equal(m.pages[0].offset,0);
  const state={id:m.id,version:1,manifest:m,approval:{actor:'human',hash:m.hash,maxCostMicros:m.maxCostMicros,approvedAt:at.toISOString()},pages:[],nextPage:0,complete:false,reason:'APPROVED'};
  require('../src/lib/growth-discovery.ts').assertGrowthDiscoveryManifest(m);
  if (country==='US'||country==='ES') assert.equal(approvedDiscoveryPageRequest(state,at).task.tag,m.pages[0].runId);
  else assert.throws(()=>approvedDiscoveryPageRequest(state,at),{code:'discovery_language_scope'});
  assert.throws(()=>buildGrowthDiscoveryManifest({...c,maxPages:2},3,at),/原期次/);
  assert.throws(()=>buildGrowthDiscoveryManifest({...c,site:'modelfit.cc'},3,at),/原期次/);
  assert.throws(()=>buildGrowthDiscoveryManifest({...c,id:'replacement'},3,at),/原期次/);
  assert.throws(()=>approvedDiscoveryPageRequest(state,new Date('2026-12-01T00:00:00Z')),/未到/);
  const {collectionHash}=require('../src/lib/growth-collection.ts');const tampered=structuredClone(m);tampered.pages[0].runId='gd-replacement-0';const{hash:_hash,...content}=tampered;tampered.hash=collectionHash(content);
  assert.throws(()=>approvedDiscoveryPageRequest({...state,manifest:tampered},at),/已变化/);
 }
 assert.equal(total,528000);
});

test("new Flatkey domain discovery includes brand terms with no retroactive change to frozen Labs requests",()=>{
 const {collectionHash}=require('../src/lib/growth-collection.ts');
 const start=new Date('2026-12-31T10:01:00Z');
 const current=buildGrowthDiscoveryManifest({...command('period_2026-12-29_US'),periodKey:'2026-12-29',maxPages:1},1,start);
 const request=manifest=>approvedDiscoveryPageRequest({manifest,approval:{actor:'human',hash:manifest.hash,maxCostMicros:manifest.maxCostMicros},
   pages:[],nextPage:0,complete:false,reason:'APPROVED'},start).task;
 const task=request(current);
 assert.equal(current.includeOwnBrand,true);
 assert.deepEqual(task.filters,[["ranked_serp_element.serp_item.type","=","organic"],"and",["ranked_serp_element.serp_item.rank_group","<=",100]]);
 const {hash:_hash,includeOwnBrand:_scope,...legacy}=current;
 const original={...legacy,hash:collectionHash(legacy)};
 assert.ok(request(original).filters.some(f=>Array.isArray(f)&&f[1]==='not_regex'));
 assert.throws(()=>request({...original,includeOwnBrand:true}));
 const other=buildGrowthDiscoveryManifest({...command(),site:"rackrate.org"},1,start);
 assert.ok(request(other).filters.some(f=>Array.isArray(f)&&f[1]==='not_regex'));
});
