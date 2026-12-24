const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),load=Module._load,resolve=Module._resolveFilename;
Module._resolveFilename=function(name,parent,...rest){return resolve.call(this,name.startsWith('@/')?path.join(root,'src',name.slice(2)):name,parent,...rest);};
Module._load=function(name,...rest){
 if(name==='@/lib/auth')return {AUTH_COOKIE_NAME:'session',isAuthEnabled:()=>true,isValidAuthToken:async()=>false};
 if(name.includes('services/ranking-coverage-access'))return {authorizeSavedRankingCoverage:async req=>!req.headers.has('origin')&&req.headers.get('authorization')==='Bearer fixture'};
 if(name.includes('services/growth-workspace'))return {
  loadGrowthWorkspace:async()=>({version:'growth-v1.5',targets:[],topics:[]}),
  loadGrowthKeywordWorkspace:async()=>({version:'growth-v1.5',targets:[],topics:[],reconciliation:{sources:[]}}),
  loadGrowthDashboardWorkspace:async()=>({version:'growth-v1.5',generatedAt:'2026-11-25T04:00:00Z',targets:[],topics:[],sites:[],markets:[],reconciliation:{sources:[]}}),
  loadGrowthQuarterRankEvidence:async targets=>({targets,partial:false}),
 };
 if(name.includes('services/growth-strategy'))return {loadGrowthStrategy:async()=>({})};
 if(name.includes('services/growth-hotspots'))return {loadGrowthHotspotView:async()=>({items:[]})};
 if(name.includes('services/approved-weekly-keyword-capture'))return {loadNovemberSecondKeywordCapture:async()=>null};
 if(name.includes('services/import-tokens'))return {authenticateImportToken:async req=>req.headers.get('authorization')==='Bearer fixture'};
 if(name.includes('seo-analytics-access'))return {authorizeAnalyticsRead:async()=>false,analyticsLocalPreview:()=>false,privateAnalyticsHeaders:{'cache-control':'private, no-store'}};
 if(name.includes('services/seo-registration-period'))return {loadRegistrationPeriods:async()=>[],saveRegistrationPeriod:async input=>require('../src/lib/seo-registration-period.ts').registrationPeriodSchema.parse(input)};
 if(name.includes('services/seo-business-analytics'))return {loadBusinessAnalytics:async()=>[],loadRecentMatureCohortPeriods:async()=>[],saveBusinessAnalytics:async input=>require('../src/lib/seo-business-analytics.ts').businessAnalyticsSchema.parse(input)};
 if(name.includes('services/seo-github-channel'))return {loadGithubChannels:async()=>[],saveGithubChannel:async input=>require('../src/lib/seo-github-channel.ts').githubChannelSchema.parse(input)};
 if(name.includes('services/reserved-original-keyword'))return {applyReservedOriginalKeyword:async (_,actor)=>({actor,replay:true}),loadReservedOriginalReceipt:async()=>({readbackVerified:true})};
 return name==='server-only'?{}:load.call(this,name,...rest);
};
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const {NextRequest}=require('next/server'),{proxy}=require('../src/proxy.ts');
test('the exact reserved membership path delegates to its own credential checks',async()=>{
 const url='https://flatkey.test/api/keywords/quarter-membership/reserved';
 const route=require('../src/app/api/keywords/quarter-membership/reserved/route.ts');
 const authorization={authorization:'Bearer fixture'};
 const post=headers=>route.POST(new Request(url,{method:'POST',headers,body:'{}'}));
 for(const method of ['GET','POST'])assert.equal((await proxy(new NextRequest(url,{method,headers:authorization}))).headers.get('x-middleware-next'),'1');
 assert.equal((await proxy(new NextRequest(url+'/admin',{headers:authorization}))).status,401);
 assert.equal((await proxy(new NextRequest(url,{method:'DELETE',headers:authorization}))).status,401);
 assert.equal((await post({})).status,401);
 assert.equal((await post({authorization:'Bearer wrong'})).status,401);
 assert.equal((await post({...authorization,origin:'https://flatkey.test'})).status,403);
 assert.equal((await (await post(authorization)).json()).actor,'collector');
});
for(const channel of ['business','github'])test(`${channel} import reaches its own token authentication without a browser session`,async()=>{
 const endpoint='https://flatkey.test/api/seo/'+channel,route=require('../src/app/api/seo/'+channel+'/route.ts');
 assert.equal((await proxy(new NextRequest(endpoint))).headers.get('x-middleware-next'),'1');
 assert.equal((await proxy(new NextRequest(endpoint+'/admin'))).status,401);
 for(const headers of [{},{authorization:'Bearer wrong'},{authorization:'Bearer fixture',origin:'https://flatkey.test'}]){
  assert.equal((await route.POST(new Request(endpoint,{method:'POST',headers,body:'{}'}))).status,401);
 }
 assert.equal((await route.POST(new Request(endpoint,{method:'POST',headers:{authorization:'Bearer fixture'},body:'{}'}))).status,400);
 assert.equal((await route.GET(new Request(endpoint+'?start=2026-11-01&end=2026-11-10',{headers:{authorization:'Bearer fixture'}}))).status,200);
 assert.equal((await route.GET(new Request(endpoint+'?start=2026-11-01&end=2026-11-10'))).status,401);
});
test('managed credentials and unrelated APIs still require the human login session',async()=>{
 for(const endpoint of ['/api/import-tokens','/api/keywords','/api/seo/github-private'])assert.equal((await proxy(new NextRequest('https://flatkey.test'+endpoint,{headers:{authorization:'Bearer fixture'}}))).status,401);
});
test('only exact screenshot asset routes delegate to their own strict authorization',async()=>{
 const origin='https://flatkey.test';
 for(const endpoint of ['/api/seo/review-assets','/api/seo/review-assets/'+'a'.repeat(64)])assert.equal((await proxy(new NextRequest(origin+endpoint))).headers.get('x-middleware-next'),'1');
 for(const endpoint of ['/api/seo/review-assets/admin','/api/seo/review-assets-private','/api/seo/review-assets/'+'a'.repeat(64)+'/admin'])assert.equal((await proxy(new NextRequest(origin+endpoint,{headers:{authorization:'Bearer fixture'}}))).status,401);
});

test('registration period import delegates exact route to its own token check and keeps neighboring paths protected',async()=>{
 const endpoint='https://flatkey.test/api/traffic/registrations',route=require('../src/app/api/traffic/registrations/route.ts');
 assert.equal((await proxy(new NextRequest(endpoint,{headers:{authorization:'Bearer fixture'}}))).headers.get('x-middleware-next'),'1');
 assert.equal((await proxy(new NextRequest(endpoint+'/admin',{headers:{authorization:'Bearer fixture'}}))).status,401);
 for(const headers of [{},{authorization:'Bearer wrong'}]){
  assert.equal((await route.POST(new Request(endpoint,{method:'POST',headers,body:'{}'}))).status,401);
  assert.equal((await route.GET(new Request(endpoint+'?start=2026-11-06&end=2026-11-12',{headers}))).status,401);
 }
 assert.equal((await route.GET(new Request(endpoint+'?start=2026-11-06&end=2026-11-12',{headers:{authorization:'Bearer fixture'}}))).status,200);
 assert.equal((await route.POST(new Request(endpoint,{method:'POST',headers:{authorization:'Bearer fixture'},body:'{}'}))).status,400);
});

test('basic analytics health reaches its own credential handler but nested or private paths stay protected',async()=>{const endpoint='https://flatkey.test/api/seo/analytics/health';assert.equal((await proxy(new NextRequest(endpoint))).headers.get('x-middleware-next'),'1');assert.equal((await proxy(new NextRequest(endpoint+'/admin'))).status,401);assert.equal((await proxy(new NextRequest(endpoint+'-private'))).status,401)});

test('growth exact GET/write routes reach their credential handlers, while neighbors and unsupported methods remain protected',async()=>{
 const origin='https://flatkey.test';
 for(const route of ['/api/seo/growth','/api/seo/growth/strategy','/api/seo/growth/collection','/api/seo/growth/discovery']){
  assert.equal((await proxy(new NextRequest(origin+route))).headers.get('x-middleware-next'),'1');
  for(const suffix of ['/admin','-private','/nested'])assert.equal((await proxy(new NextRequest(origin+route+suffix,{headers:{authorization:'Bearer fixture'}}))).status,401);
  for(const method of ['DELETE','PUT'])assert.equal((await proxy(new NextRequest(origin+route,{method,headers:{authorization:'Bearer fixture'}}))).status,401);
  const post=await proxy(new NextRequest(origin+route,{method:'POST'}));
  if(route==='/api/seo/growth')assert.equal(post.status,401);else assert.equal(post.headers.get('x-middleware-next'),'1');
 }
});
test('delegated growth data still rejects absent/wrong/foreign-origin credentials before returning real data',async()=>{
 const endpoint='https://flatkey.test/api/seo/growth',route=require('../src/app/api/seo/growth/route.ts');
 for(const headers of [{},{authorization:'Bearer wrong'},{authorization:'Bearer fixture',origin:'https://foreign.test'}])assert.equal((await route.GET(new Request(endpoint,{headers}))).status,401);
 assert.equal((await route.GET(new Request(endpoint,{headers:{authorization:'Bearer fixture'}}))).status,200);
});

test('growth overview keeps the existing credential and site validation boundaries', async () => {
 const endpoint = 'https://flatkey.test/api/seo/growth';
 const route = require('../src/app/api/seo/growth/route.ts');
 const headers = { authorization: 'Bearer fixture' };
 assert.equal((await route.GET(new Request(`${endpoint}?view=overview`))).status, 401);
 const result = await route.GET(new Request(`${endpoint}?site=flatkey.ai&view=overview`, { headers }));
 assert.equal(result.status, 200);
 assert.equal(result.headers.get('cache-control'), 'private, no-store');
 assert.deepEqual((await result.json()).targets, []);
 for (const query of ['view=other', 'view=overview&view=overview', 'view=overview&site=not-a-site']) {
   assert.equal((await route.GET(new Request(`${endpoint}?${query}`, { headers }))).status, 400);
 }
});

test('quarter collection and deferred rank views retain private authorization and distinct response shapes', async () => {
 const endpoint = 'https://flatkey.test/api/seo/growth';
 const { GET } = require('../src/app/api/seo/growth/route.ts');
 const headers = { authorization: 'Bearer fixture' };
 assert.equal((await GET(new Request(`${endpoint}?view=quarter&page=1`))).status, 401);
 const list = await GET(new Request(`${endpoint}?view=quarter&page=1`, { headers }));
 assert.equal(list.status, 200);
 assert.match(list.headers.get('server-timing'), /^quarter-core;dur=/);
 assert.deepEqual((await list.json()).pagination, { page: 1, pageCount: 1, total: 0 });
 assert.equal((await GET(new Request(`${endpoint}?view=quarter-evidence`, { headers }))).status, 400);
 const evidence = await GET(new Request(`${endpoint}?view=quarter-evidence&page=1&topic=original`, { headers }));
 assert.equal(evidence.status, 200);
 assert.match(evidence.headers.get('server-timing'), /quarter-evidence;dur=/);
 assert.deepEqual(await evidence.json(), { targets: [], partial: false });
});

test('keyword inventory views read saved data through the existing authorization and strict read parameters', async () => {
 const endpoint = 'https://flatkey.test/api/seo/growth';
 const { GET } = require('../src/app/api/seo/growth/route.ts');
 const headers = { authorization: 'Bearer fixture' };
 assert.equal((await GET(new Request(`${endpoint}?view=published`))).status, 401);
 for (const query of ['view=keywords&page=1', 'view=published&rank=outside100', 'view=quarter&new=1']) {
   const response = await GET(new Request(`${endpoint}?${query}`, { headers }));
   assert.equal(response.status, 200);
   assert.equal(response.headers.get('cache-control'), 'private, no-store');
   if (query.startsWith('view=published')) assert.match(response.headers.get('server-timing'), /workspace;dur=.*keyword-library;dur=/);
 }
 for (const query of ['view=published&rank=missing', 'view=keywords&rank=all', 'view=published&page=0', 'view=quarter&new=0']) {
   assert.equal((await GET(new Request(`${endpoint}?${query}`, { headers }))).status, 400);
 }
});

test('publication QA POST reaches its normal workflow handler but neighboring paths and GET remain protected',async()=>{const endpoint='https://flatkey.test/api/seo/workflow/publication-qa';assert.equal((await proxy(new NextRequest(endpoint,{method:'POST'}))).headers.get('x-middleware-next'),'1');for(const url of [endpoint,endpoint+'/admin',endpoint+'-private'])assert.equal((await proxy(new NextRequest(url))).status,401);assert.equal((await proxy(new NextRequest(endpoint+'/admin',{method:'POST'}))).status,401)});
test('exact-period collector requests reach their own authentication without opening adjacent routes',async()=>{
 const url='https://flatkey.test/api/seo/acquisition-period',route=require('../src/app/api/seo/acquisition-period/route.ts');
 for(const method of ['GET','POST'])assert.equal((await proxy(new NextRequest(url,{method}))).headers.get('x-middleware-next'),'1');
 for(const suffix of ['/admin','-private'])assert.equal((await proxy(new NextRequest(url+suffix))).status,401);
 for(const method of ['DELETE','PUT'])assert.equal((await proxy(new NextRequest(url,{method}))).status,401);
 assert.equal((await route.GET(new Request(url))).status,401);
 for(const headers of [{},{authorization:'Bearer wrong'},{authorization:'Bearer fixture',origin:'https://flatkey.test'}])assert.equal((await route.POST(new Request(url,{method:'POST',headers,body:'{}'}))).status,403);
 assert.equal((await route.POST(new Request(url,{method:'POST',headers:{authorization:'Bearer fixture'},body:'{}'}))).status,400);
});

test('zero-charge due preparation delegates only the exact POST to its own auth',async()=>{const u='https://flatkey.test/api/seo/growth/collection/due';assert.equal((await proxy(new NextRequest(u,{method:'POST'}))).headers.get('x-middleware-next'),'1');for(const p of [u,u+'/admin',u+'-private'])assert.equal((await proxy(new NextRequest(p))).status,401);assert.equal((await proxy(new NextRequest(u+'/admin',{method:'POST'}))).status,401)});

test('cluster plan reaches the collector handler only on the exact bearer route',async()=>{
 const endpoint='https://flatkey.test/api/seo/workflow/cluster-plan';
 const headers={authorization:'Bearer fixture'};
 for(const method of ['GET','POST']){
  const request=(suffix='',h=headers)=>new NextRequest(endpoint+suffix,{headers:h,method});
  assert.equal((await proxy(request())).headers.get('x-middleware-next'),'1');
  for(const invalid of [request('/other'),request('',{}),request('',{...headers,origin:'https://flatkey.test'})])
   assert.equal((await proxy(invalid)).status,401);
 }
 assert.equal((await proxy(new NextRequest(endpoint,{method:'DELETE',headers}))).status,401);
});
