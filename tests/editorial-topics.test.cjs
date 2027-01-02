const {test}=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const Module=require("node:module"),load=Module._load;
Module._load=function(id,...rest){return id==="server-only"?{}:load.call(this,id,...rest);};
const {candidates,bindTopic,editorialTopics,editorialTopicLookup}=require("../src/lib/services/editorial-topics.ts");
const {HUMAN_WORD_LANGUAGE_SOURCE_ID,PRE_FREEZE_IDENTITY_AUDIT,identityAuditId,preFreezeHash}=require("../src/lib/pre-freeze-market-identities.ts");
const {approvedDiagnosticWordLanguages}=require("../src/lib/growth-word-language-evidence.ts");
const {prepareTopicAssociation,associationHash:hash,associationAuditId,TOPIC_ASSOCIATION_AUDIT_STATUS}=require("../src/lib/site-topic-association.ts");
Module._load=load;
function fixture(){
 const siteDomain="flatkey.ai",keywordId="kw",topicId="real",keyword="original query";
 const task={id:"original",version:2,siteDomain,keyword,wordLanguage:"es",keywordId,topicId,language:"es",
  kind:"blog",country:"ES",pageUrl:"https://flatkey.ai/es/blog/comparar",dueAt:"2026-12-25T09:00:00Z"};
 const plan={id:"plan",version:3,status:"scheduled",taskIds:[task.id],
   targets:{cadence:"growth",executionRange:{start:"2026-12-25",end:"2026-12-31"}}};
 const agenda={start:"2026-12-25",version:1,orders:[{id:"ed-12",date:"2026-12-25",sourceHash:"a".repeat(64),
   taskId:task.id,country:"ES",lane:"regular",keyword,queryLanguage:"es",pageUrl:task.pageUrl}]};
 const identity={siteDomain,keywordId,keyword,topicId},requestId="request-123456";
 const before={site:{domain:siteDomain,active:true},keyword:{id:keywordId,text:keyword,active:true},member:{siteDomain,keywordId,active:true},
   topic:{id:topicId,text:"Comparaciones de API",active:true},siteTopic:{siteDomain,topicId},assignments:[]};
 const command={...identity,requestId,action:"add",expectedStateHash:hash(before)};
 const p=prepareTopicAssociation(command,before,"human");
 const receipt={version:"site-topic-association-v1",requestId,requestHash:hash(command),actor:"human",identity,
   status:"created",createdEdge:true,beforeHash:p.beforeHash,afterHash:p.afterHash,appliedAt:"2025-01-01T12:00:00.000Z"};
 const audit={id:associationAuditId(requestId),status:TOPIC_ASSOCIATION_AUDIT_STATUS,siteDomain,payloadHash:receipt.requestHash,
  before,after:p.after,appliedAt:new Date(receipt.appliedAt),restoredAt:null,summary:{receipt,receiptHash:hash(receipt)}};
 return {audit,state:structuredClone(p.after),task,plan,agenda};
}
const match=f=>candidates([f.agenda],[f.plan],[f.task]);
test("an original research slot can use its own audited edge without a synthetic plan task",()=>{
 const f=fixture(),o=f.agenda.orders[0];
 delete o.taskId;
 o.topicBinding={keywordId:"kw",topicId:"real",planId:f.plan.id,planVersion:3,version:2};
 f.agenda.version=3;
 const find=()=>candidates([f.agenda],[f.plan],[]);
 const result=bindTopic(find()[0],f.state,[f.audit]);
 assert.equal(result.ownedTopic.originalOrderId,o.id);
 assert.equal(result.bindingVersion,2);
 assert.equal(result.taskId,undefined);
 assert.equal(result.taskVersion,undefined);
 assert.equal(bindTopic(find()[0],f.state,[]),null);
 for(const change of [{version:4},{version:0},{planId:"different"},{planVersion:2}]){
   const original=o.topicBinding;
   o.topicBinding={...original,...change};
   assert.deepEqual(find(),[]);
   o.topicBinding=original;
 }
 f.task.id=o.id;
 assert.deepEqual(match(f),[]);
 f.plan.taskIds.push(o.id);
 assert.deepEqual(find(),[]);
});
test("one human association, active site and task, original IDs and exact source are required",()=>{
 const f=fixture(), c=match(f)[0];
 const result=bindTopic(c,f.state,[f.audit]);
 assert.equal(result.ownedTopic.keywordId,"kw");assert.equal(result.ownedTopic.pageLocale,"es-ES");
 assert.notEqual(result.ownedTopic.provenance.evidenceHash,result.ownedTopic.sourceHash);
 for(const tamper of [v=>v.state.site.active=false,v=>v.state.keyword.active=false,v=>v.state.member.active=false,
   v=>v.state.topic.active=false,v=>v.state.siteTopic=null,v=>v.state.assignments=[],v=>v.audit.restoredAt=new Date(),
   v=>v.audit.summary.receipt.actor="collector",v=>v.audit.after.assignments=[],v=>v.audit.summary.receiptHash="0".repeat(64)]){
   const bad=fixture();tamper(bad);assert.equal(bindTopic(c,bad.state,[bad.audit]),null);
 }
 for(const tamper of [v=>v.task.id="other",v=>v.task.wordLanguage=null,v=>v.task.language="pt",v=>v.task.country="BR",
  v=>v.task.pageUrl+="2",v=>v.agenda.orders[0].lane="extra",v=>v.task.capacityClass="authorized_hotspot_extra",
  v=>v.plan.taskIds.push("original"),v=>v.task.topicId=null,v=>v.agenda.orders[0].date="2026-12-26"]){
   const bad=fixture();tamper(bad);assert.deepEqual(match(bad),[]);
 }
});
test("the agenda read batches association lookups and never mutates an order, task or plan",async()=>{
 const f=fixture(),old=structuredClone(f),s=f.state;
 const list=rows=>({findMany:async()=>rows});
 const db={seoWorkflowRecord:list([f.task,f.plan].map((payload,i)=>({kind:i?"plan":"task",recordId:payload.id,version:payload.version,payload}))),
   seoSite:{findUnique:async()=>s.site},keyword:list([s.keyword]),siteKeyword:list([s.member]),topic:list([s.topic]),
   siteTopic:list([s.siteTopic]),siteKeywordTopic:list(s.assignments),keywordCurationAudit:list([f.audit])};
 const matches=await editorialTopics(db,[f.agenda]);
 assert.deepEqual(matches,[bindTopic(match(f)[0],f.state,[f.audit])]);assert.deepEqual(f,old);
 f.task.version++;
 assert.deepEqual(await editorialTopics(db,[f.agenda]),[]);
});

function languageFixture(terms){
 const f=fixture(),siteDomain=f.state.site.domain,requestId="language-review",id=identityAuditId(requestId);
 const sources=terms.map(({keywordId,keyword,language})=>{
  const snapshot={version:"human-word-language-v1",actor:"human",scope:"current-target-only",auditId:id,
    siteDomain,keywordId,keyword,language,reviewedAt:"2026-11-25T10:00:00Z",
    spans:[{text:keyword,start:0,end:keyword.length}],sourceReference:"original",sourceSha256:"a".repeat(64),
    demandReference:"market",demandSha256:"b".repeat(64),reason:"Human reviewed the original wording."};
  return {siteDomain,sourceId:HUMAN_WORD_LANGUAGE_SOURCE_ID,rowKey:"keyword:"+keywordId,
    snapshot,snapshotHash:preFreezeHash(snapshot)};
 });
 const receipt={actor:"human",requestId,requestHash:"c".repeat(64)};
 const audit={id,siteDomain,status:PRE_FREEZE_IDENTITY_AUDIT,payloadHash:receipt.requestHash,
   appliedAt:new Date("2026-11-25T10:00:00Z"),restoredAt:null,summary:{receipt,receiptHash:preFreezeHash(receipt),
     approvedLanguageSources:sources.map(({siteDomain,rowKey,snapshotHash})=>({siteDomain,rowKey,snapshotHash}))}};
 const keywords=terms.map(({keywordId,keyword})=>({id:keywordId,text:keyword,active:true}));
 const members=keywords.map(keyword=>({...f.state.member,keywordId:keyword.id,keyword,
   topicAssignments:[{siteDomain,keywordId:keyword.id,topicId:"real"}]}));
 const records=[],reads=[];
 const list=rows=>({findMany:async()=>rows});
 const db={seoSite:{findUnique:async()=>f.state.site},siteKeyword:list(members),
   topic:list([f.state.topic]),siteTopic:list([f.state.siteTopic]),seoWorkflowRecord:list(records),
   keywordSourceRow:{findMany:async({where})=>{
     reads.push(where);
     return sources.filter(s=>s.siteDomain===where.siteDomain&&s.sourceId===where.sourceId&&where.rowKey.in.includes(s.rowKey));
   }},
   keywordCurationAudit:{findMany:async({where})=>{
     if(where.status!==PRE_FREEZE_IDENTITY_AUDIT)return [];
     reads.push(where);
     return where.siteDomain===audit.siteDomain&&where.id.in.includes(audit.id)&&audit.restoredAt===where.restoredAt&&
       audit.appliedAt<=where.appliedAt.lte?[audit]:[];
   }}};
 const read=async()=> (await editorialTopicLookup(db,terms.map(t=>t.keyword),new Date("2026-12-29T00:00:00Z"))).rows;
 return {db,sources,audit,records,reads,read,keywords,members};
}

const term={keywordId:"kw",keyword:"que es vllm",language:"es-ES"};
test("a single batch of verified original word proofs supplies language before assignment, without approving its edge",async()=>{
 const terms=[term,{keywordId:"us",keyword:"what is ai inference server",language:"en"},
   {keywordId:"br",keyword:"exemplo de ajuste fino lora",language:"pt-BR"}];
 const f=languageFixture(terms);
 const result=await f.read();
 assert.deepEqual(result.map(r=>r.language),terms.map(t=>t.language));
 assert.deepEqual(f.reads[0].rowKey.in,["keyword:kw","keyword:us","keyword:br"]);
 assert.deepEqual(f.reads[1].id.in,[f.audit.id]);
 assert.equal(f.reads.length,2);
 for(const row of result){
   assert.deepEqual(row.assignments,[{topicId:"real",active:true,audited:false,auditAt:null}]);
   assert.deepEqual(row.tasks,[]);
   assert.deepEqual(row.orders,[]);
 }
});

test("conflicting exact tasks or orders leave language unknown and unrelated IDs never supply it",async()=>{
 const f=languageFixture([term]);
 const task={...fixture().task,...term,wordLanguage:"en",keywordId:"other"};
 f.records.push({kind:"task",version:task.version,recordId:task.id,payload:task});
 assert.equal((await f.read())[0].language,"es-ES");
 task.keywordId=term.keywordId;
 assert.equal((await f.read())[0].language,null);
 assert.equal((await f.read())[0].languageStatus,"conflicting");
 task.wordLanguage="es-ES";
 const agenda=fixture().agenda;
 Object.assign(agenda.orders[0],{keyword:term.keyword,topicBinding:{keywordId:term.keywordId},queryLanguage:"pt-BR"});
 f.records.push({kind:"flatkey_editorial_v2",version:agenda.version,recordId:agenda.start,payload:agenda});
 assert.equal((await f.read())[0].language,null);
 agenda.orders[0].topicBinding.keywordId="other";
 assert.equal((await f.read())[0].language,"es-ES");
});

test("the lookup preserves a genuine topic audit and existing task language without a separate word review",async()=>{
 const original=fixture();
 const f=languageFixture([{keywordId:"kw",keyword:original.task.keyword,language:"es-ES"}]);
 f.sources.pop();
 f.records.push({kind:"task",version:original.task.version,recordId:original.task.id,payload:original.task});
 const find=f.db.keywordCurationAudit.findMany;
 f.db.keywordCurationAudit.findMany=async args=>args.where.status===TOPIC_ASSOCIATION_AUDIT_STATUS?[original.audit]:find(args);
 const [row]=await f.read();
 assert.equal(row.language,original.task.wordLanguage);
 assert.deepEqual(row.assignments,[{topicId:"real",active:true,audited:true,auditAt:original.audit.appliedAt.toISOString()}]);
});

test("missing, unrelated, stale and unverified language evidence cannot establish the original word",async()=>{
 for(const tamper of [
   f=>f.sources.pop(),f=>f.sources[0].siteDomain="other.test",f=>f.sources[0].rowKey="keyword:other",
   f=>f.audit.siteDomain="other.test",f=>f.audit.restoredAt=new Date(),f=>f.audit.appliedAt=new Date("2027-01-01"),
   f=>f.audit.summary.receiptHash="0".repeat(64),f=>f.audit.summary.approvedLanguageSources=[],
   f=>f.sources[0].snapshot.language="en",f=>f.keywords[0].active=false,f=>f.members[0].active=false
 ]){
   const f=languageFixture([term]);
   tamper(f);
   assert.equal((await f.read())[0].language,null);
 }
 const altered=languageFixture([{...term,keyword:"Que es vllm"}]);
 altered.keywords[0].text=term.keyword;
 const row=await editorialTopicLookup(altered.db,[term.keyword]);
 assert.equal(row.rows[0].language,null);
});

test("an approved diagnostic source matches only its exact original word and keyword ID",async()=>{
 const proof=approvedDiagnosticWordLanguages()[0];
 for(const [input,expected] of [[proof,proof.language],[{...proof,keywordId:"unrelated"},null],
   [{...proof,keyword:proof.keyword+"!"},null]]){
   const f=languageFixture([input]);
   f.sources.pop();
   assert.equal((await f.read())[0].language,expected);
   assert.equal(f.reads.length,1);
 }
});

 test("language lookup distinguishes missing proof, invalid audit and conflicting languages",async()=>{
  const f=languageFixture([term]);
  assert.equal((await f.read())[0].languageStatus,"verified");
  f.audit.summary.receiptHash="0".repeat(64);
  assert.equal((await f.read())[0].languageStatus,"unverified");
  f.sources.pop();
  assert.equal((await f.read())[0].languageStatus,"missing");
  f.members[0].active=false;
  assert.equal((await f.read())[0].languageStatus,"inactive");
 });
