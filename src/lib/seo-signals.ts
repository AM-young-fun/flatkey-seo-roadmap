import { createHash } from "node:crypto";
import { z } from "zod";

// Self-contained so the local stdio client and the authenticated collector use identical canonical bytes.
const date = z.iso.date();
const count = z.int().nonnegative().max(1_000_000_000);
const score = z.number().min(0).max(100);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().min(1).max(300).regex(/^[^<>@\p{Cc}\p{Cf}]+$/u).refine(s => Boolean(s.trim()));
const today = (d:Date) => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(d);
const offset = (day:string,n:number) => new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const base = {day:date, observedAt:z.iso.datetime(), source:hash, site:z.literal("flatkey.ai"), releaseAllowed:z.literal(false)};
const platform = z.strictObject({label:text,prompts:count,pages:count,pausedLabel:z.boolean()});
const organicRow=z.strictObject({keyword:text,country:z.string().regex(/^[A-Z]{2}$/),rank:z.int().min(1).max(100),
  url:z.string().max(1000).url().regex(/^https:\/\/flatkey\.ai\//),updated:text});
const ahrefs = z.strictObject({...base,channel:z.literal("ahrefs"),urUrl:z.literal("https://flatkey.ai/"),overviewObservedAt:z.iso.datetime().optional(),
  rankings:z.array(organicRow).max(400).optional(),
  metrics:z.strictObject({dr:score,ur:score,backlinks:count,referringDomains:count,organicTraffic:count,organicKeywords:count,top3OrganicKeywords:count}),
  visibility:z.strictObject({prompts:count,pages:count,platforms:z.array(platform).max(20)})})
  .refine(r=>(!r.overviewObservedAt||Date.parse(r.overviewObservedAt)<=Date.parse(r.observedAt)&&today(new Date(r.overviewObservedAt))===r.day)&&
    r.metrics.referringDomains<=r.metrics.backlinks && r.metrics.top3OrganicKeywords<=r.metrics.organicKeywords &&
    (!r.rankings || (new Set(r.rankings.map(t=>t.keyword)).size===r.metrics.organicKeywords &&
      new Set(r.rankings.filter(t=>t.rank<=3).map(t=>t.keyword)).size===r.metrics.top3OrganicKeywords &&
      new Set(r.rankings.map(t=>t.country+"|"+t.keyword)).size===r.rankings.length)) &&
    new Set(r.visibility.platforms.map(p=>p.label)).size===r.visibility.platforms.length);
// The original three projects have independent, verified Ahrefs scopes.
export const ahrefsProjects = {
  "rackrate.org":"10529937", "modelfit.cc":"10529899", "rougecue.org":"10976889"
} as const;
export const childSite = z.enum(["rackrate.org","modelfit.cc","rougecue.org"]);
const siteAhrefs = z.strictObject({...base,channel:z.literal("site-ahrefs"),site:childSite,
  projectId:z.string().regex(/^\d+$/), scope:z.literal("subdomains"),
  metrics:z.strictObject({dr:score,ur:score,backlinks:count,referringDomains:count,
    organicTraffic:count,organicKeywords:count,top3OrganicKeywords:count}),
  breakdown:z.strictObject({followLinks:count,nonfollowLinks:count,followDomains:count,nonfollowDomains:count}),
  visibility:z.strictObject({prompts:count,pages:count})
}).refine(r=>ahrefsProjects[r.site]===r.projectId &&
  r.metrics.referringDomains<=r.metrics.backlinks && r.metrics.top3OrganicKeywords<=r.metrics.organicKeywords &&
  r.breakdown.followLinks+r.breakdown.nonfollowLinks===r.metrics.backlinks &&
  r.breakdown.followDomains+r.breakdown.nonfollowDomains===r.metrics.referringDomains &&
  r.breakdown.followDomains<=r.breakdown.followLinks && r.breakdown.nonfollowDomains<=r.breakdown.nonfollowLinks);
const official = new Set(["www.anthropic.com","anthropic.com","ai.google.dev","aistudio.google.com","blog.google","deepmind.google",
  "developers.googleblog.com","openai.com","developers.openai.com","platform.openai.com","api-docs.deepseek.com","x.ai",
  "docs.grok.com","docs.x.ai","www.minimax.io","qwenlm.github.io","mistral.ai","z.ai","www.kimi.com","docs.mistral.ai"]);
const url = z.url({protocol:/^https$/}).max(450).refine(s=>{
  const u=new URL(s);
  return !u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.href===s&&u.pathname!=="/"&&official.has(u.hostname);
});
const topic = z.strictObject({title:text,date,sourceUrl:url,sourceHash:hash});
const topics = z.strictObject({...base,channel:z.literal("topics"),items:z.array(topic).min(1).max(30)})
  .refine(r=>r.items.every(i=>i.date>=offset(r.day,-6)&&i.date<=r.day) &&
    new Set(r.items.map(i=>i.title.toLowerCase())).size===r.items.length);
const comparison = z.strictObject({intent:text,titleSnippet:text,structure:text,internalLinks:text,technical:text});
const publicResult=z.url({protocol:/^https$/}).max(500).refine(value=>{
  const u=new URL(value);
  return value===u.href&&!u.port&&!u.username&&!u.password&&!u.hash&&
    /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(u.hostname)&&!/\.(local|internal|localhost)$/.test(u.hostname)&&
    (!u.search||(u.hostname==="www.youtube.com"&&u.pathname==="/watch"&&/^\?v=[a-zA-Z0-9_-]{11}$/.test(u.search)));
});
const result = z.strictObject({rank:z.int().min(1).max(10),url:publicResult,bodyVerified:z.boolean(),angle:text});
const pair = z.strictObject({
  path:z.string().max(320).regex(/^\/(?:(?:es|pt)\/)?(?:blog|models|tools)\/[a-zA-Z0-9_~-]+(?:\/[a-zA-Z0-9_~-]+)*$|^\/ja\/blog\/[a-z0-9][a-z0-9_-]*$/),
  query:text.refine(s=>!/(?:https?:\/\/|(?:\d[\s-]*){9,}|\b(?:sk|pk)-[a-z0-9_-]{10,})/i.test(s)),country:z.string().regex(/^[A-Z]{2}$/),
  queryLanguage:text,impressions:count.min(100),clicks:count,position:z.number().min(1).max(10),visits:count.nullable(),
  pairVerified:z.boolean(),finalityConfirmed:z.boolean(),validThrough:z.iso.datetime().nullable(),comparison,
  hypotheses:z.array(text).max(10),gaps:z.array(text).max(12),results:z.array(result).max(10)
}).refine(r=>(r.clicks/r.impressions<(r.position<=3 ? .03 : r.position<=5 ? .02 : .01) ||
  r.impressions>=1000 && r.clicks/r.impressions<.015) &&
  r.results.every((v,i)=>v.rank===i+1)&&new Set(r.results.map(v=>v.url)).size===r.results.length &&
  (r.country==="JP" ? r.path.startsWith("/ja/") && ["ja","ja-JP"].includes(r.queryLanguage) :
    !r.path.startsWith("/ja/") && !["ja","ja-JP"].includes(r.queryLanguage)));
const ctr = z.strictObject({...base,channel:z.literal("ctr"),start:date,end:date,items:z.array(pair).min(1).max(60)})
  .refine(r=>r.start===offset(r.end,-27)&&r.end<r.day&&r.end>=offset(r.day,-7)&&
    new Set(r.items.map(t=>JSON.stringify([t.path,t.query,t.country]))).size===r.items.length);
const registrationPeriod=z.strictObject({start:date,end:date,registrations:count,organicRegistrations:count,
  allSource:hash,organicSource:hash}).refine(p=>p.organicRegistrations<=p.registrations);
const registration=z.strictObject({...base,channel:z.literal("registration"),property:z.literal("541304395"),
  timezone:z.literal("America/Los_Angeles"),registrationScope:z.literal("property-distinct-first-user-v1"),
  event:z.literal("sign_up_success"),metric:z.literal("totalUsers"),periods:z.tuple([registrationPeriod,registrationPeriod])
}).refine(r=>{
  // Freeze at the scheduled 11:00 Beijing slot, even for an afternoon recovery.
  const end=offset(r.day,-2),start=offset(end,-((new Date(end).getUTCDay()+2)%7));
  return r.periods.every((p,i)=>p.start===offset(start,-7*i)&&p.end===offset(end,-7*i))&&
    new Set(r.periods.flatMap(p=>[p.allSource,p.organicSource])).size===4;
});

// Keep channel addresses, publisher records and evidence files in the private
// collector. The internal dashboard only accepts per-site grouped counts.
export const channelGroups = {
  ready:["verified"], completed:["live"],
  pending:["evidence","account","expired","submitted","existing","safety","blocked","ambiguous"],
  excluded:["fee","exchange","unavailable","product"],
} as const;
const domains = ["rackrate.org","modelfit.cc","rougecue.org"] as const;
const day = date;

const group = z.strictObject({
  state:z.enum(["ready","pending","excluded","completed"]),
  reason:z.enum([...channelGroups.ready,...channelGroups.pending,...channelGroups.excluded,...channelGroups.completed]),
  count:count.positive(), lastObserved:day.nullable(), undated:count,
}).refine(g=>(channelGroups[g.state] as readonly string[]).includes(g.reason) &&
  g.undated<=g.count && (g.lastObserved===null)===(g.undated===g.count));
const site = z.strictObject({
  siteDomain:z.enum(domains), total:count.positive(), ready:count, pending:count, excluded:count, completed:count,
  groups:z.array(group).min(1).max(20),
}).refine(s=>new Set(s.groups.map(g=>g.reason)).size===s.groups.length &&
  s.total===s.ready+s.pending+s.excluded+s.completed &&
  (Object.keys(channelGroups) as (keyof typeof channelGroups)[]).every(state=>
    s[state]===s.groups.filter(g=>g.state===state).reduce((sum,g)=>sum+g.count,0)) &&
  s.groups.every(g=>g.state!=="ready" || g.undated===0) &&
  s.groups.every(g=>g.reason!=="safety" || s.siteDomain==="rougecue.org"));
export const coldStart = z.strictObject({
  schema:z.literal("cluster-cold-start-v1"), day, checkedAt:z.iso.datetime(),
  mode:z.enum(["daily","preview"]), status:z.enum(["verified","partial"]),
  sites:z.array(site).length(3), releaseAllowed:z.literal(false), sendAllowed:z.literal(false), paidRequests:z.literal(0),
}).refine(c=>new Set(c.sites.map(s=>s.siteDomain)).size===3 &&
  c.sites.every(s=>s.total===c.sites[0].total && (c.status==="verified" || s.ready===0) &&
    s.groups.every(g=>!g.lastObserved || g.lastObserved<=c.day)) &&
  today(new Date(c.checkedAt))===c.day &&
  (c.mode==="preview" || Date.parse(c.checkedAt)>=Date.parse(c.day+"T11:00:00+08:00")));

export type ClusterColdStart = z.infer<typeof coldStart>;

// A manual read is a separate, aggregate-only view. It cannot claim the daily lease.
const coldReview=z.strictObject({...base,channel:z.literal("cold-start"),collection:hash,review:coldStart})
  .refine(r=>r.review.mode==="preview"&&r.review.status==="verified"&&r.review.day===r.day&&
    r.review.checkedAt===r.observedAt&&r.collection!==r.source);

// Verification day is distinct from the archived pre-launch observation.
// Retain only aggregates. A referral counter never identifies a conversion.
const measure=count.nullable();
const archivedSite=z.strictObject({
  siteDomain:z.enum(domains),phase:z.literal("before-readback"),readbackDay:date,firstFullDay:date,
  links:count,taggedLinks:count,outboundClicks:measure,taggedSessions:measure,referralSessions:measure,
  baseline:z.strictObject({
    sessions:measure,organicSessions:measure,pageViews:measure,clicks:measure,impressions:measure,
    position:z.number().positive().max(100000).nullable(),indexSample:measure,indexPass:measure,rankedTargets:measure,top10:measure,
  }),
}).refine(r=>{
  const b=r.baseline;
  const within=(a:number|null,t:number|null)=>a===null||t!==null&&a<=t;
  return r.taggedLinks<=r.links&&r.firstFullDay>r.readbackDay&&within(b.organicSessions,b.sessions)&&
    within(b.clicks,b.impressions)&&within(b.indexPass,b.indexSample)&&within(b.top10,b.rankedTargets)&&
    (b.position===null||!!b.impressions);
});
const clusterBaseline=z.strictObject({...base,channel:z.literal("cluster-baseline"),
  window:z.strictObject({start:date,end:date,cutoff:date,asOf:date}),acceptance:hash,projection:hash,
  rows:z.array(archivedSite).length(3)
}).refine(r=>{
  const w=r.window;
  return w.end===offset(w.start,27)&&w.end<=w.cutoff&&w.cutoff<w.asOf&&w.asOf<=r.day&&
    new Set([r.source,r.acceptance,r.projection]).size===3&&new Set(r.rows.map(s=>s.siteDomain)).size===3&&
    r.rows.every(s=>s.readbackDay>w.end&&s.readbackDay<=w.asOf);
});

// This channel is display-only. Its date follows the actual LA close at
// collection time, independently of the fixed daily job and its history.
const observedSite=z.enum(["flatkey.ai","jev-llm.com","mochichatbot.com","modelfit.cc","rackrate.org","rougecue.org"]);
const capture={source:hash,at:z.iso.datetime()};
const gscDay=z.strictObject({...capture,site:observedSite,clicks:count.nullable(),impressions:count.nullable(),
  position:z.number().positive().max(100000).nullable()}).refine(x=>x.impressions===null ?
    x.clicks===null&&x.position===null : x.impressions>0&&x.clicks!==null&&x.clicks<=x.impressions&&x.position!==null);
const gaDay=z.strictObject({...capture,site:observedSite,start:date,end:date,
  kind:z.enum(["organicSessions","totalSessions","registrations","organicRegistrations","users","registeredUsers","payers","purchaseEvents","purchaseAmount"]),
  value:z.number().finite().nonnegative().max(1e9).nullable(),freshness:z.enum(["intraday","observed","empty"]),
  sameBytesEvidence:z.strictObject({firstUser:hash,session:hash}).optional()})
  .refine(r=>r.value===null?r.freshness==="empty":r.freshness!=="empty"&&(r.kind==="purchaseAmount"||Number.isInteger(r.value)));
const gscRange=z.strictObject({...capture,days:z.array(z.strictObject({date,clicks:count,impressions:count})
  .refine(v=>v.clicks<=v.impressions)).length(7)});
const laDate=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"});
const gaKey=(r:z.infer<typeof gaDay>)=>[r.site,r.start,r.end,r.kind].join("/");
const fridayOf=(end:string)=>offset(end,-((new Date(end).getUTCDay()+2)%7));
const sessionUser=(kind:z.infer<typeof gaDay>["kind"])=>kind==="users"||kind==="registeredUsers";
const landingPath=z.string().max(220).regex(/^\/(?:(?:en|es|pt|ja|ko|de|fr|ru|zh|id|vi)(?:\/|$))?(?:(?:blog|tools|prompts|models|compute|pricing|providers|docs|collections|compare|use-cases|error-library|rankings)(?:\/[a-z0-9_-]+){0,3}|[a-z0-9-]+-api)?$/)
  .refine(v=>!/(?:[0-9]{9,}|[0-9a-f]{20,}|[a-z0-9]{32,}|(?:sk|pk|fk-ak)-[\w-]{8,}|\/\/(?:.|$)|\/(?:user|users|oauth|private|token|account|dashboard|session|profile|reset|invite|checkout|password|callback|workspace|settings|logout)(?:\/|$))/.test(v));
const landingRows=z.strictObject({...capture,rows:count.positive(),sessions:count,visibleSum:count,
  items:z.array(z.strictObject({path:landingPath,sessions:count.positive()})).min(1).max(20)})
  .refine(r=>r.rows>=r.items.length&&new Set(r.items.map(p=>p.path)).size===r.items.length&&
    r.items.reduce((s,t)=>s+t.sessions,0)<=r.visibleSum&&r.items.every((x,i)=>i===0||r.items[i-1].sessions>=x.sessions));
const overview=z.strictObject({...base,channel:z.literal("overview"),status:z.literal("preliminary"),cutoff:date,
  gsc:z.array(gscDay).length(6),ga4:z.array(gaDay).max(32),week:gscRange.nullable(),landing:landingRows.optional()}).refine(r=>{
  const all=[...r.gsc,...r.ga4,...(r.week?[r.week]:[]),...(r.landing?[r.landing]:[])];
  const end=r.cutoff,prior=offset(end,-7);
  const main=r.gsc.find(x=>x.site==="flatkey.ai"),last=r.week?.days.at(-1);
  if(offset(laDate.format(new Date(r.observedAt)),-1)!==end ||
     !all.every(x=>Date.parse(x.at)<=Date.parse(r.observedAt)&&laDate.format(new Date(x.at))>end)||
     new Set(r.gsc.map(x=>x.site)).size!==6||!r.gsc.some(x=>x.impressions!==null)||
     new Set(r.ga4.map(gaKey)).size!==r.ga4.length ||
     new Set([...r.gsc,...(r.week?[r.week]:[])].map(x=>x.source)).size!==6+Number(!!r.week)||
     r.ga4.some(x=>r.gsc.some(y=>x.source===y.source)||x.source===r.week?.source)||
     (r.week && (!r.week.days.every((d,i)=>d.date===offset(end,i-6))||last?.clicks!==main?.clicks||last?.impressions!==main?.impressions)))return false;
  const evidence=new Set([r.source,...all.map(x=>x.source)]);
  for(const source of new Set(r.ga4.map(x=>x.source))){
    const group=r.ga4.filter(x=>x.source===source);
    const x=group.find(row=>row.sameBytesEvidence);
    if(x?.sameBytesEvidence){
      // GA4 omits acquisition filters in CSV. Require two separately verified
      // browser receipts when distinct reports happen to be byte-identical.
      const first=group.find(y=>y.kind==="organicRegistrations"&&!y.sameBytesEvidence);
      if(group.length!==2||!first||x.kind!=="registeredUsers"||x.site!=="flatkey.ai"||
        x.start!==fridayOf(x.end)||x.start!==first.start||x.end!==first.end||x.site!==first.site||
        x.freshness!=="observed"||first.freshness!=="observed"||x.value==null||x.value!==first.value||
        Date.parse(x.at)===Date.parse(first.at))return false;
      for(const proof of Object.values(x.sameBytesEvidence)){
        if(evidence.has(proof))return false;
        evidence.add(proof);
      }
    }else if(group.length>1&&!group.every(y=>["payers","purchaseAmount","purchaseEvents"].includes(y.kind)&&
      y.site===group[0].site&&y.start===group[0].start&&y.end===group[0].end&&y.at===group[0].at))return false;
  }
  if(r.landing&&(!r.ga4.some(x=>x.site==="flatkey.ai"&&x.kind==="organicSessions"&&x.start===offset(end,-6)&&
    x.end===end&&x.value===r.landing?.sessions)||all.some(x=>x!==r.landing&&x.source===r.landing?.source)))return false;
  return r.ga4.every(x=>{
    const session=x.kind==="organicSessions"||x.kind==="totalSessions";
    const reg=x.kind==="registrations"||x.kind==="organicRegistrations";
    if(x.site!=="flatkey.ai" && !(x.kind==="organicSessions"&&x.start===end&&x.end===end))return false;
    if(![end,prior].includes(x.end))return false;
    const matched=x.start===fridayOf(x.end);
    // Rolling seven-day performance and Friday-to-cutoff evidence may coincide.
    // A single native export serves both when they have exactly the same dates.
    if(reg ? !matched : x.start!==offset(x.end,-6)&&!(session&&x.start===end&&x.end===end)
        &&!(sessionUser(x.kind)&&matched&&x.freshness!=="intraday"))return false;
    const bound={organicSessions:"totalSessions",organicRegistrations:"registrations",registeredUsers:"users"} as Record<string,string>;
    const other=r.ga4.find(y=>y.site===x.site&&y.start===x.start&&y.end===x.end&&y.kind===bound[x.kind]);
    return x.value===null||other?.value==null||x.value<=other.value;
  });
});
export type BrowserOverview=z.infer<typeof overview>;

function retainOverview(old:BrowserOverview,next:BrowserOverview){
  // A newer export may reflect an intraday revision. Never silently change
  // the interpretation of a pinned export or erase a captured measurement.
  const retains=(before:{source:string;at:string},after?:{source:string;at:string}|null)=>
    !!after&&(before.source===after.source ? JSON.stringify(before)===JSON.stringify(after) :
      Date.parse(after.at)>Date.parse(before.at));
  if(old.cutoff!==next.cutoff){
    // The existing 11:00 Beijing snapshot can precede LA midnight. The next
    // version uses a different closed day and wholly new native reports.
    const exportsOf=(v:BrowserOverview)=>[...v.gsc,...v.ga4,...(v.week?[v.week]:[]),...(v.landing?[v.landing]:[])].map(x=>x.source);
    const previous=new Set(exportsOf(old));
    if(next.cutoff!==offset(old.cutoff,1)||exportsOf(next).some(h=>previous.has(h)))throw Error("source_conflict");
    return;
  }
  if((old.week&&!retains(old.week,next.week)) || (old.landing&&!retains(old.landing,next.landing)) ||
     old.gsc.some(x=>{const y=next.gsc.find(v=>v.site===x.site);
       return !retains(x,y)||(x.clicks!==null&&y?.clicks==null);}) ||
     old.ga4.some(x=>{const y=next.ga4.find(v=>gaKey(v)===gaKey(x));
       return !retains(x,y)||(x.value!==null&&y?.value==null);}))throw Error("source_conflict");
}
function sessionPeriods(report:BrowserOverview) {
  const rows=report.ga4.filter(x=>x.site==="flatkey.ai"&&sessionUser(x.kind)&&x.start===fridayOf(x.end)
    &&x.freshness!=="intraday");
  if(!rows.length)return null;
  return [report.cutoff,offset(report.cutoff,-7)].map(end=>{
    const start=fridayOf(end);
    const value=(kind:"users"|"registeredUsers")=>rows.find(x=>x.start===start&&x.end===end&&x.kind===kind)?.value??null;
    const users=value("users"),registrations=value("registeredUsers");
    const rate=users!==null&&users>0&&registrations!==null?registrations/users:null;
    return {start,end,users,registrations,rate};
  });
}
export function overviewForDisplay(record:SignalRecord|null,closed:string){
  const r=record?.report;
  if(r?.channel!=="overview"||r.cutoff!==closed)return null;
  // Neither browser URLs nor private evidence locations belong in the UI.
  return {cutoff:r.cutoff,at:r.observedAt,status:r.status,
    gsc:r.gsc.map(({site,clicks,impressions,position})=>({site,clicks,impressions,position})),
    ga4:r.ga4.map(({site,start,end,kind,value,freshness})=>({site,start,end,kind,value,freshness})),
    landing:r.landing?{items:r.landing.items,rows:r.landing.rows,sessions:r.landing.sessions,visibleSum:r.landing.visibleSum}:null,
    sessionPeriods:sessionPeriods(r),week:r.week?.days??null};
}
export type BrowserOverviewView=NonNullable<ReturnType<typeof overviewForDisplay>>;

// The storage day identifies the original collector. Both statistical dates
// and exact UTC boundaries belong to Los Angeles, including 23/25-hour days.
const zone = "America/Los_Angeles";
const midnight = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hour: "2-digit", minute: "2-digit",
  second: "2-digit", hourCycle: "h23" });
function boundary(at:string, day:string) {
  const d = new Date(at);
  return Number.isFinite(+d) && !d.getUTCMilliseconds() && laDate.format(d)===day && midnight.format(d)==="00:00:00";
}
const observedQuality=z.enum(["observed","intraday"]);
const breakdown=z.strictObject({home:count,other:count,blog:count,tool:count,nonPublic:count,gpu:count,
  gpuContent:count,prompt:count,promptContent:count,api:count,apiContent:count,unassigned:count,unclassified:count});
const moduleLanding=z.strictObject({...capture,freshness:observedQuality,rows:count.positive(),sessions:count,
  visibleSum:count,residual:z.int(),buckets:breakdown}).refine(r=>r.sessions-r.visibleSum===r.residual &&
    Object.values(r.buckets).reduce((a,b)=>a+b,0)===r.visibleSum);
const purchase=z.strictObject({...capture,freshness:observedQuality,currency:z.literal("USD"),
  payers:count,events:count.positive(),micros:z.int().nonnegative()}).refine(p=>p.payers<=p.events);
const otherSite=z.enum(["jev-llm.com","mochichatbot.com","modelfit.cc","rackrate.org","rougecue.org"]);
const alignedPeer=z.strictObject({
  site:otherSite,sessions:count.nullable(),source:hash.nullable(),at:z.iso.datetime().nullable(),
  sourceTimezone:z.enum(["America/Los_Angeles","Asia/Shanghai"]),
  method:z.enum(["native_scalar","source_hour_filter_scalar"]).nullable(),
  freshness:z.enum(["observed","intraday","empty"]).nullable(),
  reason:z.enum(["missing_aligned_window","empty_export_unknown"]).nullable()
}).refine(p=>{
  if((p.site==="modelfit.cc"||p.site==="rackrate.org")!==(p.sourceTimezone==="Asia/Shanghai"))return false;
  if(p.method===null)return p.reason==="missing_aligned_window"&&p.sessions===null&&p.source===null&&p.at===null&&p.freshness===null;
  return !!p.source && !!p.at && (p.method==="native_scalar" ? p.sourceTimezone===zone : p.sourceTimezone==="Asia/Shanghai") &&
    (p.sessions===null ? p.freshness==="empty"&&p.reason==="empty_export_unknown" :
      p.reason===null && (p.freshness==="observed"||p.freshness==="intraday"));
});
const trafficWindow=z.strictObject({start:date,end:date,intervalStart:z.iso.datetime(),intervalEnd:z.iso.datetime(),
  landing:moduleLanding.nullable(),peers:z.array(alignedPeer).length(5),organic:purchase.nullable(),all:purchase.nullable()})
  .refine(w=>new Set(w.peers.map(p=>p.site)).size===5 && Number.isFinite(Date.parse(w.end)) && boundary(w.intervalStart,w.start) && boundary(w.intervalEnd,offset(w.end,1)) &&
    (!w.organic||!w.all||w.organic.events<=w.all.events&&w.organic.payers<=w.all.payers&&w.organic.micros<=w.all.micros));
const moduleTraffic=z.strictObject({...base,channel:z.literal("module-traffic"),reportingZone:z.literal(zone),
  cutoff:date,scope:z.literal("ga4-organic-landing-purchase-v1"),windows:z.array(trafficWindow).min(1).max(3)})
  .refine(r=>{
    if(!Number.isFinite(Date.parse(r.observedAt))||!Number.isFinite(Date.parse(r.cutoff))||offset(laDate.format(new Date(r.observedAt)),-1)!==r.cutoff)return false;
    const seen=new Set<string>();
    for(const [i,w] of r.windows.entries()){
      if(w.end!==offset(r.cutoff,i===1?-7:0)||w.start!==offset(w.end,i===2?0:-6))return false;
      for(const v of [w.organic,w.all,w.landing,...w.peers]){
        if(!v?.source)continue;
        if(!v.at||Date.parse(v.at)>Date.parse(r.observedAt)||Date.parse(v.at)<Date.parse(w.intervalEnd)||
          seen.has(v.source)||v.source===r.source)return false;
        seen.add(v.source);
      }
    }
    return seen.size>0;
  });
export type TrafficObservation=z.infer<typeof moduleTraffic>;
function retainTraffic(old:TrafficObservation,next:TrafficObservation){
  if(old.cutoff!==next.cutoff){
    if(next.cutoff<=old.cutoff)throw Error("source_conflict");
    return;
  }
  const keep=(a:{source:string|null;at:string|null;freshness:string|null}|null,
              b:{source:string|null;at:string|null;freshness:string|null}|null|undefined)=>{
    if(!a?.source)return;
    if(!b?.source||!a.at||!b.at||Date.parse(b.at)<Date.parse(a.at)||
       (a.freshness==="observed"&&b.freshness!=="observed")||(a.freshness!=="empty"&&b.freshness==="empty")||
       (a.source===b.source&&JSON.stringify({...a,at:null,freshness:null})!==JSON.stringify({...b,at:null,freshness:null}))||
       (a.source!==b.source&&Date.parse(b.at)===Date.parse(a.at)))throw Error("source_conflict");
  };
  for(const [i,w] of old.windows.entries()){
    const n=next.windows[i];
    for(const key of ["organic","all","landing"] as const)keep(w[key],n?.[key]);
    for(const p of w.peers)keep(p,n?.peers.find(r=>r.site===p.site));
  }
}

// No user or session identifier, URL, query, arbitrary action name or CTA revenue
// may enter the display store. GA4 outcomes and Clarity sessions are independent.
const exactEntry = z.enum(["root","pt","br","chinaApi","models","pricing","compute","prompts","blog","playground"]);
const candidate = z.enum(["ambiguous","publicCandidate"]);
const pathModule = z.strictObject({
  group:z.enum(["home","other","gpu","prompt","api","blog","tool","unclassified","ambiguous","otherCandidate","unknown"]),
  events:count.positive(),micros:z.int().nonnegative(),
});
const pathCount = z.strictObject({events:count.positive(),excluded:count,
  buckets:z.strictObject({ambiguous:count,publicCandidate:count,otherCandidate:count,unknown:count}),
  modules:z.array(pathModule).min(1).max(11).optional(),
  examples:z.array(z.strictObject({route:exactEntry,candidate,events:count.positive()})).max(10)
}).refine(p=>Object.values(p.buckets).reduce((a,b)=>a+b,0)===p.events &&
  new Set(p.examples.map(r=>r.route)).size===p.examples.length &&
  (!p.modules || (new Set(p.modules.map(m=>m.group)).size===p.modules.length &&
    p.modules.every((m,i,a)=>i===0 || a[i-1].group<m.group) &&
    p.modules.reduce((n,m)=>n+m.events,0)===p.events &&
    (["ambiguous","otherCandidate","unknown"] as const).every(k=>
      (p.modules?.find(m=>m.group===k)?.events??0)===p.buckets[k]))) &&
  candidate.options.every(k=>p.examples.filter(r=>r.candidate===k).reduce((n,r)=>n+r.events,0)<=p.buckets[k]));
const activity = {events:count.positive(),users:count};
const outcome = z.strictObject({...activity,micros:z.int().nonnegative(),paths:pathCount.nullable()})
  .refine(r=>r.users<=r.events && (!r.paths||r.paths.events+r.paths.excluded===r.events) &&
    (!r.paths?.modules || r.paths.modules.reduce((n,m)=>n+m.micros,0)===r.micros));
const behaviorWeek = z.strictObject({start:date,end:date,signup:outcome.nullable(),purchase:outcome.nullable()})
  .refine(w=>(!w.signup||w.signup.micros===0) && !w.purchase?.paths?.excluded);
const entryPositions = z.strictObject({events:count.positive(),missing:count}).refine(r=>r.missing<=r.events);
const stepEntry = z.strictObject({...activity,entry:z.enum(["signup_prompt","offer_link","return_prompt","workbench","page_prompt","unknown"])})
  .refine(e=>e.users<=e.events);
const checkoutStep = z.strictObject({...activity,step:z.enum(["review_opened","payment_form_opened","pay_clicked","pay_failed","paid_shown"]),
  entries:z.array(stepEntry).min(1).max(6).nullable()}).refine(step=>{
    const items=step.entries;
    return step.users<=step.events && (!items||(
      items.every(i=>i.users<=step.users)&&new Set(items.map(i=>i.entry)).size===items.length&&
      items.reduce((n,i)=>n+i.events,0)===step.events && items.reduce((n,i)=>n+i.users,0)>=step.users));
  });
const checkoutView = z.strictObject({signupPosition:entryPositions.nullable(),purchasePosition:entryPositions.nullable(),
  steps:z.array(checkoutStep).max(5)}).refine(v=>new Set(v.steps.map(r=>r.step)).size===v.steps.length);
const optionalCount=count.nullable();
const clarityRow=z.strictObject({
  key:z.string().regex(/^(?:site:(?:all|console|sign-up|wallet|sign-up\+wallet)|(?:root|pt|br|prompts|models|blog|compute|pricing):(?:wallet|sign-up))$/),
  at:z.iso.datetime(),sessions:count,botsExcluded:count,
  intent:z.strictObject({signUp:optionalCount,checkout:optionalCount,beginCheckout:optionalCount,form:optionalCount}).nullable(),
  friction:z.strictObject({dead:optionalCount,quick:optionalCount,rage:optionalCount}).nullable(),
  devices:z.array(count).length(3).nullable(),brazil:optionalCount,
}).refine(r=>[...Object.values(r.intent??{}),...Object.values(r.friction??{}),r.brazil]
      .every(n=>n===null||n<=r.sessions)&&(!r.devices||r.devices.reduce((a,b)=>a+b,0)===r.sessions));
function behaviorClock(value:string,day:string,end:string) {
  const d=new Date(value);
  return Number.isFinite(+d)&&today(d)===day&&offset(laDate.format(d),-1)===end;
}
const behavior = z.strictObject({...base,channel:z.literal("behavior"),scope:z.literal("flatkey-aggregate-behavior-v1"),
  reportingZone:z.literal(zone),cutoff:date,trafficSource:hash.nullable(),gaSource:hash.nullable(),claritySource:hash.nullable(),
  weeks:z.array(behaviorWeek).max(2),checkout:checkoutView.nullable(),clarity:z.array(clarityRow).max(21),
  researchOnly:z.literal(true),sessionJoin:z.literal(false),attributedRegistrations:z.null(),attributedRevenue:z.null()
}).refine(r=>{
  const pins=[r.source,r.trafficSource,r.gaSource,r.claritySource].filter(Boolean);
  if(!behaviorClock(r.observedAt,r.day,r.cutoff)||new Set(pins).size!==pins.length||
     (!r.gaSource&&!r.claritySource)||!!r.claritySource!==!!r.clarity.length||
     !!r.gaSource!==!!r.trafficSource||r.weeks.length!==(r.gaSource?2:0))return false;
  if(r.weeks.some((w,i)=>w.end!==offset(r.cutoff,-7*i)||w.start!==offset(w.end,-6)))return false;
  const paths=r.weeks.flatMap(w=>[w.signup?.paths,w.purchase?.paths]).filter(Boolean);
  if(paths.some(p=>p?.modules)&&paths.some(p=>!p?.modules))return false;
  if(r.checkout && (!r.gaSource || (r.weeks[0]?.purchase && r.weeks[0].purchase.events!==r.checkout.purchasePosition?.events)))return false;
  return new Set(r.clarity.map(c=>c.key)).size===r.clarity.length &&
    r.clarity.every(c=>behaviorClock(c.at,r.day,r.cutoff)&&Date.parse(c.at)<=Date.parse(r.observedAt));
});
export type BehaviorObservation=z.infer<typeof behavior>;
export function matchesBehaviorTraffic(r:BehaviorObservation,t:TrafficObservation | null){
  if(!r.gaSource)return true;
  return !!t && t.source===r.trafficSource && t.day===r.day && t.cutoff===r.cutoff &&
    Date.parse(t.observedAt)<=Date.parse(r.observedAt) && r.weeks.every((w,i)=>{
      const target=t.windows[i],p=target?.organic;
      return w.start===target?.start&&w.end===target.end&&(!p?!w.purchase:
        w.purchase?.events===p.events&&w.purchase.users===p.payers&&w.purchase.micros===p.micros);
    });
}
function retainBehavior(old:BehaviorObservation,next:BehaviorObservation){
  if(old.cutoff!==next.cutoff){
    if(next.cutoff<=old.cutoff)throw Error("source_conflict");
    return;
  }
  const equal=(x:unknown,y:unknown)=>JSON.stringify(x)===JSON.stringify(y);
  const lostClarity=old.clarity.some(a=>{
    const b=next.clarity.find(c=>c.key===a.key);
    return !b||Date.parse(b.at)<Date.parse(a.at)||(a.at===b.at&&!equal(a,b));
  });
  // A v1 observation may gain its complete path-only breakdown exactly once.
  // Preserve every pre-existing field, including every timestamp and total.
  const sameMeasurements=()=>{
    if(equal(old.weeks,next.weeks))return true;
    if(old.trafficSource!==next.trafficSource || old.observedAt!==next.observedAt ||
       old.weeks.some(w=>w.signup?.paths?.modules||w.purchase?.paths?.modules))return false;
    const stripped=structuredClone(next.weeks);
    for(const w of stripped)for(const o of [w.signup,w.purchase])if(o?.paths)delete o.paths.modules;
    return equal(old.weeks,stripped);
  };
  const lostGa=old.weeks.some((w,i)=>(["signup","purchase"] as const).some(k=>
    (w[k]&&!next.weeks[i]?.[k])||(w[k]?.paths&&!next.weeks[i]?.[k]?.paths)||(w[k]?.paths?.modules&&!next.weeks[i]?.[k]?.paths?.modules)));
  const lostStep=old.checkout?.steps.some(s=>!next.checkout?.steps.some(t=>t.step===s.step&&(!s.entries||t.entries)));
  if(lostClarity||lostGa||lostStep||(old.checkout&&!next.checkout)||
      (old.claritySource===next.claritySource&&!equal(old.clarity,next.clarity))||
      (old.gaSource===next.gaSource&&(!sameMeasurements()||!equal(old.checkout,next.checkout)))||
      (old.gaSource&&old.gaSource!==next.gaSource&&Date.parse(old.observedAt)>=Date.parse(next.observedAt)))
    throw Error("source_conflict");
}

const modelRelease = z.strictObject({
  version: z.string().regex(/^[a-f0-9]{40}$/), run: z.int().positive(), publishedAt: z.iso.datetime(),
});
const modelIdentity = {
  path: z.string().regex(/^\/models\/[A-Za-z0-9_-][A-Za-z0-9_.~-]*$/).max(180).refine(p=>!p.includes("..")&&p!=="/models/prompts"),
  taskId: z.string().regex(/^seo-improve-models-[a-f0-9]{28}$/),
  reportId: z.string().regex(/^seo-loop-\d{8}-models(?:-\d+)?$/),
  actionId: z.string().regex(/^[a-f0-9]{22}$/),
  locales: z.array(z.enum(["en","es","de","fr","ja","pt","ru","zh","id","vi"])).min(1).max(10)
    .refine(values=>new Set(values).size===values.length),
};
const modelEvidence = z.strictObject({...base,channel:z.literal("model-evidence"),
  releases:z.array(z.strictObject({...modelIdentity,release:modelRelease,baseline:modelRelease,checkedAt:z.iso.datetime(),
    proof:hash,cohort:z.enum(["retained-13","varied-11","workbench-12"])})).max(100),
  reviews:z.array(z.strictObject({...modelIdentity,checkedAt:z.iso.datetime(),proof:hash,
    gaps:z.array(z.enum(["production_readback","reviewed_detail_revision","dedicatedMedia","officialVersion","pricing","capabilities","limits","releaseDate"])).min(1).max(8)})).max(100),
}).refine(r=>{
  const items=[...r.releases,...r.reviews];
  return items.length>0 && new Set(items.map(i=>i.path)).size===items.length &&
    new Set(items.map(i=>i.taskId)).size===items.length &&
    items.every(i=>Date.parse(i.checkedAt)<=Date.parse(r.observedAt)) &&
    r.releases.every(i=>Date.parse(i.baseline.publishedAt)<=Date.parse(i.release.publishedAt) &&
      Date.parse(i.release.publishedAt)<=Date.parse(i.checkedAt) && i.locales.length===10 &&
      (i.cohort==="workbench-12") === (i.release.version===i.baseline.version));
});
export type ModelEvidence=z.infer<typeof modelEvidence>;
const modelPeriod = z.strictObject({
  start: date, end: date, source: hash, clicks: count, impressions: count,
  rows: z.array(z.strictObject({
    path: z.string().regex(/^\/(?:(?:de|es|fr|id|ja|pt|ru|vi|zh)\/)?models\/[A-Za-z0-9_-][A-Za-z0-9_.~-]*$/).max(190),
    clicks: count, impressions: count.positive(),
  })).min(1).max(999),
}).refine(p => new Set(p.rows.map(r => r.path)).size === p.rows.length &&
  p.rows.every(r => r.clicks <= r.impressions) &&
  p.rows.reduce((n, r) => n + r.clicks, 0) === p.clicks &&
  p.rows.reduce((n, r) => n + r.impressions, 0) === p.impressions);

const modelSearch = z.strictObject({
  ...base, channel: z.literal("model-gsc"), evidenceDay: date, evidenceDigest: hash,
  property: z.literal("sc-domain:flatkey.ai"), search: z.literal("web"), market: z.literal("all"),
  windows: z.array(z.strictObject({
    cohort: z.enum(["retained-13", "varied-11", "workbench-12", "all"]),
    launch: date, days: z.union([z.literal(7), z.literal(14), z.literal(28)]),
    before: modelPeriod, after: modelPeriod,
  })).min(1).max(12),
}).refine(report => {
  const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  const observed = la.format(new Date(report.observedAt));
  const { windows } = report;
  return report.evidenceDay <= report.day &&
    new Set(windows.map(w => w.cohort + ":" + w.days)).size === windows.length &&
    new Set(windows.flatMap(w => [w.before.source, w.after.source])).size === windows.length * 2 &&
    windows.every(({ launch, days, before, after }) =>
      before.start === offset(launch, -days) && before.end === offset(launch, -1) &&
      after.start === offset(launch, 1) && after.end === offset(launch, days) && after.end < observed);
});
export type ModelSearch = z.infer<typeof modelSearch>;

export function matchesModelSearch(report: ModelSearch, evidence: ModelEvidence) {
  if (evidence.day !== report.evidenceDay || signalDigest(evidence) !== report.evidenceDigest) return false;
  const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  return report.windows.every(window => {
    const all = window.cohort === "all";
    const items = evidence.releases.filter(item => all || item.cohort === window.cohort);
    const paths = new Set(items.flatMap(item => item.locales.map(locale =>
      (locale === "en" ? "" : "/" + locale) + item.path)));
    return items.every(item => la.format(new Date((all ? item.release : item.baseline).publishedAt)) === window.launch) &&
      [window.before, window.after].every(period => period.rows.every(row => paths.has(row.path)));
  });
}
// Preliminary browser totals have a separate ledger and never enter finalized traffic.
const previewSession=z.strictObject({
  metric:z.enum(["totalSessions","organicSessions"]),observedAt:z.iso.datetime(),
  sessions:count.positive(),quality:z.literal("intraday"),coverage:z.literal(100),sampled:z.literal(false)
});
// Keep the original single-site wire contract byte-identical for historical receipts.
const nativeSites={
  "flatkey.ai":{property:"541304395",zone:"America/Los_Angeles",search:"sc-domain:flatkey.ai"},
  "rackrate.org":{property:"558899190",zone:"Asia/Shanghai",search:"https://rackrate.org/"},
  "modelfit.cc":{property:"558978062",zone:"Asia/Shanghai",search:"https://modelfit.cc/"},
  "rougecue.org":{property:"565596386",zone:"America/Los_Angeles",search:"sc-domain:rougecue.org"}
} as const;
const sitePreview=z.strictObject({
  site:z.enum(["flatkey.ai","rackrate.org","modelfit.cc","rougecue.org"]),
  property:z.string(),ga4Timezone:z.enum(["America/Los_Angeles","Asia/Shanghai"]),
  rows:z.array(previewSession.extend({
    source:hash,quality:z.enum(["intraday","observed","empty"]),sessions:count.nullable()
  }).refine(row=>(row.quality==="empty")===(row.sessions===null))).max(2),
  search:z.strictObject({
    property:z.string(),type:z.literal("web"),status:z.enum(["partial","observed"]),source:hash,
    observedAt:z.iso.datetime(), clicks:count, impressions:count, position:z.number().positive().nullable()
  }).refine(x=>x.clicks<=x.impressions&&(x.impressions>0||x.position===null)).optional()
}).refine(s=>{
  const expected=nativeSites[s.site];
  const total=s.rows.find(x=>x.metric==="totalSessions");
  const organic=s.rows.find(x=>x.metric==="organicSessions");
  return s.property===expected.property&&s.ga4Timezone===expected.zone&&
    (!s.search||s.search.property===expected.search)&&
    new Set(s.rows.map(x=>x.metric)).size===s.rows.length&&
    (total?.sessions==null||organic?.sessions==null||organic.sessions<=total.sessions);
});
const nativePreview=z.strictObject({...base,channel:z.literal("native-preview"),
  property:z.literal("541304395").optional(),timezone:z.literal("America/Los_Angeles"),date,
  rows:z.array(previewSession).min(1).max(2).optional(),
  search:z.strictObject({
    property:z.literal("sc-domain:flatkey.ai"),type:z.literal("web"),status:z.literal("partial"),
    observedAt:z.iso.datetime(), clicks:count, impressions:count.positive(), position:z.number().positive().max(1000)
  }).refine(x=>x.clicks<=x.impressions).optional(),
  sites:z.array(sitePreview).length(4).optional()
}).refine(r=>{
  const la=new Intl.DateTimeFormat("en-CA",{timeZone:r.timezone});
  const observations=r.sites?r.sites.flatMap(s=>s.search?[...s.rows,s.search]:s.rows):
    r.search?[...r.rows??[],r.search]:r.rows??[];
  if(r.sites){
    if(r.property||r.rows||r.search||new Set(r.sites.map(s=>s.site)).size!==4)return false;
  }else{
    const total=r.rows?.find(x=>x.metric==="totalSessions");
    const organic=r.rows?.find(x=>x.metric==="organicSessions");
    if(!r.property||!r.rows||!total||organic&&organic.sessions>total.sessions||
       new Set(r.rows.map(x=>x.metric)).size!==r.rows.length)return false;
  }
  return r.observedAt===observations.map(x=>x.observedAt).sort().at(-1)&&
    observations.every(x=>today(new Date(x.observedAt))===r.day&&r.date===offset(la.format(new Date(x.observedAt)),-1));
});
export type NativeSitePreview=z.infer<typeof sitePreview>;

// Keep every existing observation byte-for-byte. In addition to confirmed
// empty reports, a fresh, independently sourced observation may fill a gap.
function retainNativeSites(previous: NativeSitePreview[], next: NativeSitePreview[], priorAt:string) {
  const used=new Set(previous.flatMap(s=>[...s.rows.map(r=>r.source),...(s.search?[s.search.source]:[])]));
  const fresh=(r:{source:string;observedAt:string})=>!used.has(r.source) &&
    Date.parse(r.observedAt)>Date.parse(priorAt);
  let added = 0;
  for (const site of previous) {
    const current = next.find(s=>s.site===site.site);
    if (!current) return false;
    if (site.search && JSON.stringify(current.search)!==JSON.stringify(site.search)) return false;
    if (!site.search && current.search) {
      if (!fresh(current.search)) return false;
      added++;
    }
    if (!site.rows.every(row=>current.rows.some(r=>JSON.stringify(r)===JSON.stringify(row)))) return false;
    const extra = current.rows.filter(r=>!site.rows.some(row=>row.metric===r.metric));
    if (extra.some(row=>row.quality!=="empty" && (row.quality!=="observed" || !fresh(row)))) return false;
    added += extra.length;
  }
  return added>0;
}
export type NativePreview=z.infer<typeof nativePreview>;
// Daily public-page checks are independent of editorial approval and publication.
const modelLocale=z.enum(["en","zh","es","fr","pt","ru","ja","vi","de","id"]);
const modelSlug=z.string().max(200).regex(/^[A-Za-z0-9_-][A-Za-z0-9_.~-]*$/)
  .refine(x=>x!=="prompts"&&!x.includes(".."));
const modelQuality=z.strictObject({...base,channel:z.literal("model-quality"),
  actions:z.array(z.strictObject({model:modelSlug,taskId:text,reportId:text,actionId:text})).max(2000).optional(),
  inventory:z.array(z.tuple([modelSlug,z.array(modelLocale).min(1).max(10)])).min(1).max(2000),
  reviewed:z.array(z.tuple([modelSlug,z.array(modelLocale).min(1).max(10)])).max(2000).optional(),
  findings:z.array(z.strictObject({model:modelSlug,locale:modelLocale,
    issues:z.array(z.string().regex(/^[a-z_]{1,64}$/)).min(1).max(32)})).max(2000).optional(),
  checks:z.array(z.strictObject({
    model:modelSlug,locale:modelLocale,checkedAt:z.iso.datetime(),proof:hash,
    issues:z.array(z.string().regex(/^[a-z_]{1,64}$/)).max(32),
  })).max(2000),
  revisions:z.array(z.strictObject({
    model:modelSlug,revision:count,documentHash:hash,checkedAt:z.iso.datetime(),
    withdrawn:z.boolean(),
  })).max(2000),
}).refine(r=>{
  const ids=new Set(r.inventory.map(([id])=>id));
  if(new Set((r.actions??[]).map(x=>x.model)).size!==(r.actions?.length??0)||
    new Set((r.actions??[]).map(x=>x.taskId)).size!==(r.actions?.length??0)||
    r.actions?.some(x=>!r.checks.some(c=>c.model===x.model)))return false;
  const inventory=new Map(r.inventory);
  const reviewed=new Map(r.reviewed??[]);
  const inspected=new Set(r.checks.map(x=>x.model+"/"+x.locale));
  if(reviewed.size!==(r.reviewed?.length??0)||[...reviewed].some(([id,ls])=>
    new Set(ls).size!==ls.length||ls.some(l=>!inventory.get(id)?.includes(l)||inspected.has(id+"/"+l))))return false;
  if(new Set((r.findings??[]).map(x=>x.model+"/"+x.locale)).size!==(r.findings?.length??0)||
    r.findings?.some(x=>!reviewed.get(x.model)?.includes(x.locale)))return false;
  const observed=(at:string)=>today(new Date(at))===r.day&&Date.parse(at)<=Date.parse(r.observedAt);
  return ids.size===r.inventory.length&&r.inventory.every(([,ls])=>new Set(ls).size===ls.length)&&
    new Set(r.checks.map(x=>x.model+"/"+x.locale)).size===r.checks.length&&
    new Set(r.revisions.map(x=>x.model)).size===r.revisions.length&&
    r.checks.every(x=>observed(x.checkedAt))&&r.revisions.every(x=>observed(x.checkedAt));
});
export type ModelQuality=z.infer<typeof modelQuality>;
function retainModelQuality(old:ModelQuality,next:ModelQuality) {
  const key=(row:{model:string;locale:string})=>row.model+"/"+row.locale;
  const checks=new Map(next.checks.map(row=>[key(row),row]));
  const reviewed=new Set((next.reviewed??[]).flatMap(([model,locales])=>locales.map(locale=>model+"/"+locale)));
  const findings=new Map((next.findings??[]).map(row=>[key(row),row.issues]));
  for(const row of old.checks){
    const replacement=checks.get(key(row));
    if(!replacement)throw Error("source_conflict");
    const elapsed=Date.parse(replacement.checkedAt)-Date.parse(row.checkedAt);
    const changed=JSON.stringify(row.issues)!==JSON.stringify(replacement.issues);
    if(elapsed<0 || (changed && (elapsed===0 || row.proof===replacement.proof)))throw Error("source_conflict");
  }
  for(const [model,locales] of old.reviewed??[]){
    for(const locale of locales){
      const path=model+"/"+locale;
      if(!checks.has(path)&&!reviewed.has(path))throw Error("source_conflict");
    }
  }
  for(const row of old.findings??[]){
    const path=key(row);
    const replacement=checks.get(path);
    if(replacement && Date.parse(replacement.checkedAt)>Date.parse(old.observedAt))continue;
    if(!row.issues.every(issue=>(replacement?.issues??findings.get(path))?.includes(issue)))throw Error("source_conflict");
  }
  const actions=new Map((next.actions??[]).map(action=>[action.model,action]));
  for(const action of old.actions??[]){
    const replacement=actions.get(action.model);
    if(!replacement || replacement.taskId!==action.taskId || replacement.reportId!==action.reportId ||
       replacement.actionId!==action.actionId)throw Error("source_conflict");
  }
  const revisions=new Map(next.revisions.map(v=>[v.model,v]));
  for(const row of old.revisions){
    const replacement=revisions.get(row.model);
    if(!replacement || replacement.revision<row.revision || Date.parse(replacement.checkedAt)<Date.parse(row.checkedAt) ||
       (replacement.revision===row.revision && (replacement.documentHash!==row.documentHash || row.withdrawn&&!replacement.withdrawn)))
      throw Error("source_conflict");
  }
}
// A planning proposal is a topic and a query, never a permission to write.
const keywordGroup=z.strictObject({
  primary:text, intent:text, country:z.enum(["US","ES","BR","JP"]),
  language:z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  secondary:z.array(z.strictObject({
    query:text, need:text, source:z.string().regex(/^https:\/\//), sourceHash:hash,
  })).min(1).max(8),
});
const keywordPlanRow=z.strictObject({
  date,country:z.enum(["US","ES","BR","JP"]),lane:z.enum(["regular","extra","refresh"]),
  index:z.int().min(0).max(4),keyword:text,topic:text,origin:text,note:text,
  keywordGroup:keywordGroup.optional(),
  target:z.string().max(400).regex(/^https:\/\/flatkey\.ai\/(?:es\/|pt\/|ja\/)?blog\/[a-zA-Z0-9_-]+\/?$/).optional(),
});
const keywordPlan=z.strictObject({...base,channel:z.literal("keyword-plan"),week:date,calendarHash:hash,
  rows:z.array(keywordPlanRow).min(1).max(80)}).refine(r=>{
  const keys=new Set<string>(),terms=new Set<string>(),urls=new Set<string>();
  return new Date(r.week).getUTCDay()===5 && r.week>=offset(r.day,-6) && r.week<=offset(r.day,7) &&
    r.rows.every(row=>{
      const key=[row.date,row.country,row.index].join("|");
      const term=row.country+"|"+row.keyword.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ");
      const prefix={US:"",JP:"ja/",BR:"pt/",ES:"es/"}[row.country];
      if(row.keywordGroup && (row.keywordGroup.primary!==row.keyword || row.keywordGroup.country!==row.country))return false;
      if(row.date<r.week||row.date>offset(r.week,6)||keys.has(key)||terms.has(term)||
         (row.index===0?"regular":row.index<3?"extra":"refresh")!==row.lane||
         row.lane==="refresh"&&!row.target||
         row.target&&(!row.target.startsWith("https://flatkey.ai/"+prefix+"blog/")||
           urls.has(row.target.replace(/\/$/,""))))return false;
      keys.add(key);terms.add(term);
      if(row.target)urls.add(row.target.replace(/\/$/,""));
      return true;
    });
});
// The private goal plan is data, never part of a public client bundle.
// Only native whole-interval readings can represent cumulative acquisition.
const goalPoint = z.strictObject({
  metric: z.enum(["organicSessions", "newUsers"]), start: date, end: date,
  value: count, quality: z.enum(["observed", "intraday"]), ...capture,
});
const growthGoals = z.strictObject({
  ...base, channel: z.literal("growth-goals"), timezone: z.literal("America/Los_Angeles"),
  property: z.literal("541304395"), start: date,
  scope: z.literal("entry-session-start-organic+property-all-new-users-v1"),
  months: z.array(z.strictObject({ end: date, organicSessions: count.positive(), newUsers: count.positive() })).min(1).max(12),
  readings: z.array(goalPoint).max(64),
}).refine(r => {
  if (!r.start.endsWith("-01")) return false;
  let next = r.start, cumulative = 0;
  for (const m of r.months) {
    if (m.end < next || m.end.slice(0,7) !== next.slice(0,7) || !offset(m.end,1).endsWith("-01") ||
        m.newUsers < cumulative) return false;
    next = offset(m.end,1);
    cumulative = m.newUsers;
  }
  const keys = r.readings.map(p => p.metric + p.end);
  return new Set(keys).size === keys.length && r.readings.every(p =>
    p.start <= p.end && p.end < next && p.end < laDate.format(new Date(p.at)) &&
    Date.parse(p.at) <= Date.parse(r.observedAt) &&
    (p.metric === "organicSessions" ? p.start === offset(p.end,-6) && p.end >= offset(r.start,-14) : p.start === r.start));
});
export type GrowthGoals = z.infer<typeof growthGoals>;

export const signalSchema=z.discriminatedUnion("channel",[keywordPlan,modelQuality,modelSearch,modelEvidence,ahrefs,siteAhrefs,topics,ctr,registration,overview,coldReview,clusterBaseline,moduleTraffic,behavior,nativePreview,growthGoals])
  .refine(r=>today(new Date(r.observedAt))===r.day);
export const readSignalArgs=z.strictObject({day:date,channel:z.enum(["keyword-plan","model-quality","model-gsc","model-evidence","ahrefs","site-ahrefs","topics","ctr","registration","overview","cold-start","cluster-baseline","module-traffic","behavior","native-preview","growth-goals"]),site:childSite.optional()})
  .refine(r=>(r.channel==="site-ahrefs")===(r.site!==undefined));
export const saveSignalArgs=z.strictObject({expectedRevision:count,report:signalSchema});
export type Signal=z.infer<typeof signalSchema>;
export type SignalRecord={revision:number;digest:string;report:Signal};
export const signalDigest=(r:Signal)=>createHash("sha256").update(JSON.stringify(signalSchema.parse(r))).digest("hex");
export function advanceSignal(previous:SignalRecord|null,input:unknown,now=new Date()):SignalRecord{
  const {report,expectedRevision}=saveSignalArgs.parse(input);
  if(report.day!==today(now)||Date.parse(report.observedAt)>+now)throw Error("invalid_date");
  if(report.channel==="behavior"&&!behaviorClock(now.toISOString(),report.day,report.cutoff))throw Error("invalid_date");
  const digest=signalDigest(report);
  if(previous?.digest===digest)return previous;
  if((previous?.revision??0)!==expectedRevision)throw Error("revision_conflict");
  if(previous){
    const old=previous.report;
    if(old.day!==report.day||old.channel!==report.channel||old.site!==report.site||old.source===report.source||
      Date.parse(old.observedAt)>Date.parse(report.observedAt))throw Error("source_conflict");
    if(old.channel==="growth-goals" && report.channel==="growth-goals"){
      if(old.start!==report.start || JSON.stringify(old.months)!==JSON.stringify(report.months) ||
        old.readings.some(r=>!report.readings.some(p=>JSON.stringify(r)===JSON.stringify(p) ||
          (p.metric===r.metric && p.end===r.end && r.quality==="intraday" && p.quality==="observed" &&
            p.source!==r.source && Date.parse(p.at)>Date.parse(r.at)))))throw Error("source_conflict");
    }
    if(old.channel==="keyword-plan"&&report.channel==="keyword-plan"&&old.week!==report.week)throw Error("source_conflict");
    if(old.channel==="behavior"&&report.channel==="behavior")retainBehavior(old,report);
    if(old.channel==="module-traffic"&&report.channel==="module-traffic")retainTraffic(old,report);
    if(old.channel==="model-quality"&&report.channel==="model-quality")retainModelQuality(old,report);
    if(old.channel==="overview"&&report.channel==="overview")retainOverview(old,report);
    if(old.channel==="cold-start"&&report.channel==="cold-start"&&
       (old.collection===report.collection||Date.parse(old.observedAt)>=Date.parse(report.observedAt)))throw Error("source_conflict");
    if(old.channel==="native-preview"&&report.channel==="native-preview"){
      // The original manual Flatkey record can be extended by the same-day
      // four-site packet only if its verified observations survive verbatim.
      const flat=report.sites?.find(s=>s.site==="flatkey.ai");
      const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
      const oldRows=old.rows??[];
      const retained=oldRows.every(row=>{
        const next=flat?.rows.find(x=>x.metric===row.metric);
        if(!next)return false;
        const {source,...value}=next;
        return source===old.source&&same(row,value);
      });
      const search=flat?.search;
      if(old.date!==report.date||!flat)throw Error("source_conflict");
      if(old.sites){
        if(!report.sites||!retainNativeSites(old.sites,report.sites,old.observedAt))throw Error("source_conflict");
      }else if(!retained||
        (old.search&&(!search||search.source!==old.source||!same(old.search,{
          property:search.property,type:search.type,status:search.status,observedAt:search.observedAt,
          clicks:search.clicks,impressions:search.impressions,position:search.position
        }))))throw Error("source_conflict");
    }
    if(old.channel==="model-gsc"||old.channel==="model-evidence"||old.channel==="registration"||old.channel==="cluster-baseline")throw Error("source_conflict");
    if(old.channel==="ahrefs"&&report.channel==="ahrefs"&&old.rankings&&!report.rankings)throw Error("source_conflict");
    if(old.channel==="topics"&&report.channel==="topics"&&old.items.some(t=>
      !report.items.some(i=>i.title===t.title&&t.date===i.date&&t.sourceUrl===i.sourceUrl)))throw Error("source_conflict");
    if(old.channel==="ctr"&&report.channel==="ctr"&&(old.end!==report.end||old.items.some(t=>
      !report.items.some(i=>i.path===t.path&&i.query===t.query&&i.country===t.country&&(!t.pairVerified||i.pairVerified)&&
        (!t.finalityConfirmed||i.finalityConfirmed)&&(t.visits===null||i.visits!==null)))))throw Error("source_conflict");
  }
  return {revision:expectedRevision+1,digest,report};
}
