import type { Prisma } from "@prisma/client";
import { ensure, hash, type Command, type Site } from "../portfolio";
import { intakeBuckets, intakeId, type ContentIntake, type ContentPush } from "../content-work-intake";
import { contentIntakeKind, retainContentPush } from "./content-work-intake";
import { librarySite } from "../keyword-library-sites";
import { seoToday } from "../seo-date-range";

type Order = Site["orders"][number];
type PushCommand = Extract<Command,{type:"order"|"orderSource"|"stage"}>;

function orderPush(site:Site, order:Order, command:PushCommand):ContentPush {
  const {intake,stages}=order;
  const extra=command.type==="orderSource" ? command : undefined;
  const terms=extra?.secondary ?? intake?.secondary ?? [];
  const tag=extra?.tag ?? intake?.tag ?? "site:"+order.kind;
  const ref=extra?.ref ?? intake?.ref ?? order.source;
  const step=stages.at(-1)?.step;
  const status=step==="verified" ? "verified" : step==="review" ? "approved" : step==="draft" ? "drafting" : "planned";
  return {
    // These IDs are local to the project. A global /work/:taskId may identify another site.
    site:site.domain, originalId:order.id, originalTaskId:null, primary:order.keyword,
    secondary:terms.map(term=>term.keyword), country:order.market, language:intake?.queryLanguage??null,
    url:order.page, originalDate:intake?.originalDate??null, dueDate:order.day, carryReason:intake?.carryReason??null,
    source:{tag,ref,eventAt:extra?.observedAt??order.observedAt},
    status, claimed:false, firstEventAt:order.observedAt,
    missing:intake ? [] : ["original-date-unverified","query-language-unverified","secondary-unverified"]
  };
}

// The original site transaction owns both writes. No shared task, lease or schedule is created here.
export async function retainPortfolioIntake(tx:Prisma.TransactionClient,site:Site,commands:Command[],now:Date) {
  for(const command of commands) {
    if(command.type!=="order" && command.type!=="orderSource" && command.type!=="stage") continue;
    const id=command.type==="order" ? command.id : command.order;
    const order=site.orders.find(row=>row.id===id);
    ensure(order && order.site===site.id,"scope",403);
    const push=orderPush(site,order,command);
    const recordId=intakeId(site.domain,id);
    const key=contentIntakeKind+":"+recordId;
    const prior=await tx.seoWorkflowRecord.findUnique({where:{key}});
    if(prior) {
      const saved=prior.payload as unknown as ContentIntake;
      ensure(!saved.canonicalId && prior.kind===contentIntakeKind && prior.siteDomain===site.domain && prior.recordId===recordId &&
        saved.id===recordId && saved.site===site.domain && saved.originalId===id &&
        saved.originalTaskId===null && saved.url===order.page && saved.primary===order.keyword &&
        saved.country===order.market && saved.dueDate===order.day,"conflict",409);
      ensure(prior.status===saved.status && (!closed.has(saved.status) || saved.status===push.status),"conflict",409);
      const source=saved.sources.find(s=>s.tag===push.source.tag && s.ref===push.source.ref);
      if(source) ensure(source.eventAt===push.source.eventAt &&
        push.secondary.every(term=>saved.secondary.includes(term)),"conflict",409);
      push.claimed=saved.claimed && push.status!=="verified";
    } else if(command.type!=="order") {
      // Older orders predate the library. Recover the intake time from their original event.
      const events=await tx.seoWorkflowEvent.findMany({where:{recordKey:"portfolio-site-v1:"+site.id},
        select:{payload:true,requestHash:true},orderBy:{version:"asc"}});
      const original=events.find(event=>{
        const row=event.payload as unknown as {commands:Command[]};
        return row.commands.some(c=>c.type==="order" && c.site===site.id && c.id===id);
      });
      ensure(original,"readback",503);
      const row=original.payload as unknown as {commands:Command[];recordedAt:string};
      const signed=Object.fromEntries(Object.entries(order).filter(([field])=>field!=="stages"));
      ensure(hash(row.commands)===original.requestHash && row.commands.some(c=>hash(c)===hash(signed)) &&
        Date.parse(row.recordedAt)<=+now && Date.parse(row.recordedAt)>=Date.parse(order.observedAt),"readback",503);
      await retainContentPush(tx,orderPush(site,order,order),new Date(row.recordedAt));
    }
    await retainContentPush(tx,push,now);
  }
}

export type ProjectQueue="newToday"|"deferredToday";
const closed=new Set(["published","verified","observing","cancelled","completed"]);

export async function projectQueue(db:Pick<Prisma.TransactionClient,"seoWorkflowRecord">,site:Site,
  bucket:ProjectQueue,now:Date) {
  const day=seoToday(now);
  const records=await db.seoWorkflowRecord.findMany({
    where:{kind:contentIntakeKind,siteDomain:site.domain,status:{notIn:[...closed]}},
    select:{recordId:true,siteDomain:true,payload:true,status:true},
    orderBy:[{updatedAt:"desc"},{recordId:"asc"}]
  });
  const orders=new Map(site.orders.map(order=>[order.id,order]));
  const items=records.map(record=>{
    const row=record.payload as unknown as ContentIntake;
    ensure(record.siteDomain===site.domain && row.site===site.domain && row.status===record.status &&
      row.id===record.recordId && row.id===intakeId(site.domain,row.originalId),"readback",503);
    return row;
  }).filter(row=>!row.canonicalId && !closed.has(row.status) && intakeBuckets(row,day)[bucket]);

  // Link global tasks only after verifying the original project's binding.
  const taskIds=site.revision ? [] : items.flatMap(row=>row.originalTaskId ? [row.originalTaskId] : []);
  const tasks=taskIds.length ? await db.seoWorkflowRecord.findMany({
    where:{kind:"task",siteDomain:site.domain,recordId:{in:taskIds}},
    select:{recordId:true,siteDomain:true}
  }) : [];
  const verifiedTasks=new Set(tasks.filter(task=>task.siteDomain===site.domain).map(task=>task.recordId));
  const rows=[];
  for(const row of items) {
    if(row.url) {
      const url=new URL(row.url);
      const owned=url.hostname.replace(/^www\./,"")===site.domain ||
        site.domain==="flatkey.ai" && url.hostname.endsWith(".flatkey.ai");
      ensure(url.protocol==="https:" && owned && !url.username && !url.password && !url.port,"readback",503);
    }
    if(site.revision) {
      const order=orders.get(row.originalId);
      ensure(!row.originalTaskId && order && order.site===site.id && order.page===row.url && order.keyword===row.primary &&
        order.market===row.country && order.day===row.dueDate && order.stages.at(-1)?.step!=="verified","readback",503);
    }
    const taskHref=row.originalTaskId && verifiedTasks.has(row.originalTaskId) ?
      "/work/"+encodeURIComponent(row.originalTaskId) : null;
    const library=librarySite(site.domain);
    const termHref=library && row.primary && row.country ? "/library?"+new URLSearchParams({
      site:library,mode:"research",scope:"all",country:row.country,q:row.primary,exact:"1"
    }) : null;
    rows.push({id:row.originalId,primary:row.primary,secondary:row.secondary,country:row.country,language:row.language,
      target:row.url,originalDate:row.originalDate,dueDate:row.dueDate,reason:row.carryReason,source:row.sources,
      status:row.status,claimed:row.claimed,missing:intakeBuckets(row,day).missing,gaps:row.missing,termHref,taskHref});
  }
  return {site:site.id,day,bucket,rows};
}
