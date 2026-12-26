'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
require('./register-ui-modules.cjs');
const {nativeLandingRowsValues,nativeLandingProofMatches}=require('../src/lib/ga4-native-landing-proof.ts');
const {analyticsObservationSchema}=require('../src/lib/seo-analytics.ts');
const {assertAnalyticsImportQuality}=require('../src/lib/analytics-correction.ts');
const digest=s=>createHash('sha256').update(s).digest('hex');
function fixture(){
 const filters=[['eventName','^session_start$'],['sessionDefaultChannelGrouping','^Organic Search$'],['hostname','^(flatkey[.]ai|www[.]flatkey[.]ai|console[.]flatkey[.]ai)$']].map(([fieldName,value])=>({fieldName,type:1,evaluationType:2,expressionList:[value],complement:false,isCaseSensitive:true}));
 const inner='_u..nav=maui&_u.comparisonOption=disabled&_u.date00=20261224&_u.date01=20261224&_r..dataFilters='+JSON.stringify(filters)+'&_r.explorerCard..seldim=["landingPageMinusQueryString","hostname"]';
 const r={kind:'ga4-pages',date:'2026-12-24',property:'541304395',source:'browser-export',observedAt:'2026-12-26T10:43:03.120Z',complete:false,sessionsComplete:false,hostnameDimension:'hostName',hostScope:'production-hosts-v1',scope:'session-organic-search',registrationMissingReason:'landing_host_attribution_unverified',unassignedSessions:17,rows:[{hostname:'flatkey.ai',path:'/',sessions:19,registrations:null}],nativeLandingProof:{kind:'ga4-native-landing-host-v1',manifestHash:'a'.repeat(64),workbookHash:'b'.repeat(64),rowsHash:'c'.repeat(64),sourceUrl:'https://analytics.google.com/analytics/web/#/a248149353p541304395/reports/explorer?params='+encodeURIComponent(inner)+'&r=landing-page',documentUrl:'https://docs.google.com/spreadsheets/d/native_report/edit',observedAt:'2026-12-26T10:43:03.120Z',timezone:'America/Los_Angeles',nativeTotal:36,reportedRows:3,availablePercent:100,sampled:false,thresholded:false,truncated:false,unassigned:[{hostname:'flatkey.ai',sessions:12},{hostname:'console.flatkey.ai',sessions:5}]}};
 r.nativeLandingProof.rowsHash=digest(nativeLandingRowsValues(r));return r;
}
test('native missing landing rows retain measured host counts without inventing paths or registrations',()=>{
 const r=fixture();assert.ok(analyticsObservationSchema.safeParse(r).success);assert.ok(nativeLandingProofMatches(r,digest));assert.doesNotThrow(()=>assertAnalyticsImportQuality(r));
 assert.equal(r.complete,false);assert.equal(r.sessionsComplete,false);assert.equal(r.unassignedSessions,17);
});
test('native landing evidence rejects changed scope, totals, raw row count and quality',()=>{
 for(const mutate of [r=>r.complete=true,r=>r.sessionsComplete=true,r=>r.unassignedSessions=16,r=>r.nativeLandingProof.nativeTotal++,r=>r.nativeLandingProof.reportedRows++,r=>r.nativeLandingProof.sampled=true,r=>r.nativeLandingProof.availablePercent=99,r=>r.nativeLandingProof.truncated=true,r=>r.country='US',r=>r.date='2026-12-23',r=>r.property='558899190',r=>r.nativeLandingProof.unassigned.push(r.nativeLandingProof.unassigned[0]),r=>r.rows[0].registrations=1,r=>r.rows[0].path='//other.example/',r=>r.nativeLandingProof.sourceUrl=r.nativeLandingProof.sourceUrl.replace('541304395','558899190')]){
  const r=fixture();mutate(r);assert.equal(nativeLandingProofMatches(r,digest),false);assert.equal(analyticsObservationSchema.safeParse(r).success,false);
 }
});
test('server enforces exact native known and unknown row hash even when aggregate totals still match',()=>{
 const r=fixture();r.rows[0].path='/other';assert.ok(nativeLandingProofMatches(r));assert.throws(()=>assertAnalyticsImportQuality(r),/invalid_native_landing_proof/);
});
test('legacy missing path rows remain incomplete and require the original Google API provenance',()=>{
 const r=fixture();delete r.nativeLandingProof;assert.equal(analyticsObservationSchema.safeParse(r).success,false);
 r.source='google-api';assert.ok(analyticsObservationSchema.safeParse(r).success);r.sessionsComplete=true;assert.equal(analyticsObservationSchema.safeParse(r).success,false);
});
