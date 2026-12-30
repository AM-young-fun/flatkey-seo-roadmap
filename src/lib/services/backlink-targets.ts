import "server-only";
import { observationStamp } from "@/lib/reporting-clock";
import { backlinkPage, type BacklinkTarget, type BacklinkScopeData, type SearchReceipt } from "@/lib/backlink-scope";
import { growthWordKey, reviewGrowthLanguage } from "@/lib/growth-workspace";
import { isOwnedBrandKeyword } from "@/lib/keyword-market-policy";
import { marketKeywordPlan } from "@/lib/overview-market-keyword-plan";
import { closeoutCoreKeywords } from "@/lib/seo-quarter-targets";
import { GROWTH_MARKET_LANGUAGES } from "@/lib/seo-growth-markets";
import { nextSerpPeriodKey, periodDue, serpPeriod, type SerpPeriod } from "@/lib/serp-periods";
import { backlinkSerpEvidence, type BacklinkRankEvidence } from "./growth-workspace";

const language = { US: "en", ES: "es", BR: "pt-BR", JP: "ja" } as const;
const wordKey = (market: string, keyword: string) => market + ":" + growthWordKey(keyword);
const pageKey = (word: string, path: string) => JSON.stringify([word, path]);

// Confirmed backlink bindings have their own scope and do not enroll keywords in ranking collection.
const approvedBacklinkCore = [
  ["US", "deepseek v4.1 flash uncensored api", "/models/deepseek-v4.1-1214-uncensored"],
  ["ES", "deepseek sin censura", "/es/models/deepseek-v4.1-1214-uncensored"],
  ["US", "minimax h3 uncensored", "/models/minimax-h3-uncensored"],
  ["US", "minimax h3 uncensored api", "/models/minimax-h3-uncensored"],
  ["ES", "minimax h3 sin censura", "/es/models/minimax-h3-uncensored"],
  ["US", "ai infrastructure platform", "/ai-infrastructure-platform"],
  ["ES", "plataforma de infraestructura de ia", "/es/ai-infrastructure-platform"],
] as const;

function tokenTopic(keyword: string, path: string) {
  return /-api-(pricing|cost)(?:[/?-]|$)/i.test(path)
    || (/\b(?:tokens?|api|llm)\b/iu.test(keyword) && /\b(?:pricing|prices?|costs?|billing|precios?|costes?|costos?|tarifas?|preços?)\b/iu.test(keyword));
}

// Mirror the overview's market-plan precedence for the same quarterly word.
// The Spanish list is exclusive to backlinks and does not change the quarterly plan.
function coreTargets(spanishBacklinkCore: BacklinkTarget[]) {
  const pages = new Map<string, BacklinkTarget>();
  const words = new Set<string>();
  const add = (target: BacklinkTarget) => {
    const page = backlinkPage(target.url);
    if (!page || page.lang !== target.language || page.home) return;
    const word = wordKey(target.market, target.keyword);
    words.add(word);
    const key = pageKey(word, page.key);
    if (!pages.has(key)) pages.set(key, { ...target });
  };
  const addOverview = (market: string, locale: string, keyword: string, path: string) => {
    if ((market !== "US" && market !== "ES" && market !== "BR" && market !== "JP") || locale !== GROWTH_MARKET_LANGUAGES[market]
      || !path.startsWith("/") || path.startsWith("//")) return;
    add({ keyword, market, language: language[market], url: "https://flatkey.ai" + path, core: true, token: tokenTopic(keyword, path) });
  };
  for (const plan of marketKeywordPlan) {
    for (const item of plan.keywords) if (!item.preview) addOverview(plan.country, plan.language, item.keyword, item.destination);
  }
  for (const word of closeoutCoreKeywords) {
    if (!words.has(wordKey(word.country, word.keyword))) addOverview(word.country, word.language, word.keyword, word.path);
  }
  for (const [market, keyword, path] of approvedBacklinkCore) {
    addOverview(market, GROWTH_MARKET_LANGUAGES[market], keyword, path);
  }
  for (const target of spanishBacklinkCore) {
    if (target.market === "ES" && target.language === "es" && target.core) {
      // The private book supplies bindings only. Rankings must come from the saved provider receipt.
      const { market, language, keyword, url, token } = target;
      add({ market, language, keyword, url, token, core: true,
        ...(target.basis ? {basis:target.basis} : {}), ...(target.sample ? {sample:target.sample} : {}) });
    }
  }
  return { words, pages };
}

function appendRanks(core: ReturnType<typeof coreTargets>, rows: BacklinkRankEvidence[], period: SerpPeriod, now: Date) {
  const hits = new Map<string, BacklinkTarget>();
  const latest = new Map<string, string>();
  const results = new Map<string, SearchReceipt | null>();
  const covered = new Set<string>();
  const start = Math.max(Date.parse(period.dueAt), now.getTime() - 14 * 86_400_000);

  // Determine the last exact observation before filtering positives. A later miss
  // or incomplete capture invalidates every earlier page for that word and market.
  const receipts = rows.filter(row => {
    if (row.site !== "flatkey.ai" || row.source !== "serp" || !row.exact || !row.evidenceId || row.period?.periodKey !== period.key
      || !row.checkedAt || !(Date.parse(row.checkedAt) >= start && Date.parse(row.checkedAt) <= now.getTime())
      || (row.country !== "US" && row.country !== "ES" && row.country !== "BR" && row.country !== "JP")
      || row.language !== GROWTH_MARKET_LANGUAGES[row.country]
      || (isOwnedBrandKeyword(row.keyword) && !/(?:^|[^a-z0-9])flat[\s._-]*key(?=$|[^a-z0-9])/iu.test(row.keyword.normalize("NFKC")))) return false;
    const key = wordKey(row.country, row.keyword);
    if (row.checkedAt > (latest.get(key) ?? "")) latest.set(key, row.checkedAt);
    return true;
  });
  for (const row of receipts) {
    const market = row.country;
    const key = wordKey(market, row.keyword);
    if ((market !== "US" && market !== "ES" && market !== "BR" && market !== "JP") ||
      !row.checkedAt || !row.evidenceId || latest.get(key) !== row.checkedAt) continue;
    // A frozen word-to-page assignment is explicit language evidence even for
    // technical terms that cannot be classified by vocabulary alone. Always
    // use the actual ranking URL below, even when it differs from that page.
    if (!core.words.has(key)) {
      if (!row.complete || !row.keywordId) continue;
      // Use only the exact market-specific assignments frozen in the original task.
      let hasApprovedBinding = false;
      for (const url of row.approvedUrls ?? []) {
        const bound = backlinkPage(url);
        if (!bound || bound.home || bound.lang !== language[market]) continue;
        const brandKeyword = /(?:^|[^a-z0-9])flat[\s._-]*key(?=$|[^a-z0-9])/iu.test(row.keyword.normalize("NFKC"));
        const token = tokenTopic(row.keyword, bound.path);
        const categoryKeyword = token || /\bgateway\b/iu.test(row.keyword);
        if (!brandKeyword && !categoryKeyword) continue;
        hasApprovedBinding = true;
        const id = pageKey(key, bound.key);
        if (!hits.has(id)) hits.set(id, {market, language:language[market], keyword:row.keyword, url, core:false,
          token, brandKeyword, categoryKeyword, evidenceId:row.evidenceId});
      }
      // Approved bindings share the same coverage and comparison checks even without a top-20 rank.
      if (!hasApprovedBinding && (row.rank == null || row.rank > 20)) continue;
      const published = row.approvedUrls?.some(url => backlinkPage(url)?.lang === language[market]);
      if (!published && (market==="BR" || market==="JP" || reviewGrowthLanguage(row.keyword, market, row.language).status !== "match")) continue;
    }
    if (row.complete || row.firstTen) covered.add(market);
    // Receipt-level completeness at ten positions is independent of whether
    // Flatkey ranked and whether all 100 organic results were returned.
    const prior = results.get(key);
    if (!row.firstTen || (prior && prior.evidenceId !== row.evidenceId)) results.set(key, null);
    else if (prior === undefined) results.set(key, {
      period: period.key, checkedAt: row.checkedAt, evidenceId: row.evidenceId, pages: row.firstTen,
    });
    if (!row.complete || row.captureState !== "ranked" || row.rank == null || !row.url) continue;
    const page = backlinkPage(row.url);
    if (!page || page.home || page.lang !== language[market]) continue;
    const ranking = { position: row.rank, checkedAt: row.checkedAt, evidenceId: row.evidenceId, period: period.key };
    const id = pageKey(key, page.key);
    const bound = core.pages.get(id);
    if (bound) {
      if (bound.position == null || bound.position > row.rank) Object.assign(bound, ranking);
    } else if (row.rank <= 20 && ((market!=="BR"&&market!=="JP")||row.approvedUrls?.includes(row.url)) &&
      (hits.get(id)?.position ?? Infinity) > row.rank) {
      hits.set(id, {
        ...hits.get(id),
        keyword: row.keyword, market, language: language[market], url: row.url, core: false,
        token: tokenTopic(row.keyword, page.path), ...ranking,
      });
    }
  }
  for (const target of [...core.pages.values(), ...hits.values()]) {
    const receipt = results.get(wordKey(target.market, target.keyword));
    if (receipt && (!target.evidenceId || target.evidenceId === receipt.evidenceId)) target.serp = receipt;
  }
  return { covered, hits: [...hits.values()].sort((a, b) => a.position! - b.position! || a.keyword.localeCompare(b.keyword)) };
}

export async function loadBacklinkTargets(localPreview = false, now = new Date(), spanishBacklinkCore: BacklinkTarget[] = []): Promise<BacklinkScopeData> {
  const slot = serpPeriod(now);
  const period = Date.parse(slot.dueAt) > now.getTime() ? serpPeriod(new Date(now.getTime() - 14 * 86_400_000)) : slot;
  const next = periodDue(nextSerpPeriodKey(period.key));
  const nextTime = observationStamp(next);
  const core = coreTargets(spanishBacklinkCore);
  const notes: string[] = [];
  if (![...core.pages.values()].some(t => t.market === "ES")) notes.push("西语暂未绑定正式核心词。");
  let hits: BacklinkTarget[] = [];
  let rankingReadFailed = false;
  if (localPreview) {
    notes.push("本地预览未读取正式排名。");
  } else {
    try {
      const ranked = appendRanks(core, await backlinkSerpEvidence(period, now), period, now);
      hits = ranked.hits;
      const missing = ["US", "ES", "BR", "JP"].filter(m => !ranked.covered.has(m))
        .map(m => ({US:"美国",ES:"西班牙",BR:"巴西",JP:"日本"}[m]));
      if (missing.length) notes.push(missing.join("、") + "本期未取得匹配目标词的正式排名回执。免费补查可用于反查来源，本站名次以正式回执为准。");
    } catch {
      rankingReadFailed = true;
      notes.push("本期自然排名读取失败，暂仅展示正式核心词。");
    }
  }
  notes.push("下一期排名计划时间为洛杉矶时间 " + nextTime + "，付费采集仍需审批。");
  return { targets: [...core.pages.values(), ...hits], period: period.key, warning: notes.join(""), rankingReadFailed };
}
