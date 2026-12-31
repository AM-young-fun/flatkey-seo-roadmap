import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { workflowHash } from "../seo-workflow-state";
import { coldSiteCard, coldSiteRows, coldTargets, type ColdSite } from "../cold-site-review";
import { parseSiteReview, siteReviewKind } from "./cold-site-receipts";
import type { ColdLibraryReport } from "../cold-library";

// Only return display fields. Local paths, raw session rows and private source references stay server-side.
export function projectSiteReview(site: ColdSite, stored: { id: string; payload: unknown },
  inventory?: ColdLibraryReport["sites"][number], now = new Date()) {
  const report = parseSiteReview(site, stored, now);
  const card = coldSiteCard(report, inventory, true);
  const home = "https://" + site + "/";
  const history = report.rows.filter(row=>row.target && row.target!==home).map(row=>({
    publisher:row.publisher,target:row.target,status:row.status,listing:row.listing,placementDate:row.placementDate,
  }));
  const rows = coldSiteRows([card], { site }).map(row => ({
    key: row.key, publisher: row.publisher, target: row.target, status: row.status,
    bound: row.status === "live" && !!row.placementProof && !!row.targetProof && !row.gaps.includes("target"),
    source: row.source && !new URL(row.source).search ? row.source : null,
    listing: row.listing, placementDate: row.placementDate, lane: row.lane, price: row.price,
    quoteSource: row.terms?.priceCents != null && row.terms.currency ? row.terms.priceUrl : row.quote?.source ?? null,
    historicalQuote: row.terms?.priceCents == null && !!row.quote?.historic,
    priceDecision: row.priceDecision === "free" && !row.terms?.free ? "unknown" as const : row.priceDecision,
    state: row.state, submissionStatus: row.submissionStatus,
    nextCheck: row.nextCheck, sessions: row.outcome?.sessions ?? null, share: row.outcome?.share ?? null,
  }));
  const periods = card.periods.map(p => ({
    days: p.days, period: p.period, start: p.start, end: p.end, total: p.total,
    sourceTotal: p.sourceTotal, rowSum: p.rowSum,
    unassigned: p.unassigned, sessions: p.sessions, share: p.share, state: p.state,
  }));
  return { site, digest: workflowHash(report),
    cutoff: card.cutoff, state: card.state, inventoryComplete: card.inventoryComplete,
    summary: card.summary, rows, periods, history };
}

export type SiteDashboard = ReturnType<typeof projectSiteReview>;

export async function readSiteDashboards(library?: ColdLibraryReport, db: Pick<Prisma.TransactionClient, "seoReportVersion"> = prisma) {
  const sites = Object.keys(coldTargets) as ColdSite[];
  const results = await Promise.all(sites.map(async site => {
    try {
      const row = await db.seoReportVersion.findFirst({
        where: { siteDomain: site, kind: siteReviewKind }, orderBy: { periodEnd: "desc" }, select: { id: true, payload: true },
      });
      if (!row) return null;
      return projectSiteReview(site, row, library?.sites.find(entry => entry.site === site));
    } catch {
      // A rejected snapshot must not hide another site's verified result or revive an old version.
      return null;
    }
  }));
  return results.filter((row): row is SiteDashboard => row !== null);
}
