import { exactRegistration } from "./dashboard-registration";
import { CLUSTER_SITES } from "./seo-cluster-sites";
import { coldStartWeek } from "./cluster-cold-start";
import { rangeDays, type AnalyticsObservation } from "./seo-analytics";
import { shiftDay, validRange } from "./seo-date-range";
import type { PlatformPanel } from "./platform-snapshot";
import type { SignalRecord } from "./seo-signals";
import { z } from "zod";
import type { OverviewPeriod } from "./library-overview";
import type { AcquisitionPeriod } from "./seo-acquisition-period";

export type SitePlan = {
  siteDomain: string; mode: "content" | "monitor"; target: number | null;
  reserved: number | null; excess: number | null; remaining: number | null;
  allocation?: {planVersion:number;agendaVersion:number;dispositionRevision:number;waitlist:number;research:number};
  days: { date: string; target: number | null; assigned: number | null; reserved: number | null }[];
  tasks: {id:string; kind:string; date:string; action:string; counted:boolean}[];
};
export type ClusterPlan = { start:string; end:string; version?:number; sites:SitePlan[] };

// The mounted snapshot can also contain private research and editorial evidence.
// Send only validated aggregate fields for the exact site, week and plan version.
const count = z.number().int().nonnegative();
const day = z.string().refine(date => validRange({start:date,end:date}));
const track = z.object({
  state:z.enum(["verified","partial"]), day, hash:z.string().regex(/^[a-f0-9]{64}$/),
});
const reform = z.object({
  version:z.literal("cluster-reform-v1"), day, state:z.enum(["verified","partial"]),
  releaseAllowed:z.literal(false), sites:z.array(z.unknown()),
  tracks:z.object({attribution:track.nullish().catch(null),migration:track.nullish().catch(null)}),
  window:z.object({start:day,end:day,cutoff:day,asOf:day}).nullish().catch(null),
});
const n = count.nullable();
const baseline = z.object({
  sessions:n, organicSessions:n, pageViews:n, clicks:n, impressions:n,
  position:z.number().finite().positive().nullable(), indexSample:n, indexPass:n, rankedTargets:n, top10:n,
}).refine(b => (b.indexPass===null || b.indexSample!==null && b.indexPass<=b.indexSample) &&
  (b.top10===null || b.rankedTargets!==null && b.top10<=b.rankedTargets) &&
  (b.position===null || !!b.impressions));
const attribution = z.object({
  phase:z.enum(["before-readback","mixed","unknown","after-readback"]),
  readbackDay:day.nullable(), firstFullDay:day.nullable(), links:n, taggedLinks:n,
  outboundClicks:n, customClicks:n, taggedSessions:n, referralSessions:n, registrationUsers:n,
  // The current source has no shared click ID. Neither signups nor two
  // independent counters are a joined cohort or an observed conversion rate.
  joinedRegistrations:z.null(), conversionRate:z.null(),
}).refine(a => a.taggedLinks===null || a.links!==null && a.taggedLinks<=a.links);
const proposal = z.object({
  start:day, end:day, version:count, target:count, originals:count, locked:count,
  lockedWithinTarget:count, lockedExcess:count, conditional:count, vacant:count,
  closed:count, waitlist:count, conflicts:count, unknownLanguage:count,
}).refine(w => w.lockedWithinTarget+w.conditional+w.vacant+w.closed===w.target &&
  w.lockedWithinTarget+w.lockedExcess===w.locked && w.locked+w.conditional+w.waitlist<=w.originals);
const projectionRow = z.object({
  siteDomain:z.string(), safetyReview:z.boolean(), weeks:z.array(z.unknown()).catch([]),
  baseline:baseline.nullish().catch(null), attribution:attribution.nullish().catch(null),
});
function coldStart(panel:PlatformPanel|null|undefined, period:OverviewPeriod, plan:ClusterPlan|undefined) {
  const {data:source} = reform.safeParse(panel?.reform);
  if (!source || panel?.kind!=="knowledge" || panel.releaseAllowed!==false ||
      !["complete","partial"].includes(panel.status??"") || source.day!==panel.sourceDay ||
      source.day>period.today || source.day>period.end) return;
  const {window,tracks}=source;
  const measured=tracks.attribution?.day===source.day && window && window.asOf===source.day &&
    window.start<=window.end && window.end<=window.cutoff && window.cutoff<=period.closed;
  const matched=source.day===period.today && tracks.migration?.state==="verified" && tracks.migration.day===source.day &&
    plan?.start===period.start && plan.end===period.end && plan.version!=null;
  return (site:SitePlan|undefined,domain:string) => {
    const hits=source.sites.filter(row=>row && typeof row==="object" && "siteDomain" in row && row.siteDomain===domain);
    const {data:row}=projectionRow.safeParse(hits.length===1?hits[0]:null);
    if (!row || row.safetyReview!==(domain==="rougecue.org")) return null;
    const a=measured?row.attribution:null;
    const datesOK=a && (!a.readbackDay || a.readbackDay<=source.day) &&
      (a.phase==="unknown" || !!(window && a.readbackDay && a.firstFullDay &&
        (a.phase!=="before-readback" || window.end<a.readbackDay) &&
        (a.phase!=="after-readback" || window.start>=a.firstFullDay)));
    const weeks=row.weeks.filter(w=>w && typeof w==="object" && "start" in w && w.start===period.start);
    const {data:w}=proposal.safeParse(weeks.length===1?weeks[0]:null);
    const migration=matched && w && w.end===period.end && w.version===plan.version &&
      site?.mode==="content" && site.target===w.target ? w : null;
    const evidence=measured && window && row.baseline ? {start:window.start,end:window.end,
      baseline:row.baseline,attribution:datesOK?a:null} : null;
    return migration || evidence ? {sourceDay:source.day,stale:source.day<period.today,
      safetyReview:row.safetyReview, evidence, migration} : null;
  };
}


export function clusterWindow(period: OverviewPeriod) {
  const start = period.trafficStart ?? period.start;
  const limit = period.trafficEnd ?? period.end;
  const end = period.closed < limit ? period.closed : limit;
  if (end < start) return null;
  return { current: {start, end}, previous: {start:shiftDay(start,-7), end:shiftDay(end,-7)} };
}

export function clusterWeek(period: OverviewPeriod, observations: AnalyticsObservation[],
    plan: ClusterPlan | undefined, acquisition: AcquisitionPeriod[] = [], panel?:PlatformPanel|null,
    archived?:SignalRecord|null) {
  const interval = clusterWindow(period);
  const details = coldStart(panel,period,plan);
  function withBaseline(site:SitePlan|undefined, domain:string) {
    const current=details?.(site,domain)??null;
    const r=archived?.report;
    if(current?.evidence || r?.channel!=="cluster-baseline" || r.day>period.today ||
       r.window.asOf>period.end || r.window.cutoff>period.closed)return current;
    const row=r.rows.find(s=>s.siteDomain===domain);
    if(!row)return current;
    // An archived baseline supplies no migration or current plan, and carries
    // its own source date even when a fresh migration exists on this panel.
    const {phase,readbackDay,firstFullDay,links,taggedLinks,outboundClicks,taggedSessions,referralSessions}=row;
    return {sourceDay:r.window.asOf,stale:true,safetyReview:domain==="rougecue.org",migration:current?.migration??null,
      evidence:{start:r.window.start,end:r.window.end,baseline:row.baseline,
        attribution:{phase,readbackDay,firstFullDay,links,taggedLinks,outboundClicks,taggedSessions,referralSessions,
          customClicks:null,registrationUsers:null,joinedRegistrations:null,conversionRate:null}}};
  }
  const sites = CLUSTER_SITES.map(site => {
    const { domain, ga4, gsc, ga4TimeZone } = site;
    const monitor=domain==="mochichatbot.com" || domain==="jev-llm.com";
    const planning = plan?.start === period.start && plan.end === period.end
      ? plan.sites.find(p => p.siteDomain === domain) : undefined;
    const read = (range?: {start:string; end:string}) => {
      const dates = range ? rangeDays(range) : [];
      const daily = dates.map(date => {
        const records = observations.filter(r => r.date === date && !r.country);
        const ga = records.filter(r => r.kind === "ga4-site" && r.property === ga4);
        const search = records.filter(r => r.kind === "gsc-site" && r.property === gsc && r.complete);
        const a = ga.length === 1 && ga[0].kind === "ga4-site" ? ga[0] : null;
        const b = search.length === 1 && search[0].kind === "gsc-site" ? search[0] : null;
        return { date, sessions:a?.sessions ?? null, clicks:b?.clicks ?? null,
          impressions:b?.impressions ?? null, position:b?.impressions ? b.position : null,
          registrations:a?.registrationEvidence === "reported_daily_row" ? a.registrations : null };
      });
      function sum(key:"sessions"|"clicks"|"impressions") {
        if (!daily.length || daily.some(d => d[key] === null)) return null;
        return daily.reduce((total,d) => total + d[key]!, 0);
      }
      const impressions = sum("impressions");
      const position = impressions && daily.every(d => !d.impressions || d.position != null)
        ? daily.reduce((n,d) => n + (d.position ?? 0) * (d.impressions ?? 0), 0) / impressions : null;
      // First-user registration cohorts use a common LA boundary. For
      // Shanghai properties require the collector's explicit hour filter.
      const matched=range && exactRegistration(acquisition,range,site);
      const registrations=matched ? matched.organicRegistrations :
        daily.length===1 && ga4TimeZone==="America/Los_Angeles" ? daily[0].registrations : null;
      return {daily, sessions:sum("sessions"), clicks:sum("clicks"), impressions, position, registrations,
        gaDays:daily.filter(d=>d.sessions!==null).length, gscDays:daily.filter(d=>d.clicks!==null).length};
    };
    return {
      domain, name:domain === "mochichatbot.com" ? "Mochain" : domain === "jev-llm.com" ? "JEV" : site.name,
      timezone:ga4TimeZone, monitor, coldStart:monitor ? null : withBaseline(planning,domain),
      current:read(interval?.current), previous:read(interval?.previous), plan:monitor || !planning ? null : {
        siteDomain:planning.siteDomain,mode:planning.mode,target:planning.target,reserved:planning.reserved,
        excess:planning.excess,remaining:planning.remaining,
        ...(planning.allocation && {allocation:{
          planVersion:planning.allocation.planVersion,agendaVersion:planning.allocation.agendaVersion,
          dispositionRevision:planning.allocation.dispositionRevision,
          waitlist:planning.allocation.waitlist,research:planning.allocation.research}}),
        days:planning.days.map(({date,target,assigned,reserved})=>({date,target,assigned,reserved})),
        tasks:planning.tasks.map(({id,kind,date,action,counted})=>({id,kind,date,action,counted})),
      },
    };
  });
  const channelReview=panel?.kind==="knowledge" && panel.releaseAllowed===false &&
    ["complete","partial"].includes(panel.status??"")
    ? coldStartWeek(panel.clusterColdStart,panel.sourceDay,period) : null;
  return {period,interval,sites,channelReview};
}
export type ClusterWeek = ReturnType<typeof clusterWeek> & {provisional?:boolean;reportingZone?:string};
