import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildOptimizedPages } from "@/lib/optimized-page-monitor";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { analyticsLocalPreview, authorizeAnalyticsRead, privateAnalyticsHeaders as headers } from "@/lib/seo-analytics-access";
import { analyticsObservationSchema, analyticsStorageKind, analyticsView, safeAnalyticsUrl } from "@/lib/seo-analytics";
import { readAnalyticsEvidence } from "@/lib/seo-analytics-files";
import { seoCountry, type SeoCountry } from "@/lib/seo";
import { gscPeriodEnd, type OptimizedEffectPage, type OptimizedEffectVersion } from "@/lib/seo-page-effects";
import { optimizedPageDetail, optimizedPageKey, optimizedPageList, type OptimizedPageRanking, type OptimizedPageRow, type OptimizedPagesResponse } from "@/lib/optimized-page-list";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { CLUSTER_SITES, type ClusterDomain } from "@/lib/seo-cluster-sites";
import { shiftDay, validRange } from "@/lib/seo-date-range";

export const dynamic = "force-dynamic";

async function completedSheetPages(local: boolean) {
  const rows: { rowKey: string; snapshot: unknown }[] = local
    ? JSON.parse(await readFile(join(process.cwd(), ".local/optimized-pages-preview.json"), "utf8")).rows
    : await prisma.keywordSourceRow.findMany({
      where: { siteDomain: "flatkey.ai", sourceId: "optimization" },
      select: { rowKey: true, snapshot: true },
    });
  return buildOptimizedPages(rows, []);
}

async function savedPageRanks(rows: OptimizedPageRow[], country: SeoCountry, local: boolean) {
  const ranks = new Map<string, OptimizedPageRanking>();
  if (!rows.length) return ranks;
  const groups = new Map<ClusterDomain | undefined, string[]>();
  for (const { page } of rows) {
    const site = CLUSTER_SITES.find(entry => entry.domain === page.site)?.domain;
    const urls = groups.get(site) ?? [];
    urls.push(page.url);
    groups.set(site, urls);
  }
  const end = gscPeriodEnd(new Date());
  const search = { start: shiftDay(end, -34), end };
  const kinds = Array.from(groups.keys(), site => analyticsStorageKind("gsc-pages", country, site));
  const urls = rows.map(row => row.page.url);
  const archive = local ? (await Promise.all([...groups.keys()].map(async site => {
    const observations = await readAnalyticsEvidence(search, country, site, ["gsc-pages"]);
    return observations.map(payload => ({ kind: analyticsStorageKind("gsc-pages", country, site), payload }));
  }))).flat()
    : await prisma.$queryRaw<{ kind: string; payload: unknown }[]>(Prisma.sql`
      SELECT d.kind, jsonb_set(d.payload, '{rows}', COALESCE((
        SELECT jsonb_agg(entry) FROM jsonb_array_elements(d.payload->'rows') entry
        WHERE entry->>'url' IN (${Prisma.join(urls)})
      ), '[]'::jsonb)) AS payload
      FROM "SeoAnalyticsDay" d
      WHERE d.kind IN (${Prisma.join(kinds)}) AND d.date BETWEEN ${search.start} AND ${search.end}
        AND d.complete = true
    `);

  for (const [site, urls] of groups) {
    const kind = analyticsStorageKind("gsc-pages", country, site);
    const property = CLUSTER_SITES.find(entry => entry.domain === site)?.gsc ?? "sc-domain:flatkey.ai";
    const observations = archive.filter(row => row.kind === kind).map(row => analyticsObservationSchema.parse(row.payload))
      .filter(row => row.kind === "gsc-pages" && row.property === property && (row.country ?? "all") === country && row.complete);
    const through = observations.map(row => row.date).sort().at(-1);
    if (!through) continue;
    const range = { start: shiftDay(through, -27), end: through };
    const result = analyticsView(range, urls, observations);
    for (const { url, gsc } of result.pages) {
      if (gsc && gsc.position != null && gsc.position >= 1) {
        ranks.set(url, { position: gsc.position, ...range, days: gsc.days });
      }
    }
  }
  return ranks;
}

export async function GET(request: Request) {
  if (!await authorizeAnalyticsRead(request)) return Response.json({ message: "请先登录" }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const publication = params.get("publication"), url = params.get("pageUrl");
  const pageText = params.get("page") ?? "1", page = Number(pageText), site = params.get("site") ?? "all", search = params.get("q") ?? "";
  const start = params.get("start"), end = params.get("end");
  const requestedCountry = params.get("country"), country = seoCountry(requestedCountry);
  const range = start !== null && end !== null ? { start, end } : null;
  if (!/^\d+$/.test(pageText) || !Number.isSafeInteger(page) || page < 1 || search.length > 200
    || !["all", "flatkey.ai", ...CLUSTER_SITES.map(row => row.domain)].includes(site)
    || requestedCountry !== null && requestedCountry !== country
    || (start !== null || end !== null) && (!range || !validRange(range))
    || publication !== null && (!publication || publication.length > 512)
    || url !== null && !safeAnalyticsUrl(url)) {
    return Response.json({ message: "优化列表查询参数无效" }, { status: 400, headers });
  }
  const local = analyticsLocalPreview(request);
  const [sheet, workflow] = await Promise.allSettled([completedSheetPages(local), loadWorkflowSnapshot({ allHistory: true }, local)]);
  if (sheet.status === "rejected" && workflow.status === "rejected") {
    return Response.json({ message: "暂时无法读取优化记录" }, { status: 503, headers });
  }

  const pages = new Map<string, OptimizedEffectPage>();
  function add(site: string, url: string, title: string, version: OptimizedEffectVersion) {
    if (!safeAnalyticsUrl(url)) return;
    const key = optimizedPageKey(url);
    const page = pages.get(key) ?? { site, url, title, versions: [] };
    page.versions.push(version);
    pages.set(key, page);
  }

  if (workflow.status === "fulfilled") {
    const now = Date.now();
    for (const row of workflow.value.publications) {
      if (row.kind !== "optimization" || row.status !== "verified" || !row.verifiedAt || !row.verificationRecordedAt
        || [row.publishedAt, row.verifiedAt, row.verificationRecordedAt].some(date => !Number.isFinite(Date.parse(date)) || Date.parse(date) > now)) continue;
      add(row.siteDomain, row.pageUrl, row.title, { id: row.id, date: row.publishedAt });
    }
  }
  if (sheet.status === "fulfilled") {
    for (const row of sheet.value) {
      add("flatkey.ai", row.url, row.title, { id: row.id, date: row.optimizedAt });
    }
  }
  for (const page of pages.values()) {
    page.versions.sort((a, b) => (b.date ? Date.parse(b.date) : 0) - (a.date ? Date.parse(a.date) : 0));
  }
  const partial = sheet.status === "rejected" || workflow.status === "rejected";
  if (publication || url) {
    const result: OptimizedPagesResponse = { view: "detail", item: optimizedPageDetail(pages, publication, url), partial };
    return Response.json(result, { headers });
  }
  const list = optimizedPageList(pages.values(), { page, site, search, range });
  const ranks = await savedPageRanks(list.rows, country, local).catch(() => null);
  const result: OptimizedPagesResponse = { view: "list", ...list,
    rows: list.rows.map(row => ({ ...row, ranking: ranks?.get(row.page.url) ?? null })), partial: partial || ranks === null };
  return Response.json(result, { headers });
}
