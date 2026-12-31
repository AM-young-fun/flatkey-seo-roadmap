import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { applyGrowthRankEvidence, applyRelatedGrowthRanks, buildGrowthWorkspace, GROWTH_MARKETS, GROWTH_SITES, growthPublicUrl, growthTargetId, growthWordKey, reviewGrowthLanguage, type GrowthRankEvidence, type GrowthWordLanguageEvidence, type GrowthWorkspaceInput } from "@/lib/growth-workspace";
import { MARKET_ASSIGNMENT_SOURCE_ID } from "@/lib/keyword-market-policy";
import { loadWorkflowSnapshot } from "./seo-workflow";
import type { WorkflowSnapshot } from "@/lib/seo-workflow";
import type { GrowthTarget, GrowthTargetRankDetails, GrowthWorkspace } from "@/lib/growth-types";
import { approvedDiagnosticWordLanguages } from "@/lib/growth-word-language-evidence";
import { siteSourceReadiness } from "@/lib/seo-cluster-sites";
import { corroborateReviewedPages, type GrowthCollectionState, REVIEWED_DECEMBER_PERIOD, GROWTH_COLLECTION_KIND, buildGrowthCollectionManifest, growthCollectionMonitoringQuote, GROWTH_COLLECTION_SCOPE, GROWTH_SUPPLEMENT_SCOPE, GROWTH_MOBILE_SCOPE } from "@/lib/growth-collection";
import { serpPeriod, type SerpPeriod } from "@/lib/serp-periods";
import { HOTSPOT_CONFIRMED_REVIEW_STATUS, HOTSPOT_KEYWORD_CONFIRMED } from "@/lib/growth-hotspot-admission";
import { buildGrowthHotspotView, publishedGrowthHotspotTaskIds } from "@/lib/growth-hotspots";
import { emptyGrowthStrategy, GROWTH_STRATEGY_KEY, growthStrategyStoredSchema } from "@/lib/growth-strategy";
import { satelliteQuarterAppliedAt, satelliteQuarterBound, satelliteQuarterCounts } from "@/lib/satellite-quarter";
import { HUMAN_WORD_LANGUAGE_SOURCE_ID, PRE_FREEZE_IDENTITY_AUDIT, auditedHumanWordLanguages, type IdentityAudit, type IdentitySourceRow } from "@/lib/pre-freeze-market-identities";
import { projectAppliedQuarterManifestTopics } from "@/lib/applied-quarter-manifest";
import { QUARTER_MEMBERSHIP_STATUS } from "@/lib/quarter-membership";
import { growthPageAuditChecks, growthPublicationPageChecks } from "@/lib/growth-live-page-evidence";
import { publishedCollectionTargets } from "@/lib/growth-published-collection";
import { SOURCE_SYNC_SOURCES } from "@/lib/source-sync";
import { PAGE_AUDIT_SOURCE_ID } from "@/lib/page-audit";
import { requestRead } from "@/lib/request-read-scope";
import { timedRead } from "@/lib/read-profile";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const array = (value: unknown) => Array.isArray(value) ? value.map(object) : [];
const date = (value: Date | string | null | undefined) => value ? new Date(value).toISOString() : null;
const languageFor = (country: string) => GROWTH_MARKETS.find(market => market.country === country)?.language ?? null;
export type BacklinkRankEvidence = GrowthRankEvidence & {
  coveredThroughRank?: number;
  firstTen?: { position: number; url: string }[];
  approvedUrls?: string[];
};
type SavedTask = { id: string; queryKey?: string; keyword: string; region: string; targetsJson: unknown; state: string; checkedAt: Date | null; providerTaskId: string | null; requestJson: unknown; normalizedJson: unknown; runId: string; periodKey: string; periodLabel: string; scope: string; cohortHash: string | null; targetCount: number; queryCount: number };
const providerMarkets: Record<string, { location: number; language: string[] }> = {
  US: { location: 2840, language: ["en"] }, JP: { location: 2392, language: ["ja"] }, BR: { location: 2076, language: ["pt", "pt-BR"] },
  ES: { location: 2724, language: ["es", "es-ES"] }, CN: { location: 2156, language: ["zh-CN"] }, SG: { location: 2702, language: ["zh-CN"] },
  FR: { location: 2250, language: ["fr", "fr-FR"] }, DE: { location: 2276, language: ["de", "de-DE"] }, VN: { location: 2704, language: ["vi", "vi-VN"] }, ID: { location: 2360, language: ["id", "id-ID"] },
};

// An original active-market growth task holds the approved country, language
// and word in queryKey and the corresponding published targets in targetsJson.
function approvedBacklinkUrls(task: SavedTask, targets: Record<string, unknown>[]) {
  if (![GROWTH_COLLECTION_SCOPE, GROWTH_SUPPLEMENT_SCOPE].includes(task.scope)
    || task.queryKey !== [task.region, languageFor(task.region), growthWordKey(task.keyword)].join(":")) return [];
  return targets.flatMap(t => t.siteDomain === "flatkey.ai" && typeof t.keyword === "string"
    && growthWordKey(t.keyword) === growthWordKey(task.keyword) && Array.isArray(t.targetUrls)
    ? t.targetUrls.filter((url): url is string => typeof url === "string") : []);
}

// Rank positions are the provider's organic groups, never an array index. The
// ten positions can be complete even when the result stopped short of 100.
function firstTenPages(organic: Record<string, unknown>[]) {
  const pages = new Map<number, string>();
  for (const { rankGroup, url } of organic) {
    if (typeof rankGroup !== "number" || rankGroup < 1 || rankGroup > 10 || !Number.isInteger(rankGroup)) continue;
    const parsed = typeof url === "string" ? URL.parse(url) : null;
    if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password
      || (pages.has(rankGroup) && pages.get(rankGroup) !== parsed.href)) return;
    pages.set(rankGroup, parsed.href);
  }
  if (pages.size !== 10 || new Set(pages.values()).size !== 10) return;
  return [...pages].sort(([a], [b]) => a - b).map(([position, url]) => ({ position, url }));
}

/** Read saved normalized results from every original run scope. Historical
 * views keep the full archive; the dashboard bounds the same evidence by its
 * eligibility window. Trim competitors before transferring the results. */
async function savedSerpEvidence(db: Prisma.TransactionClient | typeof prisma = prisma, asOf?: Date, taskIds?: string[], includeAllSites = false,
  scope?: { backlinkPeriod?: SerpPeriod; overviewPeriods?: string[] }): Promise<BacklinkRankEvidence[]> {
  const { backlinkPeriod, overviewPeriods } = scope ?? {};
  if (taskIds?.length === 0) return [];
  const evidenceSites = GROWTH_SITES.filter(site => backlinkPeriod || overviewPeriods ? site.domain === "flatkey.ai" : includeAllSites || site.keywordGoals);
  const cutoff = asOf && new Date(asOf.getTime() - 14 * 86_400_000);
  const tasks = await db.$queryRaw<SavedTask[]>(Prisma.sql`
    SELECT t.id, t.keyword, t.region, t."targetsJson", t.state, t."checkedAt", t."providerTaskId",
      ${backlinkPeriod || overviewPeriods ? Prisma.sql`t."queryKey",` : Prisma.empty}
      jsonb_build_object('device', t."requestJson"->'device', 'depth', t."requestJson"->'depth',
        'location_code', t."requestJson"->'location_code', 'language_code', t."requestJson"->'language_code') AS "requestJson",
      r.id AS "runId", r."periodKey", r."periodLabel", r.scope, r."cohortHash", r."targetCount", r."queryCount",
      jsonb_build_object('keyword', "normalizedJson"->'keyword', 'locationCode', "normalizedJson"->'locationCode',
        'languageCode', "normalizedJson"->'languageCode', 'queryStatus', "normalizedJson"->'queryStatus',
        'rankingVerified', "normalizedJson"->'rankingVerified', 'captureComplete', "normalizedJson"->'captureComplete',
        ${overviewPeriods ? Prisma.sql`'providerTaskId', t."normalizedJson"->'providerTaskId',
          'checkedAt', t."normalizedJson"->'checkedAt', 'device', t."normalizedJson"->'device',
          'coveredThroughRank', t."normalizedJson"->'coveredThroughRank', 'organicCount', t."normalizedJson"->'organicCount',` : Prisma.empty}
        'completeDepth', "normalizedJson"->'completeDepth',
        'organicResults', COALESCE((SELECT jsonb_agg(jsonb_build_object('url', item->'url', 'rankGroup', item->'rankGroup')) FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof("normalizedJson"->'organicResults') = 'array' THEN "normalizedJson"->'organicResults' ELSE '[]'::jsonb END
        ) item WHERE item->>'domain' IN (${Prisma.join(evidenceSites.flatMap(site => [site.domain, "www." + site.domain]))})
          ${backlinkPeriod ? Prisma.sql`OR item->'rankGroup' BETWEEN '1'::jsonb AND '10'::jsonb` : Prisma.empty}
        ), '[]'::jsonb)) AS "normalizedJson"
    FROM "SerpMonitorTask" t JOIN "SerpMonitorRun" r ON r.id = t."runId" WHERE t."checkedAt" IS NOT NULL
      ${overviewPeriods ? Prisma.sql`AND r."periodKey" IN (${Prisma.join(overviewPeriods)})
        AND r.scope IN (${GROWTH_COLLECTION_SCOPE}, ${GROWTH_SUPPLEMENT_SCOPE}, ${GROWTH_MOBILE_SCOPE}) AND r.status = 'COMPLETED'
        AND r."configJson"->'growthCollection'->>'manifestHash' = r."cohortHash"
        AND r."configJson"->'growthCollection'->>'periodKey' = r."periodKey"
        AND t."targetsJson" @> '[{"siteDomain":"flatkey.ai"}]'::jsonb` : Prisma.empty}
      ${cutoff ? Prisma.sql`AND t."checkedAt" BETWEEN ${cutoff} AND ${asOf}` : Prisma.empty}
      ${backlinkPeriod ? Prisma.sql`AND r."periodKey" = ${backlinkPeriod.key} AND t.region IN ('US', 'ES', 'BR', 'JP')
        AND t."checkedAt" >= ${new Date(backlinkPeriod.dueAt)}` : Prisma.empty}
      ${taskIds ? Prisma.sql`AND t.id IN (${Prisma.join(taskIds)})` : Prisma.empty}
    ORDER BY t."checkedAt" DESC, t.id
  `);
  return tasks.flatMap(task => {
    const normalized = object(task.normalizedJson), request = object(task.requestJson), market = providerMarkets[task.region];
    // Mobile evidence belongs only to its own ledger. Older workspace,
    // backlink and desktop reuse consumers must not pick it up as desktop.
    const device = task.scope === GROWTH_MOBILE_SCOPE ? "mobile" : "desktop";
    if (!overviewPeriods && device === "mobile") return [];
    const bound = !overviewPeriods || (task.queryKey === [task.region, languageFor(task.region), growthWordKey(task.keyword)].join(":")
      && normalized.providerTaskId === task.providerTaskId && normalized.checkedAt === date(task.checkedAt)
      && normalized.device === device && (request.depth === 150 || (device === "desktop" && request.depth === 100)));
    const exact = Boolean(bound && market && normalized.queryStatus === "EXACT" && normalized.rankingVerified === true
      && typeof normalized.keyword === "string" && growthWordKey(normalized.keyword) === growthWordKey(task.keyword)
      && normalized.locationCode === market.location && typeof normalized.languageCode === "string" && market.language.includes(normalized.languageCode)
      && request.device === device && typeof request.depth === "number" && request.depth >= 100
      && request.location_code === market.location && typeof request.language_code === "string" && market.language.includes(request.language_code)
      && task.providerTaskId && /^[a-zA-Z0-9-]{1,160}$/.test(task.providerTaskId));
    const complete = exact && normalized.captureComplete === true && ["COMPLETE", "INCOMPLETE"].includes(task.state);
    const covered = normalized.coveredThroughRank;
    const depth = overviewPeriods && complete && typeof covered === "number" && Number.isInteger(covered)
      && covered >= 0 && covered <= 100 ? { coveredThroughRank: covered } : {};
    const declaredTargets=array(task.targetsJson);
    if (overviewPeriods && !declaredTargets.some(t => t.siteDomain === "flatkey.ai" && typeof t.keyword === "string"
      && growthWordKey(t.keyword) === growthWordKey(task.keyword))) return [];
    const fullDepth = complete && normalized.completeDepth === true
      && (!overviewPeriods || (normalized.organicCount === 100 && normalized.coveredThroughRank === 100));
    const targetSites = new Set(declaredTargets.flatMap(target => typeof target.siteDomain === "string" ? [target.siteDomain] : []));
    const organic = array(normalized.organicResults);
    // An exact word may have no Flatkey result, including when another site
    // originally commissioned it. Only the backlink reader needs that snapshot.
    if (backlinkPeriod) targetSites.add("flatkey.ai");
    const backlink = backlinkPeriod && complete
      ? { firstTen: firstTenPages(organic), approvedUrls: approvedBacklinkUrls(task, declaredTargets) } : {};
    for (const result of organic) if (typeof result.url === "string") for (const site of evidenceSites) if (growthPublicUrl(result.url, site.domain)) targetSites.add(site.domain);
    return [...targetSites].filter(site => evidenceSites.some(item => item.domain === site)).flatMap<BacklinkRankEvidence>(site => {
      const originalIds=[...new Set(declaredTargets.filter(target=>target.siteDomain===site&&typeof target.keywordId==="string"&&typeof target.keyword==="string"&&growthWordKey(target.keyword)===growthWordKey(task.keyword)).map(target=>String(target.keywordId)))];
      const base = { ...backlink, ...depth, site, keywordId:originalIds.length===1?originalIds[0]:null,keyword: task.keyword, country: task.region, language: languageFor(task.region), source: "serp" as const, checkedAt: date(task.checkedAt), exact, complete, evidenceId: task.id,
        period: { id: task.runId, periodKey: task.periodKey, label: task.periodLabel, scope: task.scope, cohortHash: task.cohortHash, originalTargetCount: task.targetCount, originalQueryCount: task.queryCount } };
      const hits = organic.flatMap(result => {
        const url = typeof result.url === "string" ? growthPublicUrl(result.url, site) : null;
        return url && typeof result.rankGroup === "number" && Number.isInteger(result.rankGroup) && result.rankGroup >= 1 && result.rankGroup <= 100 ? [{ ...base, rank: result.rankGroup, url, captureState: "ranked" as const }] : [];
      });
      return hits.length ? hits : [{ ...base, rank: null, url: null, captureState: fullDepth && !organic.some(r => typeof r.url === "string" && [site,"www."+site].includes(URL.parse(r.url)?.hostname ?? "")) ? "outside100" as const : "incomplete" as const,
        // A partial provider page without a hit cannot prove outside the top 100.
        complete: fullDepth }];
    });
  });
}

/** Reuse exact provider receipts without loading the dashboard or initiating a collection. */
export function backlinkSerpEvidence(period: SerpPeriod, asOf: Date) {
  return savedSerpEvidence(prisma, asOf, undefined, false, { backlinkPeriod: period });
}

/** Use only tasks commissioned for Flatkey in the original, completed runs.
 * A Flatkey URL spotted in another site's query is outside this target list. */
export async function overviewSerpEvidence(overviewPeriods: string[]) {
  if (!overviewPeriods.length) return [];
  return savedSerpEvidence(prisma, undefined, undefined, false, { overviewPeriods });
}

async function savedDiscoveryEvidence(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<GrowthRankEvidence[]> {
  const runs = await db.dataForSeoRun.findMany({ where: { status: "COMPLETED", OR:[{requestId:{startsWith:"discovery-"}},{requestId:{startsWith:"gd-"}}] }, select: { requestId: true, siteDomain: true, normalized: true, collectedAt: true } });
  return discoveryRankRows(runs);
}

function discoveryRankRows(runs: { requestId: string; siteDomain: string; normalized: unknown }[]): GrowthRankEvidence[] {
  return runs.flatMap(run => {
    const snapshot = object(run.normalized), country = typeof snapshot.region === "string" ? snapshot.region : null;
    if (snapshot.datasetType !== "provider_ranked_keywords_snapshot" || !country || snapshot.targetDomain !== run.siteDomain) return [];
    return array(snapshot.rows).flatMap(row => {
      const keyword = typeof row.rawKeyword === "string" ? row.rawKeyword : typeof row.keyword === "string" ? row.keyword : null;
      const url = typeof row.url === "string" ? growthPublicUrl(row.url, run.siteDomain) : null;
      return keyword && url && row.region === country && typeof row.rank_group === "number" && row.rank_group >= 1 && row.rank_group <= 100 ? [{ site: run.siteDomain, keyword, country, language: languageFor(country), rank: row.rank_group, url, source: "database" as const,
        checkedAt: typeof row.sourceSerpUpdatedAt === "string" ? row.sourceSerpUpdatedAt : null, exact: true, complete: false, evidenceId: run.requestId }] : [];
    });
  });
}

export async function quarterSerpEvidence(words: Set<string>, asOf?: Date, includeAllSites = false) {
  // Select only the receipt identity and raw word before loading the matching
  // normalized evidence. Use the canonical JS word key for every script.
  if (!words.size) return [];
  const checkedAt = asOf ? { gte: new Date(asOf.getTime() - 14 * 86_400_000), lte: asOf } : { not: null };
  const index = await prisma.serpMonitorTask.findMany({ where: { checkedAt }, select: { id: true, keyword: true } });
  return savedSerpEvidence(prisma, asOf, index.filter(row => words.has(growthWordKey(row.keyword))).map(row => row.id), includeAllSites);
}

async function projectedDiscoveryEvidence(sites: string[], words?: Set<string>) {
  // Transfer only the saved columns used by evidence selection. The canonical
  // JS word comparison below keeps aliases and Unicode handling consistent.
  const runs = await prisma.$queryRaw<{ requestId: string; siteDomain: string; normalized: unknown }[]>(Prisma.sql`
    SELECT r."requestId", r."siteDomain", jsonb_build_object(
      'datasetType', r.normalized->'datasetType', 'region', r.normalized->'region', 'targetDomain', r.normalized->'targetDomain',
      'rows', (SELECT jsonb_agg(jsonb_build_object('rawKeyword', entry->'rawKeyword', 'keyword', entry->'keyword',
        'url', entry->'url', 'region', entry->'region', 'rank_group', entry->'rank_group', 'sourceSerpUpdatedAt', entry->'sourceSerpUpdatedAt'))
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.normalized->'rows') = 'array' THEN r.normalized->'rows' ELSE '[]'::jsonb END) entry
        ${words ? Prisma.sql`CROSS JOIN LATERAL (SELECT normalize(CASE WHEN jsonb_typeof(entry->'rawKeyword') = 'string' THEN entry->>'rawKeyword' ELSE entry->>'keyword' END, NFKC) AS value) word
        WHERE word.value COLLATE "C" ~ '[^ -~]'
          OR translate(btrim(regexp_replace(word.value, ' +', ' ', 'g')), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') IN (${Prisma.join([...words])})` : Prisma.empty}
      )
      ) AS normalized
    FROM "DataForSeoRun" r
    WHERE r."siteDomain" IN (${Prisma.join(sites)}) AND r.status = 'COMPLETED'
      AND (r."requestId" LIKE 'discovery-%' OR r."requestId" LIKE 'gd-%')
      AND r.normalized->>'datasetType' = 'provider_ranked_keywords_snapshot'
  `);
  const rows = discoveryRankRows(runs);
  return words ? rows.filter(row => words.has(growthWordKey(row.keyword))) : rows;
}

/** Expand saved rank evidence only for the currently displayed quarter rows.
 * List totals continue to come from the complete current eligibility window. */
export async function loadGrowthQuarterRankEvidence(targets: GrowthTarget[], asOf: string): Promise<{ targets: GrowthTargetRankDetails[]; partial: boolean }> {
  if (!targets.length) return { targets, partial: false };
  const sites = [...new Set(targets.map(row => row.site))];
  const words = new Set(targets.map(row => growthWordKey(row.keyword)));
  const members = [...new Set(targets.flatMap(row => row.keywordId ? [row.keywordId] : []))];
  const results = await Promise.allSettled([
    quarterSerpEvidence(words), projectedDiscoveryEvidence(sites, words),
    prisma.keywordPageObservation.findMany({ where: { siteDomain: { in: sites }, keywordId: { in: members }, rank: { gte: 1, lte: 100 } },
      select: { keywordId: true, keyword: { select: { text: true } }, siteDomain: true, region: true, source: true, rank: true, url: true, dataUpdatedAt: true } })
      .then(rows => rows.flatMap<GrowthRankEvidence>(row => row.siteDomain && growthPublicUrl(row.url, row.siteDomain) ? [{ site: row.siteDomain,
        keywordId: row.keywordId, keyword: row.keyword.text, country: row.region, language: languageFor(row.region), rank: row.rank, url: row.url,
        source: /gsc|google_search_console/i.test(row.source) ? "gsc" : "database", checkedAt: date(row.dataUpdatedAt), exact: true, complete: false }] : [])),
  ]);
  const ranks = results.flatMap(result => result.status === "fulfilled" ? result.value : []), now = Date.parse(asOf);
  const serpComplete = results[0].status === "fulfilled";
  return { partial: results.some(result => result.status === "rejected"), targets: targets.map(row => {
    const target = { ...row };
    const candidates = ranks.filter(rank => rank.site === target.site && growthWordKey(rank.keyword) === growthWordKey(target.keyword));
    // A temporary history failure must not overwrite a verified current rank
    // or substitute a background estimate for a potentially newer SERP miss.
    if (serpComplete) applyGrowthRankEvidence(target,
      candidates.filter(rank => growthTargetId(rank.site, rank.keyword, rank.country, rank.language) === target.id), now);
    if ((!target.country || !target.language) && target.keywordId) applyRelatedGrowthRanks(target,
      candidates.filter(rank => rank.keywordId === target.keywordId), now,
      rank => target.wordLanguage && rank.language ? (target.wordLanguage === rank.language ? "match" : "mismatch")
        : reviewGrowthLanguage(rank.keyword, rank.country, rank.language).status);
    const { id, rank, rankUrl, rankSource, checkedAt, captureScope, capturePeriodKey, captureRunId, captureState,
      rankEligible, observationEligible, relatedObservationCount, relatedObservations } = target;
    return { id, rank, rankUrl, rankSource, checkedAt, captureScope, capturePeriodKey, captureRunId, captureState,
      rankEligible, observationEligible, relatedObservationCount, relatedObservations };
  }) };
}

type DashboardHistory = Pick<WorkflowSnapshot, "tasks" | "publications">;

export function loadGrowthDashboardHistory(localPreview = false): Promise<DashboardHistory> {
  if (localPreview) return loadWorkflowSnapshot({ allHistory: true }, true);
  return requestRead("growth:dashboard:history", async () => {
    const rows = await prisma.$queryRaw<{ kind: "task" | "publication"; payload: unknown }[]>(Prisma.sql`
      SELECT kind, CASE WHEN kind = 'task' THEN jsonb_build_object(
        'id', payload->'id', 'siteDomain', payload->'siteDomain', 'keyword', payload->'keyword',
        'keywordId', payload->'keywordId', 'country', payload->'country', 'language', payload->'language',
        'pageUrl', payload->'pageUrl', 'status', payload->'status', 'channel', payload->'channel',
        'kind', payload->'kind', 'dueAt', payload->'dueAt', 'workClass', payload->'workClass', 'capacityClass', payload->'capacityClass',
        'contentVersion', payload->'contentVersion', 'progress', payload->'progress'
      ) ELSE jsonb_build_object(
        'id', payload->'id', 'taskId', payload->'taskId', 'siteDomain', payload->'siteDomain',
        'pageUrl', payload->'pageUrl', 'title', payload->'title', 'status', payload->'status',
        'publishedAt', payload->'publishedAt', 'country', payload->'country', 'language', payload->'language',
        'keyword', payload->'keyword', 'kind', payload->'kind', 'contentVersion', payload->'contentVersion',
        'automaticWrite', CASE WHEN jsonb_typeof(payload->'automaticWrite') = 'object' THEN jsonb_build_object(
          'operation', payload->'automaticWrite'->'operation', 'sourceId', payload->'automaticWrite'->'sourceId',
          'baseContentVersion', payload->'automaticWrite'->'baseContentVersion') ELSE NULL END
      ) END AS payload
      FROM "SeoWorkflowRecord"
      WHERE (kind = 'task' AND payload->>'deletedAt' IS NULL)
         OR (kind = 'publication' AND payload->>'status' IN ('published', 'verified'))
      ORDER BY "updatedAt" DESC
    `);
    const tasks = rows.flatMap(row => row.kind === "task" ? [row.payload as DashboardHistory["tasks"][number]] : []);
    const publications = rows.flatMap(row => row.kind === "publication" ? [row.payload as DashboardHistory["publications"][number]] : []);
    return { tasks: tasks.sort((a, b) => a.dueAt.localeCompare(b.dueAt)), publications: publications.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)) };
  });
}

export async function loadDashboardPlans(db: Prisma.TransactionClient = prisma) {
  return db.seoWorkflowRecord.findMany({where:{kind:"plan",status:{in:["scheduled","reviewed"]}},select:{recordId:true,status:true,payload:true}});
}

export function loadGrowthDashboardWorkspace(localPreview = false, now = new Date(), selectedSite?: string,
  transaction?: { db: Prisma.TransactionClient; workflow: WorkflowSnapshot }, plans?: ReturnType<typeof loadDashboardPlans>,
  dashboardHistory?: Promise<DashboardHistory>, catalog?: ReturnType<typeof readKeywordCatalogInputs>) {
  return readGrowthWorkspace(localPreview, now, selectedSite, { view: "dashboard", transaction, plans, dashboardHistory, catalog });
}

/** Paid manifests need exact task/publication/QA and all saved SERP evidence,
 * not report bodies, archived run receipts or supplier discovery snapshots. */
export function loadGrowthCollectionWorkspace(localPreview = false, now = new Date()) {
  return readGrowthWorkspace(localPreview, now, undefined, { view: "collection" });
}
async function loadGrowthHistoricalInputs(localPreview: boolean, full: boolean): Promise<DashboardHistory> {
  if (localPreview) return loadWorkflowSnapshot({ allHistory: true }, true);
  // The full workflow API builds agendas, approvals and run summaries too.
  // Growth only uses the original task and publication records.
  const rows = await prisma.seoWorkflowRecord.findMany({
    where: { kind: { in: ["task", "publication"] } },
    select: { kind: true, payload: true }, orderBy: { updatedAt: "desc" },
  });
  const tasks = rows.flatMap(row => row.kind === "task" && !object(row.payload).deletedAt ? [row.payload as unknown as DashboardHistory["tasks"][number]] : []);
  const publications = rows.flatMap(row => row.kind === "publication" && (full || ["published", "verified"].includes(String(object(row.payload).status))) ? [row.payload as unknown as DashboardHistory["publications"][number]] : []);
  return full ? {
    tasks: tasks.sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    publications: publications.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
  } : { tasks, publications };
}

/** Keep all saved rank sources and original page/task links for the catalog. */
export function loadGrowthKeywordWorkspace(localPreview = false, now = new Date()) {
  return readGrowthWorkspace(localPreview, now, undefined, { view: "catalog" });
}

/** No import APIs, mutations, provider fetches, scheduling or paid switches. */
export function loadGrowthWorkspace(localPreview = false, now = new Date(), selectedSite?: string, transaction?: { db: Prisma.TransactionClient; workflow: WorkflowSnapshot }): Promise<GrowthWorkspace> {
  return readGrowthWorkspace(localPreview, now, selectedSite, { transaction });
}

type WordIdentity = { sources: IdentitySourceRow[]; audits: IdentityAudit[]; hotspots: GrowthWordLanguageEvidence[] };

function wordIdentityQuery(sites: string[]) {
  // The serverless pool serves one database request at a time. Read the source
  // snapshots and their distinct audit receipts together.
  return Prisma.sql`
    WITH sources AS (
      SELECT "siteDomain", "sourceId", "rowKey", "snapshotHash", snapshot
      FROM "KeywordSourceRow"
      WHERE "siteDomain" IN (${Prisma.join(sites)}) AND "sourceId" = ${HUMAN_WORD_LANGUAGE_SOURCE_ID}
    ), audits AS (
      SELECT id, status, summary, "payloadHash"
      FROM "KeywordCurationAudit"
      WHERE status = ${PRE_FREEZE_IDENTITY_AUDIT}
        AND id IN (SELECT snapshot->>'auditId' FROM sources WHERE jsonb_typeof(snapshot->'auditId') = 'string')
    ), hotspots AS (
      SELECT a."siteDomain" AS site, m."keywordId", k.text AS keyword,
        a.summary->>'language' AS language, a.id AS source,
        'current-target-only' AS scope, '[]'::jsonb AS evidence
      FROM "KeywordCurationAudit" a
      JOIN "SiteKeyword" m ON m."siteDomain" = a."siteDomain" AND m."keywordId" = a.summary->>'keywordId'
      JOIN "Keyword" k ON k.id = m."keywordId"
      WHERE a."siteDomain" IN (${Prisma.join(sites)}) AND a.status = ${HOTSPOT_KEYWORD_CONFIRMED}
        AND a."restoredAt" IS NULL AND a.summary->>'actor' = 'human'
        AND a.summary->>'kind' = 'hotspot-keyword-confirmation'
        AND a.summary->>'researchHash' ~ '^[0-9a-f]{64}$'
        AND m.active AND k.active AND m.pool = 'FORMAL' AND m."reviewStatus" = ${HOTSPOT_CONFIRMED_REVIEW_STATUS}
        AND k.text = a.summary->>'keyword' AND m."topicId" = a.summary->>'topicId'
    )
    SELECT
      COALESCE((SELECT jsonb_agg(to_jsonb(sources)) FROM sources), '[]'::jsonb) AS sources,
      COALESCE((SELECT jsonb_agg(to_jsonb(audits)) FROM audits), '[]'::jsonb) AS audits,
      COALESCE((SELECT jsonb_agg(to_jsonb(hotspots)) FROM hotspots), '[]'::jsonb) AS hotspots
  `;
}

function verifiedLanguages(data: WordIdentity) {
  return [...data.hotspots, ...auditedHumanWordLanguages(data.sources, data.audits)];
}

type GrowthCoreRows = {
  topics: { id: string; text: string; active: boolean; parentId: string | null; childEdges: { parentId: string }[]; sites: { siteDomain: string }[] }[];
  members: { siteDomain: string; keywordId: string; active: boolean; topicId: string | null; pool: string; origin: string; targetUrls: string[]; mappingStatus: string; sourceUrl: string | null;
    topicAssignments: { topicId: string }[]; keyword: { text: string; active: boolean } }[];
};

function growthCoreQuery(sites: string[]) {
  // Prisma's separate nested relation reads otherwise queue on the same
  // serverless connection. Return both sets with their existing relationships.
  return Prisma.sql`
    WITH topics AS (
      SELECT t.id, t.text, t.active, t."parentId",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('parentId', r."parentId"))
          FROM "TopicRelation" r WHERE r."childId" = t.id), '[]'::jsonb) AS "childEdges",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('siteDomain', s."siteDomain"))
          FROM "SiteTopic" s WHERE s."topicId" = t.id), '[]'::jsonb) AS sites
      FROM "Topic" t
    ), members AS (
      SELECT m."siteDomain", m."keywordId", m.active, m."topicId", m.pool, m.origin, m."targetUrls", m."mappingStatus", m."sourceUrl",
        jsonb_build_object('text', k.text, 'active', k.active) AS keyword,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('topicId', a."topicId"))
          FROM "SiteKeywordTopic" a WHERE a."siteDomain" = m."siteDomain" AND a."keywordId" = m."keywordId"), '[]'::jsonb) AS "topicAssignments"
      FROM "SiteKeyword" m JOIN "Keyword" k ON k.id = m."keywordId"
      WHERE m."siteDomain" IN (${Prisma.join(sites)})
    )
    SELECT COALESCE((SELECT jsonb_agg(to_jsonb(topics)) FROM topics), '[]'::jsonb) AS topics,
      COALESCE((SELECT jsonb_agg(to_jsonb(members)) FROM members), '[]'::jsonb) AS members
  `;
}

type CatalogInputs = {
  core: GrowthCoreRows;
  identity: WordIdentity;
  assignments: {siteDomain:string;rowKey:string;snapshot:unknown}[];
  inventory: {url:string;lastSeen:string}[];
  sites: {domain:string;active:boolean;ga4PropertyId:string|null}[];
  quarter: {payload:unknown}|null;
  audit: unknown;
};

// A keyword list only needs one site's members and inventory. Keep the
// signed quarter audit intact and validate it with the normal projection.
// Independent subqueries avoid multiplying members by inventory or audits.
export async function readKeywordCatalogInputs() {
  const site = "flatkey.ai";
  const [row] = await prisma.$queryRaw<CatalogInputs[]>(Prisma.sql`
    SELECT
      (SELECT to_jsonb(core) FROM (${growthCoreQuery([site])}) core) AS core,
      (SELECT to_jsonb(identity) FROM (${wordIdentityQuery([site])}) identity) AS identity,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('siteDomain',"siteDomain",'rowKey',"rowKey",'snapshot',snapshot))
        FROM "KeywordSourceRow" WHERE "siteDomain"=${site} AND "sourceId"=${MARKET_ASSIGNMENT_SOURCE_ID}), '[]'::jsonb) AS assignments,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('url',url,'lastSeen',"lastSeen"))
        FROM "SeoPageInventory" WHERE url LIKE 'https://flatkey.ai/%' OR url LIKE 'https://www.flatkey.ai/%'), '[]'::jsonb) AS inventory,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('domain',domain,'active',active,'ga4PropertyId',"ga4PropertyId"))
        FROM "SeoSite" WHERE domain=${site}), '[]'::jsonb) AS sites,
      (SELECT jsonb_build_object('payload',payload) FROM "SeoWorkflowRecord" WHERE key=${GROWTH_STRATEGY_KEY}) AS quarter,
      (SELECT to_jsonb(audit) FROM (SELECT id,"siteDomain",status,"payloadHash",before,after,summary,"appliedAt","restoredAt"
        FROM "KeywordCurationAudit" WHERE status=${QUARTER_MEMBERSHIP_STATUS} ORDER BY "appliedAt" DESC LIMIT 1) audit) AS audit
  `);
  return row;
}

export async function readCatalogStrategy(inputs: ReturnType<typeof readKeywordCatalogInputs>) {
  const {quarter} = await inputs;
  return quarter ? growthStrategyStoredSchema.parse(quarter.payload) : emptyGrowthStrategy();
}

async function dashboardInputs(db: Prisma.TransactionClient, sites: string[]) {
  const [[core], assignments, inventory, savedSites, quarter, audit, [identity]] = await Promise.all([
    timedRead("keyword-core", () => db.$queryRaw<GrowthCoreRows[]>(growthCoreQuery(sites))),
    db.keywordSourceRow.findMany({ where: { siteDomain: { in: sites }, sourceId: MARKET_ASSIGNMENT_SOURCE_ID }, select: { siteDomain: true, rowKey: true, snapshot: true } }),
    db.seoPageInventory.findMany({ select: { url: true, lastSeen: true } }),
    db.seoSite.findMany({ select: { domain: true, active: true, ga4PropertyId: true } }),
    db.seoWorkflowRecord.findUnique({ where: { key: GROWTH_STRATEGY_KEY }, select: { payload: true } }),
    db.keywordCurationAudit.findFirst({ where: { status: QUARTER_MEMBERSHIP_STATUS }, orderBy: { appliedAt: "desc" },
      select: { id: true, siteDomain: true, status: true, payloadHash: true, before: true, after: true, summary: true, appliedAt: true, restoredAt: true } }),
    timedRead("word-identity", () => db.$queryRaw<WordIdentity[]>(wordIdentityQuery(sites))),
  ]);
  return {core, assignments, inventory:inventory.map(row=>({url:row.url,lastSeen:row.lastSeen.toISOString()})), sites:savedSites, quarter, audit, identity};
}

async function readGrowthWorkspace(localPreview: boolean, now: Date, selectedSite: string | undefined, { view = "full", transaction, plans: sharedPlans, dashboardHistory, catalog }: {
  catalog?: ReturnType<typeof readKeywordCatalogInputs>;
  dashboardHistory?: Promise<DashboardHistory>;
  view?: "dashboard" | "catalog" | "collection" | "full";
  transaction?: { db: Prisma.TransactionClient; workflow: WorkflowSnapshot };
  plans?: ReturnType<typeof loadDashboardPlans>;
}): Promise<GrowthWorkspace> {
  if (!process.env.DATABASE_URL) throw new Error("GROWTH_DATABASE_UNAVAILABLE");
  const db = transaction?.db ?? prisma;
  const goalSites = GROWTH_SITES.filter(site => site.keywordGoals).map(site => site.domain);
  const dashboard = view === "dashboard", collection = view === "collection";
  const [inputs, workflow, planRows, optional] = await Promise.all([
    catalog ?? dashboardInputs(db, goalSites),
    transaction?.workflow ?? dashboardHistory ?? timedRead("workflow", () => collection || view === "full" ? loadGrowthHistoricalInputs(localPreview, view === "full") : loadGrowthDashboardHistory(localPreview)),
    sharedPlans ?? loadDashboardPlans(db),
    Promise.allSettled([timedRead("saved-serp", () => savedSerpEvidence(db, dashboard ? now : undefined)),
      dashboard ? Promise.resolve([]) : timedRead("saved-discovery", () => view === "catalog" || collection ? projectedDiscoveryEvidence(goalSites) : savedDiscoveryEvidence(db)),
      dashboard ? Promise.resolve([]) : timedRead("saved-page-observations", () => db.keywordPageObservation.findMany({ where: { siteDomain: { in: goalSites }, rank: { gte: 1, lte: 100 } }, select: { keywordId: true, keyword: { select: { text: true } }, siteDomain: true, region: true, source: true, rank: true, url: true, dataUpdatedAt: true } }))]),
  ]);
  const {core:{topics,members},assignments,inventory,sites:savedSites,quarter:quarterRow,audit:membershipAudit}=inputs;
  const humanLanguages=verifiedLanguages(inputs.identity);
  const sources: GrowthWorkspace["reconciliation"]["sources"] = [{ name: "TopicMap／站点成员／真实页面库存／跨周原任务", available: true, reason: null }];
  const plans=planRows.flatMap(row=>{const plan=object(row.payload);return plan.id===row.recordId&&plan.status===row.status&&Array.isArray(plan.taskIds)&&plan.taskIds.every(id=>typeof id==="string")?[{id:row.recordId,status:row.status,taskIds:plan.taskIds as string[]}]:[];});
  sources.push({name:"原全历史正式计划与原市场源交付",available:true,reason:`只读核验${plans.length}条scheduled/reviewed原计划；DB研究池不改，无对应证据保留待核`});
  sources.push({name:"原1031诊断提案语种证据",available:true,reason:"仅复用原词span/rule/sourcehash；diagnosticOnly=true，未批准长期主国，不据收费清单分配国家"});
  const ranks: GrowthRankEvidence[] = [];
  const names = ["全部已存SERP（含1499诊断批次）", "已存域名发现（供应商数据库）", "已存逐页搜索观测"];
  optional.forEach((result, index) => {
    if (dashboard && index > 0) return;
    sources.push({ name: dashboard ? "最近14天的已存SERP" : names[index], available: result.status === "fulfilled", reason: result.status === "rejected" ? "来源读取失败；未补采、未将缺项填0" : null });
    if (result.status !== "fulfilled") return;
    if (index < 2) {
      // Complete archives can contain more rows than V8 accepts as function arguments.
      for (const row of result.value as GrowthRankEvidence[]) ranks.push(row);
    } else for (const row of result.value as { keywordId: string; keyword: { text: string }; siteDomain: string; region: string; source: string; rank: number | null; url: string; dataUpdatedAt: Date | null }[]) {
      if (!row.siteDomain || !growthPublicUrl(row.url, row.siteDomain)) continue;
      ranks.push({ site: row.siteDomain, keywordId: row.keywordId, keyword: row.keyword.text, country: row.region, language: languageFor(row.region), rank: row.rank, url: row.url,
        source: /gsc|google_search_console/i.test(row.source) ? "gsc" : "database", checkedAt: date(row.dataUpdatedAt), exact: true, complete: false });
    }
  });
  const assignmentById = new Map(assignments.map(row => [`${row.siteDomain}:${row.rowKey}`, row.snapshot]));
  const parsedStrategy = growthStrategyStoredSchema.safeParse(quarterRow?.payload);
  const satellite = parsedStrategy.success ? satelliteQuarterBound(parsedStrategy.data) : null;
  const satelliteLanguages = (satellite?.members ?? []).map(row => ({
    site: row.siteDomain, keywordId: row.keywordId, keyword: row.keyword, language: row.language,
    source: `Ahrefs ${row.sourceSha256}:${row.sourceRow}`, scope: "current-target-only" as const,
    evidence: [{ text: row.keyword, start: 0, end: row.keyword.length }],
  }));
  const input: GrowthWorkspaceInput = { generatedAt: now.toISOString(), topics: topics.map(topic => ({ id: topic.id, text: topic.text, active: topic.active, parentId: topic.parentId, parentIds: topic.childEdges.map(edge => edge.parentId), sites: topic.sites.map(site => site.siteDomain) })),
    memberships: members.map(row => ({ site: row.siteDomain, keywordId: row.keywordId, keyword: row.keyword.text, keywordActive: row.keyword.active, active: row.active, topicId: row.topicId, topicIds: row.topicAssignments.map(assignment => assignment.topicId), pool: row.pool, origin: row.origin,
      targetUrls: row.targetUrls, sourceUrl: row.sourceUrl, mappingStatus: row.mappingStatus, marketAssignment: assignmentById.get(`${row.siteDomain}:keyword:${row.keywordId}`) })),
    inventory, tasks: workflow.tasks, publications: workflow.publications, plans,wordLanguageEvidence:[...approvedDiagnosticWordLanguages(), ...humanLanguages, ...satelliteLanguages],ranks, sources };
  const currentTopics = projectAppliedQuarterManifestTopics(input, membershipAudit, savedSites);
  sources.push({ name: "当前季度已应用人审主话题清单", available: Boolean(currentTopics.applied),
    reason: currentTopics.applied
      ? `仅当前视图投影${currentTopics.projections.length}项本站原ID主话题，${currentTopics.skipped}项当前关系/启用条件不符保留原值；审计${currentTopics.applied.auditId}，清单SHA ${currentTopics.applied.selectionHash}。数据库主父、旧边和历史期次未改。`
      : membershipAudit ? "最新成员审计未通过确切apply/来源/成员哈希校验，未借用预览或回退旧清单改主话题。" : "尚无已应用的完整1600人审成员清单，保留当前数据库主话题。" });
  const workspace = buildGrowthWorkspace(currentTopics.input, selectedSite);
  // Export the original stored primary alongside the current-only preference;
  // consumers must not interpret this as a database relationship migration.
  const topicProvenance = new Map(currentTopics.projections.map(row => [`${row.site}\u0000${row.keywordId}`, row]));
  const withTopicProvenance = (target: GrowthWorkspace["targets"][number]) => {
    const proof = target.keywordId ? topicProvenance.get(`${target.site}\u0000${target.keywordId}`) : undefined;
    return proof && proof.keyword === target.keyword && target.topicId === proof.topicId ? { ...target, currentQuarterTopicProjection: proof } : target;
  };
  workspace.targets = workspace.targets.map(withTopicProvenance);
  workspace.opportunities = workspace.opportunities.map(withTopicProvenance);
  const quarterState = object(quarterRow?.payload), baseline = object(quarterState.baseline), quarterPlan = object(quarterState.quarterPlanning), approved = object(quarterPlan.approval);
  const quarterTargets = Array.isArray(baseline.targets) ? baseline.targets.flatMap(value => { const row = object(value); return typeof row.id === "string" ? [row.id] : []; }) : [];
  const approvedHistory = Array.isArray(quarterState.quarterPlanningHistory) ? quarterState.quarterPlanningHistory.map(object).filter(row => object(row.approval).hash === row.hash).at(-1) : undefined;
  const approvedHash = typeof baseline.planHash === "string" ? baseline.planHash
    : typeof quarterPlan.hash === "string" && approved.hash === quarterPlan.hash ? quarterPlan.hash : approvedHistory?.hash ?? baseline.sourceVersion;
  if (quarterTargets.length && typeof approvedHash === "string") workspace.quarter = { targetIds: quarterTargets, keywordCount: quarterTargets.length, hash: approvedHash };
  if (satellite) workspace.satelliteQuarter = {
    targetIds: satellite.members.map(row => row.targetId), siteCounts: satelliteQuarterCounts(satellite),
    selectionHash: satellite.selectionHash, appliedAt: satelliteQuarterAppliedAt(satellite), requestId: satellite.requestId,
  };
  workspace.sites = workspace.sites.map(site => {
    const savedProperty = savedSites.find(saved => saved.domain === site.domain)?.ga4PropertyId;
    return { ...site, dataReadiness: siteSourceReadiness(site.domain, savedProperty) };
  });
  if (view !== "full" && !collection) return workspace;
  let pageAuditAvailable = true;
  const pageAudits = await db.keywordSourceRow.findMany({ where: { siteDomain: { in: goalSites }, sourceId: PAGE_AUDIT_SOURCE_ID,
    rowKey: { in: [...new Set(members.map(member => `keyword:${member.keywordId}`))] } }, select: { siteDomain: true, sourceId: true, rowKey: true, snapshotHash: true, snapshot: true } }).catch(() => { pageAuditAvailable = false; return []; });
  workspace.pageLiveChecks = [...growthPageAuditChecks(pageAudits, workspace.targets), ...growthPublicationPageChecks(workflow, workspace.targets)]
    .sort((a, b) => JSON.stringify([a.site, a.keywordId, a.url, a.checkedAt, a.source]).localeCompare(JSON.stringify([b.site, b.keywordId, b.url, b.checkedAt, b.source])));
  workspace.pageLiveEvidenceComplete = pageAuditAvailable;
  workspace.reconciliation.sources.push({ name: "现有逐页上线验收及反证", available: pageAuditAvailable, reason: pageAuditAvailable ? "仅复用正常page-audit/liveCheck回执；库存不代表当前HTTP200。缺少新24小时真实证据不授付费资格，不影响季度N/已有排名事实。" : "逐页QA来源未读齐；普通目标/历史保留，新的付费候选全部暂缓。" });
  const authorizedHotTaskIds = new Set(parsedStrategy.success ? [...buildGrowthHotspotView(parsedStrategy.data, workflow, plans, now).items.filter(item => item.researchComplete && item.admission.status === "scheduled").flatMap(item => item.taskIds), ...publishedGrowthHotspotTaskIds(parsedStrategy.data, workflow, plans, now)] : []);
  const extraTasks = workflow.tasks.filter(task => task.capacityClass === "authorized_hotspot_extra" && !task.deletedAt && authorizedHotTaskIds.has(task.id));
  workspace.hotspotTargetIds = workspace.targets.filter(target => extraTasks.some(task => target.site === task.siteDomain && target.keywordId === task.keywordId && target.country === task.country && target.language === task.language && growthWordKey(target.keyword) === growthWordKey(task.keyword ?? ""))).map(target => target.id);
  const publishedSources=await db.$queryRaw<{siteDomain:string;sourceId:string;rowKey:string;snapshot:unknown}[]>(Prisma.sql`
    SELECT "siteDomain","sourceId","rowKey",jsonb_build_object('completion',snapshot->'completion','pageUrl',snapshot->'pageUrl','publication',snapshot->'publication','keywords',snapshot->'keywords') AS snapshot
    FROM "KeywordSourceRow" WHERE "siteDomain" IN (${Prisma.join(goalSites)}) AND "sourceId" IN (${Prisma.join(Object.keys(SOURCE_SYNC_SOURCES))})
  `);
  workspace.publishedCollection=publishedCollectionTargets(input,workspace,pageAudits,publishedSources);
  if(!localPreview&&serpPeriod(now).key>REVIEWED_DECEMBER_PERIOD){
    const readOriginal=(kind:string)=>db.seoWorkflowRecord.findUnique({
      where:{key:kind+":"+REVIEWED_DECEMBER_PERIOD},select:{payload:true}
    });
    const [original,supplement]=await Promise.all([readOriginal(GROWTH_COLLECTION_KIND),readOriginal("growth-collection-supplement")]);
    if(original) workspace.publishedCollection=corroborateReviewedPages(workspace.publishedCollection,
      original.payload as unknown as GrowthCollectionState,input,supplement?.payload as unknown as GrowthCollectionState|undefined);
  }
  workspace.monitoringQuote = growthCollectionMonitoringQuote(buildGrowthCollectionManifest(workspace, serpPeriod(now).key, { revision: 0, connectionVersion: 0 }, now));
  return workspace;
}
