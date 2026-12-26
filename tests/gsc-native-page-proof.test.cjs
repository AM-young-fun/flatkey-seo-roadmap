const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),{createHash}=require('node:crypto');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {analyticsObservationSchema}=require('../src/lib/seo-analytics.ts'),{assertAnalyticsImportQuality}=require('../src/lib/analytics-correction.ts');
const {nativePageRowsValues}=require('../src/lib/gsc-native-page-proof.ts');
const rowsHash=rows=>createHash('sha256').update(nativePageRowsValues(rows)).digest('hex');
function fixture(){
 const rows=[{url:'https://flatkey.ai/es/blog/a',clicks:1,impressions:12,position:3.25},{url:'https://flatkey.ai/ja/blog/b',clicks:2,impressions:14,position:4.5},{url:'https://flatkey.ai/models',clicks:3,impressions:18,position:2.75}];
 const at='2026-12-26T06:20:00.000Z',part=(id,languages,complement,row)=>({id,languages,complement,rows:1,clicks:row.clicks,impressions:row.impressions,workbookHash:'b'.repeat(64),rowsHash:rowsHash([row]),sourceUrl:'https://docs.google.com/spreadsheets/d/example-'+id+'/edit',observedAt:at});
 return{kind:'gsc-pages',date:'2026-12-24',property:'sc-domain:flatkey.ai',source:'browser-export',complete:true,observedAt:at,pageControl:{clicks:6,impressions:44,aggregation:'byPage'},rows,nativePageProof:{kind:'gsc-native-page-partitions-v1',manifestHash:'a'.repeat(64),control:{sourceUrl:'https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Aflatkey.ai&start_date=20261224&end_date=20261224&page=~.*',observedAt:at,clicks:6,impressions:44,aggregation:'byPage'},partitions:[part('P',['es'],false,rows[0]),part('R',['ja'],false,rows[1]),part('D',['es','ja'],true,rows[2])]}};
}
const accepted=p=>{const row=analyticsObservationSchema.parse(p);assertAnalyticsImportQuality(row);return row;};
test('native full tables require disjoint partition hashes and the exact byPage parent',()=>{
 const p=fixture();assert.equal(accepted(p).rows.length,3);const before=JSON.stringify(p);accepted(p);assert.equal(JSON.stringify(p),before);
 const unproved=structuredClone(p);delete unproved.nativePageProof;assert.throws(()=>accepted(unproved));
 const partial=structuredClone(unproved);delete partial.pageControl;partial.complete=false;assert.doesNotThrow(()=>accepted(partial));
});
test('omission, overlap, capped fragments, changed values and changed row hashes cannot be promoted',()=>{
 const changes=[p=>p.rows.pop(),p=>p.nativePageProof.partitions[1].languages=['es'],p=>p.nativePageProof.partitions[0].rows=1000,p=>p.rows[0].impressions++,p=>p.nativePageProof.partitions[0].rowsHash='0'.repeat(64),p=>p.nativePageProof.partitions[2].languages=['es'],p=>p.rows.push({...p.rows[0]}),p=>p.nativePageProof.control.clicks++];
 for(const change of changes){const p=fixture();change(p);assert.throws(()=>accepted(p));}
});
test('same country, property, dates and unfiltered parent scope are mandatory',()=>{
 const changes=[p=>p.country='US',p=>p.nativePageProof.control.sourceUrl+='&query=hidden',p=>p.nativePageProof.control.sourceUrl+='&start_date=20261223',p=>p.nativePageProof.control.sourceUrl=p.nativePageProof.control.sourceUrl.replace('20261224','20261223'),p=>p.nativePageProof.control.sourceUrl=p.nativePageProof.control.sourceUrl.replace('flatkey.ai','rackrate.org'),p=>p.nativePageProof.partitions[0].observedAt='2026-12-26T07:00:00.000Z'];
 for(const change of changes){const p=fixture();change(p);assert.throws(()=>accepted(p));}
 const p=fixture();p.country='US';p.nativePageProof.control.sourceUrl+='&country=usa';assert.doesNotThrow(()=>accepted(p));
});
test('partition membership preserves original reported dot segments instead of normalizing URLs',()=>{
 const p=fixture();p.rows[2].url='https://flatkey.ai/../es/models';p.nativePageProof.partitions[2].rowsHash=rowsHash([p.rows[2]]);
 assert.equal(accepted(p).rows[2].url,'https://flatkey.ai/../es/models');
});
test('bare locale roots remain in the complement of slash-delimited locale prefixes',()=>{
 const p=fixture();p.rows[2].url='https://flatkey.ai/es';p.nativePageProof.partitions[2].rowsHash=rowsHash([p.rows[2]]);
 assert.equal(accepted(p).rows[2].url,'https://flatkey.ai/es');
});
test('one native sub-limit full table can prove coverage without invented partitions',()=>{
 const p=fixture(),part={...p.nativePageProof.partitions[2],id:'all',languages:[],complement:true,rows:p.rows.length,clicks:6,impressions:44,rowsHash:rowsHash(p.rows)};
 p.nativePageProof.partitions=[part];assert.equal(accepted(p).rows.length,3);
});
test('an empty page table needs the explicit same-scope zero-impression native parent and empty-row hash',()=>{
 const p=fixture();p.rows=[];p.pageControl.clicks=0;p.pageControl.impressions=0;p.nativePageProof.control.clicks=0;p.nativePageProof.control.impressions=0;
 p.nativePageProof.partitions=[{...p.nativePageProof.partitions[2],id:'all',languages:[],rows:0,clicks:0,impressions:0,rowsHash:rowsHash([])}];
 assert.equal(accepted(p).rows.length,0);const q=structuredClone(p);q.nativePageProof.control.impressions=1;assert.throws(()=>accepted(q));
 const missing=structuredClone(p);delete missing.nativePageProof;assert.throws(()=>accepted(missing));
});
