const {test}=require("node:test"),assert=require("node:assert/strict");
require("./register-ui-modules.cjs");
const Module=require("node:module"),load=Module._load;
Module._load=function(id,...rest){return id==="server-only"?{}:load.call(this,id,...rest);};
const {candidates,bindTopic,editorialTopics}=require("../src/lib/services/editorial-topics.ts");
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
