const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,parent,...rest){return resolve.call(this,name.startsWith('@/')?path.join(root,'src',name.slice(2)):name,parent,...rest)};
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,resolveJsonModule:true}}).outputText,f);
const {buildGrowthCollectionRequest,collectionHash}=require('../src/lib/growth-collection.ts');
const {originalHash,correctedRun,correctedPeriod,checkRemainingBudget,remainingApproval,initialBudget,verifiedPriceReview}=require('../src/lib/growth-cost-review.ts');
const digest='a'.repeat(64);
const command={action:'approveRemaining',manifestHash:originalHash,periodKey:correctedPeriod,expectedVersion:10,requestId:'manual-review',receiptHash:digest,maxCostMicros:10110000};
const initialRun={id:correctedRun,periodKey:correctedPeriod,cohortHash:originalHash,queryCount:1675,targetCount:1680,scope:'GROWTH_APPROVED',estimatedCostMicros:10050000,reservedCostMicros:10050000,actualCostMicros:660000,connectionVersion:3,status:'UNKNOWN',errorCode:'COST_LIMIT_EXCEEDED',completedAt:null};
const before={id:correctedPeriod,version:10,runId:correctedRun,manifest:{hash:originalHash,primaryMarketOnly:true,configRevision:19,connectionVersion:3,maxCostMicros:10050000},approval:{actor:'human',manifestHash:originalHash,maxCostMicros:10050000}};
const cfg={revision:19,paidEnabled:false,maxRunCostMicros:10050000,maxMonthCostMicros:33594000};
const tasks=Array.from({length:1675},(_,i)=>({id:'row-'+i,state:i<100?'COMPLETE':'PLANNED',costMicros:i<100?6600:null,providerTaskId:i<100?'provider-'+i:null}));
const amendment={receiptHash:digest,manifestHash:originalHash,previousVersion:10,priorConfigRevision:19,configRevision:20,actor:'human',approvedAt:new Date().toISOString(),priorError:'COST_LIMIT_EXCEEDED',bookedMicros:660000,maxCostMicros:10110000,paidCount:100,remainingCount:1575,paidIds:tasks.slice(0,100).map(x=>x.id),remainingIdsHash:collectionHash(tasks.slice(100).map(x=>x.id).sort()),resolvePoisonedResults:false};
const after={...before,version:11,costReview:amendment},current={...cfg,maxRunCostMicros:10110000,revision:20};
const amendedRun={...initialRun,status:'RUNNING',errorCode:null,configJson:{costReview:amendment},estimatedCostMicros:10110000,reservedCostMicros:10110000};
test('price adjustment is pinned to one exact scope with no added action or allowance',()=>{
 assert.ok(remainingApproval.safeParse(command).success);
 for(const change of [{periodKey:'2026-12-29'},{manifestHash:digest},{maxCostMicros:10110001},{expectedVersion:7},{allowSubmit:true},{receiptHash:'wrong'}])assert.equal(remainingApproval.safeParse({...command,...change}).success,false);
});
test('unchanged customer controls and exact accepted cost are mandatory',()=>{
 initialBudget(before,initialRun,cfg);
 for(const change of [{actualCostMicros:660001},{id:'other'},{status:'RUNNING'},{errorCode:'ACCOUNT_BLOCKED'},{queryCount:1676},{completedAt:new Date()}])
  assert.throws(()=>initialBudget(before,{...initialRun,...change},cfg));
 for(const change of [{revision:20},{paidEnabled:true},{maxMonthCostMicros:33594001}])
  assert.throws(()=>initialBudget(before,initialRun,{...cfg,...change}));
 assert.throws(()=>initialBudget(after,initialRun,cfg));
});
test('an accepted row can never be returned to unsubmitted work',()=>{
 assert.equal(checkRemainingBudget(after,amendedRun,current,tasks),amendment);
 for(const [i,patch] of [[1,{providerTaskId:null}],[3,{state:'PLANNED'}],[0,{costMicros:6601}],[100,{providerTaskId:'already-accepted'}],[101,{id:'new'}],[333,{costMicros:0}],[130,{state:'QUEUED',costMicros:6001,providerTaskId:'p'}],[222,{state:'UNKNOWN'}]]){
  const rows=tasks.slice();rows[i]={...rows[i],...patch};assert.throws(()=>checkRemainingBudget(after,amendedRun,current,rows));
 }
 const rows=tasks.slice();rows[100]={...rows[100],state:'QUEUED',providerTaskId:'p',costMicros:6000};
 assert.equal(checkRemainingBudget(after,amendedRun,current,rows),amendment);
});
test('forged fee review, changed config and changed charge limits remain blocked',()=>{
 for(const patch of [{paidIds:[]},{actor:'collector'},{resolvePoisonedResults:true},{bookedMicros:0},{receiptHash:'invalid'}])
  assert.throws(()=>verifiedPriceReview({...amendedRun,configJson:{costReview:{...amendment,...patch}}}));
 assert.throws(()=>checkRemainingBudget(before,amendedRun,current,tasks));
 assert.throws(()=>checkRemainingBudget(after,amendedRun,cfg,tasks));
 assert.throws(()=>checkRemainingBudget(after,{...amendedRun,reservedCostMicros:10110001},current,tasks));
});
test('explicit opt-out preserves ten organic pages at the original priority',()=>{
 const q={keyword:'C++ SDK',key:'US:en:c++ sdk',language:'en',country:'US',maxCostMicros:6000};
 const request=buildGrowthCollectionRequest(q,'one');
 assert.equal(request.resolve_poisoned_results,false);
 assert.equal(request.depth,100);assert.equal(request.max_crawl_pages,10);assert.equal(request.priority,1);
});

test('refuse stale cost and submission markers on every paid batch, even if PLANNED',()=>{
 const {checkUnsent}=require('../src/lib/growth-cost-review.ts');
 const clean={...tasks[100],submittedAt:null,submissionRaw:null,rawResponse:null,normalizedJson:null,lastPolledAt:null,checkedAt:null,errorCode:null};
 checkUnsent(clean);
 for(const key of Object.keys(clean).filter(k=>clean[k]===null))assert.throws(()=>checkUnsent({...clean,[key]:'stale'}));
 for(const patch of [{status:'UNKNOWN'},{errorCode:'COST_LIMIT_EXCEEDED'},{completedAt:new Date()},{actualCostMicros:10110001},{actualCostMicros:null}])
  assert.throws(()=>checkRemainingBudget(after,{...amendedRun,...patch},current,tasks));
});
