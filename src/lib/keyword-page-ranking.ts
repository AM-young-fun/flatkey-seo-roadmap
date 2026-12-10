import { growthPublicUrl, growthWordKey, type GrowthRankEvidence } from "./growth-workspace";

export type KeywordPageBinding = { keyword: string; site: string; url: string; country: string; language: string };
export type KeywordPageMetric = { impressions: number; clicks: number; ctr: number | null; start: string; end: string; position?: number | null };
export type KeywordPageRank = {
  binding: KeywordPageBinding;
  position: number;
  source: "serp" | "gsc";
  checkedAt: string;
};

export function keywordRankPath(value: string, site: string) {
  const own = growthPublicUrl(value, site);
  if (!own) return null;
  const url = new URL(own);
  return (url.pathname.replace(/\/+$/, "") || "/") + url.search;
}

export function keywordPageRankKey(binding: KeywordPageBinding) {
  return JSON.stringify([binding.site, growthWordKey(binding.keyword), binding.country, binding.language, keywordRankPath(binding.url, binding.site)]);
}

export function resolveKeywordPageRank(binding: KeywordPageBinding, candidates: readonly GrowthRankEvidence[], metric?: KeywordPageMetric) {
  const url = keywordRankPath(binding.url, binding.site);
  if (!url) return null;
  const key = growthWordKey(binding.keyword);
  const samples = candidates.filter(row => row.site === binding.site && row.source === "serp" && row.exact
    && row.checkedAt && growthWordKey(row.keyword) === key && row.country === binding.country && row.language === binding.language);
  const latest = samples.map(sample => sample.checkedAt!).sort().at(-1);
  const hit = samples.filter(row => row.checkedAt === latest && row.captureState === "ranked" && row.complete
    && row.rank != null && row.url && keywordRankPath(row.url, row.site) === url)
    .sort((a, b) => a.rank! - b.rank!)[0];
  if (hit && hit.rank != null && hit.checkedAt) {
    return { binding, position: hit.rank, source: "serp", checkedAt: hit.checkedAt } satisfies KeywordPageRank;
  }
  if (metric && metric.impressions > 0 && metric.position != null && Number.isFinite(metric.position) && metric.position >= 1) {
    return { binding, position: metric.position, source: "gsc", checkedAt: metric.end } satisfies KeywordPageRank;
  }
  return null;
}

export function firstKeywordPageRank(bindings: readonly KeywordPageBinding[], rankings: ReadonlyMap<string, KeywordPageRank>) {
  return bindings.flatMap(binding => rankings.get(keywordPageRankKey(binding)) ?? []).sort((a, b) =>
    Number(b.source === "serp") - Number(a.source === "serp") || a.position - b.position
      || keywordPageRankKey(a.binding).localeCompare(keywordPageRankKey(b.binding)))[0] ?? null;
}

export function keywordPageRankTitle(rank: KeywordPageRank | null | undefined) {
  if (!rank) return undefined;
  const source = rank.source === "serp" ? "SERP 实查" : "GSC 近 28 个完整日平均位置";
  return `${source} · ${rank.binding.country} · ${rank.binding.url} · ${rank.checkedAt.slice(0, 10)}`;
}
