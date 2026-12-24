import { prisma } from "@/lib/prisma";
import { GA4_HOST_SCOPE, isFlatkeyEntryHost } from "@/lib/ga4-host-scope";
import { publicLandingPath } from "@/lib/organic-performance";
import { growthWebsitePageUrl } from "@/lib/growth-live-page";
import { analyticsObservationSchema, landingTrafficDays, type AnalyticsObservation } from "@/lib/seo-analytics";
import { readAnalyticsEvidence } from "@/lib/seo-analytics-files";
import { latestClosedLa7DayRange, validRange, type DateRange } from "@/lib/seo-date-range";
import { classifyPage, PAGE_CATEGORIES } from "@/lib/seo-page-inventory";
import type { WorkflowHistoricalImport, WorkflowPublication } from "@/lib/seo-workflow";

const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

// Match the exact language and page. Never display a planned title, a draft,
// or an update that had not yet been published during the selected interval.
function publicationTitles(range: DateRange, publications: readonly WorkflowPublication[], history: readonly WorkflowHistoricalImport[]) {
  const titles = new Map<string, { at: number; title: string }>();
  function record(page: Pick<WorkflowPublication, "pageUrl" | "title" | "publishedAt">) {
    const at = Date.parse(page.publishedAt), title = page.title.trim();
    if (!title || !Number.isFinite(at) || la.format(at) > range.end) return;
    if ((titles.get(page.pageUrl)?.at ?? -Infinity) < at) titles.set(page.pageUrl, { at, title });
  }
  for (const page of publications) {
    if (page.siteDomain === "flatkey.ai" && page.status === "verified" && page.verifiedAt && page.verificationRecordedAt) record(page);
  }
  for (const archive of history) {
    if (archive.siteDomain !== "flatkey.ai") continue;
    for (const page of archive.publications) if (page.verificationState === "live_verified") record(page);
  }
  return titles;
}

// Keep the page path distinct from the title when no publication exists.
// Only public website landings belong here, not console or account routes.
function publicPage(url: string) {
  if (!growthWebsitePageUrl(url, "flatkey.ai")) return false;
  const path = new URL(url).pathname;
  return publicLandingPath(path);
}

async function pageReports(localPreview: boolean, range: DateRange, withSearch: boolean) {
  const now = new Date();
  if (!validRange(range) || range.end > latestClosedLa7DayRange(now).end) return null;
  const kinds: ("ga4-pages" | "gsc-pages")[] = withSearch ? ["ga4-pages", "gsc-pages"] : ["ga4-pages"];
  const records: AnalyticsObservation[] = localPreview
    ? await readAnalyticsEvidence(range, "all", undefined, kinds)
    : (await prisma.seoAnalyticsDay.findMany({
      where: { kind: { in: kinds }, date: { gte: range.start, lte: range.end } },
      select: { kind: true, date: true, payload: true },
    })).flatMap(({ kind, date, payload }) => {
      const parsed = analyticsObservationSchema.safeParse(payload);
      return parsed.success && parsed.data.date === date && parsed.data.kind === kind ? [parsed.data] : [];
    });
  const reports = records.filter(row => !row.country && row.date >= range.start && row.date <= range.end
    && Date.parse(row.observedAt) <= +now && la.format(new Date(row.observedAt)) > row.date);
  const ga = reports.filter(row => row.kind === "ga4-pages" && row.property === "541304395"
    && row.hostScope === GA4_HOST_SCOPE && row.hostnameDimension === "hostName" && (row.sessionsComplete ?? row.complete)
    && row.rows.length < 50000 && row.rows.every(page => isFlatkeyEntryHost(page.hostname) && page.sessions !== null
      && !page.path.startsWith("//") && !page.path.includes("\\")));
  const series = landingTrafficDays(range, ga);
  const gaDays = series.filter(day => day.paths !== null).length;
  const search = reports.filter(row => row.kind === "gsc-pages" && row.property === "sc-domain:flatkey.ai" && row.complete && row.rows.length < 50000);

  // Landing sessions are additive. Unassigned visits and signups on a
  // different host must never be redistributed to these pages.
  const counts = new Map<string, number>();
  for (const { paths } of series) for (const [url, sessions] of paths ?? []) {
    if (sessions !== null && publicPage(url)) counts.set(url, (counts.get(url) ?? 0) + sessions);
  }
  return { counts, gaDays, search, days: series.length };
}

export async function loadOverviewLandingPages(localPreview: boolean, range: DateRange,
  publications: readonly WorkflowPublication[] = [], history: readonly WorkflowHistoricalImport[] = []) {
  const reports = await pageReports(localPreview, range, false);
  if (!reports?.gaDays) return null;
  const { counts, gaDays: days } = reports;
  const titles = publicationTitles(range, publications, history);
  const items = [...counts].filter(([, sessions]) => sessions > 0).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 10).map(([url, sessions]) => {
    const category = classifyPage(url);
    const kind = PAGE_CATEGORIES.find(([id]) => id === category)![1];
    const slug = new URL(url).pathname.split("/").filter(Boolean).at(-1);
    const topic = category === "home" ? "Flatkey 模型 API 与 GPU 算力" : slug === "prompts" ? "AI 提示词库" :
      slug ? decodeURI(slug).replace(/[-_]+/gu, " ") : null;
    return { url, sessions, kind, title: titles.get(url)?.title ?? null, topic };
  });
  return { range: { start: range.start, end: range.end }, days, partial: days < reports.days, items };
}

export type OverviewLandingPages = Awaited<ReturnType<typeof loadOverviewLandingPages>>;

export type OverviewPageMetric = {
  url: string;
  sessions: number | null;
  clicks: number | null;
  impressions: number | null;
  registrations: number | null;
  registrationRate: number | null;
};

// Match literal host, path, language and trailing slash. A fragment is not
// another landing page. A business query variant cannot claim its base URL.
export async function loadOverviewPageMetrics(localPreview: boolean, range: DateRange, urls?: readonly string[]) {
  const eligible = (url: string) => !/[?#]/u.test(url) && publicPage(url);
  const selected = new Set(urls?.filter(eligible));
  if (urls && !selected.size) return null;
  const reports = await pageReports(localPreview, range, true);
  if (!reports) return null;
  const { counts, gaDays, search } = reports;
  if (!urls) for (const url of counts.keys()) if (eligible(url)) selected.add(url);
  const gscDays = search.length;
  const totals = new Map<string, { clicks: number; impressions: number }>();
  for (const report of search) {
    if (report.kind !== "gsc-pages") continue;
    for (const page of report.rows) {
      if (!selected.has(page.url)) {
        if (urls || !eligible(page.url)) continue;
        selected.add(page.url);
      }
      const total = totals.get(page.url) ?? { clicks: 0, impressions: 0 };
      total.clicks += page.clicks;
      total.impressions += page.impressions;
      totals.set(page.url, total);
    }
  }
  // Only observed rows contribute. A missing URL is not a zero. The archive
  // cannot prove the session landing host at sign-up or distinct users over
  // the whole window, even when a legacy row contains a daily user count.
  const items: OverviewPageMetric[] = [...selected].map(url => ({
    url, sessions: counts.get(url) ?? null,
    clicks: totals.get(url)?.clicks ?? null, impressions: totals.get(url)?.impressions ?? null,
    registrations: null, registrationRate: null,
  }));
  return { range: { start: range.start, end: range.end }, gaDays, gscDays,
    partial: gaDays < reports.days || gscDays < reports.days, registrationsAvailable: false, items };
}

export type OverviewPageMetrics = Awaited<ReturnType<typeof loadOverviewPageMetrics>>;
