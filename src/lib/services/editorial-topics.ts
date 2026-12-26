import "server-only";
import {hasBlogYear} from "../../../scripts/lib/flatkey-blog-url.cjs";
import type { Prisma } from "@prisma/client";
import type { WorkflowPlan, WorkflowTask } from "../seo-workflow";
import { associationHash, canonicalAssociationState, prepareTopicAssociation, topicAssociationIdentitySchema,
  TOPIC_ASSOCIATION_AUDIT_STATUS, validateTopicAssociationState, type TopicAssociationState } from "../site-topic-association";
import { auditReceipt } from "./site-topic-association";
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
      if(o.lane!=="regular"||!taskId||!o.keyword||!o.queryLanguage||!o.pageUrl||
        !/^[a-f0-9]{64}$/.test(o.sourceHash)||!p.taskIds.includes(taskId)||taskIds.filter(id=>id===taskId).length!==1)return [];
      const task=single(tasks.filter(t=>t.id===taskId));
      if(!task||!idOk(task.version)||task.deletedAt||category(task)!=="new"||task.country!==o.country||
        !locale[o.country]||localeFor(task)!==locale[o.country]||!Number.isFinite(Date.parse(task.dueAt))||
        bj.format(new Date(task.dueAt))!==o.date||o.date<a.start||Date.parse(o.date)>Date.parse(a.start)+6*86400000||
        task.keyword!==o.keyword||task.wordLanguage!==o.queryLanguage||task.pageUrl!==o.pageUrl||
        !task.keywordId||!task.topicId||task.capacityClass&&task.capacityClass!=="routine")return [];
      const prefix="https://flatkey.ai"+({US:"",ES:"/es",BR:"/pt",JP:"/ja"}[o.country])+"/blog/";
      if(hasBlogYear(o.pageUrl)||o.queryLanguage.split("-")[0]!==locale[o.country].slice(0,2)||!o.pageUrl.startsWith(prefix)||!/^[a-z0-9][a-z0-9-]*$/.test(o.pageUrl.slice(prefix.length)))return [];
      const identity=topicAssociationIdentitySchema.safeParse({siteDomain,keyword:o.keyword,keywordId:task.keywordId,topicId:task.topicId});
      if(!identity.success)return [];
      return [{start:a.start,agendaVersion:a.version,planId:p.id,planVersion:p.version,taskId,taskVersion:task.version,
        topic:{originalOrderId:o.id,sourceHash:o.sourceHash,date:o.date,country:o.country,pageLocale:locale[o.country],
          query:o.keyword,queryLanguage:o.queryLanguage,targetUrl:o.pageUrl,keywordId:task.keywordId,topicId:task.topicId},
        identity:identity.data}];
    });
  });
}

type Audit=Parameters<typeof auditReceipt>[0]&{restoredAt:Date|null;appliedAt:Date};
export function bindTopic(candidate:ReturnType<typeof candidates>[number],state:TopicAssociationState,audits:Audit[],now=new Date()){
  const {identity,topic,...versions}=candidate;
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
    const evidenceHash=associationHash({versions,topic,receipt,current:associationHash(canonicalAssociationState(state))});
    return {...versions,ownedTopic:{...topic,provenance:{type:"owned-topicmap" as const,sourceHash:topic.sourceHash,evidenceHash}}};
  }catch{return null;}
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
  const [site,keywords,members,topics,attached,edges,audits]=await Promise.all([
    tx.seoSite.findUnique({where:{domain:siteDomain}}),tx.keyword.findMany({where:{id:keywordId}}),
    tx.siteKeyword.findMany({where:{siteDomain,keywordId}}),tx.topic.findMany({where:{id:topicId}}),
    tx.siteTopic.findMany({where:{siteDomain,topicId}}),tx.siteKeywordTopic.findMany({where:{siteDomain,keywordId}}),
    tx.keywordCurationAudit.findMany({where:{siteDomain,status:TOPIC_ASSOCIATION_AUDIT_STATUS,
      OR:keywordId.in.map(id=>({summary:{path:["receipt","identity","keywordId"],equals:id}}))},orderBy:[{appliedAt:"desc"},{id:"desc"}]})
  ]);
  return matches.flatMap(c=>{
    const i=c.identity;
    const result=bindTopic(c,{site,keyword:keywords.find(k=>k.id===i.keywordId)??null,
      member:members.find(m=>m.keywordId===i.keywordId)??null,topic:topics.find(t=>t.id===i.topicId)??null,
      siteTopic:attached.find(t=>t.topicId===i.topicId)??null,assignments:edges.filter(e=>e.keywordId===i.keywordId)},audits);
    return result?[result]:[];
  });
}
