import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma";
import { coldTargets, type ColdSite } from "../cold-site-review";
import { parseSiteReview, siteReviewKind } from "./cold-site-receipts";
import { seoToday } from "../seo-date-range";
import { workflowHash } from "../seo-workflow-state";
import { coldRecord } from "../cold-library";

const pin = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.int().nonnegative();
const value = z.string().regex(/^[a-zA-Z0-9.()_ /:-]{1,160}$/).nullable();
const date = z.iso.date();
const identity = z.strictObject({site:z.enum(Object.keys(coldTargets) as ColdSite[]),cutoff:date});
const outcomes = {
  registrations:count.nullable(), purchases:count.nullable(), revenueUSD:z.number().finite().nonnegative().nullable(),
};
const row = z.strictObject({
  source:value,medium:value,campaign:value,landingPath:z.string().regex(/^\/[a-zA-Z0-9._~/-]*$/).max(300).nullable(),
  sourceKey:pin.nullable(),target:z.url().max(512).nullable(),attribution:z.enum(["placement","source-only","unknown","unmatched","ambiguous"]),
  sessions:count.positive(),...outcomes,publisher:z.string().max(253).nullable(),placement:z.url().max(512).nullable(),
  providerCampaign:z.string().max(150).nullable(),
});
const result = identity.extend({
  schema:z.literal("cold-site-attribution-v1"),property:z.string(),timezone:z.literal("America/Los_Angeles"),
  observedAt:z.iso.datetime(),quality:z.enum(["partial","complete"]),sourceSha256:pin,resultSha256:pin,
  querySha256:pin,reviewDigest:pin,reviewCutoff:date,assessmentDigest:pin,
  jobId:z.string().regex(/^flatkey-weekly-report:US\.job_[a-zA-Z0-9_-]+$/),total:count.positive(),
  sessions:count.nullable(),shareScope:z.literal("same-session-keyed-site"),
  coverage:z.enum(["known-placements","no-dated-placements"]),share:z.number().min(0).max(1).nullable(),
  sourceOnly:count,unknown:count,unknownStarts:count,...outcomes,rows:z.array(row).min(1).max(5000),
  cyclePlacements:z.array(z.strictObject({sourceKey:pin,proof:pin})).min(1).max(10000).optional(),
});
const receipt = identity.extend({
  day:date,observedAt:z.iso.datetime(),revision:count.positive(),previousDigest:pin.nullable(),result,digest:pin,
});
export const sessionRead = identity;
export const sessionRecord = z.strictObject({
  record:receipt,expectedRevision:count,expectedDigest:pin.optional(),commit:z.literal(true).optional(),
}).refine(r=>!!r.commit===!!r.expectedDigest);
type Receipt = z.infer<typeof receipt>;
type Db = Pick<Prisma.TransactionClient,"seoReportVersion">;
const kind = "SEO_COLD_SITE_ATTRIBUTION_V1";
const hash = (v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const id = (r:Receipt)=>[kind,r.site,r.cutoff,r.revision].join(":");
const bad = ()=>{throw Error("source_conflict");};

async function validate(record:Receipt, db:Db, now:Date) {
  const {digest,...body}=record;
  const {site,cutoff,result:r}=record;
  const stamp=new Date(record.observedAt);
  const laDay=new Intl.DateTimeFormat("en-CA",{timeZone:r.timezone}).format(stamp);
  if (workflowHash(body)!==digest || r.site!==site || r.cutoff!==cutoff || cutoff>=laDay ||
      record.day!==seoToday(stamp) || +stamp>+now || record.observedAt!==r.observedAt ||
      r.reviewCutoff>cutoff || (record.revision===1)!==(record.previousDigest===null)) bad();
  const stored=await db.seoReportVersion.findFirst({
    where:{siteDomain:site,kind:siteReviewKind,id:[siteReviewKind,site,r.reviewCutoff].join(":")},
    select:{id:true,payload:true},
  });
  if(!stored) throw Error("source_conflict");
  const report=parseSiteReview(site,stored,now);
  const proof=stored.payload as {digest:string};
  if (r.assessmentDigest!==proof.digest || r.property!==report.property) bad();
  const extra=new Map<string,{listing:string;target:string;placementDate:string}>();
  if(r.cyclePlacements){
    const storedLibrary=await db.seoReportVersion.findFirst({
      where:{siteDomain:"flatkey.ai",kind:"SEO_COLD_LIBRARY_V1"},orderBy:{id:"desc"},select:{id:true,payload:true},
    });
    const cycle=coldRecord.parse(storedLibrary?.payload).report.cycle;
    for(const claim of r.cyclePlacements){
      const item=cycle?.rows.find(x=>x.site===site && x.key===claim.sourceKey && x.evidenceHash===claim.proof);
      if(!item || item.status!=="live" || !item.confirmedSubmission || item.historyOnly ||
          !item.publicationDate || item.publicationDate>cutoff || !item.listing || !item.observedAt ||
          Date.parse(item.observedAt)>+stamp || extra.has(item.publisher) ||
          report.rows.some(x=>x.publisher===item.publisher && x.status==="live")) throw Error("source_conflict");
      extra.set(item.publisher,{listing:item.listing,target:item.target,placementDate:item.publicationDate});
    }
  }
  const eligible=extra.size>0 || report.rows.some(p=>p.status==="live" && p.placementDate && p.placementDate<=cutoff);
  const matched=r.rows.filter(p=>p.attribution==="placement");
  const groups=new Set<string>();
  for(const p of r.rows){
    const key=JSON.stringify([p.source,p.medium,p.campaign,p.landingPath,p.sourceKey,p.target,p.attribution]);
    if(groups.has(key)) bad();
    groups.add(key);
    if (site!=="flatkey.ai" && [p.registrations,p.purchases,p.revenueUSD].some(v=>v!==null)) bad();
    if (p.purchases===null && p.revenueUSD!==null || p.purchases===0 && p.revenueUSD) bad();
    if(p.attribution!=="placement" && p.attribution!=="source-only"){
      if (p.publisher || p.sourceKey || p.target || p.placement || p.providerCampaign) bad();
      continue;
    }
    const prior=report.rows.find(e=>e.publisher===p.publisher && e.status==="live");
    const entry=prior ?? extra.get(p.publisher??"");
    if(!entry || prior && (!prior.targetProof || !prior.placementProof) || p.sourceKey!==hash(["cold-directory",site,p.publisher])) bad();
    if (p.attribution==="source-only"){
      if(p.target || p.placement || p.providerCampaign) bad();
      continue;
    }
    if(!entry?.placementDate || entry.placementDate>cutoff || !entry.target || !p.target || entry.listing!==p.placement) bad();
    const target=new URL(p.target!);
    if(!prior && (target.href!==entry!.target || p.providerCampaign))bad();
    if (target.origin!=="https://"+site || target.username || target.password || target.hash ||
        target.pathname!==p.landingPath || target.origin+target.pathname!==entry!.target) bad();
  }
  const sum=(rows:typeof r.rows)=>rows.reduce((acc,p)=>acc+p.sessions,0);
  const complete=eligible && r.quality==="complete" && !r.unknown;
  if (r.total!==sum(r.rows) || r.sessions!==(eligible?sum(matched):null) ||
      r.coverage!==(eligible?"known-placements":"no-dated-placements") ||
      r.unknown!==sum(r.rows.filter(p=>["unknown","ambiguous"].includes(p.attribution))) ||
      r.sourceOnly!==sum(r.rows.filter(p=>p.attribution==="source-only")) ||
      (r.quality==="complete" && r.unknownStarts>0) || r.share!==(complete?sum(matched)/r.total:null)) bad();
  for (const field of ["registrations","purchases","revenueUSD"] as const){
    const expected=site==="flatkey.ai" && complete && matched.every(p=>p[field]!==null)
      ? matched.reduce((acc,p)=>acc+p[field]!,0) : null;
    if(r[field]!==expected) bad();
  }
  return record;
}
async function history(key:z.infer<typeof identity>,db:Db,now:Date) {
  const rows=await db.seoReportVersion.findMany({
    where:{kind,siteDomain:key.site,periodEnd:new Date(key.cutoff)},select:{id:true,payload:true},
  });
  const records=rows.map(v=>({id:v.id,record:receipt.parse(v.payload)})).sort((a,b)=>a.record.revision-b.record.revision);
  let previous:Receipt|null=null;
  for (const item of records){
    const r=item.record;
    if (r.cutoff!==key.cutoff || r.site!==key.site || id(r)!==item.id || r.revision!==(previous?.revision??0)+1 ||
        r.previousDigest!==(previous?.digest??null) ||
        (previous && (previous.result.quality!=="partial" || +new Date(r.observedAt)<=+new Date(previous.observedAt) ||
          previous.result.jobId===r.result.jobId))) bad();
    previous=await validate(r,db,now);
  }
  return previous;
}
export async function readSessionReceipt(input:unknown,now=new Date(),db:Db=prisma){
  return {record:await history(sessionRead.parse(input),db,now)};
}
export async function saveSessionReceipt(input:unknown,now=new Date(),db:Db=prisma){
  const {record,commit,expectedDigest,expectedRevision}=sessionRecord.parse(input);
  await validate(record,db,now);
  const key={site:record.site,cutoff:record.cutoff};
  const previous=await history(key,db,now);
  if(commit && expectedDigest!==record.digest) bad();
  if(previous?.digest===record.digest) return {record:previous,status:"verified",write:false};
  if((previous?.revision??0)!==expectedRevision || record.revision!==expectedRevision+1 ||
    record.previousDigest!==(previous?.digest??null) || (previous && (previous.result.quality!=="partial" ||
      +new Date(record.observedAt)<=+new Date(previous.observedAt) || previous.result.jobId===record.result.jobId)))
    throw Error("revision_conflict");
  if(!commit) return {record,status:"preview",write:false};
  const result=await db.seoReportVersion.createMany({data:[{
    id:id(record),kind,siteDomain:key.site,periodStart:new Date(key.cutoff),periodEnd:new Date(key.cutoff),
    payload:record as Prisma.InputJsonValue,
  }],skipDuplicates:true});
  const verified=await history(key,db,now);
  if(verified?.digest!==record.digest) throw Error("revision_conflict");
  return {record:verified,status:"verified",write:result.count===1};
}
export async function latestSessionCard(site:ColdSite,db:Db=prisma,now=new Date()){
  const latest=await db.seoReportVersion.findFirst({
    where:{kind,siteDomain:site},orderBy:{periodEnd:"desc"},select:{periodEnd:true},
  });
  if(!latest) return null;
  const record=await history({site,cutoff:latest.periodEnd.toISOString().slice(0,10)},db,now);
  if(!record) return null;
  const {cutoff,quality,total,sessions,share,sourceOnly,unknown,unknownStarts,registrations,purchases,revenueUSD,rows}=record.result;
  return {site,cutoff,quality,total,sessions,share,sourceOnly,unknown,unknownStarts,registrations,purchases,revenueUSD,
    rows:rows.filter(p=>p.attribution==="placement" || p.attribution==="source-only").map(p=>({
      publisher:p.publisher,source:p.source,medium:p.medium,campaign:p.campaign,landingPath:p.landingPath,
      attribution:p.attribution,sessions:p.sessions,
      registrations:p.attribution==="placement"?p.registrations:null,
      purchases:p.attribution==="placement"?p.purchases:null,
      revenueUSD:p.attribution==="placement"?p.revenueUSD:null,
    }))};
}
export type SessionCard=NonNullable<Awaited<ReturnType<typeof latestSessionCard>>>;
