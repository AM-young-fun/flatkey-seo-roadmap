const {createHash}=require('node:crypto');
const {analyticsHash}=require('../../src/lib/analytics-correction.ts');
const {nativePageRowsValues}=require('../../src/lib/gsc-native-page-proof.ts');
function fixture(){
 const oldAt='2026-12-23T07:33:30.844Z',at='2026-12-26T07:36:39.507Z';
 const rows=[{url:'https://www.mochichatbot.com/',clicks:0,impressions:2,position:55},{url:'https://www.mochichatbot.com/blog/example',clicks:0,impressions:2,position:59}];
 const before={kind:'gsc-pages',date:'2026-11-27',property:'sc-domain:mochichatbot.com',country:'US',source:'google-api',observedAt:oldAt,complete:false,rows,pageControl:{clicks:0,impressions:8,aggregation:'byPage'}};
 const after={...before,source:'browser-export',observedAt:at,complete:true,pageControl:{clicks:0,impressions:4,aggregation:'byPage'},nativePageProof:{kind:'gsc-native-page-partitions-v1',manifestHash:'a'.repeat(64),control:{sourceUrl:'https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Amochichatbot.com&start_date=20261127&end_date=20261127&page=~.*&country=usa',observedAt:at,clicks:0,impressions:4,aggregation:'byPage'},partitions:[{id:'all',languages:[],complement:true,rows:2,clicks:0,impressions:4,workbookHash:'b'.repeat(64),rowsHash:createHash('sha256').update(nativePageRowsValues(rows)).digest('hex'),sourceUrl:'https://docs.google.com/spreadsheets/d/example-history/edit',observedAt:at}]}};
 return{before,after,saved:{payload:before,observedAt:new Date(oldAt),complete:false},command:{action:'reobserve_native_pages',requestId:'analytics-correction:history-native-example',reason:'New verified native control with all original rows retained',evidenceHash:'a'.repeat(64),observation:after,expectedObservedAt:oldAt,expectedPayloadHash:analyticsHash(before)}};
}
module.exports={fixture};
