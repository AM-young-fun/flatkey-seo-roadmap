const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript'),Module=require('module');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
let state={row:null,events:[]},failAudit=false;const prisma={$transaction:async fn=>{const pending=structuredClone(state);const tx={$queryRaw:async()=>[],seoAnalyticsDay:{findUnique:async()=>pending.row,createMany:async({data})=>{if(pending.row)return{count:0};pending.row=data[0];return{count:1}},update:async({data})=>{Object.assign(pending.row,data);return pending.row}},seoWorkflowEvent:{findUnique:async({where})=>pending.events.find(e=>e.requestId===where.requestId)||null,findFirst:async()=>pending.events.at(-1)||null,create:async({data})=>{if(failAudit)throw Error('audit_failed');pending.events.push(data);return data}}};const result=await fn(tx);state=pending;return result}};
const orig=Module._load;Module._load=function(name,...args){if(name==='../prisma')return{prisma};if(name==='@prisma/client')return{Prisma:{}};return orig.call(this,name,...args)};
const {correctAnalytics}=require('../src/lib/services/analytics-correction.ts');Module._load=orig;
const cmd={action:'create_missing_ga4',requestId:'analytics-correction:txn-zero-20261119',reason:'Confirmed missing zero from scalar source',evidenceHash:'a'.repeat(64),observation:{kind:'ga4-site',date:'2026-11-03',observedAt:'2026-11-19T08:00:00.000Z',source:'google-api',property:'558899190',scope:'session-organic-search',sessions:0,registrations:null,complete:false}};
test('transaction writes archive and audit; matching retry is a no-op; changed request id content is rejected',async()=>{const a=await correctAnalytics(cmd);assert.equal(a.stored,true);assert.equal(state.events.length,1);assert.equal((await correctAnalytics(cmd)).replay,true);assert.equal(state.events.length,1);await assert.rejects(correctAnalytics({...cmd,evidenceHash:'b'.repeat(64)}),/request_id_reused/);await assert.rejects(correctAnalytics({...cmd,requestId:cmd.requestId+'-new'}),/archive_already_exists/)});
test('audit failure rolls back archive mutation',async()=>{state={row:null,events:[]};failAudit=true;await assert.rejects(correctAnalytics(cmd),/audit_failed/);assert.equal(state.row,null);assert.equal(state.events.length,0);failAudit=false});
test('native page reobservation atomically retains full old and new payloads and exposes control differences',async()=>{
 const {fixture}=require('./helpers/native-page-history-fixture.cjs'),f=fixture();state={row:{...f.saved},events:[]};
 const result=await correctAnalytics(f.command),audit=result.audit.payload;
 assert.deepEqual(audit.before.payload,f.before);assert.deepEqual(audit.after.payload,f.after);
 assert.equal(audit.before.payloadHash,require('../src/lib/analytics-correction.ts').analyticsHash(f.before));
 assert.equal(audit.reconciliation.status,'native-control-reobserved');assert.equal(audit.reconciliation.originalRowsUnchanged,true);
 assert.equal(audit.reconciliation.priorControl.impressions,8);assert.equal(audit.reconciliation.nativeControl.impressions,4);
 assert.equal(state.row.complete,true);assert.equal((await correctAnalytics(f.command)).replay,true);assert.equal(state.events.length,1);
});
test('a native history audit failure leaves the original partial payload and timestamp intact',async()=>{
 const {fixture}=require('./helpers/native-page-history-fixture.cjs'),f=fixture();state={row:{...f.saved},events:[]};const original=structuredClone(state);
 failAudit=true;await assert.rejects(correctAnalytics(f.command),/audit_failed/);failAudit=false;assert.deepEqual(state,original);
});
