import "server-only";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join,isAbsolute } from "node:path";
import { KIND, shift, validateDay, validDay, type KeywordDay } from "../../../scripts/lib/keyword-day.cjs";
import { analyticsObservationSchema, analyticsStorageKind } from "../seo-analytics";
import { readAnalyticsEvidence, analyticsDirectory } from "../seo-analytics-files";
import { clusterDomainForProperty } from "../seo-cluster-sites";
import { GROWTH_COUNTRIES } from "../seo-growth-markets";
import { dashboardRange } from "../seo-date-range";
import type { LibrarySite } from "../keyword-library-sites";
import { prisma } from "../prisma";
import { buildLibrary, type Source, type Library, type KeywordPlan } from "../keyword-library";
import { catalogWorkspace } from "../growth-keyword-catalog";
import { NOVEMBER_SECOND_CAPTURE_DAY } from "../serp-periods";
import { readKeywordHistory } from "./keyword-history";
import type { ApprovedCaptureRankedWord } from "../approved-weekly-keyword-capture";
import { loadGrowthDashboardWorkspace, loadGrowthDashboardHistory, loadDashboardPlans, readKeywordCatalogInputs, readCatalogStrategy } from "./growth-workspace";
import { loadGrowthHotspotView } from "./growth-hotspots";
import { loadWorkflowSnapshot, readKeywordWorkflowRows } from "./seo-workflow";
import { signalSchema } from "../seo-signals";
import { contentIntakeKind } from "./content-work-intake";
import type { ContentIntake } from "../content-work-intake";
import { loadPanel, keywordPanels } from "./platform-panels";
import { timedRead } from "../read-profile";

function previewDir() {
  const dir=process.env.SEO_KEYWORD_LIBRARY_DIR || join(process.cwd(),".local","seo-rank-loop","keyword-library");
  if (!isAbsolute(dir)) throw Error("invalid_preview");
  return dir;
}
type Draft = NonNullable<Source["drafts"]>[number] & {releaseAllowed:boolean; evidenceHash:string; observedAt:string; reviewDigest?:string};
async function readDrafts(dir:string,warnings:string[]) {
  const records:Draft[]=[];
  const names=await readdir(dir).catch((e:NodeJS.ErrnoException)=>{
    if(e.code!=="ENOENT") warnings.push("本地样稿索引未读到");
    return [] as string[];
  });
  for (const file of names.filter(n=>/^[0-9a-f]{64}\.json$/.test(n))) {
    try {
      const data=JSON.parse(await readFile(join(dir,file),"utf8")) as Draft;
      const {observedAt,...body}=data;
      const hash=createHash("sha256").update(JSON.stringify(body,Object.keys(body).sort())).digest("hex");
      if (file!==hash+".json" || !Number.isFinite(Date.parse(observedAt)) || data.releaseAllowed!==false ||
        !/^[0-9a-f]{64}$/.test(data.evidenceHash) || !/^sha256:[0-9a-f]{64}$/.test(data.version) ||
        !["en-US","es-ES","pt-BR"].includes(data.language) || data.language.slice(-2)!==data.country ||
        !data.taskId || !data.query || !["pending","held","revise"].includes(data.state||"") ||
        data.state==="held" && !/^[0-9a-f]{64}$/.test(data.reviewDigest||"")) throw Error();
      records.push(data);
    } catch { warnings.push("部分样稿关联待核"); }
  }
  return records.sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt));
}
async function savedCatalog(dir:string,warnings:string[]) {
  const given=await readFile(join(dir,"catalog.json"),"utf8").catch((e:NodeJS.ErrnoException)=>{
    if(e.code!=="ENOENT")throw e;
    return null;
  });
  if(given) {
    const data=JSON.parse(given) as Source;
    if(!Array.isArray(data.targets))throw Error("invalid_catalog");
    return data;
  }
  if(process.env.SEO_KEYWORD_LIBRARY_DIR) throw Error("missing_catalog");
  const base=join(dir,"..","data");
  const dates=(await readdir(base)).filter(validDay).sort().reverse();
  const source:Source={targets:[],asOf:null};
  for(const d of dates) {
    if(!source.asOf) {
      const saved=await readFile(join(base,d,"catalog.json"),"utf8").then(raw=>JSON.parse(raw)).catch(()=>null);
      if(saved?.readAt&&Array.isArray(saved.targets)) {
        source.asOf=saved.readAt;
        source.targets=saved.targets;
      }
    }
    if(!source.signals) {
      const signals=await readFile(join(base,d,"blog-search-evidence.json"),"utf8").then(raw=>JSON.parse(raw)).catch(()=>null);
      if(Array.isArray(signals?.signals)) source.signals=signals.signals;
    }
    if(source.asOf&&source.signals)break;
  }
  if(!source.asOf) warnings.push("目标词库未读到");
  return source;
}
type Catalog = Source & { withHistory?: () => Promise<Source | null> };

// The last possible LA observation is before the following UTC day at
// 08:00. Keep the full path through the end of its 14-day eligibility window.
export function canDeferHistory() {
  return Date.now() >= Date.parse(NOVEMBER_SECOND_CAPTURE_DAY+"T00:00:00Z") + 16*86400000;
}

async function keywordHistory() {
  return timedRead("capture",readKeywordHistory).catch(()=>null);
}

async function readCatalog(site:LibrarySite, local:boolean, warnings:string[], history:ReturnType<typeof loadWorkflowSnapshot>,
  activePlans?:ReturnType<typeof loadDashboardPlans>): Promise<Catalog> {
  if (local) {
    const dir=previewDir();
    if (site!=="flatkey.ai") {
      const catalog=await savedCatalog(dir,warnings);
      const targets=catalog.targets.filter(t=>t.site===site);
      const topics=catalog.topics?.filter(t=>t.site===site);
      if(!targets.length) warnings.push("目标词库未读到");
      return {targets,topics,asOf:targets.length?catalog.asOf:null,signals:catalog.signals};
    }
    const [catalog,drafts]=await Promise.all([savedCatalog(dir,warnings),readDrafts(join(dir,"drafts"),warnings)]);
    return {...catalog,drafts:[...drafts,...(catalog.drafts||[])]};
  }
  if (site==="rougecue.org" || site==="mochichatbot.com" || site==="jev-llm.com") {
    // The former growth dashboard deliberately excludes this site from
    // paid goals. Read existing memberships without opting it into capture.
    const members=await prisma.siteKeyword.findMany({
      where:{siteDomain:site,active:true,keyword:{active:true}},
      select:{keywordId:true,keyword:{select:{text:true}},topicId:true,topic:{select:{text:true}},targetUrls:true},
    });
    return {asOf:new Date().toISOString(),targets:members.map(row=>({
      site,keywordId:row.keywordId,keyword:row.keyword.text,topicId:row.topicId,topicName:row.topic?.text??null,
      country:null,language:null,languageStatus:"unknown",membership:"review",taskIds:[],plannedUrls:row.targetUrls,
      pageState:"planned",publishedUrls:[],rank:null,rankSource:null,checkedAt:null,rankUrl:null,
    }))};
  }
  // Match the dashboard query's publication filter. The snapshot already
  // applies its task deletion filter and the same stable chronological order.
  const dashboardHistory = history.then(({tasks,publications}) => ({
    tasks, publications: publications.filter(row => row.status === "published" || row.status === "verified"),
  }), () => loadGrowthDashboardHistory(false));
  if (site!=="flatkey.ai") {
    const workspace=await loadGrowthDashboardWorkspace(false,new Date(),site,undefined,activePlans,dashboardHistory);
    return {targets:[...workspace.targets,...workspace.opportunities],topics:workspace.topics,asOf:workspace.generatedAt};
  }
  const now=new Date();
  const inputs=timedRead("catalog-inputs",readKeywordCatalogInputs);
  const [base,hotspots]=await Promise.all([
    timedRead("catalog-workspace",()=>loadGrowthDashboardWorkspace(false,now,"flatkey.ai",undefined,activePlans,dashboardHistory,inputs)),
    timedRead("catalog-hotspots",()=>loadGrowthHotspotView(false,now,"weekly",history,activePlans,readCatalogStrategy(inputs))).catch(()=>null),
  ]);
  if (!hotspots) warnings.push("热点记录未读到");
  const project=(ranked:ApprovedCaptureRankedWord[]):Source=>{
    const workspace=catalogWorkspace(base,hotspots?.items||[],ranked);
    const all=new Map(base.targets.map(t=>[t.id,t]));
    // A ranked URL alone never admits a word to the assigned directory.
    for(const t of workspace.targets) {
      const original=all.get(t.id);
      all.set(t.id,{...t, publishedUrls:original?.publishedUrls||[], pageState:original?.pageState||"unmapped"});
    }
    return {targets:[...all.values()],topics:workspace.topics,asOf:workspace.generatedAt};
  };
  const withHistory=async()=>{
    const ranked=await keywordHistory();
    return ranked ? project(ranked) : null;
  };
  if(!canDeferHistory()){
    const full=await withHistory();
    if(full)return full;
    warnings.push("历史排名记录未读齐");
    return project([]);
  }
  return {...project([]),withHistory};
}
// The normal all-history snapshot contains only one Monday plan. Retrieve
// every plan's membership separately, without sending plan notes to clients.
async function readPreviewPlans(site:LibrarySite):Promise<Pick<Source,"plans"|"projection">> {
  const dir=process.env.SEO_WORKFLOW_PREVIEW_DIR||join(process.cwd(),".local","seo-workflow");
  if(!isAbsolute(dir))throw Error("invalid_preview");
  const load=async(name:string)=>readFile(join(dir,name),"utf8").then(raw=>JSON.parse(raw)).catch((e:NodeJS.ErrnoException)=>{
    if(e.code!=="ENOENT")throw e;
    return null;
  });
  const [workflow,projection]=await Promise.all([load("workflow.json"),load("plans.json")]);
  const rows:KeywordPlan[]=[];
  const extra:NonNullable<Source["projection"]>={tasks:[],publications:[]};
  const seenTasks=new Set<string>();
  if(site!=="flatkey.ai") {
    for(const publication of projection?.publications||[]) {
      if(publication.siteDomain===site) extra.publications.push(publication);
    }
  }
  for(const row of workflow?.records||[])if(row.kind==="plan")rows.push(row.record);
  for(const p of projection?.weeks||[]) {
    if(site!=="flatkey.ai") {
      for(const task of p.tasks||[]) {
        if(task.siteDomain!==site || seenTasks.has(task.id) || !p.taskIds?.includes(task.id))continue;
        seenTasks.add(task.id);
        extra.tasks.push(task);
      }
    }
    if(rows.some(row=>row.weekStart===p.weekStart))continue;
    rows.push({id:p.planId,status:p.planStatus,weekStart:p.weekStart,version:p.version,updatedAt:p.updatedAt,
      targets:{cadence:"growth",executionRange:{start:p.start,end:p.end}},taskIds:p.taskIds});
  }
  return {plans:rows,projection:extra};
}
async function readIntake(site: LibrarySite, rows?: ReturnType<typeof readKeywordWorkflowRows>) {
  if (rows) {
    return (await rows).filter(row=>row.kind===contentIntakeKind).map(row=>{
      const intake=row.payload as unknown as ContentIntake;
      if(row.siteDomain!==site || intake.site!==site || intake.id!==row.recordId)throw Error("content_intake_identity");
      return intake;
    });
  }
  const dir=process.env.SEO_WORKFLOW_PREVIEW_DIR||join(process.cwd(),".local","seo-workflow");
  if(!isAbsolute(dir))throw Error("invalid_preview");
  try {
    const intake:ContentIntake[]=JSON.parse(await readFile(join(dir,"content-intake.json"),"utf8"));
    return intake.filter(row=>row.site===site);
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==="ENOENT")return [];
    throw error;
  }
}
async function readDays(local:boolean, warnings:string[]):Promise<KeywordDay[]> {
  const today=shift(dashboardRange(1).end,1);
  let rows: {date:string;payload:unknown}[];
  if (local) {
    const dir=join(previewDir(),"days");
    const dated=(await readdir(dir)).filter(file=>file.endsWith(".json") && validDay(file.slice(0,-5)) && file.slice(0,-5)<today).sort().slice(-28);
    rows=await Promise.all(dated.map(async file=>({date:file.slice(0,-5),
      payload:await readFile(join(dir,file),"utf8").then(s=>JSON.parse(s)).catch(()=>null)})));
  } else {
    const saved=await prisma.$queryRaw<{date:string;payload:string}[]>`
      SELECT date, payload::text AS payload FROM "SeoAnalyticsDay"
      WHERE kind = ${KIND} AND complete AND date < ${today}
      ORDER BY date DESC LIMIT 28
    `;
    rows=saved.map(row=>({date:row.date,payload:JSON.parse(row.payload) as unknown}));
  }
  const usable:KeywordDay[]=[];
  for (const row of rows) {
    try {
      const day=validateDay(row.payload);
      if (day.date !== row.date) throw Error("date_mismatch");
      usable.push(day);
    } catch { warnings.push("有日期未通过 GSC 校验"); }
  }
  const end=usable.map(d=>d.date).sort().at(-1);
  if (!end) warnings.push("还没有 GSC 定稿记录");
  else if (end<shift(today,-3)) warnings.push("近期 GSC 数据待更新");
  return usable;
}
async function readPageDays(site:Exclude<LibrarySite,"flatkey.ai">,local:boolean,warnings:string[],global:boolean) {
  const countries=global?["all"] as const:GROWTH_COUNTRIES;
  const range=dashboardRange(28);
  const pageDays: NonNullable<Source["pageDays"]>=[];
  const kind="gsc-page-queries";
  if(local) {
    const markets=await Promise.allSettled(countries.map(country=>readAnalyticsEvidence(range,country,site,[kind])));
    for(const market of markets) {
      if(market.status==="rejected") { warnings.push("有日期未通过 GSC 校验"); continue; }
      for(const row of market.value)if(row.kind===kind && row.complete && (global ? !row.country : row.country))pageDays.push(row);
    }
  } else {
    const rows=await prisma.seoAnalyticsDay.findMany({
      where:{kind:{in:countries.map(country=>analyticsStorageKind(kind,country,site))},
        date:{gte:range.start,lte:range.end},complete:true},select:{kind:true,date:true,payload:true},
    });
    for(const record of rows) {
      const result=analyticsObservationSchema.safeParse(record.payload);
      const row=result.data;
      if(!row || row.kind!==kind || (global ? !!row.country : !row.country) || !row.complete || record.date!==row.date ||
          clusterDomainForProperty(row.property)!==site || analyticsStorageKind(kind,row.country??"all",site)!==record.kind) {
        warnings.push("有日期未通过 GSC 校验");
        continue;
      }
      pageDays.push(row);
    }
  }
  if(!pageDays.length)warnings.push("还没有 GSC 定稿记录");
  else if(!pageDays.some(row=>row.date>=shift(range.end,-2)))warnings.push("近期 GSC 数据待更新");
  return pageDays;
}
// The weekly view requires a source assignment. Raw GSC rows alone can never
// create one. Keep the full validated calendar, but only aggregate observations
// for words that can have a binding, including historical deliveries.
function assignedDays(days:KeywordDay[], source:Source, workflow?:Awaited<ReturnType<typeof loadWorkflowSnapshot>>) {
  const words=new Set(source.targets.map(t=>t.keyword));
  for(const row of source.intake??[]) if(row.primary) words.add(row.primary);
  for(const plan of source.keywordPlans??[])for(const row of plan.rows)words.add(row.keyword);
  for(const task of workflow?.tasks??[]) if(task.keyword) words.add(task.keyword);
  for(const publication of workflow?.publications??[]) if(publication.keyword) words.add(publication.keyword);
  for(const archive of workflow?.historicalImports??[])
    for(const publication of archive.publications) if(publication.keyword) words.add(publication.keyword);
  for(const week of workflow?.flatkeyWeeks??[])
    for(const slot of week.slots) if(slot.order?.keyword) words.add(slot.order.keyword);
  for(const draft of source.drafts??[]) words.add(draft.query);
  return days.map(day=>({...day,
    byProperty:{...day.byProperty,rows:day.byProperty.rows.filter(row=>words.has(row[1]))},
    byPage:{...day.byPage,rows:day.byPage.rows.filter(row=>words.has(row[2]))},
  }));
}

// The library's week menu and selected rows share one snapshot. Read only the
// most recent saved revision per week, using the same key order as readSignal.
async function readKeywordPlanReports() {
  const kind="SEO_OVERVIEW_V1_KEYWORD-PLAN";
  const rows=await prisma.$queryRaw<{id:string;periodStart:Date;payload:unknown}[]>`
    SELECT DISTINCT ON (payload->>'week') id, "periodStart", payload
    FROM "SeoReportVersion"
    WHERE "siteDomain"=${"flatkey.ai"} AND kind=${kind}
    ORDER BY payload->>'week', id DESC`;
  const reports:NonNullable<Source["keywordPlans"]>=[];
  for(const row of rows){
    const parsed=signalSchema.safeParse(row.payload);
    if(!parsed.success || parsed.data.channel!=="keyword-plan")continue;
    const report=parsed.data;
    const revision=Number(row.id.split(":").at(-1));
    if(row.periodStart.toISOString().slice(0,10)!==report.day || !Number.isSafeInteger(revision) ||
      revision<1 || row.id!==[kind,report.day,String(revision).padStart(10,"0")].join(":"))continue;
    reports.push(report);
  }
  return {reports,incomplete:reports.length!==rows.length};
}

async function readInputs(local:boolean,site:LibrarySite,global:boolean) {
  const warnings:string[]=[];
  // Hotspots and the keyword list must use the same all-history snapshot.
  const rows=local?undefined:readKeywordWorkflowRows(site);
  const history=timedRead("history",()=>loadWorkflowSnapshot({allHistory:true},local,rows));
  // Start the pointer chain before the catalog fans out on the single
  // serverless database connection.
  const knowledgeRead=site==="flatkey.ai"?timedRead("knowledge",()=>loadPanel("knowledge",local,keywordPanels)):null;
  const allPlans=rows?.then(records=>records.filter(row=>row.kind==="plan"),
    ()=>prisma.seoWorkflowRecord.findMany({where:{kind:"plan"},select:{recordId:true,status:true,payload:true}}));
  // The catalog and hotspots need only active plans. An unavailable history
  // must still allow their original, narrower read and a partial result.
  const activePlans=site==="flatkey.ai"||site==="rackrate.org"||site==="modelfit.cc"
    ? allPlans?.then(rows=>rows.filter(row=>row.status==="scheduled"||row.status==="reviewed"),()=>loadDashboardPlans())
    : undefined;
  const [catalog,workflow,days,plans,knowledge,intake,selections]=await Promise.allSettled([
    timedRead("catalog",()=>readCatalog(site,local,warnings,history,activePlans)),history,
    timedRead("days",async()=>site==="flatkey.ai"
      ? {propertyDays:await readDays(local,warnings),pageDays:[]}
      : {propertyDays:[],pageDays:await readPageDays(site,local,warnings,global)}),
    allPlans?allPlans.then(rows=>({plans:rows.map(row=>row.payload as unknown as KeywordPlan)})):timedRead("plans",()=>readPreviewPlans(site)),
    knowledgeRead,
    readIntake(site,rows),
    !local && site==="flatkey.ai" ? timedRead("keyword-plan",readKeywordPlanReports) : null,
  ]);
  if (catalog.status==="rejected") warnings.push("目标词库未读到");
  if (workflow.status==="rejected") warnings.push("任务与交付记录未读到");
  if (plans.status==="rejected") warnings.push("任务与交付记录未读到");
  if (days.status==="rejected") warnings.push("GSC 数据未读到");
  if (catalog.status==="rejected" && workflow.status==="rejected" && days.status==="rejected") throw Error("unavailable");
  const source:Catalog=catalog.status==="fulfilled"?catalog.value:{targets:[],asOf:null};
  source.site=site;
  if(selections.status==="fulfilled" && selections.value)source.keywordPlans=selections.value.reports;
  if(selections.status==="rejected" || selections.value?.incomplete)warnings.push("关键词排期暂时无法读取");
  if(intake.status==="fulfilled")source.intake=intake.value;
  else warnings.push("任务与交付记录未读到");
  if(knowledge.status==="fulfilled")source.knowledge=knowledge.value;
  else warnings.push("任务与交付记录未读到");
  if(plans.status==="fulfilled" && plans.value.plans?.length)Object.assign(source,plans.value);
  if(days.status==="fulfilled")source.pageDays=days.value.pageDays;
  const records=workflow.status==="fulfilled"?workflow.value:undefined;
  const propertyDays=days.status==="fulfilled"?days.value.propertyDays:[];
  return {source,records,propertyDays,warnings:[...new Set(warnings)]};
}

// A single authenticated snapshot serves both projections. Switching to all
// search terms reuses the same validated dates instead of querying them again.
type Snapshot = {
  at:number;
  revision?:string;
  inputs:ReturnType<typeof readInputs>;
  history?:ReturnType<NonNullable<Catalog["withHistory"]>>;
  assigned?:Promise<Library>;
  list?:Promise<Library>;
  full?:Promise<Library>;
};
const cache = new Map<string,Snapshot>();
const flatkeyKey=JSON.stringify(["flatkey.ai",false,"database"]);

// The post-render status read and a detail opened during it can share the
// same promise. Never include the archive or its evidence in the status API.
export async function keywordHistoryComplete() {
  const snapshot=cache.get(flatkeyKey);
  if(snapshot && Date.now()-snapshot.at<60_000){
    const {source}=await snapshot.inputs;
    if(source.withHistory)return !!(await (snapshot.history??=source.withHistory()));
  }
  return !!(await keywordHistory());
}

export function loadKeywordLibrary(local:boolean,site:LibrarySite="flatkey.ai",global=false,assigned=false,revision?:string,listOnly=false) {
  const key=JSON.stringify(local ? [site,global,previewDir(),process.env.SEO_WORKFLOW_PREVIEW_DIR,
    process.env.SEO_PLATFORM_PREVIEW_DIR,process.env.SEO_KNOWLEDGE_SNAPSHOT,analyticsDirectory()] : [site,global,"database"]);
  const now=Date.now();
  let saved=cache.get(key);
  if (!saved || now-saved.at>=60_000 || revision && saved.revision!==revision) {
    saved={at:now,inputs:readInputs(local,site,global),revision};
    cache.set(key,saved);
  }
  const scope=assigned && site==="flatkey.ai" ? listOnly ? "list" : "assigned" : "full";
  if (saved[scope]) return saved[scope];
  const snapshot=saved;
  const value=snapshot.inputs.then(async({source,records,propertyDays,warnings})=>{
    let catalog:Source=source;
    if(source.withHistory && scope!=="list"){
      const historical=await (snapshot.history??=source.withHistory());
      if(historical)catalog={...source,...historical};
      else warnings=[...warnings,"历史排名记录未读齐"];
    }
    const days=scope==="full"?propertyDays:assignedDays(propertyDays,catalog,records);
    const result=await timedRead("assemble",async()=>buildLibrary(days,catalog,records,warnings,local));
    return scope==="list" && source.withHistory ? {...result,historyDeferred:true} : result;
  });
  saved[scope]=value;
  void value.catch(()=>{if(cache.get(key)===saved)cache.delete(key);});
  return value;
}
