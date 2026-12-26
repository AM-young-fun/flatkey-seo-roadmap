const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {readExactAnalytics,readExactAudit,writeExactAnalytics,writeExactAudit}=require('../src/lib/services/analytics-json-storage.ts');
const payload={rows:[{position:3.3333333333333335},{position:7.666666666666667},{position:0.30000000000000004}],source:'google-api'};
test('archive JSON text read/write never sends floating point objects through the driver',async()=>{
 let stored,query;const db={$executeRaw:async q=>{query=q;stored=q.values.find(v=>typeof v==='string'&&v.startsWith('{'));return 1;},$queryRaw:async()=>[{kind:'gsc-pages:BR',date:'2026-12-13',observedAt:new Date('2026-12-20T14:46:52.864Z'),complete:true,payloadText:stored}]};
 const row={kind:'gsc-pages:BR',date:'2026-12-13',observedAt:new Date('2026-12-20T14:46:52.864Z'),complete:true,payload};
 assert.equal(await writeExactAnalytics(db,row,false),1);assert.ok(query.values.every(v=>!v||typeof v!=='object'||v instanceof Date));
 const read=await readExactAnalytics(db,row.kind,row.date);assert.deepEqual(read,row);assert.equal(Object.hasOwn(read,'payloadText'),false);
 assert.equal(await writeExactAnalytics(db,row,true),1);assert.deepEqual(JSON.parse(stored),payload);
});
test('immutable audit JSON crosses the driver as text, retaining full before/after hashes',async()=>{
 const {analyticsHash}=require('../src/lib/analytics-correction.ts');
 const exact={before:{payload,payloadHash:analyticsHash(payload)},after:{payload,payloadHash:analyticsHash(payload)}};
 let stored;const db={$executeRaw:async q=>{stored=q.values.at(-1);assert.equal(typeof stored,'string');return 1;},$queryRaw:async()=>[{requestId:'analytics-correction:precision-case',requestHash:'x',recordKey:'key',kind:'analytics-correction',version:1,createdAt:new Date(0),payloadText:stored}]};
 const event=await writeExactAudit(db,{requestId:'analytics-correction:precision-case',requestHash:'x',recordKey:'key',kind:'analytics-correction',version:1,payload:exact});
 assert.deepEqual(event.payload,exact);assert.equal(analyticsHash(event.payload.before.payload),event.payload.before.payloadHash);
 assert.deepEqual((await readExactAudit(db,event.requestId)).payload,exact);
});
test('missing exact records remain absent',async()=>{
 const db={$queryRaw:async()=>[]};assert.equal(await readExactAnalytics(db,'gsc-pages','2026-12-24'),null);assert.equal(await readExactAudit(db,'missing'),null);
});
