import "server-only";
import { z } from "zod";
import { prisma } from "../prisma";
import { lockColdLibrary } from "./cold-library";
import { workflowHash } from "../seo-workflow-state";
import { seoToday, shiftDay } from "../seo-date-range";
import { coldSiteCard, coldSiteReviewSchema, coldTargets, type ColdSite, type ColdSiteReview } from "../cold-site-review";

export const siteReviewKind = "SEO_COLD_SITE_REVIEW_V1";
const id = (site: ColdSite, cutoff: string) => [siteReviewKind, site, cutoff].join(":");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stored = z.strictObject({ report: coldSiteReviewSchema, digest });
export const siteReviewRead = z.strictObject({
  site: z.enum(Object.keys(coldTargets) as ColdSite[]), cutoff: z.iso.date(),
});
export const siteReviewRecord = z.strictObject({
  report: coldSiteReviewSchema, expectedRevision: z.literal(0),
  commit: z.literal(true).optional(), expectedDigest: digest.optional(),
}).refine(input => !!input.commit === !!input.expectedDigest);

export function parseSiteReview(site: ColdSite, row: { id: string; payload: unknown }, now = new Date()) {
  const { report, digest } = stored.parse(row.payload);
  if (report.site !== site || row.id !== id(site, report.cutoff) || workflowHash(report) !== digest)
    throw Error("source_conflict");
  if (report.day > seoToday(now) || Date.parse(report.observedAt) > +now) throw Error("invalid_date");
  return report;
}

function receipt(report: ColdSiteReview) {
  const card = coldSiteCard(report);
  return {
    schema: "cold-site-evaluation-v1", site: report.site, day: report.day, cutoff: report.cutoff,
    revision: 1, digest: workflowHash(report), sourceSha256: report.sourceSha256,
    state: card.state, releaseAllowed: false, submissionAllowed: false, paymentAllowed: false,
    bound: card.rows.filter(r => r.status === "live" && r.targetProof && !r.gaps.includes("target")).length,
    periods: card.periods.map(p => ({
      days: p.days, period: p.period, start: p.start, end: p.end, total: p.total,
      sourceTotal: p.sourceTotal, rowSum: p.rowSum, sessions: p.sessions, share: p.share, state: p.state,
    })),
  };
}

export async function readSiteReviewReceipt(input: unknown, now = new Date()) {
  const { site, cutoff } = siteReviewRead.parse(input);
  const row = await prisma.seoReportVersion.findFirst({
    where: { siteDomain: site, kind: siteReviewKind, id: id(site, cutoff) }, select: { id: true, payload: true },
  });
  return { record: row ? receipt(parseSiteReview(site, row, now)) : null };
}

export async function saveSiteReview(input: unknown, now = new Date()) {
  const { report, commit, expectedDigest } = siteReviewRecord.parse(input);
  const key = { site: report.site, cutoff: report.cutoff };
  const next = receipt(report);
  const row = { id: id(report.site, report.cutoff), payload: { report, digest: next.digest } };
  parseSiteReview(report.site, row, now);
  if (commit && expectedDigest !== next.digest) throw Error("source_conflict");
  const { record } = await readSiteReviewReceipt(key, now);
  if (record) {
    if (record.digest !== next.digest) throw Error("revision_conflict");
    return { ...record, status: "verified", write: false };
  }
  if (!commit) return { ...next, status: "preview", write: false };
  const data = [{ ...row, siteDomain: report.site, kind: siteReviewKind,
    periodStart: new Date(shiftDay(report.cutoff, -55)), periodEnd: new Date(report.cutoff) }];
  const result = report.site === "flatkey.ai" ? await prisma.$transaction(async tx => {
    await lockColdLibrary(tx);
    return tx.seoReportVersion.createMany({ data, skipDuplicates: true });
  }) : await prisma.seoReportVersion.createMany({ data, skipDuplicates: true });
  const verified = (await readSiteReviewReceipt(key, now)).record;
  if (verified?.digest !== next.digest) throw Error("revision_conflict");
  return { ...verified, status: "verified", write: result.count === 1 };
}
