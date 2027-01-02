import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma";
import { apply, command, domainOf, ensure, flatkeyAhrefsProject, grantFor, hash, legacy, pool, PortfolioError, resourceFor, siteId,
  type Grant, type Site } from "../portfolio";
import { jobs, work, type Job } from "../portfolio-jobs";
import { sitePolicies } from "../../../scripts/seo-loop/cluster-workflow.cjs";
import { siteSourceReadiness } from "../seo-cluster-sites";
import { coldSiteInfo, type LibrarySite } from "../keyword-library-sites";
import { WORKFLOW_CLUSTER_REPOSITORIES } from "../seo-workflow";
import { BLOG_MARKETS } from "../flatkey-editorial";
import { childSite } from "../seo-signals";
import { readSignal } from "./seo-signals";
import { projectQueue, retainPortfolioIntake, type ProjectQueue } from "./portfolio-intake";
import { portfolioScope, type Access } from "../portfolio-access";
import { nativePreviewForDisplay } from "../native-preview";
import roster from "../../../scripts/seo-loop/cold-directory-pool.json";

const kind="portfolio-site-v1";
const key=(id:string)=>kind+":"+id;
const sha=z.string().regex(/^[a-f0-9]{64}$/);
export const input=z.strictObject({
  commands:z.array(command).min(1).max(30),
  expectedRevision:z.int().nonnegative().optional(), expectedDigest:sha.optional()
}).refine(c=>(c.expectedRevision===undefined)===(c.expectedDigest===undefined));
export type Input=z.infer<typeof input>;
export type { Access } from "../portfolio-access";
const allowed=(access:Access,domain:string)=>access.domains.includes(domain);
const visibleTo=(access:Access,site:Site)=>allowed(access,site.domain) || access.pendingOnly && !site.grant;
const checkSite=(access:Access,site:Site)=>ensure(visibleTo(access,site),"scope",403);
const json=(data:unknown)=>JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue;
type Store=Pick<Prisma.TransactionClient,"seoWorkflowRecord"|"seoWorkflowEvent"> &
  Partial<Pick<Prisma.TransactionClient,"seoReportVersion"|"seoWorkflowLease">>;
async function read(db:Pick<Store,"seoWorkflowRecord">) {
  const rows=await db.seoWorkflowRecord.findMany({where:{kind},select:{key:true,siteDomain:true,version:true,payload:true}});
  const sites=legacy();
  for(const row of rows) {
    const site=row.payload as unknown as Site;
    ensure(site.id===siteId(site.domain) && row.key===key(site.id) && row.siteDomain===site.domain &&
      row.version===site.revision && !sites.some(s=>s.id===site.id),"failed",503);
    sites.push(site);
  }
  return sites;
}
function parentReady(site:Site,access:Access,sites:Site[],now:Date) {
  if(!site.parent) return true;
  const parent=sites.find(p=>p.id===site.parent && p.role==="main");
  return !!parent && allowed(access,parent.domain) && parent.state==="active" &&
    (!parent.revision || !!grantFor(parent,access.grants,now));
}
function canReadQueue(site:Site,access:Access,sites:Site[],now:Date) {
  if(site.role==="monitor" || !allowed(access,site.domain) || site.state!=="active" ||
    !parentReady(site,access,sites,now)) return false;
  return site.revision ? !!grantFor(site,access.grants,now)?.permissions.includes("plan") : !access.ingest;
}

// The shared workflow has already authenticated the request. Its global
// credentials alone do not convey a custom site's planning permission.
export async function canReadProjectIntake(request:Request,domain:string,db:Pick<Store,"seoWorkflowRecord">,now=new Date()) {
  let access:Access;
  try {
    access=portfolioScope(request);
  } catch(error) {
    if(error instanceof PortfolioError && error.code==="scope") return false;
    throw error;
  }
  if(!allowed(access,domain)) return false;
  const sites=await read(db);
  const site=sites.find(row=>row.domain===domain);
  return !!site && canReadQueue(site,access,sites,now);
}
function observationsFor(site:Site,grant:Grant|null) {
  return site.observations.filter(o=>grant?.permissions.includes("observe") && resourceFor(grant,o.provider)===o.property &&
    (o.provider!=="ga4" || grant.ga4 && grant.ga4.stream===o.stream && grant.ga4.account===o.account &&
      grant.ga4.timeZone===o.timeZone && grant.ga4.crossDomain===o.crossDomain));
}
// Original editorial scopes come from the site registry. A monitoring-only
// site has no production market, even when its reports include that country.
function editorialScope(site:Site) {
  if(site.profile) return [{market:site.profile.market,language:site.profile.language}];
  if(site.revision || site.role==="monitor") return [];
  if(site.domain==="flatkey.ai") return Object.entries(BLOG_MARKETS).map(([language,market])=>({market,language}));
  if(["rackrate.org","modelfit.cc","rougecue.org"].includes(site.domain)) return [{market:"US",language:"en"}];
  return [];
}
function summary(site:Site,access:Access,now:Date,sites:Site[]) {
  const grant=grantFor(site,access.grants,now);
  const settings=site.revision?null:siteSourceReadiness(site.domain,null);
  const observations=observationsFor(site,grant);
  const latest=Object.fromEntries(["gsc","ga4","ahrefs"].map(provider=>{
    const rows=observations.filter(o=>o.provider===provider).sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt));
    const property=grant?.permissions.includes("observe")?resourceFor(grant,provider as keyof Grant["resources"]):
      provider==="gsc"?settings?.gscProperty:provider==="ga4"?settings?.sourcePropertyId:null;
    return [provider,rows[0]??(property?{property,quality:"partial"}:null)];
  }));
  const ready=!!grant && site.state==="active" && parentReady(site,access,sites,now);
  const permissions=grant?.permissions??[];
  const editorial=editorialScope(site);
  return {id:site.id,domain:site.domain,role:site.role,parent:site.parent,revision:site.revision,state:site.state,
    editorial,language:editorial.length===1?editorial[0].language:null,market:editorial.length===1?editorial[0].market:null,
    status:site.role==="monitor"?"monitoring":site.state==="pending"?"pending":site.state==="paused"?"paused":site.state==="rolledBack"?"inactive":
      ready && Object.values(latest).every(o=>o?.quality==="complete")?"ready":"partial",
    connections:latest,owner:site.owner,permissions,ready};
}
function canActivate(site:Site,access:Access,sites:Site[],now:Date) {
  if(site.state!=="pending" || !access.manage || !allowed(access,site.domain)) return false;
  try {
    apply(sites,{type:"resume",site:site.id},access.grants,now);
    return true;
  } catch(error) {
    if(error instanceof PortfolioError) return false;
    throw error;
  }
}
async function detail(site:Site,access:Access,now:Date,sites:Site[],db:Store,bucket?:ProjectQueue) {
  const grant=grantFor(site,access.grants,now);
  const status=summary(site,access,now,sites);
  const visible=(parent:string|null)=>parent===null || sites.some(p=>p.id===parent && allowed(access,p.domain));
  const research=grant?.permissions.includes("research");
  const observe=grant?.permissions.includes("observe");
  const plan=grant?.permissions.includes("plan");
  const queueAllowed=canReadQueue(site,access,sites,now);
  if(bucket) ensure(queueAllowed,"scope",403);
  const cold=grant?.permissions.includes("cold");
  const links=grant?.permissions.includes("links");
  const placements=site.placements.filter(p=>p.channel==="directory"?cold:links);
  const observations=observationsFor(site,grant);
  const sources=new Set(observations.map(o=>o.source));
  const referrals=observe?site.referrals.filter(r=>visible(r.parent)):[];
  const {homepage,app,repository,profile,relations}=site;
  const original=site.revision===0 ? coldSiteInfo[site.domain as LibrarySite] : null;
  const repoName=original ? ({...WORKFLOW_CLUSTER_REPOSITORIES,"flatkey.ai":"solvea-plg/flatkey",
    "rougecue.org":"solvea-plg/rouge-cue"} as Record<string,string>)[site.domain] : null;
  const policy=original && site.role!=="monitor" ? sitePolicies[site.domain] : null;
  // Built-in projects use the same domain access check as the detail view.
  // External projects continue to use their own grant and property bindings.
  const child=childSite.safeParse(site.domain);
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(now);
  const canRead=!site.revision && allowed(access,site.domain) && db.seoReportVersion;
  const originalSite=canRead && (child.success || site.domain==="flatkey.ai");
  const [latest,record]=originalSite ? await Promise.all([
    readSignal(day,child.success?"site-ahrefs":"ahrefs",3650,db as Prisma.TransactionClient,undefined,child.data),
    readSignal(day,"native-preview",3650,db as Prisma.TransactionClient)
  ]) : [null,null];
  // The native ledger contains four sites. Only project the authorized domain,
  // and preserve the LA observation date even after the next day closes.
  const preview=nativePreviewForDisplay(record?.report,now);
  const readings=preview?.sites?.find(entry=>entry.site===site.domain);
  const native=readings && record && preview ? {
    ...readings,date:preview.date,timezone:preview.timezone,pendingDate:preview.pendingDate,revision:record.revision
  } : null;
  const report=latest?.report;
  const ahrefs=report?.channel==="site-ahrefs" ? report :
    report?.channel==="ahrefs" ? {...report,projectId:flatkeyAhrefsProject} : null;
  return {...status,homepage,app,repository:repoName?"https://github.com/"+repoName:repository,
    canActivate:canActivate(site,access,sites,now),
    position:profile?.position??original?.targetPages[0].intent,profile,relations:relations.filter(r=>visible(r.parent)),
    technical:grant?{commit:grant.commit,routes:grant.routes,sitemap:grant.sitemap,preview:grant.preview,
      deployment:grant.deployment,ownership:grant.ownership,repositoryProof:grant.repositoryProof}:null,
    assets:cold?grant?.assets??null:null,quota:grant?.daily??policy?.daily??policy?.weekly??null,
    cadence:policy?.weekly?"weekly":"daily",destination:grant?.destination??null,
    competitors:research?site.competitors:[],changes:research?site.changes:[],
    checks:observe?site.checks:[],candidates:research?site.candidates:[],
    observations,ahrefs,native,canReadQueue:queueAllowed,queue:bucket?await projectQueue(db,site,bucket,now,grant):null,
    orders:plan?site.orders:[],impacts:observe&&plan?site.impacts.filter(x=>sources.has(x.before) && sources.has(x.after)):[],referrals,placements,
    directories:cold||!site.revision||!site.grant?pool(site):[],directoryVersion:roster.version,
    jobs:site.revision?(Object.keys(jobs) as Job[]).map(job=>({
      job,enabled:status.ready && jobs[job].some(scope=>status.permissions.includes(scope))
    })):null};
}
export type Project=Awaited<ReturnType<typeof detail>>;
export async function list(access:Access,id?:string,now=new Date(),db:Store=prisma,bucket?:ProjectQueue) {
  const sites=await read(db);
  const allowedSites=sites.filter(s=>visibleTo(access,s));
  const visible=allowedSites.filter(s=>!s.parent || allowedSites.some(p=>p.id===s.parent));
  const selected=id?visible.find(s=>s.id===id):null;
  if(id || bucket) ensure(selected,"scope",403);
  return {manage:access.manage,sites:visible.map(s=>summary(s,access,now,visible)),
    selected:selected?await detail(selected,access,now,visible,db,bucket):null,
    flow:visible.flatMap(site=>grantFor(site,access.grants,now)?.permissions.includes("observe")?
      site.referrals.filter(r=>visible.some(p=>p.id===r.parent)).map(r=>({from:site.id,to:r.parent,at:r.observedAt})):[])};
}
export type Portfolio=Awaited<ReturnType<typeof list>>;
export async function receipt(access:Access,id:string,digest:string,now=new Date(),db:Store=prisma) {
  const sites=await read(db);
  const site=sites.find(s=>s.id===id);
  ensure(site && visibleTo(access,site) && (!site.parent || sites.some(p=>p.id===site.parent && visibleTo(access,p))),"scope",403);
  const event=await db.seoWorkflowEvent.findUnique({where:{requestId:kind+":"+digest}});
  ensure(event?.kind===kind && event.recordKey===key(id),"readback",404);
  const payload=event.payload as {commands:unknown;site:Site;digest:string};
  ensure(payload.digest===digest && hash(payload.commands)===event.requestHash && payload.site.id===id &&
    payload.site.revision===event.version && site.revision>=event.version,"readback",503);
  ensure(grantFor(site,access.grants,now) || access.manage,"scope",403);
  return {status:"verified",site:id,digest,revision:event.version,currentRevision:site.revision};
}
export async function projectRun(access:Access,job:Job,day:string,slot:string,opening:string,now=new Date(),db:Pick<Store,"seoWorkflowRecord">=prisma) {
  ensure(access.ingest && Object.hasOwn(jobs,job),"scope",403);
  const sites=await read(db);
  return sites.filter(s=>s.revision && s.grant && allowed(access,s.domain) && (!s.parent || sites.some(p=>p.id===s.parent && allowed(access,p.domain))))
    .map(s=>work(s,parentReady(s,access,sites,now)?access.grants:[],now,job,day,slot,opening));
}
function preview(sites:Site[],data:Input,access:Access,now:Date) {
  const {commands}=data;
  const first=commands[0];
  const id=first.type==="register"?siteId(domainOf(first.homepage)):first.site;
  const original=sites.find(s=>s.id===id);
  if(original) checkSite(access,original);
  const revision=original?.revision??0;
  let site:Site|undefined;
  for(const c of commands) {
    const manage=["register","pause","resume","rollback","profile","competitor","transfer"].includes(c.type);
    ensure(manage?access.manage:access.ingest,"scope",403);
    ensure(commands.length===1 || first.type===c.type && ["order","orderSource","stage","candidate","technical"].includes(c.type),"invalid");
    ensure(c.type==="register" ? access.pendingOnly || allowed(access,domainOf(c.homepage)) : c.site===id,"scope",403);
    if(original?.parent) ensure(sites.some(p=>p.id===original.parent && allowed(access,p.domain)),"scope",403);
    if("parent" in c && c.parent) ensure(sites.some(p=>p.id===c.parent && allowed(access,p.domain)),"scope",403);
    site=apply(sites,c,access.grants,now,access.pendingOnly);
    sites=sites.filter(s=>s.id!==site?.id).concat(site);
  }
  ensure(site);
  const digest=hash([kind,id,revision,commands,site.grant,site.parent,site.parent?sites.find(p=>p.id===site?.parent)?.revision:null]);
  return {revision,digest,site,existing:site.revision===revision};
}
export async function record(access:Access,data:Input,db=prisma,now=new Date()) {
  const commandHash=hash(data.commands);
  const management=["register","pause","resume","rollback","profile","competitor","transfer"].includes(data.commands[0].type);
  ensure(management?access.manage:access.ingest,"scope",403);
  const confirmation=data.expectedDigest;
  if(!confirmation) {
    const sites=await read(db);
    const result=preview(sites,data,access,now);
    return {status:result.existing?"existing":"preview",site:result.site.id,revision:result.revision,digest:result.digest,
      project:summary(result.site,access,now,sites),application:result.site.app,homepage:result.site.homepage};
  }
  const result=await db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${kind}))`;
    const sites=await read(tx);
    const requestId=kind+":"+confirmation;
    const prior=await tx.seoWorkflowEvent.findUnique({where:{requestId}});
    if(prior) {
      const site=sites.find(s=>key(s.id)===prior.recordKey);
      ensure(site && prior.kind===kind && prior.requestHash===commandHash &&
        prior.version===data.expectedRevision!+data.commands.length,"conflict",409);
      checkSite(access,site);
      ensure(grantFor(site,access.grants,now) || management && (access.pendingOnly && !site.grant ||
        ["pause","rollback"].includes(data.commands[0].type)),"scope",403);
      return {site:site.id,revision:prior.version,digest:confirmation,existing:true};
    }
    const next=preview(sites,data,access,now);
    ensure(next.revision===data.expectedRevision && confirmation===next.digest && !next.existing,"conflict",409);
    const site=next.site;
    const recordKey=key(site.id);
    const values={version:site.revision,payload:json(site),status:site.state};
    if(next.revision===0) {
      const previous=await tx.seoSite.findFirst({where:{domain:{in:[site.domain,"www."+site.domain]}}});
      ensure(!previous,"conflict",409);
      await tx.seoWorkflowRecord.create({data:{key:recordKey,kind,recordId:site.id,siteDomain:site.domain,
        weekStart:now.toISOString().slice(0,10),...values}});
    } else {
      const updated=await tx.seoWorkflowRecord.updateMany({where:{key:recordKey,version:next.revision},data:values});
      ensure(updated.count===1,"conflict",409);
    }
    await retainPortfolioIntake(tx,site,data.commands,now);
    await tx.seoWorkflowEvent.create({data:{requestId,kind,recordKey,version:site.revision,requestHash:commandHash,
      payload:json({commands:data.commands,site,previous:next.revision,recordedAt:now.toISOString(),digest:confirmation})}});
    return {site:site.id,revision:site.revision,digest:confirmation,existing:false};
  },{isolationLevel:"Serializable",timeout:15000});
  const receipt=await db.seoWorkflowEvent.findUnique({where:{requestId:kind+":"+confirmation}});
  const stored=await db.seoWorkflowRecord.findUnique({where:{key:key(result.site)}});
  ensure(receipt?.requestHash===commandHash && receipt.version===result.revision && stored &&
    stored.version>=result.revision && (stored.version!==result.revision ||
      hash(stored.payload)===hash((receipt.payload as {site:unknown}).site)),"readback",503);
  return {...result,status:"verified"};
}
export function failure(error:unknown) {
  if(error instanceof PortfolioError) return error;
  if(error instanceof z.ZodError || error instanceof SyntaxError) return new PortfolioError("invalid");
  if(error instanceof Prisma.PrismaClientKnownRequestError && ["P2002","P2034"].includes(error.code))
    return new PortfolioError("conflict",409);
  return new PortfolioError("failed",503);
}
