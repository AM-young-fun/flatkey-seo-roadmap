const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),Module=require('node:module');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {alignedNativeSessionSchema,checkAlignedSessionVersion}=require('../src/lib/aligned-native-sessions.ts');
function observation(){
 const filters=[['eventName','^session_start$'],['hostname','^(modelfit[.]cc|www[.]modelfit[.]cc)$'],['dateHour','^(20261129(1[6-9]|2[0-3])|20261130(0[0-9]|1[0-5]))$'],['sessionDefaultChannelGrouping','^Organic Search$']].map(([fieldName,regex])=>({type:1,fieldName,evaluationType:2,expressionList:[regex],complement:false,isCaseSensitive:true,expression:''}));
 const p=[['_u.comparisonOption','disabled'],['_u.date00','20261129'],['_u.date01','20261130'],['_r..dataFilters',JSON.stringify(filters)],['_r.explorerCard..seldim','["sessionPrimaryChannelGroup"]']];
 return{site:'modelfit.cc',property:'558978062',date:'2026-11-29',sourceTimezone:'Asia/Shanghai',reportingZone:'America/Los_Angeles',intervalStart:'2026-11-29T08:00:00.000Z',intervalEnd:'2026-11-30T08:00:00.000Z',observedAt:'2026-12-26T06:28:28.120Z',method:'source_hour_filter_scalar',source:'browser-export',sourceUrl:'https://analytics.google.com/analytics/web/#/a248149353p558978062/reports/explorer?params='+encodeURIComponent(p.map(r=>r.join('=')).join('&'))+'&r=lifecycle-traffic-acquisition-v2',sourceCsvSha256:'a'.repeat(64),manifestHash:'b'.repeat(64),sessions:4,nativeTotal:4,nativeRows:[['Organic Search',4]],quality:{availablePercent:100,sampled:false,thresholded:false,truncated:false}};
}
test('a source-hour scalar binds the real Shanghai property to the exact ended LA day',()=>{
 assert.equal(alignedNativeSessionSchema.parse(observation()).sessions,4);
 const changes=[r=>r.sourceTimezone='America/Los_Angeles',r=>r.intervalStart='2026-11-29T00:00:00.000Z',r=>r.sourceUrl=r.sourceUrl.replace('20261130','20261129'),r=>r.nativeRows=[],r=>r.sessions=0,r=>r.property='541304395',r=>r.quality.sampled=true,r=>r.sourceUrl=r.sourceUrl.replace('sessionDefaultChannelGrouping','firstUserPrimaryChannelGroup')];
 for(const change of changes){const r=observation();change(r);assert.equal(alignedNativeSessionSchema.safeParse(r).success,false);}
});
test('expected versions reject stale writes and leave prior observations intact',()=>{
 const before={version:1,observation:observation()},bytes=JSON.stringify(before);
 assert.throws(()=>checkAlignedSessionVersion(0,before),/conflict/);checkAlignedSessionVersion(1,before);checkAlignedSessionVersion(0,null);assert.equal(JSON.stringify(before),bytes);
});
test('the service appends audited versions, replays by request hash and never changes native analytics day archives',async()=>{
 let events=[];
 const db={seoWorkflowEvent:{findUnique:async({where})=>events.find(x=>x.requestId===where.requestId)??null,
  findFirst:async({where})=>events.filter(x=>x.kind===where.kind&&x.recordKey===where.recordKey).sort((a,b)=>b.version-a.version)[0]??null,
  findMany:async({where})=>events.filter(x=>x.kind===where.kind&&where.recordKey.in.includes(x.recordKey)).sort((a,b)=>b.version-a.version),
  create:async({data})=>{if(events.some(x=>x.requestId===data.requestId||x.recordKey===data.recordKey&&x.version===data.version))throw Error('duplicate');events.push(structuredClone(data));return data;}},
  $transaction:async f=>{const before=structuredClone(events);try{return await f(db);}catch(e){events=before;throw e;}}};
 Object.defineProperty(db,'seoAnalyticsDay',{get(){throw Error('native history must remain untouched');}});
 const load=Module._load;Module._load=function(name,parent,...rest){if(name==='../prisma'&&parent?.filename.endsWith('/services/aligned-native-sessions.ts'))return{prisma:db};return load.call(this,name,parent,...rest);};
 let service;try{service=require('../src/lib/services/aligned-native-sessions.ts');}finally{Module._load=load;}
 const command={requestId:'aligned-session-batch:'+'c'.repeat(64),observations:[{expectedVersion:0,observation:observation()}]};
 assert.equal((await service.recordAlignedNativeSessions(command)).stored,true);const original=structuredClone(events);assert.equal(events.length,2);
 assert.equal((await service.recordAlignedNativeSessions(command)).replay,true);assert.deepEqual(events,original);
 const stale={...command,requestId:'aligned-session-batch:'+'d'.repeat(64)};await assert.rejects(service.recordAlignedNativeSessions(stale),/conflict/);assert.deepEqual(events,original);
 const updated={...stale,observations:[{expectedVersion:1,observation:{...observation(),observedAt:'2026-12-26T06:29:00.000Z'}}]};await service.recordAlignedNativeSessions(updated);
 assert.deepEqual(events.slice(0,2),original);const read=await service.readAlignedNativeSessions('modelfit.cc','2026-11-29','2026-11-29');assert.equal(read.length,1);assert.equal(read[0].version,2);assert.equal(read[0].observation.sessions,4);
});
test('the route requires the existing collector credential, rejects browser origins and bounds the body before any store access',async()=>{
 let authorized=false,calls=0;const load=Module._load;
 Module._load=function(name,...rest){if(name==='@/lib/services/import-tokens')return{authenticateImportToken:async()=>authorized};if(name==='@/lib/services/aligned-native-sessions')return{readAlignedNativeSessions:async()=>{calls++;return[];},recordAlignedNativeSessions:async()=>{calls++;return{stored:true};}};return load.call(this,name,...rest);};
 let route;try{route=require('../src/app/api/seo/aligned-sessions/route.ts');}finally{Module._load=load;}
 const url='https://platform.test/api/seo/aligned-sessions?site=modelfit.cc&start=2026-11-27&end=2026-12-24';
 assert.equal((await route.GET(new Request(url))).status,401);authorized=true;
 assert.equal((await route.GET(new Request(url,{headers:{origin:'https://platform.test'}}))).status,401);
 assert.equal((await route.GET(new Request(url.replace('modelfit.cc','example.com')))).status,400);
 assert.equal((await route.POST(new Request(url,{method:'POST',body:'x'.repeat(1_000_001)}))).status,413);assert.equal(calls,0);
 assert.equal((await route.GET(new Request(url))).status,200);assert.equal(calls,1);
});
