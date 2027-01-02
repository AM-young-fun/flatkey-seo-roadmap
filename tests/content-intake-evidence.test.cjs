const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
require('./register-ui-modules.cjs');
let local=false,authorized=true,rows=new Map(),events=[],writes=0,failEvent=false;
const at='2027-01-02T09:00:00Z',sha=n=>String(n).repeat(64);
const task={id:'original-fixture',siteDomain:'modelfit.cc',version:3,source:'automation',weekStart:'2026-12-14',
  title:'Original fixture',business:'CLUSTER',pageType:'blog',owner:'original owner',dependencies:[],evidence:[],
  nextAction:'Keep the original pause',contentVersion:'sha256:'+sha(1),artifactUrl:null,acceptanceCriteria:['Verify original output'],
  research:null,approval:null,sourceRowId:null,fallbackReason:null,failureReason:null,keyword:'fixture vulkan backend',
  keywordId:'original-keyword',country:'US',wordLanguage:null,language:'en',pageUrl:'https://modelfit.cc/blog/original-fixture',
  dueAt:'2026-12-18T10:15:00+08:00',updatedAt:'2026-12-18T03:00:00Z',recordedAt:'2026-12-18T03:00:00Z',kind:'blog',status:'drafting'};
const {intakeId,mergeContentPush}=require('../src/lib/content-work-intake.ts');
const {contentIntakeKind,retainTaskIntake}=require('../src/lib/services/content-work-intake.ts');
const key=contentIntakeKind+':'+intakeId(task.siteDomain,task.id);
const model={findUnique:async({where})=>structuredClone(rows.get(where.key)??null),
  findMany:async({where})=>[...rows.values()].filter(row=>row.siteDomain===where.siteDomain&&row.kind===where.kind),
  updateMany:async({where,data})=>{assert.equal(where.key,key);assert.notEqual(where.kind,'task');const row=rows.get(where.key);
    if(!row || row.version!==where.version || row.siteDomain!==where.siteDomain)return {count:0};
    writes++;rows.set(where.key,{...row,...structuredClone(data)});return {count:1};}};
const tx={seoWorkflowRecord:model,seoWorkflowEvent:{create:async({data})=>{
  if(failEvent)throw Error('fixture failure');assert(!events.some(e=>e.requestId===data.requestId));events.push(structuredClone(data));return data;}}};
const prisma={$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');const prior=structuredClone(rows),prev=structuredClone(events),count=writes;
  try{return await fn(tx);}catch(error){rows=prior;events=prev;writes=count;throw error;}}};
const original=Module._load;
Module._load=function(id,parent,isMain){
  if(id==='@/lib/prisma')return {prisma};
  if(id==='@/lib/seo-workflow-http')return {workflowHeaders:{},readWorkflowBody:r=>r.json(),
    workflowErrorResponse:error=>Response.json({code:error.code??'invalid_record'},{status:error.status??(error instanceof require('zod').ZodError?400:503)}),
    authorizeWorkflow:async()=>{if(!authorized)throw new (require('../src/lib/seo-workflow-state.ts').WorkflowError)('unauthorized','请先登录或使用采集凭据',401);return {actor:'collector',localPreview:local};}};
  return original.call(this,id,parent,isMain);
};
const route=require('../src/app/api/seo/content-intake/evidence/route.ts');Module._load=original;
const {intakeEvidenceCommand,secondaryEvidenceBinding}=require('../src/lib/content-intake-evidence.ts');
const {amendContentIntakeEvidence}=require('../src/lib/services/content-intake-evidence.ts');

function setup(){
  local=false;authorized=true;events=[];writes=0;failEvent=false;rows=new Map();
  const input={site:task.siteDomain,originalId:task.id,originalTaskId:task.id,primary:task.keyword,secondary:[],country:'US',language:null,
    url:task.pageUrl,originalDate:'2026-12-18',dueDate:'2026-12-18',carryReason:null,firstEventAt:task.recordedAt,
    source:{tag:'original-source',ref:'original-v3',eventAt:task.updatedAt},status:'drafting',claimed:true,
    missing:['query-language-unverified','original-independent-check']};
  const row=mergeContentPush(null,input,task.updatedAt);
  rows.set(key,{key,kind:contentIntakeKind,recordId:row.id,siteDomain:task.siteDomain,weekStart:task.weekStart,status:row.status,version:2,payload:row});
  rows.set('task:'+task.id,{key:'task:'+task.id,kind:'task',recordId:task.id,siteDomain:task.siteDomain,version:task.version,payload:structuredClone(task)});
  return row;
}
const evidence=()=>({author:'fixture analyst',language:{query:task.keyword,country:'US',nativeLanguage:'English',
  source:{provider:'ahrefs',url:'https://app.ahrefs.com/keywords-explorer/list/fixture',sha256:sha(2),record:20,observedAt:'2026-11-28T11:28:36Z'}},
  secondary:[{query:'fixture vulkan runtime',country:'US',source:{provider:'ahrefs',url:'https://app.ahrefs.com/keywords-explorer/list/fixture',sha256:sha(2),record:23,observedAt:'2026-11-28T11:28:36Z'},
    assessment:'The same original runtime-selection request in an isolated fixture.',
    coverage:{contentVersion:task.contentVersion,artifactSha256:sha(1),excerpt:'An exact original fixture coverage excerpt.'}}]});
const command=(action='preview',proof=evidence())=>({action,site:task.siteDomain,originalId:task.id,expectedTaskVersion:3,expectedIntakeVersion:2,evidence:proof});
const post=body=>route.POST(new Request('https://platform.example/api/seo/content-intake/evidence',{method:'POST',body:JSON.stringify(body)}));
const call=(input,now=new Date(at))=>prisma.$transaction(t=>amendContentIntakeEvidence(t,intakeEvidenceCommand.parse(input),'collector',now),{isolationLevel:'Serializable'});

test('normal API validates auth, local scope and strict evidence-only inputs before touching storage',async()=>{
  setup();authorized=false;assert.equal((await post(command())).status,401);authorized=true;local=true;assert.equal((await post(command())).status,403);local=false;
  for(const patch of [{evidence:{author:'fixture',secondary:[]}},{evidence:{...evidence(),language:{...evidence().language,nativeLanguage:'unknown'}}},
    {site:'mochichatbot.com'},{site:'rackrate.org'},{status:'approved'},{dueAt:at},{claimAllowed:true},{originalId:'other-original'}])
    assert.notEqual((await post({...command(),...patch})).status,200);
  assert.equal(writes,0);assert.equal(events.length,0);
});

test('preview, confirmation and independent read preserve the original task, schedule, claim and locks',async()=>{
  const before=setup(),original=structuredClone(rows.get('task:'+task.id));
  const p=await(await post(command())).json();assert.equal(p.status,'preview');assert(!p.write&&!p.claimAllowed&&!p.releaseAllowed);assert.equal(writes,0);
  assert.equal(p.language,'en');assert.deepEqual(p.secondary,[]);assert(p.missing.includes('secondary-review-unverified'));
  const result=await(await post({...command('confirm'),expectedDigest:p.digest})).json();assert.equal(result.status,'verified');assert(result.write);assert.equal(result.taskVersion,3);assert.equal(result.intakeVersion,3);
  const saved=rows.get(key).payload;assert.equal(saved.language,'en');assert.deepEqual(saved.secondary,[]);
  assert(saved.missing.includes('original-independent-check'));assert(!saved.missing.includes('query-language-unverified'));
  assert.equal(saved.sources[0].tag,'original-source');assert.deepEqual(saved.sources[0],before.sources[0]);
  for(const field of ['id','originalId','originalTaskId','primary','country','url','originalDate','dueDate','firstEventAt','firstIntakeAt','status','claimed'])assert.deepEqual(saved[field],before[field]);
  assert.deepEqual(rows.get('task:'+task.id),original);assert.equal(events.length,1);assert.equal(events[0].recordKey,key);
  const repeated=await(await post({...command('confirm'),expectedDigest:p.digest})).json();assert(repeated.reused&&!repeated.write);assert.equal(repeated.digest,p.digest);assert.equal(writes,1);assert.equal(events.length,1);
});

test('missing language stays unknown, pending intent never becomes a formal secondary',async()=>{
  setup();const proof=evidence();delete proof.language;const p=await call(command('preview',proof));
  assert.equal(p.language,null);assert.deepEqual(p.secondary,[]);assert(p.missing.includes('query-language-unverified'));
  await call({...command('confirm',proof),expectedDigest:p.digest});assert.equal(rows.get(key).payload.language,null);assert.deepEqual(rows.get(key).payload.secondary,[]);
});

test('stale preview, conflicting fields, a wrong draft and future sources are rejected without mutations',async()=>{
  setup();const before=structuredClone(rows);assert.equal((await post({...command('confirm'),expectedDigest:sha(9)})).status,409);
  const changes=[e=>e.language.query='different query',e=>e.language.country='JP',e=>e.language.source.observedAt='2099-01-01T00:00:00Z',
    e=>e.secondary[0].query=task.keyword,e=>e.secondary[0].coverage.contentVersion='sha256:'+sha(4),
    e=>e.secondary[0].coverage.artifactSha256=sha(4),e=>e.secondary.push({...e.secondary[0],query:'  FIXTURE VULKAN RUNTIME '})];
  for(const change of changes){const proof=evidence();change(proof);assert.notEqual((await post(command('preview',proof))).status,200);}
  assert.equal((await post({...command(),expectedIntakeVersion:1})).status,409);assert.equal((await post({...command(),expectedTaskVersion:2})).status,409);
  const p=await call(command());rows.get('task:'+task.id).payload.nextAction='An owner changed this field';
  assert.equal((await post({...command('confirm'),expectedDigest:p.digest})).status,409);rows=before;assert.equal(writes,0);assert.equal(events.length,0);
});

test('late historical input retains its actual source time and never appears as new work',async()=>{
  const before=setup(),p=await call(command());await call({...command('confirm'),expectedDigest:p.digest},new Date('2027-01-03T09:00:00Z'));
  const saved=rows.get(key).payload;assert(saved.sources.some(s=>s.tag==='query-language-evidence'&&s.eventAt==='2026-11-28T11:28:36Z'));
  assert.equal(saved.firstEventAt,before.firstEventAt);assert.equal(saved.originalDate,before.originalDate);assert.equal(saved.dueDate,before.dueDate);
  assert.equal(saved.evidenceAmendments[0].recordedAt,'2027-01-03T09:00:00.000Z');assert.equal(saved.status,'drafting');assert.equal(saved.claimed,true);
});

test('only an explicit independent review of the same term, source and exact draft promotes a secondary',async()=>{
  const row=setup(),proof=evidence(),item=proof.secondary[0];
  item.review={verdict:'pass',independent:true,reviewer:'independent fixture reviewer',reviewedAt:'2027-01-01T09:00:00Z',
    artifactRef:'fixture-review:separate-review',artifactSha256:sha(5),bindingDigest:secondaryEvidenceBinding(row,item)};
  let bad=structuredClone(proof);bad.secondary[0].review.reviewer=proof.author;assert.equal((await post(command('preview',bad))).status,409);
  bad=structuredClone(proof);bad.secondary[0].review.bindingDigest=sha(8);assert.equal((await post(command('preview',bad))).status,409);
  bad=structuredClone(proof);bad.secondary[0].review.independent=false;assert.notEqual((await post(command('preview',bad))).status,200);
  const p=await call(command('preview',proof));assert.deepEqual(p.secondary,[item.query]);await call({...command('confirm',proof),expectedDigest:p.digest});
  assert.deepEqual(rows.get(key).payload.secondary,[item.query]);assert(!rows.get(key).payload.missing.includes('secondary-review-unverified'));
  assert.equal(rows.get('task:'+task.id).payload.status,'drafting');assert.equal(rows.get('task:'+task.id).version,3);
});

test('a failed audit write rolls back the intake and can be reconciled without a duplicate append',async()=>{
  const before=setup(),p=await call(command());failEvent=true;
  await assert.rejects(call({...command('confirm'),expectedDigest:p.digest}));assert.equal(writes,0);assert.equal(events.length,0);assert.deepEqual(rows.get(key).payload,before);
  failEvent=false;await call({...command('confirm'),expectedDigest:p.digest});assert.equal(writes,1);assert.equal(events.length,1);
});

test('a pending candidate can receive its exact independent review later without replacing any earlier receipt',async()=>{
  const row=setup(),pending=evidence(),p=await call(command('preview',pending));await call({...command('confirm',pending),expectedDigest:p.digest});
  const first=structuredClone(rows.get(key).payload.evidenceAmendments[0]),proof=evidence(),item=proof.secondary[0];
  item.review={verdict:'pass',independent:true,reviewer:'independent fixture reviewer',reviewedAt:'2027-01-01T09:00:00Z',
    artifactRef:'fixture-review:late-independent-proof',artifactSha256:sha(6),bindingDigest:secondaryEvidenceBinding(row,item)};
  const input={...command('preview',proof),expectedIntakeVersion:3};const preview=await call(input);await call({...input,action:'confirm',expectedDigest:preview.digest});
  const saved=rows.get(key).payload;assert.equal(saved.evidenceAmendments.length,2);assert.deepEqual(saved.evidenceAmendments[0],first);
  assert.deepEqual(saved.secondary,[item.query]);assert(!saved.missing.includes('secondary-review-unverified'));assert.equal(events.length,2);
  await retainTaskIntake(tx,structuredClone(task),new Date('2027-01-03T09:00:00Z'));
  assert.deepEqual(rows.get(key).payload.secondary,[item.query]);assert(!rows.get(key).payload.missing.includes('secondary-review-version-unverified'));
  await retainTaskIntake(tx,{...task,contentVersion:'sha256:'+sha(7)},new Date('2027-01-03T10:00:00Z'));
  assert(rows.get(key).payload.missing.includes('secondary-review-version-unverified'));
  assert.deepEqual(rows.get(key).payload.evidenceAmendments[0],first);
});

test('the normal task intake consumer preserves late language, candidates and their unresolved review gap',async()=>{
  setup();const p=await call(command());await call({...command('confirm'),expectedDigest:p.digest});const before=structuredClone(rows.get(key).payload);
  await retainTaskIntake(tx,structuredClone(task),new Date('2027-01-03T09:00:00Z'));
  const after=rows.get(key).payload;assert.equal(after.language,'en');assert(!after.missing.includes('query-language-unverified'));
  assert(after.missing.includes('secondary-review-unverified'));assert.deepEqual(after.evidenceAmendments,before.evidenceAmendments);assert.deepEqual(after.secondary,[]);
  assert.equal(after.status,'drafting');assert.equal(rows.get('task:'+task.id).version,3);
});

test('the existing site queue consumes supplemented metadata without granting execution or cross-site routing',async()=>{
  setup();const p=await call(command());await call({...command('confirm'),expectedDigest:p.digest});
  const {projectQueue}=require('../src/lib/services/portfolio-intake.ts'),{legacy}=require('../src/lib/portfolio.ts');
  const site=legacy().find(s=>s.domain===task.siteDomain),other=legacy().find(s=>s.domain==='rackrate.org');
  const queue=await projectQueue(tx,site,'overdue',new Date(at),null),empty=await projectQueue(tx,other,'overdue',new Date(at),null);
  assert.equal(queue.rows.length,1);assert.equal(queue.rows[0].language,'en');assert.deepEqual(queue.rows[0].secondary,[]);
  assert(queue.rows[0].gaps.includes('secondary-review-unverified'));assert.equal(queue.rows[0].taskHref,'/work/'+task.id);
  assert.equal(new URL(queue.rows[0].termHref,'https://example.org').searchParams.get('site'),task.siteDomain);
  assert(!queue.claimAllowed&&!queue.releaseAllowed);assert.equal(empty.rows.length,0);
});

test('late evidence on a verified locked task cannot reopen the completed original',async()=>{
  setup();const original=rows.get('task:'+task.id);original.version=4;original.payload.version=4;original.payload.status='verified';
  rows.get(key).status='verified';rows.get(key).payload.status='verified';rows.get(key).payload.claimed=false;
  const input={...command(),expectedTaskVersion:4};const p=await call(input);await call({...input,action:'confirm',expectedDigest:p.digest});
  const saved=rows.get(key).payload;assert.equal(saved.status,'verified');assert.equal(saved.claimed,false);
  assert.equal(original.payload.version,4);assert.equal(original.payload.contentVersion,task.contentVersion);
  assert(!require('../src/lib/content-work-intake.ts').intakeBuckets(saved,'2027-01-02').overdue);
});

async function seededCandidate(){
  setup();const original=structuredClone(rows.get('task:'+task.id)),p=await call(command());await call({...command('confirm'),expectedDigest:p.digest});
  const row=structuredClone(rows.get(key).payload);
  const evidence={author:'fixture analyst',secondary:[],withdrawCandidates:[{amendmentId:p.amendmentId,query:'fixture vulkan runtime',
    reason:'User retained the original draft and removed this unmatched candidate.',
    decision:{ref:'fixture:user-removal',sha256:sha(6),observedAt:at}}]};
  return {original,row,input:{...command('preview',evidence),expectedIntakeVersion:3}};
}

test('candidate removal preserves the existing draft, language proof and immutable candidate receipt',async()=>{
  const {original,row,input}=await seededCandidate(),preview=await call(input);
  assert.deepEqual(preview.pendingSecondary,[]);assert.equal(preview.language,'en');assert.deepEqual(preview.secondary,[]);assert.equal(writes,1);
  const result=await call({...input,action:'confirm',expectedDigest:preview.digest});assert(result.write&&!result.claimAllowed&&!result.releaseAllowed);
  const saved=rows.get(key).payload;assert.deepEqual(saved.evidenceAmendments[0],row.evidenceAmendments[0]);assert.equal(saved.evidenceAmendments.length,2);
  for(const field of ['id','originalId','originalTaskId','primary','country','url','originalDate','dueDate','firstEventAt','status','claimed','language','secondary'])assert.deepEqual(saved[field],row[field]);
  assert(!saved.missing.includes('secondary-review-unverified'));assert(saved.missing.includes('secondary-unverified'));
  assert.deepEqual(rows.get('task:'+task.id),original);assert.equal(events.length,2);
  const again=await call({...input,action:'confirm',expectedDigest:preview.digest});assert(again.reused&&!again.write);assert.equal(writes,2);assert.equal(events.length,2);
  // Replaying the old append does not reactivate a removed candidate.
  const old=await call(command());assert(old.reused&&!old.write);assert.deepEqual(old.pendingSecondary,[]);
  await retainTaskIntake(tx,structuredClone(task),new Date('2027-01-03T09:00:00Z'));
  assert.deepEqual(require('../src/lib/content-work-intake.ts').pendingSecondaryCandidates(rows.get(key).payload),[]);
  assert(!rows.get(key).payload.missing.includes('secondary-review-unverified'));assert(rows.get(key).payload.missing.includes('secondary-unverified'));
});

test('removal rejects wrong originals, primary or accepted terms, stale previews and future decisions',async()=>{
  const {row,input}=await seededCandidate(),before=structuredClone(rows);
  const changes=[p=>p.evidence.withdrawCandidates[0].amendmentId='intake-evidence-'+sha(7),
    p=>p.evidence.withdrawCandidates[0].query=task.keyword,p=>p.evidence.withdrawCandidates[0].query='different candidate',
    p=>p.evidence.withdrawCandidates[0].decision.observedAt='2099-01-01T00:00:00Z',
    p=>p.evidence.language=evidence().language,p=>p.evidence.withdrawCandidates.push({...p.evidence.withdrawCandidates[0]}),
    p=>p.site='rackrate.org',p=>p.expectedIntakeVersion=2];
  for(const change of changes){const bad=structuredClone(input);change(bad);await assert.rejects(call(bad));assert.deepEqual(rows,before);}
  rows.get(key).payload.secondary=['fixture vulkan runtime'];await assert.rejects(call(input));rows.get(key).payload=structuredClone(row);
  const preview=await call(input);assert.equal((await post({...input,action:'confirm',expectedDigest:sha(9)})).status,409);
  failEvent=true;await assert.rejects(call({...input,action:'confirm',expectedDigest:preview.digest}));assert.deepEqual(rows.get(key).payload,row);assert.equal(events.length,1);failEvent=false;
  await call({...input,action:'confirm',expectedDigest:preview.digest});
  const reintroduced=evidence();reintroduced.secondary[0].assessment+=' Another request.';
  await assert.rejects(call({...command('preview',reintroduced),expectedIntakeVersion:4}));assert.equal(events.length,2);
});

test('the optional removal field does not change older evidence payloads or their replay identity',()=>{
  const {intakeEvidenceSchema}=require('../src/lib/content-intake-evidence.ts');
  const original=evidence();assert.deepEqual(intakeEvidenceSchema.parse(original),original);assert(!Object.hasOwn(intakeEvidenceSchema.parse(original),'withdrawCandidates'));
});
