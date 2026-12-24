const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('fs'),path=require('path'),Module=require('module'),ts=require('typescript');const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;Module._resolveFilename=function(n,p,...r){return resolve.call(this,n.startsWith('@/')?path.join(root,'src',n.slice(2)):n,p,...r)};require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const{buildGrowthWorkspace}=require('../src/lib/growth-workspace.ts'),{publishedCollectionTargets}=require('../src/lib/growth-published-collection.ts'),{buildGrowthCollectionManifest,assertGrowthCollectionManifest}=require('../src/lib/growth-collection.ts');const now=new Date('2026-12-09T12:00:00Z'),url='https://flatkey.ai/blog/gpu';const member=(patch={})=>({site:'flatkey.ai',keywordId:'k',keyword:'gpu rental',active:false,keywordActive:false,topicId:null,pool:'RESEARCH',origin:'historical',targetUrls:[url],marketAssignment:{primaryCountry:'US',language:'en',evidence:'original market record'},...patch});const input=(patch={})=>({generatedAt:now.toISOString(),topics:[],memberships:[member()],tasks:[],publications:[],inventory:[{url,lastSeen:'2026-10-01T00:00:00Z'}],ranks:[],sources:[],...patch});function collect(i,a=[],s=[]){const ws=buildGrowthWorkspace(i);ws.publishedCollection=publishedCollectionTargets(i,ws,a,s);const manifest=buildGrowthCollectionManifest(ws,'2026-12-01',{revision:14,connectionVersion:3},now);return{ws,manifest};}
test('all historical existing page identities survive inactive/research/no-topic/zero-volume/current-quarter absence',()=>{const i=input(),before=JSON.stringify(i),{ws,manifest:m}=collect(i);assert.equal(m.targets.length,1);assert.equal(m.queries.length,1);assert.equal(m.targets[0].topicId,null);assert.equal(m.scopePolicy,'all-published-target-markets-v3');assert.equal(ws.publishedCollection.coverage.noPageEvidence,0);assert.equal(JSON.stringify(i),before);assertGrowthCollectionManifest(m);});
test('same word with explicit US and JP published pages queries both countries and never invents other markets',()=>{const ja='https://flatkey.ai/ja/blog/gpu';const{manifest:m}=collect(input({memberships:[member(),member({keywordId:'jp-k',targetUrls:[ja],marketAssignment:{primaryCountry:'JP',language:'ja',evidence:'original Japanese page-market record'}})],inventory:[{url,lastSeen:now.toISOString()},{url:ja,lastSeen:now.toISOString()}]}));assert.equal(m.queries.length,2);assert.deepEqual(m.queries.map(x=>x.country),['JP','US']);assertGrowthCollectionManifest(m);});
test('existing CONTENT_GAP and completed source-sync pages are page proof without READY, fresh QA, or inventory refresh',()=>{const i=input({memberships:[member({targetUrls:[]}),member({keywordId:'sync',keyword:'gpu pricing',targetUrls:[]})],inventory:[]});const a=[{siteDomain:'flatkey.ai',sourceId:'page_audit',rowKey:'keyword:k',snapshot:{verdict:'CONTENT_GAP',pageUrl:url,checkedAt:'2026-10-01T00:00:00Z',httpStatus:200}}],s=[{siteDomain:'flatkey.ai',sourceId:'api_main',rowKey:'original-row',snapshot:{completion:'COMPLETED',pageUrl:'https://flatkey.ai/blog/pricing',publication:{pageVerified:true,verificationReason:'Original actual matching published page'},keywords:[{keyword:'gpu pricing',pageIntentMatched:true,relevance:'RELEVANT'}]}}];const{manifest:m}=collect(i,a,s);assert.equal(m.targets.length,2);assert.ok(m.pageEvidence.some(e=>e.source.startsWith('source-sync:')));});
test('orphan original publications with real KIDs remain covered; translations without raw keyword/country are explicit gaps',()=>{const t={id:'original-task',siteDomain:'flatkey.ai',keywordId:'original-kid',keyword:'gpu rental',country:'US',language:'en',topicId:null,status:'verified'};const p={id:'original-pub',taskId:t.id,siteDomain:'flatkey.ai',keyword:t.keyword,country:'US',language:'en',pageUrl:url,status:'verified',publishedAt:'2026-10-01T00:00:00Z'};const i=input({memberships:[],inventory:[],tasks:[t],publications:[p,{...p,id:'translation',keyword:null,country:null,language:'ru-RU',pageUrl:'https://flatkey.ai/ru/blog/gpu'}]});const{ws,manifest:m}=collect(i);assert.equal(m.targets.length,1);assert.equal(m.targets[0].keywordId,'original-kid');assert.equal(ws.publishedCollection.coverage.recoveredPublicationIdentities,1);assert.equal(ws.publishedCollection.coverage.unassignedPages.length,1);assert.equal(m.queries.some(q=>q.country==='RU'),false);});
test('brand originals are included and missing market identity is explicit without hidden pool/topic/volume filters',()=>{const{manifest:m}=collect(input({memberships:[member({keywordId:'brand',keyword:'flatkey api'}),member({keywordId:'unknown',keyword:'cloud gpu',marketAssignment:null})]}));assert.equal(m.targets.length,1);assert.equal(m.targets[0].keyword,'flatkey api');assert.equal(m.held.length,1);assert.ok(m.held.some(x=>x.reason.includes('市场')));assert.equal(m.coverage.publishedTargetIdentities,2);});
test('unknown page and unverified source rows cannot create built-page qualification',()=>{const{manifest:m}=collect(input({inventory:[],memberships:[member()]}),[],[{siteDomain:'flatkey.ai',sourceId:'api_main',rowKey:'draft',snapshot:{completion:'PENDING',pageUrl:url,publication:{pageVerified:true},keywords:[{keyword:'gpu rental',pageIntentMatched:true,relevance:'RELEVANT'}]}}]);assert.equal(m.targets.length,0);assert.equal(m.coverage.noPageEvidence,1);});

test('historical real SERP and Labs landing URLs qualify even without current mapping, pool or member KID',()=>{const r={site:'flatkey.ai',keyword:'historical api guide',country:'US',language:'en',rank:4,url,source:'serp',checkedAt:'2026-10-01T00:00:00Z',exact:true,complete:true,evidenceId:'original-serp-task'};const{manifest:m}=collect(input({memberships:[],inventory:[],ranks:[r,{...r,keyword:'old labs keyword',source:'database',complete:false,evidenceId:'discovery-original'}]}));assert.equal(m.targets.length,2);assert.equal(m.queries.length,2);assert.ok(m.targets.every(t=>t.keywordId===null));assert.ok(m.pageEvidence.some(e=>e.source==='historical-serp:original-serp-task'));assert.equal(m.reused.length,0,'old ranking evidence proves the existing page, not a current-period paid SERP capture');assertGrowthCollectionManifest(m);});
test('existing CN ranking scope uses the original China protocol and is never changed to Singapore',()=>{const{manifest:m}=collect(input({memberships:[],inventory:[],ranks:[{site:'flatkey.ai',keyword:'历史中文关键词',country:'CN',language:'zh-CN',rank:7,url,source:'serp',checkedAt:'2026-10-01T00:00:00Z',exact:true,complete:true,evidenceId:'original-cn'}]}));assert.equal(m.targets.length,1);assert.equal(m.held.length,0);assert.match(m.targets[0].id,/:CN:zh-CN$/);assert.equal(m.queries[0].country,'CN');const {buildGrowthCollectionRequest}=require('../src/lib/growth-collection.ts');const request=buildGrowthCollectionRequest(m.queries[0],'original-cn-task');assert.equal(request.location_code,2156);assert.equal(request.language_code,'zh-CN');assert.equal(request.se_domain,'google.com');assert.equal(m.queries.some(q=>q.country==='SG'),false);});

test('the same Chinese original in real China and Singapore pages keeps two independent country requests',()=>{const{manifest:m}=collect(input({memberships:[],inventory:[],ranks:['CN','SG'].map(country=>({site:'flatkey.ai',keyword:'历史中文关键词',country,language:'zh-CN',rank:7,url,source:'serp',checkedAt:'2026-10-01T00:00:00Z',exact:true,complete:true,evidenceId:'original-'+country}))}));assert.equal(m.queries.length,2);assert.deepEqual(m.queries.map(q=>q.country),['CN','SG']);assertGrowthCollectionManifest(m);});
test('a syntactically valid page URL without matching original per-target provenance cannot authorize fees',()=>{
  const {ws,manifest:obsolete}=collect(input());
  const {assertGrowthCollectionLivePages}=require('../src/lib/growth-collection.ts');
  assert.throws(()=>assertGrowthCollectionLivePages(obsolete,now), e=>e.code==='collection_scope_obsolete');
  const asOf = new Date('2026-12-17T09:00:00Z');
  const m = buildGrowthCollectionManifest(ws,'2026-12-15',{revision:14,connectionVersion:3},asOf);
  assertGrowthCollectionManifest(m);
  assertGrowthCollectionLivePages(m,asOf);
  const original=m.pageEvidence;
  m.pageEvidence=[];
  assert.throws(()=>assertGrowthCollectionLivePages(m,asOf),/原发布\/映射\/历史排名来源/);
  m.pageEvidence=original;
  assertGrowthCollectionLivePages(m,asOf);
});

test('all-history collection indexes source arrays once instead of rescanning them per member',()=>{const count=1200,i=input({memberships:[],tasks:[],publications:[],ranks:[],inventory:[]});for(let n=0;n<count;n++){const keyword='historical gpu '+n,pageUrl='https://flatkey.ai/blog/gpu-'+n;i.memberships.push(member({keywordId:'k'+n,keyword,targetUrls:[]}));i.tasks.push({id:'t'+n,siteDomain:'flatkey.ai',keywordId:'k'+n,keyword});i.publications.push({id:'p'+n,taskId:'t'+n,keyword,country:'US',language:'en',pageUrl,status:'verified',publishedAt:'2026-10-01T00:00:00Z'});i.ranks.push({site:'flatkey.ai',keyword,country:'US',language:'en',rank:8,url:pageUrl,source:'serp',exact:true,complete:true,checkedAt:'2026-10-01T00:00:00Z'});}const ws=buildGrowthWorkspace(i);for(const rows of [i.tasks,i.publications,i.ranks])Object.defineProperty(rows,'filter',{value(){throw new Error('whole source scan per identity is forbidden');}});Object.defineProperty(ws.targets,'find',{value(){throw new Error('whole target scan per identity is forbidden');}});const result=publishedCollectionTargets(i,ws,[],[]);assert.equal(result.targets.length,count);assert.equal(result.evidence.length,count*2);assert.ok(result.targets.every(t=>t.rank===8));});

test('incidental GSC observations cannot become paid targets even with stored Keyword and SiteKeyword IDs',()=>{const r={site:'flatkey.ai',keyword:'_sdk_smoke_test',keywordId:'imported-gsc-kid',country:'US',language:'en',rank:8,url,source:'gsc',exact:true,complete:false,checkedAt:null};const i=input({memberships:[member({keywordId:r.keywordId,keyword:r.keyword,targetUrls:[],marketAssignment:null,origin:'gsc'})],inventory:[],ranks:[r,{...r,keyword:'（输入内容为空）###(input content is empty)',keywordId:'stored-empty-input-kid'}]});const{ws,manifest:m}=collect(i);assert.equal(m.targets.length,0);assert.equal(ws.publishedCollection.coverage.recoveredRankIdentities,0);assert.equal(m.coverage.observedQueries.length,2);assert.ok(m.coverage.observedQueries.every(x=>!x.eligible));assert.equal(m.coverage.observedQueries[0].originalMembers[0].keywordId,r.keywordId);assert.equal(i.ranks.length,2,'rank facts remain unchanged');});
test('GSC can corroborate an independently mapped target page but cannot attach unrelated landing URLs',()=>{const r={site:'flatkey.ai',keyword:'gpu rental',country:'US',language:'en',rank:8,url,source:'gsc',exact:true,complete:false,checkedAt:null};const{manifest:m}=collect(input({inventory:[],ranks:[r,{...r,url:'https://flatkey.ai/blog/unrelated'}]}));assert.equal(m.targets.length,1);assert.deepEqual(m.targets[0].publishedUrls,[url]);assert.equal(m.coverage.observedQueries.filter(x=>x.eligible).length,1);assert.equal(m.coverage.observedQueries.filter(x=>!x.eligible).length,1);assert.ok(m.pageEvidence.every(e=>e.url===url));});
test('an exact original task page corroborates GSC without requiring current inventory or fresh QA',()=>{const r={site:'flatkey.ai',keyword:'gpu rental',country:'US',language:'en',rank:8,url,source:'gsc',exact:true,complete:false,checkedAt:null};const{manifest:m}=collect(input({memberships:[member({targetUrls:[]})],inventory:[],tasks:[{id:'original-task',siteDomain:'flatkey.ai',keywordId:'k',keyword:r.keyword,pageUrl:url,country:'US',language:'en'}],ranks:[r]}));assert.equal(m.targets.length,1);assert.equal(m.coverage.observedQueries[0].eligible,true);assert.deepEqual(m.coverage.observedQueries[0].originalTaskIds,['original-task']);});

test('GSC country observation does not invent a different original target market',()=>{const r={site:'flatkey.ai',keyword:'gpu rental',country:'JP',language:'ja',rank:8,url,source:'gsc',exact:true,complete:false,checkedAt:null};const{manifest:m}=collect(input({ranks:[r]}));assert.deepEqual(m.targets.map(t=>t.country),['US']);assert.equal(m.coverage.observedQueries[0].eligible,false);});

function single(i) {
  const ws=buildGrowthWorkspace(i);
  ws.publishedCollection=publishedCollectionTargets(i,ws,[],[]);
  return buildGrowthCollectionManifest(ws,"2026-12-15",{revision:18,connectionVersion:3},new Date("2026-12-22T03:00:00Z"));
}
const oldRank={site:'flatkey.ai',keyword:'gpu rental',country:'JP',language:'ja',rank:4,url,source:'serp',checkedAt:'2026-10-01T00:00:00Z',exact:true,complete:true,evidenceId:'original-serp-task'};
test("December 15 retains the old multi-country observations without charging them",()=>{
 const m=single(input({ranks:[oldRank,{...oldRank,source:"database",country:"BR",language:"pt-BR"}]}));
 assert.deepEqual(m.queries.map(x=>x.country),["US"]);
 assert.equal(m.maxCostMicros,9000);assert.equal(m.held.length,2);
 assert(m.pageEvidence.some(x=>x.source.startsWith("historical-serp:")));
 assertGrowthCollectionManifest(m);
 const {collectionHash,assertGrowthCollectionLivePages}=require('../src/lib/growth-collection.ts');
 assertGrowthCollectionLivePages(m);
 const {hash,...orig}=m;assert(hash);
 const changed={...orig,pageEvidence:m.pageEvidence.filter(x=>!x.primarySource)};
 assert.throws(()=>assertGrowthCollectionManifest({...changed,hash:collectionHash(changed)}),e=>e.code==="primary_market_conflict");
 assert.throws(()=>assertGrowthCollectionLivePages({...m,primaryMarketOnly:undefined}),e=>e.code==="primary_market_review_required");
});
test("historical-only and unapproved secondary targets stay held",()=>{
 const m=single(input({memberships:[],ranks:[oldRank]}));assert.equal(m.queries.length,0);assert.equal(m.held.length,1);
 const assigned={primaryCountry:'US',language:'en',evidence:'source',secondaryMarkets:[{country:'BR',reason:'earlier export'}]};
 const s=single(input({memberships:[member({marketAssignment:assigned})]}));
 assert.deepEqual(s.queries.map(x=>x.country),["US"]);
});
test("use the original verified task and its language, even if membership has expired",()=>{
 const task={id:'t',keyword:'precio gpu',siteDomain:'flatkey.ai',language:'es',status:'verified',pageUrl:url};
 for(const country of ["ES",null]){
  const m=single(input({memberships:[],tasks:[{...task,country}]}));
  assert.equal(m.queries.length,1);assert.equal(m.queries[0].country,"ES");assert.equal(m.queries[0].language,"es-ES");
 }
 for(const patch of [{kind:'translation'},{language:'zh-CN'},{deletedAt:"2026-10-01"}]){
  assert.equal(single(input({memberships:[],tasks:[{...task,...patch}]})).queries.length,0);
 }
});
test("contradictory publication cannot assign a different primary market",()=>{
 const task={id:'t',keyword:'gpu rental',siteDomain:'flatkey.ai',country:'US',language:'en',status:'verified',pageUrl:url};
 const pub={id:'p',taskId:task.id,keyword:task.keyword,country:'ES',language:'es',pageUrl:url,status:'verified',publishedAt:'2026-10-01T00:00:00Z'};
 const m=single(input({memberships:[],tasks:[task],publications:[pub]}));
 assert.deepEqual(m.queries.map(x=>x.country),['US']);assert.equal(m.coverage.unassignedPages.length,1);
 const evidence={site:'flatkey.ai',keywordId:'k',keyword:task.keyword,language:'es-ES',source:'commissioned'};
 assert.equal(single(input({wordLanguageEvidence:[evidence]})).queries.length,0);
});
test("ambiguous primary markets fail closed rather than assigning by order",()=>{
 const other=member({keywordId:"two",marketAssignment:{primaryCountry:"ES",language:"es-ES",evidence:"conflicting primary"}});
 for(const memberships of [[other,member()],[member(),other]]){
  const m=single(input({memberships}));assert.equal(m.queries.length,0);assert.equal(m.held.length,2);
 }
});
test("cross-site verified captures prevent duplicate paid submissions",()=>{
 const satellite="https://rackrate.org/gpu";
 const second=member({keywordId:"b",site:"rackrate.org",targetUrls:[satellite]});
 const i=input({memberships:[member(),second],inventory:[{url},{url:satellite}]});
 const m=single(i);
 assert.equal(m.queries.length,1);assert.equal(m.queries[0].targetIds.length,2);
 i.memberships=[second];
 i.ranks=[{...oldRank,country:"US",language:"en",checkedAt:"2026-12-20T00:00:00Z",captureState:"ranked"}];
 const captured=single(i);assert.equal(captured.queries.length,0);assert.equal(captured.maxCostMicros,0);
});

test("an alias with contradictory language does not win by input order",()=>{
 const other=member({keywordId:"b"});
 for(const memberships of [[member(),other],[other,member()]]){
  const m=single(input({memberships,wordLanguageEvidence:[{site:"flatkey.ai",keywordId:"k",keyword:"gpu rental",language:"es-ES",source:"original"}]}));
  assert.equal(m.targets[0].keywordId,"b");
  assert.equal(m.queries.length,1);
  assertGrowthCollectionManifest(m);
 }
});
test("a publication can supply the original word and recover the market from its recorded language",()=>{
 const task={id:"t",siteDomain:"flatkey.ai",keywordId:"x",status:"verified"};
 const p={id:"p",taskId:"t",keyword:"gpu rental",language:"en",pageUrl:url,status:"published",publishedAt:"2026-12-01T02:00:00Z"};
 for(const country of ["US",null]){
  const m=single(input({memberships:[],tasks:[task],publications:[{...p,country}]}));
  assert.deepEqual(m.queries.map(x=>x.country),["US"]);
  assert.equal(m.targets[0].keywordId,"x");
 }
});

test('annotated research or cross-script English assignments remain unbilled without altering the original',()=>{
 for(const keyword of ['service（50 展示 / 均位 9.6）','service 价格','ツール']){
  const m=single(input({memberships:[member({keyword})]}));
  assert.deepEqual(m.queries,[]);
  assert.equal(m.held[0].reason,'original_query_review_required');
  assert.equal(m.pageEvidence[0].keyword,keyword);
  assertGrowthCollectionManifest(m);
 }
 assert.equal(single(input({memberships:[member({keyword:'service (2026)'})]})).queries.length,1);
});
test('an old mixed-case rank alias cannot overwrite the commissioned literal',()=>{
 const m=single(input({memberships:[member({keyword:'gpu rental'}),member({keyword:'GPU Rental',keywordId:'alias',marketAssignment:null,targetUrls:[]})],ranks:[{...oldRank,language:'en',country:'US'}]}));
 assert.equal(m.targets[0].keywordId,'k');assert.equal(m.targets[0].keyword,'gpu rental');
 assert.equal(m.queries[0].keyword,'gpu rental');assertGrowthCollectionManifest(m);
});
test('unverified prior manifests cannot support historical evidence',()=>{
 const {corroborateReviewedPages}=require('../src/lib/growth-collection.ts');
 const {ws,manifest}=collect(input());
 assert.throws(()=>corroborateReviewedPages(ws.publishedCollection,{id:'2026-12-01',manifest,approval:{actor:'human',manifestHash:manifest.hash,maxCostMicros:manifest.maxCostMicros},runId:'wrong'}),e=>e.code==='invalid_reviewed_evidence');
});

test('explicit original-language and country conflicts remain vetoes on the exact historical identity',()=>{
 const proof={site:'flatkey.ai',keywordId:'k',keyword:'gpu rental',language:'es-ES',source:'commissioned'};
 const m=single(input({wordLanguageEvidence:[proof],ranks:[oldRank]}));
 assert.equal(m.queries.length,0);
 assert.ok(m.pageEvidence.some(e=>e.country==='US'&&e.primaryConflict&&!e.primarySource));
 const market=single(input({ranks:[oldRank]}));
 assert.ok(market.pageEvidence.some(e=>e.country==='JP'&&e.primaryConflict&&!e.primarySource));
});

test("reviewed page evidence restores a real published keyword with the original market without borrowing a ranking URL",()=>{
 const currentInput=input({memberships:[member({marketAssignment:null})],ranks:[{site:"flatkey.ai",keyword:"gpu rental",keywordId:"k",country:"US",language:"en",rank:11,url,source:"serp",checkedAt:"2026-10-01T00:00:00Z",exact:true,complete:true,evidenceId:"old-serp"}]});
 const currentWs=buildGrowthWorkspace(currentInput);
 const current=publishedCollectionTargets(currentInput,currentWs,[
  {siteDomain:"flatkey.ai",sourceId:"page_audit",rowKey:"keyword:k",snapshot:{verdict:"VERIFIED",pageUrl:url,checkedAt:"2026-10-01T00:00:00Z",httpStatus:200}}
 ],[]);
 const {restoreReviewedCollection}=require("../src/lib/growth-published-collection.ts");
 const restored=restoreReviewedCollection(current,[{
  targetId:"flatkey.ai:gpu%20rental:US:en",keywordId:"k",site:"flatkey.ai",keyword:"gpu rental",country:"US",language:"en",
  url,source:"page-audit:flatkey.ai:archived-membership:k",reviewedPrimaryHash:"453dafced8c62de5b385c8786a43a959e5f0a0237b041c97196fd7e6b72421eb"
 }],currentInput);
 const m=buildGrowthCollectionManifest({...currentWs,publishedCollection:restored},"2026-12-15",{revision:18,connectionVersion:3},new Date("2026-12-22T03:00:00Z"));
 assert.equal(m.queries.length,1);
 assert.equal(m.queries[0].country,"US");
 assert.deepEqual(m.targets[0].publishedUrls,[url]);
 assert.equal(m.queries[0].device,"desktop");
});
test("new single-market manifests retain relevant brand terms and hold confirmed unrelated words",()=>{
 const branded=single(input({memberships:[member({keyword:"flatkey api"})]}));
 assert.equal(branded.queries.length,1);
 const unrelated=single(input({memberships:[member({keyword:"ai invoice reconciliation"})]}));
 assert.equal(unrelated.queries.length,0);
 assert.equal(unrelated.held[0].reason,"business_unrelated");
});

test("a historical search observation also needs an independent retained blog assignment and the published URL",()=>{
 const {originalBlogAssignment,restoreReviewedCollection,originalSupplementHash}=require('../src/lib/growth-published-collection.ts');
 const {growthTargetId}=require('../src/lib/growth-workspace.ts');
 const keyword="sovereign ai infrastructure providers",site="flatkey.ai",page= "https://flatkey.ai/blog/sovereign-ai-infrastructure";
 const row={keyword,keywordId:null,country:"US",language:"en",site,source:"verified-serp:fixture",url:page,
   targetId:growthTargetId(site,keyword,"US","en"),reviewedPrimaryHash:originalSupplementHash};
 assert.equal(originalBlogAssignment({...row,keyword:"labarna ai sovereign ai infrastructure company"}),null);
 assert.equal(originalBlogAssignment({...row,url:page+"-different"}),null);
 assert.equal(originalBlogAssignment({...row,country:"ES"}),null);
 const proof={...row,source:originalBlogAssignment(row)};
 assert.equal(proof.source,"published:original-blog-task:36");
 const i=input({memberships:[],inventory:[{url:page}]}),ws=buildGrowthWorkspace(i);
 const existing=publishedCollectionTargets(i,ws,[],[]);
 assert.equal(restoreReviewedCollection(existing,[row],i).targets.length,0);
 assert.equal(restoreReviewedCollection(existing,[proof],{...i,inventory:[]}).targets.length,0);
 const restored=restoreReviewedCollection(existing,[proof],i);
 assert.equal(restored.targets.length,1);
 for(const device of ["desktop","mobile"]){
   const m=buildGrowthCollectionManifest({...ws,publishedCollection:restored},"2026-12-29",{device,revision:1,connectionVersion:1},now);
   assertGrowthCollectionManifest(m);
   assert.deepEqual(m.queries.map(q=>q.keyword),[keyword]);assert.equal(m.targets[0].keywordId,null);
   assert.deepEqual(m.targets[0].publishedUrls,[page]);assert.equal(m.device,device);
 }
});
