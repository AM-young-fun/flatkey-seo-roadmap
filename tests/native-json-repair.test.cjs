const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {prepareNativeJsonRepair,precisionOnlyDifference}=require('../src/lib/native-json-repair.ts');
const {analyticsHash,prepareAnalyticsCorrection}=require('../src/lib/analytics-correction.ts');
function fixture(){
 const f=require('./helpers/native-daily-control-fixture.cjs').fixture();f.before.rows[0].position=3.3333333333333335;
 f.command.expectedPayloadHash=analyticsHash(f.before);const after=prepareAnalyticsCorrection(f.command,f.saved);
 const distort=v=>JSON.parse(JSON.stringify(v).replaceAll('3.3333333333333335','3.333333333333333'));
 const audit={requestId:f.command.requestId,requestHash:analyticsHash(f.command),kind:'analytics-correction',payload:{action:f.command.action,evidenceHash:f.command.evidenceHash,
  before:{payload:distort(f.before),payloadHash:analyticsHash(f.before),complete:false,observedAt:f.before.observedAt},
  after:{payload:distort(after.payload),payloadHash:analyticsHash(after.payload),complete:true,observedAt:after.observedAt.toISOString()},nativeDailyControl:f.control,
  rowObservation:{source:f.before.source,observedAt:f.before.observedAt,freshness:'original-observation-preserved'}}};
 const saved={...after,payload:distort(after.payload)};
 const command={action:'restore_native_json_precision',requestId:'analytics-correction:precision-repair:'+analyticsHash(f.command),reason:'Restore exact original values pinned by the immutable native-control audit',evidenceHash:f.command.evidenceHash,
  originalCommandJson:JSON.stringify(f.command),originalBeforeJson:JSON.stringify(f.before),expectedCurrentHash:analyticsHash(saved.payload),expectedOriginalAuditHash:analyticsHash(audit.payload)};
 return{f,after,audit,saved,command};
}
test('strict native restoration recovers only original exact positions pinned by the existing audit hashes',()=>{
 const x=fixture(),r=prepareNativeJsonRepair(x.command,x.saved,x.audit);assert.deepEqual(r.after,x.after);assert.deepEqual(r.before,x.f.before);
 assert.equal(r.after.payload.rows[0].position,3.3333333333333335);assert.equal(r.after.observedAt.toISOString(),x.f.before.observedAt);
});
test('ULP comparison rejects meaningful rank changes, count changes, source changes and already equal values',()=>{
 assert.equal(precisionOnlyDifference({position:3.3333333333333335},{position:3.333333333333333}),true);
 for(const [a,b] of [[{position:3.3},{position:3.4}],[{clicks:1},{clicks:1+Number.EPSILON}],[{position:3.3,source:'a'},{position:3.3000000000000003,source:'b'}],[{position:3.3},{position:3.3}]])assert.equal(precisionOnlyDifference(a,b),false);
});
test('a changed original payload, original command, audit binding or current archive cannot be restored',()=>{
 for(const change of [x=>{x.command.originalBeforeJson=x.command.originalBeforeJson.replace('3.3333333333333335','3.333333333333333');},x=>{x.command.originalCommandJson=x.command.originalCommandJson.replace('native-daily-control-example','another-native-command');},x=>{x.audit.requestHash='a'.repeat(64);},x=>{x.saved.payload.rows[0].impressions++;},x=>{x.saved.payload.source='browser-export';},x=>{x.audit.payload.after.payloadHash='b'.repeat(64);}]){
  const x=fixture();change(x);assert.throws(()=>prepareNativeJsonRepair(x.command,x.saved,x.audit));
 }
});
test('caller cannot use restore to repair an unrelated or missing audit or replay a complete observation',()=>{
 const x=fixture();assert.throws(()=>prepareNativeJsonRepair(x.command,null,x.audit));assert.throws(()=>prepareNativeJsonRepair(x.command,x.saved,null));
 const other=JSON.parse(x.command.originalCommandJson);other.action='complete_observation';x.command.originalCommandJson=JSON.stringify(other);
 assert.throws(()=>prepareNativeJsonRepair(x.command,x.saved,x.audit));
});
module.exports={fixture};
test('precision restoration is atomic, preserves the original audit, and never repeats a matching committed restoration',async()=>{
 const Module=require('module'),originalLoad=Module._load;let state,failAudit=false;
 const prisma={$transaction:async run=>{const pending=structuredClone(state),tx={
  $queryRaw:async q=>{if(Array.isArray(q)||!q?.values)return[];if(q.sql.includes('SeoAnalyticsDay'))return pending.row?[{...pending.row,payloadText:JSON.stringify(pending.row.payload)}]:[];
   const found=pending.events.find(e=>e.requestId===q.values[0]);return found?[{...found,payloadText:JSON.stringify(found.payload)}]:[];},
  $executeRaw:async q=>{const v=q.values;if(q.sql.includes('SeoAnalyticsDay')){Object.assign(pending.row,{complete:v[0],observedAt:v[1],payload:JSON.parse(v[2])});return 1;}
   if(failAudit)throw Error('audit_failed');pending.events.push({requestId:v[0],requestHash:v[1],recordKey:v[2],kind:v[3],version:v[4],payload:JSON.parse(v[5]),createdAt:new Date()});return 1;},
  seoWorkflowEvent:{findFirst:async()=>pending.events.at(-1)}};const result=await run(tx);state=pending;return result;}};
 Module._load=function(n,...args){if(n==='../prisma')return{prisma};return originalLoad.call(this,n,...args);};
 const {restoreNativeJsonPrecision}=require('../src/lib/services/native-json-repair.ts');Module._load=originalLoad;
 const x=fixture();state={row:x.saved,events:[{...x.audit,recordKey:'original',version:1,createdAt:new Date(0)}]};const old=structuredClone(state);
 failAudit=true;await assert.rejects(restoreNativeJsonPrecision(x.command),/audit_failed/);assert.deepEqual(state,old);failAudit=false;
 const result=await restoreNativeJsonPrecision(x.command);assert.equal(result.stored,true);assert.deepEqual(state.row.payload,x.after.payload);assert.deepEqual(state.events[0],old.events[0]);
 assert.equal(result.audit.payload.originalRowsRestored,true);assert.equal(result.audit.payload.originalAuditRetained,true);
 assert.equal((await restoreNativeJsonPrecision(x.command)).replay,true);assert.equal(state.events.length,2);
 await assert.rejects(restoreNativeJsonPrecision({...x.command,reason:x.command.reason+' changed'}),/request_id_reused/);
});
