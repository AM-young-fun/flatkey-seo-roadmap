const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {analyticsHash,prepareAnalyticsCorrection,assertAnalyticsImportQuality}=require('../src/lib/analytics-correction.ts');
const {analyticsObservationSchema}=require('../src/lib/seo-analytics.ts');
const {fixture}=require('./helpers/native-daily-control-fixture.cjs');
test('native daily controls verify coverage while preserving original row values, source and observation time',()=>{
 const f=fixture(),old=structuredClone(f.before),result=prepareAnalyticsCorrection(f.command,f.saved);
 assert.deepEqual(result.payload.rows,old.rows);assert.equal(result.payload.source,old.source);assert.equal(result.payload.observedAt,old.observedAt);
 assert.equal(result.observedAt.toISOString(),f.saved.observedAt.toISOString());assert.equal(result.payload.complete,true);
 assert.equal(result.payload.pageControl.impressions,4);assert.equal(f.before.pageControl.impressions,8);assert.deepEqual(f.before,old);
 const marker=result.payload.nativeControlVerification;assert.equal(marker.originalPayloadHash,analyticsHash(old));assert.equal(marker.proofHash,analyticsHash(f.control));
 assert.equal(analyticsObservationSchema.parse(result.payload).nativeControlVerification.requestId,f.command.requestId);
 assert.throws(()=>assertAnalyticsImportQuality(result.payload),/native_control_requires_correction/);
});
test('browser-origin historical rows retain their original provenance instead of claiming a fresh page-table export',()=>{
 const f=fixture();f.before.source='browser-export';delete f.before.pageControl;f.command.expectedPayloadHash=analyticsHash(f.before);
 const result=prepareAnalyticsCorrection(f.command,f.saved);assert.equal(result.payload.source,'browser-export');assert.equal(result.payload.observedAt,f.before.observedAt);
});
test('a legacy partial quality flag can be verified without normalizing or rewriting its original control record',()=>{
 const f=fixture();f.before.pageControl.impressions=4;f.command.expectedPayloadHash=analyticsHash(f.before);const original=structuredClone(f.before);
 const result=prepareAnalyticsCorrection(f.command,f.saved);assert.equal(result.complete,true);assert.deepEqual(f.before,original);
 assert.equal(result.payload.nativeControlVerification.originalPayloadHash,analyticsHash(original));
 const protectedHistory=fixture();protectedHistory.before.nativePageProof={};protectedHistory.command.expectedPayloadHash=analyticsHash(protectedHistory.before);
 assert.throws(()=>prepareAnalyticsCorrection(protectedHistory.command,protectedHistory.saved),/native_control_protected_history/);
});
test('gaps, reordered days, changed scope, provisional data and unsafe source filters cannot certify coverage',()=>{
 for(const change of [f=>f.control.daily.pop(),f=>f.control.daily.reverse(),f=>f.control.country='BR',f=>f.control.property='sc-domain:flatkey.ai',
  f=>f.control.finalThrough='2026-11-27',f=>f.control.totals.impressions++,f=>f.control.sourceUrl+='&query=hidden',f=>f.control.sourceUrl+='&country=usa',
  f=>f.control.sourceUrl=f.control.sourceUrl.replace('page=~.*','page=~blog'),f=>f.control.sourceUrl=f.control.sourceUrl.replace('search.google.com','example.com'),
  f=>f.control.exportedAt='2026-11-28T00:00:00.000Z',f=>f.control.verifiedAt='2099-12-26T07:50:00.000Z']){
  const f=fixture();change(f);assert.throws(()=>prepareAnalyticsCorrection(f.command,f.saved));
 }
});
test('different row totals, completed history, stale versions and unsupported proof bindings remain blocked',()=>{
 for(const change of [f=>{f.before.rows[0].impressions=3;f.command.expectedPayloadHash=analyticsHash(f.before);},f=>f.saved.complete=true,
  f=>f.command.expectedPayloadHash='d'.repeat(64),f=>f.command.expectedObservedAt='2026-12-22T00:00:00.000Z',f=>f.command.evidenceHash='d'.repeat(64),
  f=>f.command.kind='gsc-pages:BR:mochichatbot.com',f=>f.command.date='2026-11-28',f=>f.command.observation={...f.before,rows:[]}]){
  const f=fixture();change(f);assert.throws(()=>prepareAnalyticsCorrection(f.command,f.saved));
 }
});
test('a native control verification marker cannot be submitted through another correction transition',()=>{
 const f=fixture(),after=prepareAnalyticsCorrection(f.command,f.saved).payload;
 assert.throws(()=>prepareAnalyticsCorrection({...f.command,action:'complete_observation',observation:after,control:undefined,kind:undefined,date:undefined},f.saved));
});
test('a historical table at the native row limit still requires a split full-table capture',()=>{
 const f=fixture();f.before.rows=Array.from({length:1000},(_,i)=>({url:'https://www.mochichatbot.com/page/'+i,clicks:0,impressions:1,position:5}));
 f.before.pageControl.impressions=2000;f.command.expectedPayloadHash=analyticsHash(f.before);f.control.daily[0].impressions=1000;f.control.totals.impressions=1008;
 assert.throws(()=>prepareAnalyticsCorrection(f.command,f.saved),/native_control_row_limit/);
});
function zeroCommand(){
 const f=fixture();f.control.daily[0].impressions=0;f.control.totals.impressions=8;
 return{action:'create_native_zero_page_day',requestId:'analytics-correction:native-zero-day-example',reason:f.command.reason,evidenceHash:f.command.evidenceHash,
  kind:f.command.kind,date:f.command.date,control:f.control,expectedMissing:true};
}
test('only an explicit zero-impression native GSC date control can create an empty missing page day',()=>{
 const command=zeroCommand(),result=prepareAnalyticsCorrection(command,null);
 assert.equal(result.complete,true);assert.deepEqual(result.payload.rows,[]);assert.equal(result.payload.kind,'gsc-pages');
 assert.equal(result.payload.source,'browser-export');assert.equal(result.payload.observedAt,command.control.exportedAt);
 assert.equal(result.payload.nativeControlVerification.originalPayloadHash,analyticsHash(null));
 assert.throws(()=>prepareAnalyticsCorrection(command,fixture().saved),/archive_already_exists/);
});
test('missing native GSC positive days and all GA4 or different-property zero claims remain blocked',()=>{
 for(const change of [c=>{c.control.daily[0].impressions=1;c.control.totals.impressions=9;},c=>c.kind='ga4-site:mochichatbot.com',
  c=>c.kind='gsc-pages:US:flatkey.ai',c=>c.control.country='BR',c=>c.control.property='541304395',c=>c.expectedMissing=false]){
  const command=zeroCommand();change(command);assert.throws(()=>prepareAnalyticsCorrection(command,null));
 }
});
