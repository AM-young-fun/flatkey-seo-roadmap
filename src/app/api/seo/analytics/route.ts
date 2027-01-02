import { readTrafficReports } from "@/lib/services/seo-signals";
import { keywordPageRankKey } from "@/lib/keyword-page-ranking";
import { analyticsLocalPreview, authorizeAnalyticsRead, privateAnalyticsHeaders as headers } from "@/lib/seo-analytics-access";
import { authorizeSavedRankingCoverage } from "@/lib/services/ranking-coverage-access";
import { analyticsKinds, analyticsObservationSchema, analyticsStorageKind, analyticsView, landingTrafficDays, observedPageUrls, pageDailyView, pageQueryView, rangeDays, safeAnalyticsUrl } from "@/lib/seo-analytics";
import { browserGscRows, mergeBrowserGscEvidence, readBrowserGscEvidence } from "@/lib/browser-gsc-evidence";
import { loadPanel } from "@/lib/services/platform-panels";
import { readAnalyticsEvidence } from "@/lib/seo-analytics-files";
import { pageGroupChanges } from "@/lib/seo-page-group-changes";
import { weeklyAcquisitionRanges } from "@/lib/seo-acquisition-period";
import type { WorkflowPublication } from "@/lib/seo-workflow";
import { prisma } from "@/lib/prisma";
import { seoCountry } from "@/lib/seo";
import { CLUSTER_SITES, clusterDomainForProperty } from "@/lib/seo-cluster-sites";
import { clusterTraffic, clusterTrafficKind } from "@/lib/seo-cluster-traffic";
import { gscPeriodEnd, optimizationEffect, optimizationRange } from "@/lib/seo-page-effects";
import { pageOptimizationPriorities, pagePrioritySignals, type PagePriorityFilters } from "@/lib/seo-page-priority";
import { publishedKeywordRankLabels } from "@/lib/published-keyword-rank";
import { GROWTH_EXECUTION_SITES } from "@/lib/seo-growth-markets";
import { loadGrowthDashboardHistory, loadGrowthDashboardWorkspace } from "@/lib/services/growth-workspace";
import { oldPostMarkets, oldPostShortlist } from "@/lib/seo-old-post-shortlist";
import { withRequestReads } from "@/lib/request-read-scope";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { previousRange, propertyToday, seoToday, shiftDay, validRange } from "@/lib/seo-date-range";
import { overviewModule } from "@/lib/seo-overview-scope";
import { flatkeyBrandTraffic } from "@/lib/seo-brand-traffic";
import { trafficOverview, trafficPeriodComparison } from "@/lib/seo-traffic-overview";
import { closedTrafficSummaryDay, TRAFFIC_SUMMARY_KIND, trafficSummaryDaySchema, trafficSummaryPeriodKind, trafficSummaryPeriodSchema } from "@/lib/seo-traffic-summary";
import { readOverviewAcquisition } from "@/lib/services/seo-acquisition-period";
import { overviewModuleAnalytics, overviewTrafficAnalytics } from "@/lib/seo-overview-analytics";

export const dynamic = "force-dynamic";

async function readOldPostShortlist(request: Request, search: URLSearchParams) {
  if (!await authorizeAnalyticsRead(request) && !await authorizeSavedRankingCoverage(request)) {
    return Response.json({ message: "请先登录或使用只读采集凭据" }, { status: 401, headers });
  }
  if ([...search.keys()].length !== 1) return Response.json({ message: "旧文扫描不接受其他筛选参数" }, { status: 400, headers });
  return withRequestReads(async () => {
    try {
      const now = new Date(), local = analyticsLocalPreview(request), end = gscPeriodEnd(now);
      // Old-post research can use an older comparable window when recent source days are incomplete.
      const range = { start: shiftDay(end, -89), end };
      const scopes = oldPostMarkets.map(({ country, site }) => ({ country, site: site === "flatkey.ai" ? undefined : site }));
      const source = local ? Promise.all(scopes.map(({ country, site }) => readAnalyticsEvidence(range, country, site, ["gsc-pages"]))).then(rows => rows.flat())
        : prisma.seoAnalyticsDay.findMany({ where: { complete: true, date: { gte: range.start, lte: range.end },
          kind: { in: scopes.map(({ country, site }) => analyticsStorageKind("gsc-pages", country, site)) } }, select: { payload: true } })
          .then(rows => rows.map(row => analyticsObservationSchema.parse(row.payload)));
      const [observations, workflow, workspace, inventory] = await Promise.all([
        source, loadGrowthDashboardHistory(local), loadGrowthDashboardWorkspace(local, now),
        local ? [] : prisma.seoPageInventory.findMany({ where: { category: "blog" }, select: { url: true, firstSeen: true } }),
      ]);
      return Response.json(oldPostShortlist({ observations, workflow, targets: workspace.targets, inventory, now }), { headers });
    } catch {
      return Response.json({ message: "旧文扫描来源读取未完成，请重试" }, { status: 503, headers });
    }
  });
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  if (search.get("view") === "old-post-shortlist") return readOldPostShortlist(request, search);
  if (!await authorizeAnalyticsRead(request)) return Response.json({ message: "请先登录" }, { status: 401, headers });
  const requestedCountry = search.get("country");
  const country = seoCountry(requestedCountry);
  if (requestedCountry !== null && requestedCountry !== country) {
    return Response.json({ message: "国家筛选无效" }, { status: 400, headers });
  }
  const range = { start: search.get("start") ?? "", end: search.get("end") ?? "" };
  if (search.get("view") === "page-group-changes") return readPageGroupChanges(request, search);
  if (search.get("view") === "traffic-overview") return readTrafficOverview(request, search, range);
  if (search.get("view") === "cluster-traffic") return readClusterTraffic(request, search, range);
  const urls = [...new Set(search.getAll("url"))];
  const allPages = search.get("pages") === "all", pageDaily = search.get("pageDaily") === "1";
  const pageQueries = search.get("pageQueries") === "1";
  const priority = search.get("priority") === "1";
  const effectAt = search.get("effectAt");
  const requestedModule = search.get("module");
  const module = overviewModule(requestedModule);
  const requestedSite = search.get("site");
  const site = CLUSTER_SITES.find(entry => entry.domain === requestedSite);
  const siteDomain = site?.domain ?? "flatkey.ai";
  const priorityFilters = { page: Number(search.get("page") ?? 1),
    rank: search.get("rank") ?? "all", signal: search.get("signal") ?? "all" } as PagePriorityFilters;
  const viewMode = search.get("view");
  const overview = viewMode === "overview-traffic", brandTraffic = viewMode === "brand-traffic";
  const compareStart = search.get("compareStart"), compareEnd = search.get("compareEnd");
  const comparison = compareStart !== null || compareEnd !== null ? { start: compareStart ?? "", end: compareEnd ?? "" } : null;
  try {
    const days = rangeDays(range);
    if (brandTraffic && ([...search.keys()].some(key => !["view", "start", "end"].includes(key) || search.getAll(key).length !== 1)
      || range.end >= propertyToday("America/Los_Angeles"))) throw new Error("无效品牌词统计范围");
    if (overview) {
      const keys = ["view", "start", "end", "compareStart", "compareEnd", "country", "module"];
      const today = propertyToday("America/Los_Angeles");
      if ([...search.keys()].some(key => !keys.includes(key) || search.getAll(key).length !== 1)
        || requestedModule !== null && requestedModule !== module || range.end >= today || comparison && comparison.end >= today) throw new Error("无效总览范围");
      if (comparison) rangeDays(comparison);
    }
    if (priority) {
      const keys = ["start", "end", "site", "country", "priority", "rank", "signal", "page"];
      if ([...search.keys()].some(key => !keys.includes(key) || search.getAll(key).length !== 1)
        || days.length > 35 || !GROWTH_EXECUTION_SITES.some(site => site === siteDomain)
        || !Number.isSafeInteger(priorityFilters.page) || priorityFilters.page < 1
        || priorityFilters.rank !== "all" && !Object.hasOwn(publishedKeywordRankLabels, priorityFilters.rank)
        || priorityFilters.signal !== "all" && !pagePrioritySignals.includes(priorityFilters.signal)) throw new Error("无效优先级范围");
    }
    if (effectAt && (!pageDaily || !Number.isFinite(Date.parse(effectAt)) || Date.parse(effectAt) > Date.now()
      || optimizationRange(effectAt, range.end).start !== range.start)) throw new Error("无效上线日期");
    // The cluster comparison uses one Beijing date range. Import still checks each source's timezone.
    if (range.end >= seoToday() || urls.length > 25 || !urls.every(value => {
      if (!safeAnalyticsUrl(value)) return false;
      const domain = site?.domain ?? "flatkey.ai", host = new URL(value).hostname;
      return host === domain || host.endsWith(`.${domain}`);
    })
      || pageDaily && (urls.length !== 1 || allPages) || pageQueries && urls.length > 1
      || requestedSite !== null && requestedSite !== "flatkey.ai" && !site
      || requestedModule !== null && (requestedModule !== module || pageQueries || pageDaily || urls.length > 0)) throw new Error("无效筛选");
  } catch {
    return Response.json({ message: "请选择已结束日期；一次最多366天和25个所选站点页面。" }, { status: 400, headers });
  }
  try {
    if (brandTraffic) {
      const source = analyticsLocalPreview(request) ? await readAnalyticsEvidence(range, "all", undefined, ["gsc-page-queries"])
        : (await prisma.seoAnalyticsDay.findMany({ where: { date: { gte: range.start, lte: range.end }, kind: { in: ["gsc-page-queries"] } },
          select: { payload: true } })).flatMap(row => {
            const result = analyticsObservationSchema.safeParse(row.payload);
            return result.success ? [result.data] : [];
          });
      return Response.json(flatkeyBrandTraffic(range, source), { headers });
    }
    if (overview) {
      const started = performance.now(), local = analyticsLocalPreview(request);
      const sources = module === "all" ? ["ga4-site" as const] : ["ga4-pages" as const, "gsc-pages" as const];
      const currentKinds = module === "all" ? [...sources, "ga4-pages" as const] : sources;
      const requests = [{ range, kinds: currentKinds }, ...(comparison ? [{ range: comparison, kinds: sources }] : [])];
      const sourceRows = local ? (await Promise.all(requests.map(entry => readAnalyticsEvidence(entry.range, country, undefined, entry.kinds)))).flat()
        : (await prisma.seoAnalyticsDay.findMany({ where: { OR: requests.map(entry => ({
          date: { gte: entry.range.start, lte: entry.range.end },
          kind: { in: entry.kinds.map(kind => analyticsStorageKind(kind, country)) },
        })) }, select: { payload: true } })).map(row => analyticsObservationSchema.parse(row.payload));
      const rows = [...new Map(sourceRows.filter(row => !clusterDomainForProperty(row.property) && (row.country ?? "all") === country)
        .map(row => [`${row.date}:${row.kind}`, row])).values()];
      const responseHeaders = new Headers(headers);
      responseHeaders.set("Server-Timing", `overview-traffic;dur=${Math.round(performance.now() - started)}`);
      return Response.json(overviewTrafficAnalytics(range, comparison, module, country, rows), { headers: responseHeaders });
    }
    // Site summaries use only daily site totals. Reading the page archives here
    // also deserializes and validates every landing/search URL for no output.
    const siteSummary = !urls.length && !allPages && !pageDaily && requestedModule === null;
    const kinds = priority ? ["gsc-pages" as const] : pageQueries ? ["gsc-page-queries" as const]
      : siteSummary ? ["ga4-site" as const, "gsc-site" as const]
        : analyticsKinds.filter(kind => kind !== "gsc-page-queries");
    const local = analyticsLocalPreview(request);
    const readObservations = async () => local ? readAnalyticsEvidence(range, country, site?.domain, kinds)
      : (await prisma.seoAnalyticsDay.findMany({
        where: { date: { gte: range.start, lte: range.end }, kind: { in: kinds.map(kind => analyticsStorageKind(kind, country, site?.domain)) } },
        select: { payload: true },
      })).map(row => analyticsObservationSchema.parse(row.payload))
        .filter(row => clusterDomainForProperty(row.property) === site?.domain && (row.country ?? "all") === country);
    if (priority) {
      const now = new Date();
      const [rows, workflow, inventory] = await Promise.all([
        readObservations(), loadWorkflowSnapshot({ allHistory: true }, local), loadGrowthDashboardWorkspace(local, now, siteDomain),
      ]);
      const list = pageOptimizationPriorities(rows, workflow, inventory.targets, siteDomain, country, now, priorityFilters);
      const targets = new Map(inventory.targets.map(target => [target.id, target]));
      const bindings = list.rows.map(row => {
        const target = targets.get(row.targetId);
        return target?.country && target.language
          ? { site: target.site, country: target.country, language: target.language, keyword: row.keyword, url: row.url } : null;
      });
      const { loadKeywordPageRanks } = await import("@/lib/services/keyword-page-ranking");
      const { ranks, partial } = await loadKeywordPageRanks(bindings.flatMap(binding => binding ? [binding] : []), local);
      return Response.json({ ...list, rows: list.rows.map((row, index) => ({
        ...row, ranking: bindings[index] ? ranks.get(keywordPageRankKey(bindings[index]!)) ?? null : null,
      })), rankPartial: partial }, { headers });
    }
    let rows = await readObservations();
    if (siteSummary && country === "all" && rows.filter(r=>r.kind==="gsc-site" && r.complete).length < rangeDays(range).length) {
      const mounted = await loadPanel("knowledge",local).catch(()=>null);
      const extra = mounted?.browserGsc ? browserGscRows(mounted.browserGsc) : await readBrowserGscEvidence();
      const supplement = extra.filter(item => item.date >= range.start && item.date <= range.end &&
        clusterDomainForProperty(item.property) === site?.domain);
      rows = mergeBrowserGscEvidence(rows, supplement);
    }
    if (requestedModule !== null) return Response.json({ ...overviewModuleAnalytics(range, module, rows), country, site: site?.domain ?? "flatkey.ai" }, { headers });
    if (site && !pageQueries && !urls.length && !allPages) {
      const view = analyticsView(range, [], rows);
      const searchByDay = new Map(rows.flatMap(row => row.kind === "gsc-site" ? [[row.date, row] as const] : []));
      const daily = view.daily.map(day => {
        const search = searchByDay.get(day.date);
        return { ...day, clicks: search?.clicks ?? null, impressions: search?.impressions ?? null, searchFinal: search?.complete ?? false };
      });
      return Response.json({ site: site.domain, country, daily }, { headers });
    }
    if (pageQueries) return Response.json({ ...pageQueryView(range, rows, urls[0]), country, site: site?.domain ?? "flatkey.ai" }, { headers });
    const view = { ...analyticsView(range, allPages ? observedPageUrls(rows) : urls, rows), country, site: site?.domain ?? "flatkey.ai" };
    if (pageDaily) return Response.json({ ...view, pageDaily: pageDailyView(range, urls[0], rows),
      ...(effectAt ? { optimizationEffect: optimizationEffect({ url: urls[0], site: site?.domain ?? "flatkey.ai", country, publishedAt: effectAt, end: range.end, now: new Date(), observations: rows }) } : {}) }, { headers });
    if (allPages && search.get("landingDaily") === "1") {
      return Response.json({ ...view, landingDaily: landingTrafficDays(range, rows) }, { headers });
    }
    return Response.json(view, { headers });
  } catch {
    return Response.json({ message: "暂时无法读取已归档的 SEO 数据。" }, { status: 503, headers });
  }
}


async function readClusterTraffic(request: Request, search: URLSearchParams, range: { start: string; end: string }) {
  if (!validRange(range) || range.end > closedTrafficSummaryDay() || Date.parse(range.end) - Date.parse(range.start) > 365 * 86400000
    || [...search.keys()].some(key => !["view", "start", "end"].includes(key) || search.getAll(key).length !== 1)) {
    return Response.json({ message: "请选择已结束日期；一次最多查询366天。" }, { status: 400, headers });
  }
  const previous = previousRange(range);
  try {
    const scan = { start: previous.start, end: range.end };
    const local = analyticsLocalPreview(request);
    const [source, reports] = await Promise.all([
      local ? Promise.all(CLUSTER_SITES.map(site => readAnalyticsEvidence(scan, "all", site.domain, ["ga4-site"]))).then(rows => rows.flat())
        : prisma.seoAnalyticsDay.findMany({ where: { date: { gte: scan.start, lte: scan.end },
          kind: { in: CLUSTER_SITES.map(site => clusterTrafficKind(site.domain)) } },
          select: { kind: true, date: true, payload: true } }).then(rows => rows.flatMap(row => {
          const parsed = analyticsObservationSchema.safeParse(row.payload);
          if (!parsed.success || parsed.data.kind !== "ga4-site" || parsed.data.date !== row.date) return [];
          const site = clusterDomainForProperty(parsed.data.property);
          return site && row.kind === clusterTrafficKind(site) ? [parsed.data] : [];
        })),
      local ? [] : readTrafficReports(scan.start, scan.end).catch(() => []),
    ]);
    return Response.json(clusterTraffic(range, previous, source, reports), { headers });
  } catch {
    return Response.json({ message: "暂时无法读取集群站点流量。" }, { status: 503, headers });
  }
}

async function readTrafficOverview(request: Request, search: URLSearchParams, range: { start: string; end: string }) {
  const latest = closedTrafficSummaryDay();
  const requested = search.has("start") || search.has("end") ? range : null;
  if ([...search.keys()].some(key => !["view", "start", "end"].includes(key) || search.getAll(key).length !== 1)
    || requested && (!validRange(requested) || requested.end > latest || Date.parse(requested.end) - Date.parse(requested.start) > 365 * 86400000)) {
    return Response.json({ message: "请选择已结束日期；一次最多查询366天。" }, { status: 400, headers });
  }
  try {
    const kinds = ["ga4-pages"] as const;
    const local = analyticsLocalPreview(request);
    const archived = !requested && !local ? await readOverviewAcquisition(latest) : null;
    const selected = requested ?? (archived && archived.week.end < latest ? archived.week : null);
    const scan = selected ?? { start: shiftDay(latest, -34), end: latest };
    const [rows, localAnalytics, periodComparison] = await Promise.all([
      prisma.seoAnalyticsDay.findMany({ where: { date: { gte: scan.start, lte: scan.end },
        kind: { in: local ? [TRAFFIC_SUMMARY_KIND] : [TRAFFIC_SUMMARY_KIND, ...kinds] } },
        select: { kind: true, date: true, payload: true } }),
      local ? readAnalyticsEvidence(scan, "all", undefined, kinds) : [],
      selected ? readTrafficPeriodComparison(selected).catch(() => null) : null,
    ]);
    const summaries = rows.flatMap(row => {
      if (row.kind !== TRAFFIC_SUMMARY_KIND) return [];
      const result = trafficSummaryDaySchema.safeParse(row.payload);
      return result.success && result.data.date === row.date ? [result.data] : [];
    });
    const sources = rows.flatMap(row => {
      if (row.kind === TRAFFIC_SUMMARY_KIND) return [];
      const result = analyticsObservationSchema.safeParse(row.payload);
      return result.success && result.data.date === row.date && result.data.kind === row.kind ? [result.data] : [];
    });
    const overview = trafficOverview(scan, selected, summaries, [...sources, ...localAnalytics]);
    // An automatic window depends on source completeness. Explicit dates and
    // an archived cutoff already have the exact comparison keys before I/O.
    const comparison = selected ? periodComparison : await readTrafficPeriodComparison(overview).catch(() => null);
    return Response.json({ ...overview, automatic: !requested, comparison,
      ...(archived && { acquisitionCutoff: archived.week.end, latestClosedEnd: latest,
        requestedAcquisition: archived.requested }) }, { headers });
  } catch {
    return Response.json({ message: "暂时无法读取流量与注册数据。" }, { status: 503, headers });
  }
}


async function readTrafficPeriodComparison(range: { start: string; end: string }) {
  const rows = await prisma.seoAnalyticsDay.findMany({ where: { kind: { in: [trafficSummaryPeriodKind(range)] },
    date: { in: [previousRange(range).end, range.end] } }, select: { date: true, payload: true } });
  const periods = rows.flatMap(row => {
    const result = trafficSummaryPeriodSchema.safeParse(row.payload);
    return result.success && result.data.end === row.date ? [result.data] : [];
  });
  return trafficPeriodComparison(range, periods);
}

async function readPageGroupChanges(request: Request, params: URLSearchParams) {
  const end = params.get("end") ?? "";
  if (!validRange({ start: end, end }) || end > closedTrafficSummaryDay()) {
    return Response.json({ message: "请选择已结束的洛杉矶日期" }, { status: 400, headers });
  }
  try {
    const current = weeklyAcquisitionRanges(end).at(-1)!;
    const dateRange = { start: previousRange(current).start, end: current.end };
    const kinds = ["ga4-pages", "gsc-page-queries"] as const;
    const local = analyticsLocalPreview(request);
    const [observations, publications] = await Promise.all([
      local ? readAnalyticsEvidence(dateRange, "all", undefined, kinds)
        : prisma.seoAnalyticsDay.findMany({
          where: { kind: { in: [...kinds] }, date: { gte: dateRange.start, lte: dateRange.end } }, select: { payload: true, date: true, kind: true },
        }).then(rows => rows.flatMap(row => {
          const parsed = analyticsObservationSchema.safeParse(row.payload);
          return parsed.success && parsed.data.kind === row.kind && parsed.data.date === row.date ? [parsed.data] : [];
        })),
      local ? loadWorkflowSnapshot({ allHistory: true }, true).then(workflow => workflow.publications)
        : prisma.seoWorkflowRecord.findMany({
          where: { kind: "publication", status: "verified", siteDomain: "flatkey.ai",
            updatedAt: { gte: new Date(shiftDay(dateRange.start, -1) + "T00:00:00Z") } }, select: { payload: true },
        }).then(rows => rows.map(row => row.payload as unknown as WorkflowPublication)),
    ]);
    return Response.json(pageGroupChanges(current, observations.filter(row => !row.country && !clusterDomainForProperty(row.property)), publications), { headers });
  } catch {
    return Response.json({ message: "暂时无法读取分板块周环比证据" }, { status: 503, headers });
  }
}
