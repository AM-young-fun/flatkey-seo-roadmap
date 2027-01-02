import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formKey, readBacklinkBook } from "../backlinks";
import { sourceFamily } from "../backlink-scope";
import { previouslyAdmitted } from "../backlink-receipts";
import { currentPrice } from "../backlink-flow";
import { currentStatus } from "../backlink-status";
import { stoppedContact, type Backlink } from "../backlink-types";
import type { ColdLibraryReport } from "../cold-library";
import type { QueueHold as Hold } from "../cold-directory-progress";
import { readColdLibrary } from "./cold-library";
import { parseSiteReview, siteReviewKind } from "./cold-site-receipts";

// This ledger belongs only to Flatkey. A matching family is a reason to check
// contact history, never evidence of eligibility, payment or a second placement.
const siteDomain = "flatkey.ai";
const priority = { contact: 1, fee: 2, uncertain: 3, unavailable: 4 };
const stronger = (a?: Hold, b?: Hold) => !b || a && priority[a] >= priority[b] ? a : b;

function publisherIndex() {
  const holds = new Map<string, Hold>();
  const keys = (source: string, entry?: string | null) => {
    const form = entry && formKey(entry);
    return [sourceFamily(source), ...(form ? ["form:" + form] : [])];
  };
  return {
    add(source: string, entry: string | null | undefined, hold: Hold) {
      for (const key of keys(source, entry)) holds.set(key, stronger(holds.get(key), hold)!);
    },
    match(source: string, entry?: string | null) {
      return keys(source, entry).reduce<Hold | undefined>((hold, key) => stronger(hold, holds.get(key)), undefined);
    },
  };
}

export type ColdCheck = (item: Backlink) => Hold | undefined;

export async function coldCheck(db: Prisma.TransactionClient = prisma): Promise<ColdCheck> {
  try {
    const [library, stored] = await Promise.all([
      readColdLibrary(db),
      db.seoReportVersion.findFirst({ where: { siteDomain, kind: siteReviewKind },
        orderBy: { periodEnd: "desc" }, select: { id: true, payload: true } }),
    ]);
    const index = publisherIndex();
    const add = (publisher: string, entry: string | null, hold: Hold) =>
      index.add("https://" + publisher, entry, hold);
    for (const row of library?.report.sites.find(site => site.site === siteDomain)?.rows ?? []) {
      const publisher = row.host === "github.com" && row.listingUrl ? sourceFamily(row.listingUrl) : row.host;
      if (row.quote || row.stage === "paid") add(publisher, null, "fee");
      if (row.submitted || row.listingUrl || row.holds.includes("already-recorded") ||
          row.holds.includes("vendor-overlap") || row.stage === "completed") add(publisher, null, "contact");
    }
    for (const row of library?.report.cycle?.rows ?? []) {
      if (row.site !== siteDomain) continue;
      if (row.status === "uncertain" || row.status === "confirmation-pending") add(row.publisher, row.entry, "uncertain");
      if (row.price?.amount || row.status === "paid-review") add(row.publisher, row.entry, "fee");
      if (row.reservation || row.status === "status-only" || row.reasons.includes("history"))
        add(row.publisher, row.entry, "contact");
    }
    if (stored) {
      const review = parseSiteReview(siteDomain, stored);
      for (const row of review.history) add(row.publisher, null, "contact");
      for (const row of review.rows) {
        if (row.confirmedCostCents || row.quote?.cents || row.terms?.priceCents) add(row.publisher, row.source, "fee");
        if (row.confirmedSubmission || row.submittedAt || ["contacted", "submitted", "existing", "live"].includes(row.status))
          add(row.publisher, row.source, "contact");
      }
    }
    return item => index.match(item.sourceUrl, item.contact);
  } catch {
    // Preserve incoming observations on read failure. Never offer a new action.
    return () => "unavailable";
  }
}

// Return only conflicts on existing public row keys. Never send an address,
// private publisher list, quote, or a modified signed cycle to the client.
export async function coldQueueHolds(report?: ColdLibraryReport): Promise<Record<string, Hold>> {
  const rows = report?.cycle?.rows.filter(row => row.site === siteDomain && !row.historyOnly &&
    (row.status === "free-ready" || row.status === "paid-review")) ?? [];
  if (!rows.length) return {};
  try {
    const stored = await prisma.seoWorkflowRecord.findUnique({
      where: { key: "backlink_book:" + siteDomain }, select: { payload: true },
    });
    if (!stored) return {};
    if (!stored.payload) throw Error("missing_book");
    const index = publisherIndex(), now = new Date();
    for (const item of readBacklinkBook(stored.payload).items) {
      const hold = item.flow?.pending || ["uncertain","unconfirmed"].includes(currentStatus(item).key) ? "uncertain" :
        item.expenses.some(cost => cost.state !== "cancelled") || currentPrice(item, now) ? "fee" :
        previouslyAdmitted(item) || stoppedContact(item.history, item.watch) || item.flow?.lastContact ||
          item.flow?.conversation || item.flow?.failure ? "contact" : undefined;
      if (hold) index.add(item.sourceUrl, item.contact, hold);
    }
    const result: Record<string, Hold> = {};
    for (const row of rows) {
      const hold = index.match("https://" + row.publisher, row.entry);
      if (hold) result[row.key] = hold;
    }
    return result;
  } catch {
    return Object.fromEntries(rows.map(row => [row.key, "unavailable" as const]));
  }
}
