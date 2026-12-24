import { serpPeriod, serpPeriodFromKey } from "./serp-periods";
import { REGION_CODES } from "./seo";
import { discoveryMarkets } from "./seo-discovery-scope";
import { SERP_COLLECTION_SITE } from "./serp-targets";
import { quoteForLimit, buildRankedKeywordsTask } from "./dataforseo-labs.cjs";
import { keywordRelevance, normalizeKeywordText } from "./keyword-relevance";
import { isOwnedBrandKeyword } from "./keyword-market-policy";

export function keywordCyclePlan(now = new Date(), periodKey?: string, purpose: "period" | "new" | "ledger" = "period") {
  const period = periodKey ? serpPeriodFromKey(periodKey) : serpPeriod(now), limit = 1000;
  // Reports keep elapsed period scopes. New reservations and quotes always
  // use the active languages, even when the cursor references an older slot.
  const historical = purpose === "ledger" || purpose === "period" && Date.parse(period.dueAt) < Date.parse("2026-12-16T00:00:00+08:00");
  const regions = historical ? REGION_CODES : discoveryMarkets.map(([country]) => country);
  const jobs = [SERP_COLLECTION_SITE].flatMap(targetDomain => regions.map(region => {
    const requestId = `discovery-${period.key}-${targetDomain.replace(/\./g, "-")}-${region}`;
    return { requestId, targetDomain, region, limit, task: buildRankedKeywordsTask(limit, requestId, { targetDomain, region, includeOwnBrand: period.key >= "2026-12-29" }) };
  }));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
  return { period, jobs, maxDiscoveryCostMicros: quoteForLimit(limit).maxCostMicros * jobs.length,
    mayStart: day >= "2026-10-20" && day === new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date(period.dueAt)) && now.getTime() >= Date.parse(period.dueAt) };
}

// A historical matching URL alone cannot establish current intent. Only a
// high-confidence phrase in today's title/H1 can promote a new discovery.
export function discoveryPageMatches(site: string, keyword: string, title: string, h1: string) {
  if (isOwnedBrandKeyword(keyword) || keywordRelevance(site, keyword).status !== "relevant") return false;
  const word = normalizeKeywordText(keyword), content = normalizeKeywordText(`${title} ${h1}`);
  const tokens = word.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (tokens.length < 2) return false;
  return content.includes(word);
}
