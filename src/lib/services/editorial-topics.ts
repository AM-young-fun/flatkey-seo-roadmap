import "server-only";
import {hasBlogYear} from "../../../scripts/lib/flatkey-blog-url.cjs";
import type { Prisma } from "@prisma/client";
import type { WorkflowPlan, WorkflowTask } from "../seo-workflow";
import { associationHash, canonicalAssociationState, prepareTopicAssociation, topicAssociationIdentitySchema,
  TOPIC_ASSOCIATION_AUDIT_STATUS, validateTopicAssociationState, type TopicAssociationIdentity, type TopicAssociationState } from "../site-topic-association";
import { auditReceipt } from "./site-topic-association";
import { approvedDiagnosticWordLanguages } from "../growth-word-language-evidence";
import { auditedHumanWordLanguages, HUMAN_WORD_LANGUAGE_SOURCE_ID, PRE_FREEZE_IDENTITY_AUDIT } from "../pre-freeze-market-identities";
import { type Agenda, localeFor, category } from "../../../scripts/lib/flatkey-weekly.cjs";

const siteDomain="flatkey.ai";
const locale={US:"en-US",BR:"pt-BR",ES:"es-ES",JP:"ja-JP"};
const bj=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"});
const single=<T>(rows:T[])=>rows.length===1?rows[0]:undefined;
const idOk=(n:number)=>Number.isSafeInteger(n)&&n>0;

export function candidates(agendas:Agenda[],plans:WorkflowPlan[],tasks:WorkflowTask[]){
  const taskIds=agendas.flatMap(a=>a.orders.map(o=>o.taskId??o.id));
  return agendas.flatMap(a=>{
    const p=single(plans.filter(p=>"cadence" in p.targets&&p.targets.cadence==="growth"&&
      p.targets.executionRange.start===a.start&&Date.parse(p.targets.executionRange.end)-Date.parse(a.start)===6*86400000&&
      ["scheduled","reviewed"].includes(p.status)));
    if(!p||!idOk(p.version)||!idOk(a.version)||new Set(p.taskIds).size!==p.taskIds.length)return [];
    return a.orders.flatMap(o=>{
      const taskId=o.taskId??o.id;
      if(o.lane!=="regular"||!taskId||!o.keyword||!o.queryLanguage||!o.pageUrl||!locale[o.country]||
        !/^[a-f0-9]{64}$/.test(o.sourceHash)||taskIds.filter(id=>id===taskId).length!==1||
        o.date<a.start||Date.parse(o.date)>Date.parse(a.start)+6*86400000)return [];
      const linked=tasks.filter(t=>t.id===taskId);
      const binding=o.topicBinding;
      let versions:{bindingVersion:number}|{taskId:string;taskVersion:number};
      let keywordId:string,topicId:string;
      if(binding){
        // A reserved original can own an audited edge without manufacturing a workflow task.
        if(o.taskId||o.story||linked.length||p.taskIds.includes(taskId)||binding.planId!==p.id||
          binding.planVersion!==p.version||!idOk(binding.version)||binding.version>a.version)return [];
        versions={bindingVersion:binding.version};
        ({keywordId,topicId}=binding);
      }else{
        const task=single(linked);
        if(!task||!p.taskIds.includes(taskId)||!idOk(task.version)||task.deletedAt||category(task)!=="new"||
          task.siteDomain!==siteDomain||task.country!==o.country||localeFor(task)!==locale[o.country]||
          !Number.isFinite(Date.parse(task.dueAt))||bj.format(new Date(task.dueAt))!==o.date||
          task.keyword!==o.keyword||task.wordLanguage!==o.queryLanguage||task.pageUrl!==o.pageUrl||
          !task.keywordId||!task.topicId||task.capacityClass&&task.capacityClass!=="routine")return [];
        versions={taskId,taskVersion:task.version};
        keywordId=task.keywordId;
        topicId=task.topicId;
      }
      const prefix="https://flatkey.ai"+({US:"",ES:"/es",BR:"/pt",JP:"/ja"}[o.country])+"/blog/";
      if(hasBlogYear(o.pageUrl)||o.queryLanguage.split("-")[0]!==locale[o.country].slice(0,2)||!o.pageUrl.startsWith(prefix)||!/^[a-z0-9][a-z0-9-]*$/.test(o.pageUrl.slice(prefix.length)))return [];
      const identity=topicAssociationIdentitySchema.safeParse({siteDomain,keyword:o.keyword,keywordId,topicId});
      if(!identity.success)return [];
      return [{start:a.start,agendaVersion:a.version,planId:p.id,planVersion:p.version,...versions,
        topic:{originalOrderId:o.id,sourceHash:o.sourceHash,date:o.date,country:o.country,pageLocale:locale[o.country],
          query:o.keyword,queryLanguage:o.queryLanguage,targetUrl:o.pageUrl,keywordId,topicId},
        identity:identity.data}];
    });
  });
}

type Audit=Parameters<typeof auditReceipt>[0]&{restoredAt:Date|null;appliedAt:Date};
function verifiedAssociation(identity:TopicAssociationIdentity,state:TopicAssociationState,audits:Audit[],now:Date){
  try{
    validateTopicAssociationState(state,identity);
    if(state.assignments.filter(e=>e.topicId===identity.topicId).length!==1)return null;
    const audit=audits.find(a=>{
      const s=a.summary as {receipt?:{identity?:unknown}}|null;
      return s?.receipt?.identity&&associationHash(s.receipt.identity)===associationHash(identity);
    });
    if(!audit||audit.restoredAt!==null||audit.appliedAt>now)return null;
    const receipt=auditReceipt(audit,audit.id.slice("site-topic-association:".length));
    if(receipt.appliedAt!==audit.appliedAt.toISOString())return null;
    const prepared=prepareTopicAssociation({...identity,action:"add",requestId:receipt.requestId,expectedStateHash:receipt.beforeHash},
      audit.before as TopicAssociationState,"human");
    if(receipt.requestHash!==associationHash(prepared.command)||receipt.afterHash!==prepared.afterHash||
      receipt.createdEdge!==prepared.createdEdge||receipt.status!==(prepared.createdEdge?"created":"reused"))return null;
    return receipt;
  }catch{return null;}
}

export function bindTopic(candidate:ReturnType<typeof candidates>[number],state:TopicAssociationState,audits:Audit[],now=new Date()){
  const {identity,topic,...versions}=candidate;
  const receipt=verifiedAssociation(identity,state,audits,now);
  if(!receipt)return null;
  const evidenceHash=associationHash({versions,topic,receipt,current:associationHash(canonicalAssociationState(state))});
  return {...versions,ownedTopic:{...topic,provenance:{type:"owned-topicmap" as const,sourceHash:topic.sourceHash,evidenceHash}}};
}

// Batch reads in the original agenda transaction. Only exact, audited joins leave the server.
export async function editorialTopics(tx:Prisma.TransactionClient,agendas:Agenda[]){
  const ids=agendas.flatMap(a=>a.orders.filter(o=>o.lane==="regular").map(o=>o.taskId??o.id));
  if(!ids.length)return [];
  const rows=await tx.seoWorkflowRecord.findMany({where:{OR:[
    {kind:"plan",weekStart:{gte:new Date(Math.min(...agendas.map(a=>Date.parse(a.start)))-4*86400000).toISOString().slice(0,10)}},
    {kind:"task",siteDomain,recordId:{in:ids}}]},select:{kind:true,recordId:true,version:true,payload:true}});
  const select=<T extends {id:string;version:number}>(kind:string)=>rows.flatMap(r=>{
    const v=r.payload as unknown as T;
    return r.kind===kind&&v.id===r.recordId&&v.version===r.version?[v]:[];
  });
  const matches=candidates(agendas,select<WorkflowPlan>("plan"),select<WorkflowTask>("task"));
  if(!matches.length)return [];
  const keywordId={in:[...new Set(matches.map(c=>c.identity.keywordId))]},topicId={in:[...new Set(matches.map(c=>c.identity.topicId))]};
  const state=await loadAssociations(tx,keywordId.in,topicId.in);
  return matches.flatMap(c=>{
    const result=bindTopic(c,state.forIdentity(c.identity),state.audits);
    return result?[result]:[];
  });
}

type LookupMember=Prisma.SiteKeywordGetPayload<{include:{keyword:true;topicAssignments:true}}>;
async function loadAssociations(tx:Prisma.TransactionClient,keywordIds:string[],topicIds:string[],known?:LookupMember[]){
  const keywordId={in:keywordIds},topicId={in:topicIds};
  const [site,keywords,members,topics,attached,edges,audits]=await Promise.all([
    tx.seoSite.findUnique({where:{domain:siteDomain}}),known?.map(m=>m.keyword)??tx.keyword.findMany({where:{id:keywordId}}),
    known?.map(({keyword:_keyword,topicAssignments:_assignments,...member})=>member)??tx.siteKeyword.findMany({where:{siteDomain,keywordId}}),
    tx.topic.findMany({where:{id:topicId}}),tx.siteTopic.findMany({where:{siteDomain,topicId}}),
    known?.flatMap(m=>m.topicAssignments)??tx.siteKeywordTopic.findMany({where:{siteDomain,keywordId}}),
    tx.keywordCurationAudit.findMany({where:{siteDomain,status:TOPIC_ASSOCIATION_AUDIT_STATUS,
      OR:keywordId.in.map(id=>({summary:{path:["receipt","identity","keywordId"],equals:id}}))},orderBy:[{appliedAt:"desc"},{id:"desc"}]})
  ]);
  return {site,keywords,members,edges:edges.sort((a,b)=>a.topicId.localeCompare(b.topicId)),audits,forIdentity:(i:TopicAssociationIdentity)=>({
    site,keyword:keywords.find(k=>k.id===i.keywordId)??null,
    member:members.find(m=>m.keywordId===i.keywordId)??null,topic:topics.find(t=>t.id===i.topicId)??null,
    siteTopic:attached.find(t=>t.topicId===i.topicId)??null,assignments:edges.filter(e=>e.keywordId===i.keywordId)
  })};
}

const diagnosticLanguages=new Map(approvedDiagnosticWordLanguages()
  .filter(proof=>proof.site===siteDomain).map(proof=>[proof.keywordId,proof]));

async function lookupLanguages(tx:Prisma.TransactionClient,ids:string[],now:Date,queries:Map<string,string>){
  if(!ids.length)return {proofs:[],unverifiedIds:new Set<string>()};
  const sources=await tx.keywordSourceRow.findMany({where:{siteDomain,sourceId:HUMAN_WORD_LANGUAGE_SOURCE_ID,
    rowKey:{in:ids.map(id=>`keyword:${id}`)}},
    select:{siteDomain:true,sourceId:true,rowKey:true,snapshotHash:true,snapshot:true}});
  const auditIds=new Set<string>();
  for(const {snapshot} of sources){
    if(snapshot&&typeof snapshot==="object"&&!Array.isArray(snapshot)&&typeof snapshot.auditId==="string")
      auditIds.add(snapshot.auditId);
  }
  const audits=auditIds.size?await tx.keywordCurationAudit.findMany({where:{siteDomain,
    id:{in:[...auditIds]},status:PRE_FREEZE_IDENTITY_AUDIT,restoredAt:null,appliedAt:{lte:now}},
    select:{id:true,status:true,summary:true,payloadHash:true}}):[];
  const human=auditedHumanWordLanguages(sources,audits);
  const unverifiedIds=new Set(ids.filter(id=>sources.some(s=>s.rowKey===`keyword:${id}` &&
    !human.some(p=>p.keywordId===id && p.site===siteDomain && p.keyword===queries.get(id)))));
  return {proofs:[...human,...ids.flatMap(id=>diagnosticLanguages.get(id)??[])],unverifiedIds};
}

// Restrict the collector to exact Flatkey members and the same audited edges used by bind.
export async function editorialTopicLookup(tx:Prisma.TransactionClient,queries:string[],now=new Date()){
  const members=await tx.siteKeyword.findMany({where:{siteDomain,keyword:{text:{in:queries}}},
    include:{keyword:true,topicAssignments:true}});
  const ids=members.map(m=>m.keywordId);
  const topics=[...new Set(members.flatMap(m=>m.topicAssignments.map(e=>e.topicId)))];
  const [state,records,languageEvidence]=await Promise.all([
    loadAssociations(tx,ids,topics,members),
    tx.seoWorkflowRecord.findMany({where:{siteDomain,OR:[
      {kind:"task",OR:queries.map(q=>({payload:{path:["keyword"],equals:q}}))},{kind:"flatkey_editorial_v2"}
    ]},select:{kind:true,version:true,recordId:true,payload:true}}),
    lookupLanguages(tx,ids,now,new Map(members.map(m=>[m.keywordId,m.keyword.text])))
  ]);
  const tasks=records.flatMap(r=>{
    const t=r.payload as unknown as WorkflowTask;
    return r.kind==="task"&&t.id===r.recordId&&t.version===r.version&&t.siteDomain===siteDomain&&!t.deletedAt?[t]:[];
  });
  const orders=records.flatMap(r=>{
    const a=r.payload as unknown as Agenda;
    return r.kind==="flatkey_editorial_v2"&&a.start===r.recordId&&a.version===r.version?a.orders:[];
  });
  const rows=queries.map(query=>{
    const keyword=state.keywords.find(k=>k.text===query);
    const member=state.members.find(m=>m.keywordId===keyword?.id);
    const keywordId=member?.keywordId??null;
    const active=!!(state.site?.active&&member?.active&&keyword?.active);
    const assignments=keywordId?state.edges.filter(e=>e.keywordId===keywordId).map(({topicId})=>{
      const identity:TopicAssociationIdentity={siteDomain,keywordId,keyword:query,topicId};
      const current=state.forIdentity(identity);
      const audit=verifiedAssociation(identity,current,state.audits,now);
      return {topicId,active:!!(current.siteTopic&&current.topic?.active),audited:!!audit,
        auditAt:audit?.appliedAt??null};
    }):[];
    const taskMatches=tasks.filter(t=>t.keyword===query);
    const orderMatches=orders.filter(o=>o.keyword===query);
    const languages=new Set([
      ...languageEvidence.proofs.filter(p=>p.site===siteDomain&&p.keywordId===keywordId&&p.keyword===query).map(p=>p.language),
      ...taskMatches.filter(t=>keywordId&&t.keywordId===keywordId).map(t=>t.wordLanguage),
      ...orderMatches.filter(o=>keywordId&&o.topicBinding?.keywordId===keywordId).map(o=>o.queryLanguage)
    ].filter(Boolean));
    const language=languages.size===1?[...languages][0]:null;
    const languageStatus=!active?"inactive":languages.size>1?"conflicting":
      keywordId&&languageEvidence.unverifiedIds.has(keywordId)?"unverified":language?"verified":"missing";
    return {query,keywordId,active,language:active?language:null,languageStatus,assignments,
      tasks:taskMatches.map(t=>({id:t.id,status:t.status,country:t.country,language:t.wordLanguage??null})),
      orders:orderMatches.map(o=>({id:o.id,state:o.state,country:o.country,language:o.queryLanguage??null}))};
  });
  return {siteDomain,siteActive:state.site?.active===true,rows,write:false,releaseAllowed:false};
}
