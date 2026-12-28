import "server-only";
import { z } from "zod";
import { shiftDay } from "../seo-date-range";
import { siteSourceReadiness } from "../seo-cluster-sites";
import { workflowHash } from "../seo-workflow-state";
import { coldTargets } from "../cold-site-review";
import { prisma } from "../prisma";
import type { SiteDashboard } from "./cold-site-dashboard";

const pin = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.iso.date();
const count = z.int().nonnegative();
const period = z.strictObject({
  days:z.union([z.literal(7),z.literal(14),z.literal(28)]), period:z.enum(["current","previous"]),
  start:date, end:date, total:count, rowSum:count, unassigned:count.nullable(),
  quality:z.enum(["observed","intraday","unknown"]), status:z.enum(["control-matched","partial"]),
  sourceSha256:pin, sessions:z.null(), share:z.null(),
});
const group = z.strictObject({
  site:z.string(), cutoff:date, property:z.string(), sourceTimezone:z.string(),
  assessmentDigest:pin, reviewDigest:pin, periods:z.array(period).length(6),
});
const controls = z.strictObject({
  schema:z.literal("cold-site-controls-v1"), day:date, revision:z.literal(1), sourceSha256:pin,
  dashboardDigest:pin, sites:z.array(group).length(8), sessionShares:z.null(), status:z.literal("partial"),
  remoteWrite:z.literal(false), releaseAllowed:z.literal(false), paymentAllowed:z.literal(false),
  submissionAllowed:z.literal(false), digest:pin,
}).refine(value => {
  const {digest,...body}=value;
  if (workflowHash(body)!==digest) return false;
  const keys=new Set<string>(), files=new Set<string>();
  for(const item of value.sites){
    const source=siteSourceReadiness(item.site,null);
    if(!Object.hasOwn(coldTargets,item.site) || item.property!==source.sourcePropertyId ||
      item.sourceTimezone!==source.sourceTimezone || item.cutoff>=value.day ||
      keys.has(item.site+":"+item.cutoff))return false;
    keys.add(item.site+":"+item.cutoff);
    const windows=new Set<string>();
    for(const p of item.periods){
      const end=shiftDay(item.cutoff,p.period==="current"?0:-p.days);
      const matched=p.quality==="observed" && p.total===p.rowSum;
      if(p.end!==end || p.start!==shiftDay(end,1-p.days) || windows.has(p.days+p.period) ||
        files.has(p.sourceSha256) || matched!==(p.status==="control-matched"))return false;
      windows.add(p.days+p.period);
      files.add(p.sourceSha256);
    }
  }
  const cutoffs=new Set(value.sites.map(s=>s.cutoff));
  return cutoffs.size===2 && Object.keys(coldTargets).every(site=>[...cutoffs].every(c=>keys.has(site+":"+c)));
}, "invalid_site_controls");
export type SiteControlRecord = z.infer<typeof controls>;
const scope={siteDomain:"flatkey.ai",kind:"SEO_COLD_SITE_CONTROLS_V1"};

export function projectDashboardControls(value:unknown,reviews:SiteDashboard[]){
  const record=controls.parse(value);
  return record.sites.filter(s=>reviews.some(r=>r.site===s.site && r.digest===s.assessmentDigest))
    .map(s=>({site:s.site,cutoff:s.cutoff,periods:s.periods.map(({sourceSha256:_,...p})=>({
      ...p,total:p.quality==="unknown"?null:p.total,
      difference:p.quality==="unknown"?null:p.total-p.rowSum,
    }))}));
}

// An existing control record supplements the original placement ledger. Never overwrite it with a new cutoff.
export async function dashboardControls(reviews:SiteDashboard[]){
  if(!reviews.length)return [];
  const row=await prisma.seoReportVersion.findFirst({
    where:scope,orderBy:{id:"desc"},select:{id:true,payload:true},
  });
  if(!row)return [];
  const record=controls.parse(row.payload);
  if(row.id!==scope.kind+":"+record.day)throw Error("source_conflict");
  return projectDashboardControls(record,reviews);
}
export type DashboardControls = Awaited<ReturnType<typeof dashboardControls>>;
