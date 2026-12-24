import type { OrganicPerformance } from "../organic-performance";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { GA4_HOST_SCOPE } from "../ga4-host-scope";
import { businessAnalyticsSchema, latestBusinessPeriod, type BusinessAnalytics } from "../seo-business-analytics";
import { organicPeriodSchema, type OrganicPeriod } from "../seo-organic-period";
import { shiftDay, validRange, type DateRange } from "../seo-date-range";
import { registrationRate } from "../weekly-traffic";

export type OverviewConversions = {
  range: DateRange;
  observedAt: string | null;
  scope: "session-organic-search";
  registrations: number | null;
  payers: number | null;
  purchases: number | null;
  firstPayers: number | null;
  paths: OrganicPerformance["paths"];
  transactions: number | null;
  revenue: number | null;
  currency: string | null;
  organicPeriod: {
    users: number;
    registrations: number;
    registrationRate: number | null;
    observedAt: string;
    registrationEvent: OrganicPeriod["registrationEvent"];
  } | null;
};

async function previewRows(file: string): Promise<unknown[]> {
  const root = process.env.SEO_WORKFLOW_PREVIEW_DIR || join(process.cwd(), ".local", "seo-workflow");
  if (!isAbsolute(root)) throw Error("invalid_preview");
  const raw = await readFile(join(root, file), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "[]";
    throw error;
  });
  const rows = JSON.parse(raw);
  return Array.isArray(rows) ? rows : [];
}

async function businessReport(local: boolean, { start, end }: DateRange) {
  const records = local
    ? businessAnalyticsSchema.array().parse(await previewRows("business-analytics.json"))
    : await (await import("./seo-business-analytics")).loadBusinessAnalytics(start, end);
  const report = latestBusinessPeriod(records, start, end, "all", "session-organic-search");
  // An optional read can fail independently of the business report. Preserve
  // measurements from the same exact interval across subsequent refreshes.
  const available = records.flatMap(row => row.start === start && row.end === end && row.country === "all"
    && row.scope === "session-organic-search" && row.hostScope === GA4_HOST_SCOPE && row.organicPerformance
    ? [row.organicPerformance] : []).sort((a,b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  return {
    report: report?.complete ? report : null,
    period: available.find(row => row.organicPeriod)?.organicPeriod ?? null,
    paths: available.find(row => row.paths.length)?.paths ?? [],
    payment: available.find(row => row.payment)?.payment ?? null,
  };
}

async function periodRows({ start, end }: DateRange) {
  const { prisma } = await import("@/lib/prisma");
  const records = await prisma.seoReportVersion.findMany({
    where: { siteDomain: "flatkey.ai", kind: "ORGANIC_PERIOD", periodStart: new Date(start), periodEnd: new Date(end) },
    orderBy: { createdAt: "desc" }, take: 100, select: { payload: true },
  });
  return records.map(row => row.payload);
}

// The period archive measures visitors and registered users over the very same
// entry hosts. Business events also cover the router host, so stay separate.
async function entryPeriod(local: boolean, range: DateRange): Promise<OverviewConversions["organicPeriod"]> {
  const rows = local ? await previewRows("organic-periods.json") : await periodRows(range);
  const latest = rows.flatMap(raw => {
    const parsed = organicPeriodSchema.safeParse(raw);
    if (!parsed.success) return [];
    const row = parsed.data;
    return row.start === range.start && row.end === range.end && row.country === "all" ? [row] : [];
  }).sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
  if (!latest?.complete || latest.hostScope !== GA4_HOST_SCOPE) return null;
  const { users, registrations, observedAt, registrationEvent } = latest;
  if (users === null || registrations === null || registrations > users) return null;
  return { users, registrations, observedAt, registrationEvent, registrationRate: registrationRate(users, registrations) };
}

// Read independently so an unavailable archive cannot erase the other source.
// Never total daily user counts or use first-user acquisition as a substitute.
export async function loadOverviewConversions(localPreview: boolean, range: DateRange): Promise<OverviewConversions | null> {
  const { start, end } = range;
  if (!validRange(range) || shiftDay(start, 6) !== end) return null;
  const [business, entry] = await Promise.all([
    businessReport(localPreview, range).catch(() => null),
    entryPeriod(localPreview, range).catch(() => null),
  ]);
  const { report, period, paths, payment: measured } = business ?? { report: null, period: null, paths: [], payment: null };
  const organicPeriod = period && (!entry || Date.parse(period.observedAt) > Date.parse(entry.observedAt)) ? period : entry;
  if (!report && !organicPeriod && !paths.length && !measured) return null;
  const event = (name: BusinessAnalytics["rows"][number]["event"]) => report?.rows.find(row => row.event === name);
  const payment = event("purchase");
  return {
    range: { start, end },
    scope: "session-organic-search",
    observedAt: report?.observedAt ?? null,
    registrations: event("sign_up")?.users ?? null,
    payers: measured?.payers ?? payment?.users ?? null,
    // The archive contains raw GA4 purchase events, not unique transactions.
    purchases: payment?.events ?? null,
    firstPayers: event("first_payment_completed")?.users ?? null,
    transactions: measured?.transactions ?? null,
    revenue: measured?.revenue ?? null,
    currency: measured?.currency ?? null,
    paths,
    organicPeriod,
  };
}
