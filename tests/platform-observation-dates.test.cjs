const {test}=require('node:test'),assert=require('node:assert/strict');
require('./register-ui-modules.cjs');
const {parsePlatformPanel}=require('../src/lib/platform-snapshot.ts');
const sites=['flatkey.ai','rackrate.org','modelfit.cc','rougecue.org'];
const performance={day:'2026-12-23',checkedAt:'2026-12-23T04:00:00.000Z',
 rows:sites.flatMap(site=>['mobile','desktop'].map(device=>({site,device,lab:null,field:null,delta:null,actions:['retry'],recurring:[]})))};
const ctr={day:'2026-12-23',mode:'daily',start:'2026-11-24',end:'2026-12-21',pages:1,queries:1,eligible:0,delivered:0,target:15,rows:[],releaseAllowed:false};
const panel={kind:'knowledge',status:'partial',sourceDay:'2026-12-26',cutoff:'2026-12-24',final:'2026-12-24',
 checkedAt:'2026-12-26T05:00:00.000Z',releaseAllowed:false,performance,ctr};
const parse=p=>parsePlatformPanel(p,'knowledge',Date.parse(panel.checkedAt));
test('partial panels retain independently dated reports with their exact original windows and values',()=>{
 const original=structuredClone(panel);assert.ok(parse(panel));assert.deepEqual(panel,original);
 assert.equal(parse(panel).ctr.day,'2026-12-23');assert.equal(parse(panel).ctr.end,'2026-12-21');
 assert.equal(parse(panel).performance.checkedAt,performance.checkedAt);
});
test('mixed dates never certify a complete panel or accept a future report or a window beyond its cutoff',()=>{
 for(const patch of [{status:'complete'},{sourceDay:'bad-date'},{sourceDay:'2026-12-22'},
  {cutoff:'2026-12-20'},{final:'2026-12-20'},
  {performance:{...performance,day:'2026-12-27',checkedAt:'2026-12-27T04:00:00.000Z'}},
  {performance:{...performance,checkedAt:'2026-12-23T04:00:00.000Z',day:'2026-12-24'}},
  {ctr:{...ctr,day:'2026-12-27'}},{ctr:{...ctr,end:'2026-12-25',start:'2026-11-28'}}])
  assert.equal(parse({...panel,...patch}),null);
 const sameDay={...panel,status:'complete',sourceDay:'2026-12-23',cutoff:'2026-12-21',final:'2026-12-21'};
 assert.ok(parse(sameDay));
});
