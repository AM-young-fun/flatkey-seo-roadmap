const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript'),Module=require('module');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
let state={row:null,events:[]},failAudit=false;const prisma={$transaction:async fn=>{const pending=structuredClone(state);const tx={$queryRaw:async query=>{const text=query.text||'';if(text.includes('payload::text')&&text.includes('SeoAnalyticsDay'))return pending.row?[{...pending.row,payloadText:JSON.stringify(pending.row.payload)}]:[];if(text.includes('payload::text')&&text.includes('SeoWorkflowEvent')){const e=pending.events.find(e=>e.requestId===query.values[0]);return e?[{...e,payloadText:JSON.stringify(e.payload)}]:[];}return[];},$executeRaw:async query=>{const text=query.text||'',v=query.values;if(text.includes('SeoAnalyticsDay')){if(text.includes('INSERT')){if(pending.row)return 0;pending.row={kind:v[0],date:v[1],observedAt:v[2],complete:v[3],payload:JSON.parse(v[4])};}else{Object.assign(pending.row,{complete:v[0],observedAt:v[1],payload:JSON.parse(v[2])});}return 1;}if(text.includes('SeoWorkflowEvent')){if(failAudit)throw Error('audit_failed');pending.events.push({requestId:v[0],requestHash:v[1],recordKey:v[2],kind:v[3],version:v[4],payload:JSON.parse(v[5])});return 1;}throw Error('Unexpected SQL');},seoAnalyticsDay:{findUnique:async()=>pending.row,createMany:async({data})=>{if(pending.row)return{count:0};pending.row=data[0];return{count:1}},update:async({data})=>{Object.assign(pending.row,data);return pending.row}},seoWorkflowEvent:{findUnique:async({where})=>pending.events.find(e=>e.requestId===where.requestId)||null,findFirst:async()=>pending.events.at(-1)||null,create:async({data})=>{if(failAudit)throw Error('audit_failed');pending.events.push(data);return data}}};const result=await fn(tx);state=pending;return result}};
const orig=Module._load;Module._load=function(name,...args){if(name==='../prisma')return{prisma};if(name==='@prisma/client')return{Prisma:{sql:(strings,...values)=>({text:strings.join('?'),values})}};return orig.call(this,name,...args)};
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
test('native daily-control reconciliation stores original source/time and the complete independent control proof atomically',async()=>{
 const {fixture}=require('./helpers/native-daily-control-fixture.cjs'),f=fixture();state={row:{...f.saved},events:[]};
 const result=await correctAnalytics(f.command),audit=result.audit.payload;
 assert.deepEqual(audit.before.payload,f.before);assert.deepEqual(audit.nativeDailyControl,f.control);
 assert.deepEqual(audit.after.payload.rows,f.before.rows);assert.equal(audit.after.observedAt,f.before.observedAt);
 assert.equal(audit.rowObservation.source,f.before.source);assert.equal(audit.rowObservation.observedAt,f.before.observedAt);
 assert.equal(audit.reconciliation.status,'native-control-reconciled');assert.equal(state.row.complete,true);
 assert.equal((await correctAnalytics(f.command)).replay,true);assert.equal(state.events.length,1);
});
test('daily-control proof cannot survive an audit failure as an unaudited complete projection',async()=>{
 const {fixture}=require('./helpers/native-daily-control-fixture.cjs'),f=fixture();state={row:{...f.saved},events:[]};const old=structuredClone(state);
 failAudit=true;await assert.rejects(correctAnalytics(f.command),/audit_failed/);failAudit=false;assert.deepEqual(state,old);
});
test('native zero-page creation retains its full date-control proof and never overwrites an existing day',async()=>{
 const {fixture}=require('./helpers/native-daily-control-fixture.cjs'),f=fixture();f.control.daily[0].impressions=0;f.control.totals.impressions=8;
 const command={action:'create_native_zero_page_day',requestId:'analytics-correction:transaction-native-zero-day',reason:f.command.reason,evidenceHash:f.command.evidenceHash,
  kind:f.command.kind,date:f.command.date,control:f.control,expectedMissing:true};state={row:null,events:[]};
 const result=await correctAnalytics(command);assert.equal(result.audit.payload.before,null);assert.deepEqual(result.audit.payload.nativeDailyControl,f.control);
 assert.deepEqual(state.row.payload.rows,[]);assert.equal(result.audit.payload.rowObservation.freshness,'native-zero-date-control');
 assert.equal((await correctAnalytics(command)).replay,true);assert.equal(state.events.length,1);
 await assert.rejects(correctAnalytics({...command,requestId:command.requestId+'-different'}),/archive_already_exists/);
});
test('native zero-page audit failure rolls back the newly inserted day',async()=>{
 const {fixture}=require('./helpers/native-daily-control-fixture.cjs'),f=fixture();f.control.daily[0].impressions=0;f.control.totals.impressions=8;
 const command={action:'create_native_zero_page_day',requestId:'analytics-correction:transaction-native-zero-rollback',reason:f.command.reason,evidenceHash:f.command.evidenceHash,
  kind:f.command.kind,date:f.command.date,control:f.control,expectedMissing:true};state={row:null,events:[]};failAudit=true;
 await assert.rejects(correctAnalytics(command),/audit_failed/);failAudit=false;assert.equal(state.row,null);assert.equal(state.events.length,0);
});
test('native correction and its full audit retain difficult IEEE-754 values through text SQL bindings',async()=>{
 const {fixture}=require('./helpers/native-daily-control-fixture.cjs'),f=fixture();
 f.before.rows[0].position=3.3333333333333335;f.before.rows.push({url:'https://www.mochichatbot.com/ja',clicks:0,impressions:0,position:7.666666666666667});
 f.command.expectedPayloadHash=require('../src/lib/analytics-correction.ts').analyticsHash(f.before);
 state={row:{...f.saved},events:[]};const result=await correctAnalytics(f.command);
 assert.deepEqual(state.row.payload.rows,f.before.rows);assert.deepEqual(result.audit.payload.before.payload.rows,f.before.rows);
 assert.equal(result.audit.payload.before.payloadHash,require('../src/lib/analytics-correction.ts').analyticsHash(result.audit.payload.before.payload));
 assert.equal(result.audit.payload.after.payloadHash,require('../src/lib/analytics-correction.ts').analyticsHash(result.audit.payload.after.payload));
});
