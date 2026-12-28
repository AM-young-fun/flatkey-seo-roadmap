import "server-only";
import { z } from "zod";
import { seoToday, shiftDay } from "../seo-date-range";
import { siteSourceReadiness } from "../seo-cluster-sites";
import { workflowHash } from "../seo-workflow-state";
import { coldTargets } from "../cold-site-review";
import { prisma } from "../prisma";
import { readSiteReviewReceipt } from "./cold-site-receipts";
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

const recordId = (day: string) => scope.kind + ":" + day;
export const controlsRead = z.strictObject({ day: date });
// Keep the original control digest intact. The confirmation also covers the optional source observation.
const sourceObservation = z.strictObject({
  schema: z.literal("flatkey-cold-start-native-source-share-v1"),
  site: z.literal("flatkey.ai"), cutoff: date, sourceSha256: pin, controlDigest: pin,
  assessmentDigest: pin, cohortSize: z.int().positive(),
  windows: z.array(z.strictObject({
    start: date, end: date, controlSha256: pin, nativeSessions: z.int().positive(),
    matchedSessions: z.int().positive().nullable(), incompleteDates: count,
  })).length(6),
});
const bundle = z.strictObject({ record: controls, sourceObservation }).refine(({record, sourceObservation: source}) => {
  const group = record.sites.find(g => g.site === source.site && g.cutoff === source.cutoff);
  if (!group || group.assessmentDigest !== source.assessmentDigest || source.controlDigest !== record.digest ||
      new Set(source.windows.map(w => w.controlSha256)).size !== group.periods.length) return false;
  return source.windows.every(w => group.periods.some(p =>
    p.sourceSha256 === w.controlSha256 && p.quality !== "unknown" && p.total === w.nativeSessions &&
    p.start === w.start && p.end === w.end && w.incompleteDates <= source.cohortSize &&
    (w.matchedSessions === null || w.matchedSessions <= p.total)));
}, "invalid_source_observation");

type ControlBundle = z.infer<typeof bundle>;
function parseStored(value: unknown) {
  const legacy = controls.safeParse(value);
  if (legacy.success) return { record: legacy.data, digest: legacy.data.digest };
  const { digest, ...data } = z.strictObject({ ...bundle.shape, digest: pin }).parse(value);
  if (workflowHash(data) !== digest) throw Error("source_conflict");
  return { ...bundle.parse(data), digest };
}

export const controlsRecord = z.strictObject({
  record: controls, sourceObservation: sourceObservation.optional(), expectedRevision: z.literal(0),
  expectedDigest: pin.optional(), commit: z.literal(true).optional(),
}).refine(input => !!input.commit === !!input.expectedDigest);

export async function readSiteControls(input: unknown) {
  const { day } = controlsRead.parse(input);
  const id = recordId(day);
  const row = await prisma.seoReportVersion.findFirst({
    where: { ...scope, id }, select: { id: true, payload: true },
  });
  if (!row) return { record: null };
  const stored = parseStored(row.payload);
  if (row.id !== id || stored.record.day !== day) throw Error("source_conflict");
  return stored;
}

export async function saveSiteControls(input: unknown, now = new Date()) {
  const { record, sourceObservation, expectedDigest, commit } = controlsRecord.parse(input);
  const { day, sites } = record;
  const data = sourceObservation ? bundle.parse({ record, sourceObservation }) : null;
  const digest = data ? workflowHash(data) : record.digest;
  const payload = data ? { ...data, digest } : record;
  if (day > seoToday(now)) throw Error("invalid_date");
  if (commit && expectedDigest !== digest) throw Error("source_conflict");
  const existing = await readSiteControls({ day });
  if (existing.record) {
    if (existing.digest !== digest) throw Error("revision_conflict");
    return { ...existing, status: "verified", write: false };
  }

  // Both sets of controls refer to the original assessments. The later cutoff is validation only.
  const cutoffs = sites.map(group => group.cutoff).sort();
  const cutoff = cutoffs[0];
  await Promise.all(Object.keys(coldTargets).map(async site => {
    const { record: review } = await readSiteReviewReceipt({ site, cutoff }, now);
    if (!review || review.day !== day ||
        (sourceObservation?.site === site && review.bound !== sourceObservation.cohortSize) ||
        sites.some(group => group.site === site && group.assessmentDigest !== review.digest))
      throw Error("source_conflict");
  }));
  if (!commit) return { ...parseStored(payload), status: "preview", write: false };
  const result = await prisma.seoReportVersion.createMany({
    data: [{ ...scope, id: recordId(day), payload,
      periodStart: new Date(shiftDay(cutoff, -55)), periodEnd: new Date(cutoffs[cutoffs.length - 1]) }],
    skipDuplicates: true,
  });
  const verified = await readSiteControls({ day });
  if (!verified.record || verified.digest !== digest) throw Error("revision_conflict");
  return { ...verified, status: "verified", write: result.count === 1 };
}

export function projectDashboardControls(value: unknown, reviews: SiteDashboard[]) {
  const stored = parseStored(value);
  const { record } = stored;
  const source: ControlBundle["sourceObservation"] | undefined =
    "sourceObservation" in stored ? stored.sourceObservation : undefined;
  return record.sites.flatMap(group => {
    const review = reviews.find(item => item.site === group.site && item.digest === group.assessmentDigest);
    if (!review) return [];
    const periods = group.periods.map(({ sourceSha256, ...p }) => {
      const total = p.quality === "unknown" ? null : p.total;
      const observation = group.cutoff === review.cutoff && p.status === "control-matched"
        ? review.periods.find(w => w.days === p.days && w.period === p.period &&
          w.start === p.start && w.end === p.end && w.state === "observed" && w.total === total &&
          (w.unassigned === null || p.unassigned === null || w.unassigned === p.unassigned))
        : undefined;
      const window = source?.site === group.site && source.cutoff === group.cutoff
        ? source.windows.find(w => w.controlSha256 === sourceSha256) : undefined;
      const sourceObservation = window && {
        matchedSessions: window.matchedSessions,
        observedSourceShare: window.matchedSessions === null ? null : window.matchedSessions / window.nativeSessions,
        incompleteDates: window.incompleteDates,
      };
      return { ...p, ...(sourceObservation && { sourceObservation }), total, difference: total === null ? null : total - p.rowSum,
        sessions: observation?.sessions ?? null, share: observation?.share ?? null };
    });
    return [{ site: group.site, cutoff: group.cutoff, periods }];
  });
}

// An existing control record supplements the original placement ledger. Never overwrite it with a new cutoff.
export async function dashboardControls(reviews:SiteDashboard[]){
  if(!reviews.length)return [];
  const row=await prisma.seoReportVersion.findFirst({
    where:scope,orderBy:{id:"desc"},select:{id:true,payload:true},
  });
  if(!row)return [];
  const { record } = parseStored(row.payload);
  if (row.id !== recordId(record.day)) throw Error("source_conflict");
  return projectDashboardControls(row.payload, reviews);
}
export type DashboardControls = Awaited<ReturnType<typeof dashboardControls>>;
