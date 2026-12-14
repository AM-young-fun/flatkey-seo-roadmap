import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { GROWTH_MARKETS, growthWordKey } from "../growth-workspace";
import { keywordPageRankKey, keywordRankPath, resolveKeywordPageRank, type KeywordPageBinding, type KeywordPageMetric, type KeywordPageRank } from "../keyword-page-ranking";
import { CLUSTER_SITES } from "../seo-cluster-sites";
import { coreKeywordArchiveKind, coreKeywordArchiveSchema } from "../seo-core-keyword-evidence";
import { latestClosedLa7DayRange, shiftDay } from "../seo-date-range";
import { quarterSerpEvidence } from "./growth-workspace";

type QueryRow = Omit<KeywordPageMetric, "ctr"> & { key: string };

export async function loadKeywordPageEvidence(bindings: readonly KeywordPageBinding[], local = false, now = new Date()) {
  const unique = new Map(bindings.filter(binding => binding.country && binding.language && keywordRankPath(binding.url, binding.site))
    .map(binding => [keywordPageRankKey(binding), binding]));
  const metrics = new Map<string, KeywordPageMetric>();
  if (local || !unique.size) return { metrics, serp: [], coreArchive: null, partial: false };
  const wanted = [...unique].filter(([, row]) => GROWTH_MARKETS.some(market =>
    market.country === row.country && market.language === row.language)).map(([key, row]) => ({
    key, keyword: growthWordKey(row.keyword), country: row.country, path: keywordRankPath(row.url, row.site),
    property: row.site === "flatkey.ai" ? "sc-domain:flatkey.ai" : CLUSTER_SITES.find(site => site.domain === row.site)?.gsc ?? "",
    host: row.site,
  })).filter(row => row.property);
  const end = latestClosedLa7DayRange(now).end, searchStart = shiftDay(end, -34);
  const scopes = [...new Map(wanted.map(row => [row.property + ":" + row.country, row])).values()];
  const [daily, core, saved] = await Promise.allSettled([
    wanted.length ? prisma.$queryRaw<QueryRow[]>(Prisma.sql`
      WITH wanted AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(wanted)}::jsonb)
        AS x(key text, keyword text, country text, path text, property text, host text)
      ), reports AS (
        SELECT DISTINCT ON (date, payload->>'property', payload->>'country') date::date AS day, payload,
          payload->>'property' AS property, payload->>'country' AS country
        FROM "SeoAnalyticsDay"
        WHERE date BETWEEN ${searchStart} AND ${end} AND (kind = 'gsc-page-queries' OR kind LIKE 'gsc-page-queries:%')
          AND payload->>'kind' = 'gsc-page-queries'
          AND (payload->>'property', payload->>'country') IN
            (${Prisma.join(scopes.map(row => Prisma.sql`(${row.property}, ${row.country})`))})
        ORDER BY date, payload->>'property', payload->>'country', "observedAt" DESC
      ), final_days AS (
        SELECT * FROM reports WHERE payload->>'complete' = 'true'
      ), windows AS (
        SELECT property, country, MAX(day) AS end_day FROM (
          SELECT property, country, day, COUNT(*) OVER (
            PARTITION BY property, country ORDER BY day - DATE '2000-01-01' RANGE BETWEEN 27 PRECEDING AND CURRENT ROW
          ) AS days FROM final_days
        ) counts WHERE days = 28 GROUP BY property, country
      )
      SELECT wanted.key, (windows.end_day - 27)::text AS start, windows.end_day::text AS "end",
        SUM((item->>'impressions')::int)::int AS impressions, SUM((item->>'clicks')::int)::int AS clicks,
        SUM((item->>'position')::double precision * (item->>'impressions')::int) /
          NULLIF(SUM((item->>'impressions')::int) FILTER (WHERE item->>'position' IS NOT NULL), 0) AS position
      FROM windows
      JOIN final_days AS reports ON reports.property = windows.property AND reports.country = windows.country
        AND reports.day BETWEEN windows.end_day - 27 AND windows.end_day
      CROSS JOIN LATERAL jsonb_array_elements(reports.payload->'rows') AS item
      JOIN wanted ON wanted.property = reports.property AND wanted.country = reports.country
        AND lower(btrim(regexp_replace(normalize(item->>'query', NFKC), '[[:space:]]+', ' ', 'g'))) = wanted.keyword
        AND strpos(item->>'url', '#') = 0
        AND (
          (wanted.path LIKE '%?%' AND item->>'url' IN
            ('https://' || wanted.host || wanted.path, 'https://www.' || wanted.host || wanted.path))
          OR (wanted.path NOT LIKE '%?%' AND regexp_replace(item->>'url', '/+$', '') IN
            (regexp_replace('https://' || wanted.host || wanted.path, '/+$', ''),
             regexp_replace('https://www.' || wanted.host || wanted.path, '/+$', '')))
        )
      GROUP BY wanted.key, windows.end_day
    `) : Promise.resolve([] as QueryRow[]),
    [...unique.values()].some(row => row.site === "flatkey.ai") ? prisma.seoAnalyticsDay.findFirst({
      where: { kind: coreKeywordArchiveKind, date: { lte: end } }, orderBy: { date: "desc" }, select: { payload: true, date: true },
    }) : Promise.resolve(null),
    quarterSerpEvidence(new Set([...unique.values()].map(row => growthWordKey(row.keyword))), undefined, true),
  ]);
  for (const row of daily.status === "fulfilled" ? daily.value : []) {
    metrics.set(row.key, { ...row, ctr: row.impressions ? 100 * row.clicks / row.impressions : null });
  }
  const receipt = core.status === "fulfilled" ? core.value : null;
  const parsed = coreKeywordArchiveSchema.safeParse(receipt?.payload);
  if (parsed.success) for (const row of parsed.data.rows) {
    const { start, end } = parsed.data;
    for (const page of [row, ...row.otherPages ?? []]) {
      if (page.url.includes("#")) continue;
      const key = keywordPageRankKey({ ...row, site: "flatkey.ai", url: page.url });
      if (!unique.has(key) || (metrics.get(key)?.end ?? "") >= end || page.impressions == null || page.clicks == null) continue;
      metrics.set(key, { start, end, impressions: page.impressions, clicks: page.clicks,
        ctr: page.impressions ? 100 * page.clicks / page.impressions : null, position: page.position });
    }
  }
  return { metrics, serp: saved.status === "fulfilled" ? saved.value.filter(row => row.checkedAt && row.checkedAt <= now.toISOString()) : [], coreArchive: parsed.success ? parsed.data : null,
    partial: [daily, core, saved].some(source => source.status === "rejected") };
}

export async function loadKeywordPageRanks(bindings: readonly KeywordPageBinding[], local = false) {
  const { metrics, serp, partial } = await loadKeywordPageEvidence(bindings, local);
  const ranks = new Map<string, KeywordPageRank>();
  for (const binding of bindings) {
    const key = keywordPageRankKey(binding);
    if (ranks.has(key)) continue;
    const rank = resolveKeywordPageRank(binding, serp, metrics.get(key));
    if (rank) ranks.set(key, rank);
  }
  return { ranks, partial };
}
