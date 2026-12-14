import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import "server-only";
import { GA4_HOST_SCOPE, GA4_REGISTRATION_METRIC, ga4RegistrationFilter, FLATKEY_ENTRY_HOSTS, ga4HostFilter } from "../ga4-host-scope";

import { getGoogleReadAccessToken, GoogleReadError } from "../google-read-auth";
import { propertyToday, shiftDay, validRange, type DateRange } from "../seo-date-range";
import type { SearchRegionCode } from "../seo";
import { seoAcquisitionFilters, type SeoAcquisitionDay } from "../seo-earned-acquisition";
import { createHash } from "node:crypto";
import { reportDayStart } from "../seo-report-time.cjs";
import { growthExactTrafficSchema, type GrowthExactTrafficEvidence } from "../growth-exact-traffic";

export const GA4_ORGANIC_CHANNEL = "Organic Search";
export const GA4_CHANNEL_DIMENSION = "sessionDefaultChannelGroup";
export const GA4_REGISTRATION_EVENT = "sign_up_success";
const GA4_PROPERTY_ID = "541304395";
const GA4_TIMEZONE = "America/Los_Angeles";
const GA4_READ_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const PAGE_SIZE = 10_000;
const MAX_ROWS = 250_000;

export type Ga4OrganicDay = {
  date: string;
  sessions: number | null;
  /** Distinct users matching canonical OR legacy signup in one query, never summed by event. */
  registrations: number | null;
  registrationEvents: number | null;
  registrationEvidence?: "reported_daily_row" | "missing_daily_row";
};
export type Ga4OrganicPage = Ga4OrganicDay & { path: string; hostname: string };
export type Ga4ReportQuality = { complete: boolean; reasons: string[] };
export type Ga4OrganicResult = DateRange & {
  hostScope: typeof GA4_HOST_SCOPE;
  registrationMetric: typeof GA4_REGISTRATION_METRIC;
  propertyId: string;
  timezone: string;
  fetchedAt: string;
  daily: Ga4OrganicDay[];
  pages: Ga4OrganicPage[];
  quality: Record<"siteSessions" | "siteRegistrations" | "pageSessions" | "pageRegistrations", Ga4ReportQuality>;
};
export type Ga4RealtimeResult = {
  scope: "all-channels";
  propertyId: string;
  fetchedAt: string;
  windowMinutes: 30;
  activeUsers: number;
  activeUsersLast5Minutes: number;
  pageViews: number;
  registrationEvents: number;
  organicSearchAvailable: false;
};

type Row = {
  dimensionValues?: { value?: string }[];
  metricValues?: { value?: string }[];
};
type Report = {
  dimensionHeaders?: { name?: string }[];
  metricHeaders?: { name?: string }[];
  rows?: Row[];
  rowCount?: number;
  metadata?: {
    timeZone?: string;
    dataLossFromOtherRow?: boolean;
    subjectToThresholding?: boolean;
    emptyReason?: string;
    samplingMetadatas?: { samplesReadCount?: string; samplingSpaceSize?: string }[];
    dataTruncationReasons?: unknown[];
    schemaRestrictionResponse?: { activeMetricRestrictions?: unknown[] };
  };
};

type ReportQuery = {
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter?: unknown;
  dateRanges?: { startDate: string; endDate: string }[];
  minuteRanges?: { startMinutesAgo: number; endMinutesAgo: number }[];
  orderBys?: { dimension: { dimensionName: string } }[];
  limit?: string;
  offset?: string;
  keepEmptyRows?: boolean;
};

const exact = (fieldName: string, value: string) => ({
  filter: { fieldName, stringFilter: { matchType: "EXACT", value, caseSensitive: true } },
});

function propertyId() {
  const id = process.env.SEO_GA4_PROPERTY_ID?.trim() || GA4_PROPERTY_ID;
  if (!/^\d+$/.test(id)) throw new GoogleReadError("invalid_credentials", "GA4 属性 ID 无效。");
  return id;
}

async function accessToken() {
  return process.env.SEO_GA4_ACCESS_TOKEN?.trim() || await getGoogleReadAccessToken(GA4_READ_SCOPE);
}

async function requestReport(
  id: string,
  token: string,
  method: "runReport" | "runRealtimeReport",
  query: ReportQuery,
  allowUnmeasuredSummary = false,
): Promise<Report> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:${method}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(query),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new GoogleReadError("unavailable", "GA4 数据接口暂时不可用。");
  }
  if (!response.ok) {
    const status = response.status;
    if (status === 401) throw new GoogleReadError("auth_failed", "GA4 的 Google 访问凭据已失效。", status);
    if (status === 403) throw new GoogleReadError("forbidden", "当前 Google 凭据无法读取该 GA4 属性，请检查属性读权限及 analytics.readonly 授权。", status);
    if (status === 429) throw new GoogleReadError("rate_limited", "GA4 请求达到配额，请稍后重试。", status);
    throw new GoogleReadError("unavailable", `GA4 未能执行查询（HTTP ${status}）。`, status);
  }
  const report = await response.json().catch(() => null) as Report | null;
  const dimensions = query.dimensions?.map(({ name }) => name) ?? [];
  const metrics = query.metrics.map(({ name }) => name);
  const matchesHeaders = (headers: Report["dimensionHeaders"], expected: string[]) => {
    const actual = headers ?? [];
    return Array.isArray(actual) && actual.length === expected.length && actual.every((header, i) => header?.name === expected[i]);
  };
  // Production evidence: an unmatched dimensionless totalUsers query can return
  // only metadata, omitting headers and rows. Retain it as unmeasured, never 0.
  if (allowUnmeasuredSummary && method === "runReport" && dimensions.length === 0 && metrics.length === 1 && metrics[0] === "totalUsers"
    && report?.metadata?.timeZone === GA4_TIMEZONE && (report.dimensionHeaders === undefined || Array.isArray(report.dimensionHeaders) && report.dimensionHeaders.length === 0)
    && (report.metricHeaders === undefined || Array.isArray(report.metricHeaders) && report.metricHeaders.length === 0)
    && (report.rows === undefined || Array.isArray(report.rows) && report.rows.length === 0) && (report.rowCount === undefined || report.rowCount === 0)) return report;
  if (!report || !matchesHeaders(report.dimensionHeaders, dimensions) || !matchesHeaders(report.metricHeaders, metrics)
    || (report.rows !== undefined && !Array.isArray(report.rows))
    || (report.rowCount !== undefined && (!Number.isSafeInteger(report.rowCount) || report.rowCount < 0))) {
    // Only schema metadata is logged: never query values, access tokens, users or page URLs.
    const names = (headers: Report["dimensionHeaders"]) => Array.isArray(headers) ? headers.map(header => typeof header?.name === "string" && /^[A-Za-z0-9_:]{1,100}$/.test(header.name) ? header.name : "unrecognized") : null;
    console.warn(JSON.stringify({ kind: "ga4-report-schema", method, expectedDimensions: dimensions, expectedMetrics: metrics, dimensions: names(report?.dimensionHeaders), metrics: names(report?.metricHeaders), rowCount: report?.rowCount ?? null, rowArrayLength: Array.isArray(report?.rows) ? report.rows.length : null, timezone: report?.metadata?.timeZone ?? null }));
    throw new GoogleReadError("invalid_response", "GA4 返回的报表字段或行数不符合查询。");
  }
  return report;
}

function qualityReasons(report: Report): string[] {
  const metadata = report.metadata;
  if (!metadata) return [];
  return [
    metadata.subjectToThresholding ? "thresholding" : null,
    metadata.dataLossFromOtherRow ? "other_row" : null,
    metadata.samplingMetadatas?.some(row => row.samplesReadCount !== row.samplingSpaceSize) ? "sampling" : null,
    metadata.dataTruncationReasons?.length ? "data_truncation" : null,
    metadata.schemaRestrictionResponse?.activeMetricRestrictions?.length ? "restricted_metrics" : null,
    metadata.emptyReason ? "empty_reason" : null,
  ].filter((reason): reason is string => reason !== null);
}

function metric(row: Row, index: number): number {
  const value = row.metricValues?.[index]?.value;
  const count = Number(value);
  if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(count)) {
    throw new GoogleReadError("invalid_response", "GA4 返回了无效计数。");
  }
  return count;
}


/** Measure mutually exclusive acquisition categories without grouping by hostname or campaign. */
export async function fetchGa4SeoAcquisition(
  site: { domain: string; ga4: string; ga4TimeZone: string; hosts: readonly string[] },
  range: DateRange,
): Promise<SeoAcquisitionDay[]> {
  const { ga4, ga4TimeZone, hosts } = site;
  if (!validRange(range) || range.end >= propertyToday(ga4TimeZone)) {
    throw new GoogleReadError("source_window_open", "SEO 来源统计需要已结束的 GA4 日期。");
  }
  const token = await accessToken();
  const scope = ga4HostFilter(hosts);
  const filters = seoAcquisitionFilters(site.domain);
  const read = async (dimensionFilter: unknown, metricName = "sessions") => {
    const report = await requestReport(ga4, token, "runReport", {
      dimensions: [{ name: "date" }],
      metrics: [{ name: metricName }],
      dateRanges: [{ startDate: range.start, endDate: range.end }],
      dimensionFilter,
      limit: "366",
    });
    if (report.metadata?.timeZone !== ga4TimeZone || qualityReasons(report).length
      || (report.rowCount ?? 0) !== (report.rows?.length ?? 0)) {
      throw new GoogleReadError("source_quality_incomplete", "GA4 来源或报表覆盖需要复查。");
    }
    const days = new Map<string, number>();
    for (const row of report.rows ?? []) {
      const raw = row.dimensionValues?.[0]?.value;
      const day = /^\d{8}$/.test(raw ?? "") ? raw!.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3") : "";
      if (day < range.start || day > range.end || days.has(day)) {
        throw new GoogleReadError("invalid_response", "GA4 返回了无效或重复的来源日。");
      }
      days.set(day, metric(row, 0));
    }
    return days;
  };
  const firstOrganic = exact("firstUserPrimaryChannelGroup", "Organic Search");
  // The conversion denominator is the same first-user cohort and daily unique
  // user metric as the signup numerator, scoped to the Flatkey GA4 property.
  const registration = site.domain === "flatkey.ai" ? Promise.all([
    read(firstOrganic, "totalUsers"),
    read({ andGroup: { expressions: [firstOrganic, exact("eventName", "sign_up_success")] } }, "totalUsers"),
  ]).catch(() => null) : null;
  // The unrestricted report establishes whether GA4 has observed a site-day.
  // Verify omitted baseline dates with the same exact-scope scalar check used for organic traffic.
  const [baseline, organic, external, owned] = await Promise.all([
    read(scope),
    ...([filters.organic, filters.external, filters.owned].map(filter =>
      read({ andGroup: { expressions: [scope, filter] } }))),
  ]);
  for (const source of [organic, external, owned]) {
    if ([...source.keys()].some(date => !baseline.has(date))) {
      throw new GoogleReadError("invalid_response", "GA4 来源日期缺少同口径会话基线。");
    }
  }
  const verified = await verifiedSessionDates(range, ga4, ga4TimeZone, {
    values: new Map([...baseline].map(([date, sessions]) => [date, [sessions]])),
    dimensionFilter: scope,
    quality: { complete: true, reasons: [] },
  }, token);
  const cohort = await registration;
  return verified.daily.flatMap(({ date, sessions }) => {
    if (sessions === null) return [];
    const observedAt = verified.fetchedAt;
    const visitors = cohort?.[0].get(date), registered = cohort?.[1].get(date);
    const organicRegistration = visitors !== undefined && registered !== undefined && registered <= visitors
      ? { observedAt, visitors, registered } : undefined;
    const day = { date, observedAt, organic: organic.get(date) ?? 0, external: external.get(date) ?? 0, owned: owned.get(date) ?? 0, organicRegistration };
    if (day.organic + day.external + day.owned > sessions) {
      throw new GoogleReadError("invalid_response", "GA4 来源分项超过同日会话数。");
    }
    return [day];
  });
}

async function coreReport(
  id: string,
  token: string,
  range: DateRange,
  byPage: boolean,
  registration: boolean,
  country?: SearchRegionCode,
  timezone = GA4_TIMEZONE,
) {
  const dimensions = ["date", ...(byPage ? ["landingPage", "hostName"] : [])];
  const channel = exact(GA4_CHANNEL_DIMENSION, GA4_ORGANIC_CHANNEL);
  const filters: unknown[] = [channel, ...(id === GA4_PROPERTY_ID ? [ga4HostFilter(FLATKEY_ENTRY_HOSTS)] : [])];
  if (country) filters.push(exact("countryId", country));
  if (registration) filters.push(ga4RegistrationFilter());
  else if (byPage) filters.push(exact("eventName", "session_start"));
  const query: ReportQuery = {
    dateRanges: [{ startDate: range.start, endDate: range.end }],
    dimensions: dimensions.map(name => ({ name })),
    metrics: (registration ? ["totalUsers", "eventCount"] : ["sessions"]).map(name => ({ name })),
    dimensionFilter: filters.length > 1 ? { andGroup: { expressions: filters } } : channel,
    orderBys: dimensions.map(dimensionName => ({ dimension: { dimensionName } })),
    limit: String(PAGE_SIZE),
  };
  const values = new Map<string, number[]>();
  const reasons = new Set<string>();
  let readRows = 0;
  let totalRows: number | undefined;
  do {
    const report = await requestReport(id, token, "runReport", { ...query, offset: String(readRows) });
    if (report.metadata?.timeZone && report.metadata.timeZone !== timezone) {
      throw new GoogleReadError("invalid_response", `GA4 属性时区与配置的 ${timezone} 不一致。`);
    }
    for (const reason of qualityReasons(report)) reasons.add(reason);
    const rows = report.rows ?? [];
    const reportedRows = report.rowCount ?? rows.length;
    totalRows ??= reportedRows;
    if (reportedRows !== totalRows || rows.length > PAGE_SIZE || readRows + rows.length > reportedRows) {
      throw new GoogleReadError("invalid_response", "GA4 分页结果发生变化，请重新采集。");
    }
    for (const row of rows) {
      const rawDate = row.dimensionValues?.[0]?.value ?? "";
      const date = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
      if (!/^\d{8}$/.test(rawDate) || date < range.start || date > range.end || !validRange({ start: date, end: date })) {
        throw new GoogleReadError("invalid_response", "GA4 返回了查询区间以外或无效的日期。");
      }
      const path = row.dimensionValues?.[1]?.value;
      // GA4 also has traffic without a known landing path. Site totals are queried independently.
      if (byPage && (!path?.startsWith("/") || path.startsWith("//"))) continue;
      const hostname = row.dimensionValues?.[2]?.value?.trim().toLowerCase();
      if (byPage && (!hostname || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(hostname))) { reasons.add("unknown_hostname"); continue; }
      const key = byPage ? `${date}\t${hostname}\t${path}` : date;
      if (values.has(key)) throw new GoogleReadError("invalid_response", "GA4 返回了重复的日期与页面行。");
      values.set(key, query.metrics.map((_, index) => metric(row, index)));
    }
    readRows += rows.length;
    if (rows.length === 0) break;
  } while (readRows < Math.min(totalRows, MAX_ROWS));
  if (readRows < totalRows) reasons.add("incomplete_pagination");
  const quality: Ga4ReportQuality = { complete: reasons.size === 0, reasons: [...reasons] };
  return {
    values,
    quality,
    dimensionFilter: query.dimensionFilter,
    // Missing signup rows cannot establish zero: older server events can lack
    // hostname/source attribution and therefore be excluded by the query.
    // An explicit returned row with value 0 remains a measured zero.
    count: (key: string, index = 0) => values.get(key)?.[index] ?? (quality.complete && !registration ? 0 : null),
  };
}

/** Collect the GA4 site's and landing paths' daily metrics under the same session channel filter. */
export async function fetchGa4Organic(range: DateRange, country?: SearchRegionCode): Promise<Ga4OrganicResult> {
  if (!validRange(range) || range.end >= propertyToday() || Date.parse(range.end) - Date.parse(range.start) > 365 * 86_400_000) {
    throw new RangeError("请选择 GA4 属性时区内 1 至 366 个已结束日。");
  }
  const id = propertyId();
  const token = await accessToken();
  const [siteSessions, siteRegistrations, pageSessions] = await Promise.all([
    coreReport(id, token, range, false, false, country),
    coreReport(id, token, range, false, true, country),
    coreReport(id, token, range, true, false, country),
  ]);
  const verifiedSessions = await verifiedSessionDates(range, id, GA4_TIMEZONE, siteSessions, token);
  const sessionsByDate = new Map(verifiedSessions.daily.map(day => [day.date, day.sessions]));
  // hostName is event-scoped. At signup it can be console.flatkey.ai while
  // landingPage still describes a website entry. Until a session landing-host
  // dimension/funnel is verified, that pair must never create a conversion URL.
  const pageRegistrations = { values: new Map<string, number[]>(), count: (_key: string, _index = 0): number | null => null,
    quality: { complete: false, reasons: ["landing_host_attribution_unverified"] } };
  const daily: Ga4OrganicDay[] = [];
  for (let date = range.start; date <= range.end; date = shiftDay(date, 1)) {
    daily.push({ date, sessions: sessionsByDate.get(date) ?? null, registrations: siteRegistrations.count(date), registrationEvents: siteRegistrations.count(date, 1),
      ...(siteRegistrations.quality.complete ? { registrationEvidence: siteRegistrations.values.has(date) ? "reported_daily_row" as const : "missing_daily_row" as const } : {}) });
  }
  const pages = [...new Set([...pageSessions.values.keys(), ...pageRegistrations.values.keys()])].sort().map(key => ({
    date: key.slice(0, 10),
    hostname: key.split("\t")[1],
    path: key.split("\t")[2],
    sessions: pageSessions.count(key),
    registrations: pageRegistrations.count(key),
    registrationEvents: pageRegistrations.count(key, 1),
  }));
  return {
    ...range,
    hostScope: GA4_HOST_SCOPE, registrationMetric: GA4_REGISTRATION_METRIC, propertyId: id,
    timezone: GA4_TIMEZONE,
    fetchedAt: new Date().toISOString(),
    daily,
    pages,
    quality: {
      siteSessions: verifiedSessions.quality,
      siteRegistrations: siteRegistrations.quality,
      pageSessions: pageSessions.quality,
      pageRegistrations: pageRegistrations.quality,
    },
  };
}

/** GA4 Realtime exposes property-wide activity. Its schema has no session channel or landing URL dimension. */
export async function fetchGa4Realtime(): Promise<Ga4RealtimeResult> {
  const id = propertyId();
  const token = await accessToken();
  const summary = (minutes: number, metrics: string[], dimensionFilter?: unknown) => requestReport(id, token, "runRealtimeReport", {
    minuteRanges: [{ startMinutesAgo: minutes - 1, endMinutesAgo: 0 }],
    metrics: metrics.map(name => ({ name })),
    dimensionFilter,
  });
  const [last30, last5, registration] = await Promise.all([
    summary(30, ["activeUsers", "screenPageViews"]),
    summary(5, ["activeUsers"]),
    summary(30, ["eventCount"], exact("eventName", GA4_REGISTRATION_EVENT)),
  ]);
  const count = (report: Report, index = 0) => {
    const rows = report.rows ?? [];
    if (rows.length > 1 || (report.rowCount ?? rows.length) !== rows.length) {
      throw new GoogleReadError("invalid_response", "GA4 实时汇总返回了意外的行数。");
    }
    return rows[0] ? metric(rows[0], index) : 0;
  };
  return {
    scope: "all-channels",
    propertyId: id,
    fetchedAt: new Date().toISOString(),
    windowMinutes: 30,
    activeUsers: count(last30),
    activeUsersLast5Minutes: count(last5),
    pageViews: count(last30, 1),
    registrationEvents: count(registration),
    organicSearchAvailable: false,
  };
}

/** Cluster registration events are not verified; collect only independently reported sessions. */
export async function fetchGa4SiteSessions(range: DateRange, property: string, timezone: string, country?: SearchRegionCode) {
  if (!/^\d+$/.test(property) || !validRange(range) || range.end >= propertyToday(timezone)) {
    throw new RangeError("GA4 属性或日期无效");
  }
  const token = await accessToken();
  const report = await coreReport(property, token, range, false, false, country, timezone);
  return verifiedSessionDates(range, property, timezone, report, token);
}

async function verifiedSessionDates(
  range: DateRange,
  property: string,
  timezone: string,
  report: Pick<Awaited<ReturnType<typeof coreReport>>, "values" | "dimensionFilter" | "quality">,
  token: string,
) {
  const dates: string[] = [];
  for (let date = range.start; date <= range.end; date = shiftDay(date, 1)) dates.push(date);
  const missing = dates.filter(date => !report.values.has(date));
  const reasons = new Set(report.quality.reasons);
  let confirmedZero = false;
  if (report.quality.complete && missing.length) {
    // Date reports can omit zero rows. One scalar over just the omitted dates
    // proves they are all zero only if its nonnegative sessions total is 0.
    // Keep the original property/channel/country/host scope; never use an
    // unfiltered total, a metadata-only response or a quality-limited report.
    try {
      const confirmation = await requestReport(property, token, "runReport", {
        dateRanges: [{ startDate: range.start, endDate: range.end }],
        metrics: [{ name: "sessions" }],
        dimensionFilter: { andGroup: { expressions: [report.dimensionFilter, {
          filter: { fieldName: "date", inListFilter: { values: missing.map(date => date.replaceAll("-", "")), caseSensitive: true } },
        }] } },
        keepEmptyRows: true,
      });
      for (const reason of qualityReasons(confirmation)) reasons.add(reason);
      const rows = confirmation.rows ?? [];
      confirmedZero = confirmation.metadata?.timeZone === timezone && reasons.size === 0
        && confirmation.rowCount === 1 && rows.length === 1
        && (rows[0].dimensionValues ?? []).length === 0 && rows[0].metricValues?.length === 1
        && metric(rows[0], 0) === 0;
    } catch {
      // A confirmation failure must not discard independently observed days.
      reasons.add("zero_confirmation_unavailable");
    }
    if (!confirmedZero) reasons.add("missing_dates_unverified");
  }
  return { fetchedAt: new Date().toISOString(),
    quality: { complete: report.quality.complete && (!missing.length || confirmedZero), reasons: [...reasons] },
    daily: dates.map(date => ({ date, sessions: report.quality.complete
      ? report.values.get(date)?.[0] ?? (confirmedZero ? 0 : null) : null })) };
}

/** Cluster page sessions retain host identity; unverified conversion events stay null. */
export async function fetchGa4SitePages(range: DateRange, property: string, timezone: string, country?: SearchRegionCode) {
  if (!/^\d+$/.test(property) || !validRange(range) || range.end >= propertyToday(timezone)) throw new RangeError("GA4 属性或日期无效");
  const report = await coreReport(property, await accessToken(), range, true, false, country, timezone);
  return { fetchedAt: new Date().toISOString(), quality: report.quality,
    pages: [...report.values].map(([key, values]) => ({ date: key.split("\t")[0], hostname: key.split("\t")[1], path: key.split("\t")[2],
      sessions: report.quality.complete ? values[0] : null, registrations: null })) };
}

/** Period-unique users are queried without date/page dimensions, never summed from daily rows. */
export async function fetchGa4OrganicPeriod(range: DateRange, country?: SearchRegionCode) {
  if (!validRange(range) || range.end >= propertyToday() || Date.parse(range.end) - Date.parse(range.start) > 365 * 86_400_000) throw new RangeError("请选择 GA4 属性时区内 1 至 366 个已结束日。");
  const id = propertyId(), token = await accessToken();
  const report = async (registration: boolean) => {
    const filters: unknown[] = [exact(GA4_CHANNEL_DIMENSION, GA4_ORGANIC_CHANNEL), ga4HostFilter(FLATKEY_ENTRY_HOSTS)];
    if (country) filters.push(exact("countryId", country));
    if (registration) filters.push(ga4RegistrationFilter());
    const result = await requestReport(id, token, "runReport", {
      dateRanges: [{ startDate: range.start, endDate: range.end }], metrics: [{ name: "totalUsers" }],
      dimensionFilter: filters.length === 1 ? filters[0] : { andGroup: { expressions: filters } }, limit: "1",
    }, true);
    if (result.metadata?.timeZone !== GA4_TIMEZONE) throw new GoogleReadError("invalid_response", "GA4 区间汇总未返回可验证的属性时区");
    const rows = result.rows ?? [];
    if (rows.length > 1 || (result.rowCount ?? rows.length) !== rows.length) throw new GoogleReadError("invalid_response", "GA4 区间汇总返回意外行数");
    const reasons = qualityReasons(result);
    if (!rows.length && (result.rowCount === undefined || !result.metricHeaders?.length)) reasons.push("empty_response_unverified");
    return { value: rows[0] ? metric(rows[0], 0) : 0, reasons };
  };
  const [users, registrations] = await Promise.all([report(false), report(true)]);
  const reasons = [...new Set([...users.reasons.map(reason => `users:${reason}`), ...registrations.reasons.map(reason => `registrations:${reason}`)])];
  return { ...range, range, hostScope: GA4_HOST_SCOPE, registrationMetric: GA4_REGISTRATION_METRIC, propertyId: id, timezone: GA4_TIMEZONE, fetchedAt: new Date().toISOString(),
    scope: "session-organic-search" as const, users: users.reasons.length ? null : users.value,
    registrations: registrations.reasons.length ? null : registrations.value,
    quality: { complete: reasons.length === 0, reasons } };
}

/** Exact four-site goal window. Source metadata remains authoritative; only the
 * reporting interval is LA. Sparse buckets require a same-scope scalar zero
 * receipt, never an assumed zero. Runs inside the existing daily collector. */
export async function fetchGa4ExactOrganicWeek(
  site: GrowthExactTrafficEvidence["site"], property: string, sourceTimezone: string,
  range: DateRange, now = new Date(),
): Promise<GrowthExactTrafficEvidence> {
  if (!/^\d+$/.test(property) || !validRange(range) || Date.parse(range.end) - Date.parse(range.start) !== 6 * 86400000) {
    throw new GoogleReadError("invalid_response", "完整周属性或日期无效");
  }
  const nextDay = shiftDay(range.end, 1), from = Date.parse(reportDayStart(range.start)), to = Date.parse(reportDayStart(nextDay));
  if (to > now.getTime()) throw new GoogleReadError("source_window_open", "完整洛杉矶周尚未结束");
  const native = sourceTimezone === "America/Los_Angeles";
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: sourceTimezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const localHour = (instant: number) => {
    const parts = Object.fromEntries(format.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
    return `${parts.year}${parts.month}${parts.day}${parts.hour}`;
  };
  const instants = Array.from({ length: (to - from) / 3600000 }, (_, index) => from + index * 3600000);
  const buckets = native ? Array.from({ length: 7 }, (_, index) => shiftDay(range.start, index).replaceAll("-", "")) : instants.map(localHour);
  // Ambiguous source DST hours cannot be split with dateHour. Native LA uses
  // daily buckets (167/169-hour weeks remain correct); other ambiguities hold.
  if (new Set(buckets).size !== buckets.length) throw new GoogleReadError("source_hour_ambiguous", "原属性存在重复小时，不能凭dateHour拆分");
  const dimension = native ? "date" : "dateHour";
  const sourceDate = (hour: string) => `${hour.slice(0, 4)}-${hour.slice(4, 6)}-${hour.slice(6, 8)}`;
  const dates = native ? range : { start: sourceDate(localHour(from)), end: sourceDate(localHour(to - 3600000)) };
  const hostnames = site === "flatkey.ai" ? [...FLATKEY_ENTRY_HOSTS] : [site, `www.${site}`];
  const filters = [exact(GA4_CHANNEL_DIMENSION, GA4_ORGANIC_CHANNEL), ga4HostFilter(hostnames)];
  const bucketFilter = (values: string[]) => ({ filter: { fieldName: dimension, inListFilter: { values, caseSensitive: true } } });
  const query: ReportQuery = { dateRanges: [{ startDate: dates.start, endDate: dates.end }], dimensions: [{ name: dimension }], metrics: [{ name: "sessions" }],
    dimensionFilter: { andGroup: { expressions: [...filters, bucketFilter(buckets)] } }, keepEmptyRows: true, limit: "1000" };
  const token = await accessToken(), report = await requestReport(property, token, "runReport", query);
  if (report.metadata?.timeZone !== sourceTimezone || qualityReasons(report).length) throw new GoogleReadError("source_quality_incomplete", "原属性metadata时区或完整性未通过核验");
  const rows = report.rows ?? [], values = new Map<string, number>();
  if (report.rowCount !== undefined && report.rowCount !== rows.length || rows.length > buckets.length) throw new GoogleReadError("invalid_response", "完整周分桶未完整返回");
  for (const row of rows) {
    const key = row.dimensionValues?.[0]?.value;
    if (!key || !buckets.includes(key) || values.has(key) || row.dimensionValues?.length !== 1 || row.metricValues?.length !== 1) throw new GoogleReadError("invalid_response", "完整周分桶重复或越界");
    values.set(key, metric(row, 0));
  }
  const missing = buckets.filter(bucket => !values.has(bucket));
  if (missing.length) {
    const confirmation = await requestReport(property, token, "runReport", { dateRanges: query.dateRanges, metrics: query.metrics,
      dimensionFilter: { andGroup: { expressions: [...filters, bucketFilter(missing)] } }, keepEmptyRows: true });
    const zero = confirmation.rows ?? [];
    if (confirmation.metadata?.timeZone !== sourceTimezone || qualityReasons(confirmation).length || confirmation.rowCount !== 1 || zero.length !== 1
      || (zero[0].dimensionValues ?? []).length || zero[0].metricValues?.length !== 1 || metric(zero[0], 0) !== 0) {
      throw new GoogleReadError("source_buckets_unverified", "缺少时段未获同范围零值证据，保留待补");
    }
    for (const bucket of missing) values.set(bucket, 0);
  }
  const observedAt = new Date().toISOString(), digest = createHash("sha256").update(JSON.stringify(query)).digest("hex");
  const reference = `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport#sha256=${digest}`;
  return growthExactTrafficSchema.parse({ id: `ga4-week:${site}:${range.start}:${range.end}:${observedAt}`, site, propertyId: property,
    ...range, timezone: "America/Los_Angeles", sourceTimezone: report.metadata.timeZone,
    metadata: { propertyId: property, timeZone: report.metadata.timeZone, observedAt, reference },
    source: "google-api", observedAt, reference, scope: "session-organic-search", channelDimension: GA4_CHANNEL_DIMENSION, channelValue: GA4_ORGANIC_CHANNEL,
    hostScope: GA4_HOST_SCOPE, hostnames, complete: true, sessions: [...values.values()].reduce((sum, value) => sum + value, 0),
    intervalStart: new Date(from).toISOString(), intervalEnd: new Date(to).toISOString(), method: native ? "native_days" : "utc_hours",
    ...(native ? { days: buckets.map(date => ({ date: sourceDate(date), sessions: values.get(date)!, complete: true })) }
      : { hours: instants.map((instant, index) => ({ utcStart: new Date(instant).toISOString(), sourceDateHour: buckets[index], sessions: values.get(buckets[index])!, complete: true })) }),
  });
}

/** One measured whole-interval scalar for Flatkey's rolling seven closed LA
 * days. It is independent of fixed weekly buckets and never invents day rows. */
export async function fetchGa4RollingOrganicWeek(
  site: GrowthExactTrafficEvidence["site"], property: string, sourceTimezone: string,
  range: DateRange, now = new Date(),
): Promise<GrowthExactTrafficEvidence> {
  if (site !== "flatkey.ai" || property !== GA4_PROPERTY_ID || sourceTimezone !== GA4_TIMEZONE
    || !validRange(range) || Date.parse(range.end) - Date.parse(range.start) !== 6 * 86400000 || !Number.isFinite(now.getTime())) {
    throw new GoogleReadError("invalid_response", "滚动7日仅接受Flatkey原LA属性和连续完整7个自然日");
  }
  const from = Date.parse(reportDayStart(range.start)), to = Date.parse(reportDayStart(shiftDay(range.end, 1)));
  if (to > now.getTime()) throw new GoogleReadError("source_window_open", "滚动洛杉矶7日尚未结束");
  const query: ReportQuery = {
    dateRanges: [{ startDate: range.start, endDate: range.end }], metrics: [{ name: "sessions" }],
    dimensionFilter: { andGroup: { expressions: [exact(GA4_CHANNEL_DIMENSION, GA4_ORGANIC_CHANNEL), ga4HostFilter(FLATKEY_ENTRY_HOSTS)] } },
    keepEmptyRows: true, limit: "1",
  };
  const report = await requestReport(property, await accessToken(), "runReport", query);
  if (report.metadata?.timeZone !== GA4_TIMEZONE || qualityReasons(report).length) {
    throw new GoogleReadError("source_quality_incomplete", "滚动整段汇总的原属性时区或完整性未通过核验");
  }
  const rows = report.rows ?? [], row = rows[0];
  if (report.rowCount !== 1 || rows.length !== 1 || !row || typeof row !== "object" || Array.isArray(row)
    || row.dimensionValues !== undefined && (!Array.isArray(row.dimensionValues) || row.dimensionValues.length !== 0)
    || !Array.isArray(row.metricValues) || row.metricValues.length !== 1) {
    throw new GoogleReadError("invalid_response", "滚动整段汇总须有唯一实测会话行，缺失不能补零");
  }
  const sessions = metric(row, 0), observedAt = new Date().toISOString();
  const queryHash = createHash("sha256").update(JSON.stringify(query)).digest("hex");
  const reference = `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport#sha256=${queryHash}`;
  return growthExactTrafficSchema.parse({
    id: `ga4-rolling-week:${site}:${range.start}:${range.end}:${observedAt}`, site, propertyId: property,
    ...range, timezone: GA4_TIMEZONE, sourceTimezone: report.metadata.timeZone,
    metadata: { propertyId: property, timeZone: report.metadata.timeZone, observedAt, reference },
    source: "google-api", observedAt, reference, scope: "session-organic-search", channelDimension: GA4_CHANNEL_DIMENSION, channelValue: GA4_ORGANIC_CHANNEL,
    hostScope: GA4_HOST_SCOPE, hostnames: [...FLATKEY_ENTRY_HOSTS], complete: true, sessions,
    intervalStart: new Date(from).toISOString(), intervalEnd: new Date(to).toISOString(), method: "whole_interval_scalar",
    wholeIntervalScalar: { version: "ga4-whole-interval-v1", queryHash, observedAt, reference },
  });
}

type LaAcquisitionDay = { date: string; organic: number; external: number; owned: number };
export type AcquisitionDayCache = Map<string, { day: LaAcquisitionDay; references: string[] }>;

/** Scalar requests preserve whole-period distinct users; hour FILTERS align foreign properties to LA without summing users. */
export async function fetchGa4AcquisitionPeriod(site: { domain: string; ga4: string; ga4TimeZone: string; hosts: readonly string[] }, range: DateRange, now = new Date(), previous?: import("../seo-acquisition-period").AcquisitionPeriod, dayCache: AcquisitionDayCache = new Map()) {
  if (!validRange(range)) throw new GoogleReadError("invalid_response", "Invalid period");
  const from = Date.parse(reportDayStart(range.start)), to = Date.parse(reportDayStart(shiftDay(range.end, 1)));
  if (to > now.getTime()) throw new GoogleReadError("source_window_open", "LA period is open");
  const native = site.ga4TimeZone === "America/Los_Angeles";
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: site.ga4TimeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const localHour = (instant: number) => { const x = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value])); return `${x.year}${x.month}${x.day}${x.hour}`; };
  const buckets = Array.from({ length: (to - from) / 3600000 }, (_, index) => localHour(from + index * 3600000));
  if (!native && new Set(buckets).size !== buckets.length) throw new GoogleReadError("source_hour_ambiguous", "Ambiguous source hours");
  const sourceDate = (hour: string) => `${hour.slice(0, 4)}-${hour.slice(4, 6)}-${hour.slice(6, 8)}`;
  const hourScope = (hours: string[]) => ({
    sourceRange: { start: sourceDate(hours[0]), end: sourceDate(hours.at(-1)!) },
    boundary: [{ filter: { fieldName: "dateHour", inListFilter: { values: hours, caseSensitive: true } } }],
  });
  const periodScope = native ? { sourceRange: range, boundary: [] } : hourScope(buckets);
  const { sourceRange, boundary } = periodScope;
  const filters = seoAcquisitionFilters(site.domain), token = await accessToken(), references: string[] = [];
  const retain = async (query: ReportQuery, report: Report) => {
    if (!process.env.SEO_ACQUISITION_SOURCE_DIR) return;
    const hash = createHash("sha256").update(JSON.stringify(query)).digest("hex"), directory = process.env.SEO_ACQUISITION_SOURCE_DIR;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, `${site.domain}-${range.start}-${range.end}-${hash}.json`), JSON.stringify({ observedAt: new Date().toISOString(), property: site.ga4, query, report }, null, 2) + "\n", { mode: 0o600 });
  };
  const read = async (filter: unknown, name = "sessions", hostScoped = true, scope = periodScope, receipts = references) => {
    const { start, end } = scope.sourceRange;
    const query: ReportQuery = { dateRanges: [{ startDate: start, endDate: end }], metrics: [{ name }],
      dimensionFilter: { andGroup: { expressions: [...(hostScoped ? [ga4HostFilter(site.hosts)] : []), ...scope.boundary, filter] } }, keepEmptyRows: true, limit: "1" };
    const report = await requestReport(site.ga4, token, "runReport", query);
    await retain(query, report);
    if (report.metadata?.timeZone !== site.ga4TimeZone || qualityReasons(report).length || report.rows?.length !== 1 || report.rowCount !== 1 || (report.rows[0].dimensionValues?.length ?? 0) !== 0) throw new GoogleReadError("source_quality_incomplete", "Exact period scalar unavailable");
    const value = metric(report.rows[0], 0);
    receipts.push(`https://analyticsdata.googleapis.com/v1beta/properties/${site.ga4}:runReport#sha256=${createHash("sha256").update(JSON.stringify(query)).digest("hex")}`);
    return value;
  };
  const [organic, external, owned] = previous ? [previous.organic, previous.external, previous.owned] : await Promise.all([read(filters.organic), read(filters.external), read(filters.owned)]);
  const seo = { orGroup: { expressions: [filters.organic, filters.external, filters.owned] } };
  const optional = async (filter: unknown, name: string, hostScoped = true) => read(filter, name, hostScoped).catch(() => null);
  const [users, registrations, organicRegistrations] = await Promise.all([
    previous ? previous.users : optional(seo, "totalUsers"),
    previous?.registrationScope === "property-distinct-first-user-v1" ? previous.registrations : optional(exact("eventName", "sign_up_success"), "totalUsers", false),
    previous?.registrationScope === "property-distinct-first-user-v1" ? previous.organicRegistrations : optional({ andGroup: { expressions: [exact("eventName", "sign_up_success"), exact("firstUserPrimaryChannelGroup", "Organic Search")] } }, "totalUsers", false),
  ]);
  // Daily sessions and distinct whole-period reports have independent aggregation boundaries.
  const dailyDates = Array.from({ length: (Date.parse(range.end) - Date.parse(range.start)) / 86400000 + 1 }, (_, i) => shiftDay(range.start, i));
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  const hourDay = new Map(buckets.map((bucket, index) => [bucket, dayFormat.format(new Date(from + index * 3600000))]));
  let daily = previous?.daily;
  try {
    if (!daily && !native && site.domain === "modelfit.cc") {
      // Group the hour filters by LA day. Keep time out of the response dimensions
      // so GA4 counts each session once within an individual day's boundary.
      const hoursByDay = new Map(dailyDates.map(date => [date, [] as string[]]));
      for (const [hour, date] of hourDay) hoursByDay.get(date)!.push(hour);
      const exactDays: LaAcquisitionDay[] = [];
      for (const [date, hours] of hoursByDay) {
        const cacheKey = `${site.ga4}:${date}`;
        let reading = dayCache.get(cacheKey);
        if (!reading) {
          const dayReferences: string[] = [];
          const scope = hourScope(hours);
          const values = await Promise.allSettled([filters.organic, filters.external, filters.owned]
            .map(filter => read(filter, "sessions", true, scope, dayReferences)));
          const [organic, external, owned] = values.map(value => {
            if (value.status === "rejected") throw value.reason;
            return value.value;
          });
          reading = { day: { date, organic, external, owned }, references: dayReferences };
          dayCache.set(cacheKey, reading);
        }
        exactDays.push(reading.day);
        references.push(...reading.references);
      }
      daily = exactDays;
    } else if (!daily) {
      const dailyRows = new Map(dailyDates.map(date => [date, { date, organic: 0, external: 0, owned: 0 }]));
      for (const [key, expected] of [["organic", organic], ["external", external], ["owned", owned]] as const) {
        const query: ReportQuery = { dateRanges: [{ startDate: sourceRange.start, endDate: sourceRange.end }], dimensions: [{ name: native ? "date" : "dateHour" }], metrics: [{ name: "sessions" }],
          dimensionFilter: { andGroup: { expressions: [ga4HostFilter(site.hosts), ...boundary, filters[key]] } }, keepEmptyRows: true, limit: "10000" };
        const report = await requestReport(site.ga4, token, "runReport", query);
        await retain(query, report);
        if (report.metadata?.timeZone !== site.ga4TimeZone || qualityReasons(report).length || (report.rowCount ?? 0) !== (report.rows?.length ?? 0)) throw Error("daily_quality");
        const seen = new Set<string>(); let total = 0;
        for (const row of report.rows ?? []) {
          const raw = row.dimensionValues?.[0]?.value ?? "";
          const day = native ? `${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}` : hourDay.get(raw);
          if (!day || !dailyRows.has(day) || seen.has(raw)) throw Error("daily_boundary");
          seen.add(raw); const value = metric(row, 0); total += value; dailyRows.get(day)![key] += value;
        }
        if (!native && total !== expected) throw Error("daily_scalar_mismatch");
        references.push(`https://analyticsdata.googleapis.com/v1beta/properties/${site.ga4}:runReport#sha256=${createHash("sha256").update(JSON.stringify(query)).digest("hex")}`);
      }
      daily = [...dailyRows.values()];
    }
  } catch { /* Preserve exact scalar evidence when the daily source is incomplete. */ }
  return { site: site.domain, property: site.ga4, sourceTimezone: site.ga4TimeZone, timezone: "America/Los_Angeles" as const, ...range,
    intervalStart: new Date(from).toISOString(), intervalEnd: new Date(to).toISOString(), observedAt: new Date().toISOString(),
    scope: "seo-earned-sessions-v2" as const, registrationScope: "property-distinct-first-user-v1" as const, method: native ? "native_scalar" as const : "source_hour_filter_scalar" as const,
    organic, external, owned, users, registrations, organicRegistrations, ...(daily ? { daily } : {}), references: [...(previous?.references ?? []), ...references], complete: true as const };
}
