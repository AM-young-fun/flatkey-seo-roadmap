const {analyticsHash}=require('../../src/lib/analytics-correction.ts');
function fixture(){
 const observedAt='2026-12-23T07:33:30.844Z';
 const before={kind:'gsc-pages',date:'2026-11-27',property:'sc-domain:mochichatbot.com',country:'US',source:'google-api',observedAt,complete:false,
  rows:[{url:'https://www.mochichatbot.com/',clicks:0,impressions:4,position:55}],pageControl:{clicks:0,impressions:8,aggregation:'byPage'}};
 const control={kind:'gsc-native-daily-control-v1',manifestHash:'a'.repeat(64),workbookHash:'b'.repeat(64),finalityHash:'c'.repeat(64),finalThrough:'2026-12-24',
  property:before.property,country:'US',sourceUrl:'https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Amochichatbot.com&start_date=20261127&end_date=20261128&page=~.*&country=usa',
  spreadsheetUrl:'https://docs.google.com/spreadsheets/d/example-daily-control/edit',start:'2026-11-27',end:'2026-11-28',exportedAt:'2026-12-26T07:35:47.776Z',verifiedAt:'2026-12-26T07:50:00.000Z',
  totals:{clicks:1,impressions:12,aggregation:'byPage'},daily:[{date:'2026-11-27',clicks:0,impressions:4},{date:'2026-11-28',clicks:1,impressions:8}]};
 const command={action:'reconcile_native_page_control',requestId:'analytics-correction:native-daily-control-example',reason:'Reconcile original rows against independently verified native daily controls',
  evidenceHash:control.manifestHash,kind:'gsc-pages:US:mochichatbot.com',date:before.date,control,expectedObservedAt:observedAt,expectedPayloadHash:analyticsHash(before)};
 return{before,control,command,saved:{payload:before,complete:false,observedAt:new Date(observedAt)}};
}
module.exports={fixture};
