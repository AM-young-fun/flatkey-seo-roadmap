import "server-only";
import { z } from "zod";
import { FLATKEY_BUSINESS_HOSTS, FLATKEY_ENTRY_HOSTS, ga4HostFilter, ga4RegistrationFilter } from "../ga4-host-scope";
import { getGoogleReadAccessToken } from "../google-read-auth";
import { ORGANIC_PATH_LIMIT, organicPerformanceSchema, publicLandingPath, type OrganicPerformance } from "../organic-performance";
import { latestClosedLa7DayRange, shiftDay, validRange, type DateRange } from "../seo-date-range";
import { registrationRate } from "../weekly-traffic";
import { fetchGa4OrganicPeriod, GA4_CHANNEL_DIMENSION, GA4_ORGANIC_CHANNEL } from "./ga4-organic";

const property = "541304395";
const exact = (fieldName: string, value: string) =>
  ({ filter: { fieldName, stringFilter: { matchType: "EXACT", value, caseSensitive: true } } });
const header = z.object({ name: z.string() });
const value = z.object({ value: z.string() });
const responseSchema = z.object({
  metadata: z.object({
    timeZone: z.literal("America/Los_Angeles"), currencyCode: z.string().optional(),
    subjectToThresholding: z.literal(false).optional(), dataLossFromOtherRow: z.literal(false).optional(),
    emptyReason: z.literal("").optional(), dataTruncationReasons: z.array(z.unknown()).max(0).optional(),
    schemaRestrictionResponse: z.object({ activeMetricRestrictions: z.array(z.unknown()).max(0).optional() }).optional(),
    samplingMetadatas: z.array(z.object({ samplesReadCount: z.string(), samplingSpaceSize: z.string() })
      .refine(row => row.samplesReadCount === row.samplingSpaceSize)).optional(),
  }),
  dimensionHeaders: z.array(header).default([]), metricHeaders: z.array(header),
  rowCount: z.number().int().nonnegative(),
  rows: z.array(z.object({ dimensionValues: z.array(value).default([]), metricValues: z.array(value) })),
});

async function read(token: string, range: DateRange, query: "users" | "registrations" | "purchase") {
  const payment = query === "purchase";
  const dimensions = payment ? [] : ["landingPage"];
  const metrics = payment ? ["totalUsers", "transactions", "purchaseRevenue"] : ["totalUsers"];
  const filters = [ga4HostFilter(payment ? FLATKEY_BUSINESS_HOSTS : FLATKEY_ENTRY_HOSTS),
    exact(GA4_CHANNEL_DIMENSION, GA4_ORGANIC_CHANNEL),
    ...(payment ? [exact("eventName", "purchase")] : query === "registrations" ? [ga4RegistrationFilter()] : [])];
  const limit = payment ? 1 : 10000;
  const response = await fetch("https://analyticsdata.googleapis.com/v1beta/properties/" + property + ":runReport", {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20000),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      dateRanges: [{ startDate: range.start, endDate: range.end }],
      dimensions: dimensions.map(name => ({ name })), metrics: metrics.map(name => ({ name })),
      dimensionFilter: { andGroup: { expressions: filters } }, limit: String(limit),
    }),
  });
  if (!response.ok) throw Error("organic_performance_unavailable");
  const report = responseSchema.parse(await response.json());
  if (report.dimensionHeaders.map(h => h.name).join() !== dimensions.join() ||
      report.metricHeaders.map(h => h.name).join() !== metrics.join() ||
      report.rowCount !== report.rows.length || report.rowCount > limit ||
      report.rows.some(row => row.dimensionValues.length !== dimensions.length || row.metricValues.length !== metrics.length))
    throw Error("organic_performance_incomplete");
  return report;
}

function count(raw: string) {
  return /^\d+$/u.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}

async function byPath(token: string, range: DateRange, query: "users" | "registrations") {
  const report = await read(token, range, query);
  const result = new Map<string, number>();
  for (const row of report.rows) {
    const path = row.dimensionValues[0].value;
    if (!publicLandingPath(path)) continue;
    const users = count(row.metricValues[0].value);
    if (result.has(path) || users === null) throw Error("organic_path_invalid");
    result.set(path, users);
  }
  return result;
}

async function purchases(token: string, range: DateRange): Promise<OrganicPerformance["payment"]> {
  const report = await read(token, range, "purchase");
  if (!report.rows.length) return null;
  const [users, events, amount] = report.rows[0].metricValues.map(v => v.value);
  const payers = count(users), transactions = count(events);
  const currencyCode = report.metadata.currencyCode;
  const currency = currencyCode && /^[A-Z]{3}$/u.test(currencyCode) &&
    /^\d+(?:\.\d+)?$/u.test(amount) && Number.isFinite(Number(amount)) ? currencyCode : null;
  if (payers === null && transactions === null && currency === null) return null;
  return { payers, transactions, currency, revenue: currency ? Number(amount) : null };
}

async function distinctUsers(range: DateRange): Promise<OrganicPerformance["organicPeriod"]> {
  const result = await fetchGa4OrganicPeriod(range);
  const { users, registrations } = result;
  if (result.propertyId !== property || !result.quality.complete || users === null || registrations === null || registrations > users)
    return null;
  return { users, registrations, registrationRate: registrationRate(users, registrations),
    observedAt: result.fetchedAt, registrationEvent: result.registrationMetric };
}

export async function fetchOrganicLandingPaths(token: string, range: DateRange): Promise<OrganicPerformance["paths"]> {
  const [visitors, converted] = await Promise.all([
    byPath(token, range, "users").catch(() => null),
    byPath(token, range, "registrations").catch(() => null),
  ]);
  const rows = [...(visitors ?? [])].map(([path, users]) => {
    const value = converted?.get(path);
    const registrations = value !== undefined && value <= users ? value : null;
    return { path, users, registrations, registrationRate: registrations === null ? null : registrationRate(users, registrations) };
  });
  // A low-volume page with verified conversions should survive the size cap.
  // Reserve room for the original 20k report and the other interval metrics.
  const paths: OrganicPerformance["paths"] = [];
  let space = 42_000;
  for (const row of rows.sort((a,b) => Number(b.registrations !== null) - Number(a.registrations !== null) ||
    b.users - a.users || a.path.localeCompare(b.path))) {
    space -= JSON.stringify(row).length + 1;
    if (space < 0 || paths.length >= ORGANIC_PATH_LIMIT) break;
    paths.push(row);
  }
  return paths.sort((a,b) => b.users - a.users || a.path.localeCompare(b.path));
}

// Each dimensionless or landing-path report is a full-interval distinct-user
// query. hostName is an event dimension, never evidence of the landing host.
export async function fetchOrganicPerformance(range: DateRange): Promise<OrganicPerformance | null> {
  if (!validRange(range) || shiftDay(range.start, 6) !== range.end || range.end > latestClosedLa7DayRange().end ||
      (process.env.SEO_GA4_PROPERTY_ID?.trim() || property) !== property) return null;
  const token = process.env.SEO_GA4_ACCESS_TOKEN?.trim() ||
    await getGoogleReadAccessToken("https://www.googleapis.com/auth/analytics.readonly").catch(() => null);
  if (!token) return null;
  const [organicPeriod, paths, payment] = await Promise.all([
    distinctUsers(range).catch(() => null),
    fetchOrganicLandingPaths(token, range).catch(() => []),
    purchases(token, range).catch(() => null),
  ]);
  const result = organicPerformanceSchema.safeParse({ start: range.start, end: range.end, observedAt: new Date().toISOString(),
    pathScope: "landingPage-across-entry-hosts-v1", organicPeriod, paths, payment });
  return result.success ? result.data : null;
}
