const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {analyticsHash,prepareAnalyticsCorrection}=require('../src/lib/analytics-correction.ts');
const {fixture}=require('./helpers/native-page-history-fixture.cjs');
test('a verified native reobservation preserves every old row while retaining a different prior partial control',()=>{
 const f=fixture(),snapshot=JSON.stringify(f.saved),result=prepareAnalyticsCorrection(f.command,f.saved);
 assert.equal(result.complete,true);assert.equal(result.kind,'gsc-pages:US:mochichatbot.com');
 assert.equal(result.payload.pageControl.impressions,4);assert.equal(f.saved.payload.pageControl.impressions,8);
 assert.equal(JSON.stringify(f.saved),snapshot);assert.deepEqual(result.payload.rows,f.before.rows);
});
test('native history reobservation rejects stale versions, completed history and changed original measurements',()=>{
 for(const change of [f=>f.command.expectedPayloadHash='c'.repeat(64),f=>f.command.expectedObservedAt='2026-12-22T00:00:00.000Z',
  f=>f.saved.complete=true,f=>{f.before.rows[0].position=56;f.command.expectedPayloadHash=analyticsHash(f.before);f.after.rows=structuredClone(f.after.rows);f.after.rows[0].position=55;},
  f=>{f.before.rows=[...f.before.rows,{url:'https://www.mochichatbot.com/missing',clicks:0,impressions:1,position:3}];f.command.expectedPayloadHash=analyticsHash(f.before);}]){
  const f=fixture();change(f);assert.throws(()=>prepareAnalyticsCorrection(f.command,f.saved));
 }
});
test('exact source binding, scope, native row hash, parent control and a newer timestamp remain mandatory',()=>{
 for(const change of [f=>f.command.evidenceHash='c'.repeat(64),f=>delete f.after.nativePageProof,
  f=>f.after.nativePageProof.partitions[0].rowsHash='c'.repeat(64),f=>f.after.nativePageProof.control.impressions=8,
  f=>f.after.country='BR',f=>f.after.observedAt=f.before.observedAt,f=>f.after.source='google-api']){
  const f=fixture();change(f);assert.throws(()=>prepareAnalyticsCorrection(f.command,f.saved));
 }
});
