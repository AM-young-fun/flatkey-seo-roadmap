const {allowedToday, localeFor,managed} = require("./flatkey-weekly.cjs");
const { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, seoToolLocalizationSource } = require("./seo-keyword-scope.cjs");
const { isSeoWorkday } = require("./seo-workday.cjs");
const { compareHotspotPriority } = require("./seo-hotspot-priority.cjs");

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
const open = new Set(["planned", "researching", "ready", "drafting", "review_pending", "approved", "blocked", "failed"]);
const isExtra = task => ["authorized_hotspot_extra", "authorized_weekly_growth_extra", "authorized_uncensored_extra"].includes(task.capacityClass);
const businessWeekEnd = date => {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + (11 - day.getUTCDay()) % 7);
  return day.toISOString().slice(0, 10);
};
// User scope, 2026-11-19: public websites only; analytics configuration is excluded.
function websiteTaskAllowed(task) {
  if (!task || task.deletedAt || !["flatkey.ai", "rackrate.org", "modelfit.cc"].includes(task.siteDomain)) return false;
  if (task.siteDomain === "flatkey.ai" && task.kind === "landing" && !["published", "verified", "observing"].includes(task.status)) {
    const dueAt = new Date(task.dueAt);
    if (task.workflowContract !== "growth-v1.5" || !Number.isFinite(dueAt.getTime()) || dayFormat.format(dueAt) < "2026-11-27") return false;
  }
  if (task.channel && task.channel !== "website") return false;
  // An article can legitimately discuss API backends, GA4 or instrumentation.
  // Scope follows the actual channel/site/target, not words in the article's
  // title. Explicitly withdrawn original IDs and cancellation markers remain
  // excluded, and the URL/channel checks still reject product work.
  if (["api-paid-success-evidence-20261118", "seo-core-pool-weekly-execution-20261111"].includes(task.id) ||
    /【用户已取消】/u.test(String(task.title ?? ""))) return false;
  let url;
  if (task.pageUrl) {
    try { url = new URL(task.pageUrl); } catch { return false; }
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      ![task.siteDomain, "www." + task.siteDomain].includes(url.hostname) || /^\/(?:api|console|router|admin|sign-in|sign-up)(?:\/|$)/.test(url.pathname)) return false;
  }
  const blog = task.kind === "blog" || task.pageType === "blog" || /\/(?:blog|blogs)(?:\/|$)/.test(url?.pathname || "");
  if (blog && task.siteDomain==="flatkey.ai" && !["technical","review"].includes(task.kind)) {
    if (["translation","backfill_translation"].includes(task.kind) || task.sourcePublicationId ||
        task.translationOf || task.autoTranslate || task.translateTo || task.translationLanguages?.length ||
        task.locales?.length > 1 || task.targetLanguages?.length > 1) return false;
  }
  return !blog || ["flatkey.ai", "modelfit.cc"].includes(task.siteDomain);
}
const scopes = {
  blog: task => task.siteDomain === "flatkey.ai" && task.kind === "blog",
  modelfit_blog: task => task.siteDomain === "modelfit.cc" && task.kind === "blog"
    && task.country === "US" && task.language === "en",
  optimization: task => task.siteDomain === "flatkey.ai" && task.workClass !== "content_refresh" && (
    task.kind === "optimization" || task.kind === "technical" && (!task.channel || task.channel === "website")
  ),
  refresh: task => ["flatkey.ai", "modelfit.cc"].includes(task.siteDomain)
    && task.kind === "optimization" && task.workClass === "content_refresh",
  landing: task => task.siteDomain === "flatkey.ai" && task.kind === "landing",
  cluster: task => ["rackrate.org", "modelfit.cc"].includes(task.siteDomain) && task.workClass !== "content_refresh"
    && ["landing", "optimization", "cluster", "technical", "research"].includes(task.kind),
};

const productionMarkets = new Map([
  ["en", new Set(["US"])], ["es", new Set(["ES"])], ["zh", new Set(["SG", "CN"])],
  ["ja", new Set(["JP"])], ["pt", new Set(["BR"])], ["fr", new Set(["FR"])],
  ["de", new Set(["DE"])], ["ru", new Set(["RU"])], ["vi", new Set(["VN"])],
  ["id", new Set(["ID"])],
]);
const reservedToolLocalizations = new Set([
  "seo-20261224-flatkey-jp-google-search-rank-api-japanese-localization",
  "seo-20261224-flatkey-br-web-scraping-api-brazil-localization",
]);
function productionLanguage(task) {
  if (typeof task?.language !== "string" || typeof task?.country !== "string") return null;
  const tag = /^([a-z]{2})(?:[-_](?:[A-Z][a-z]{3}[-_])?([a-z]{2}|\d{3}))?$/i.exec(task.language.trim());
  if (!tag) return null;
  const base = tag[1].toLowerCase(), region = tag[2]?.toUpperCase(), country = task.country.trim().toUpperCase();
  const markets = productionMarkets.get(base);
  if (!markets?.has(country) || region && base !== "zh" && region !== country || region && base === "zh" && !markets.has(region)) return null;
  return base;
}
function productionKeywordText(keyword, language) {
  if (typeof keyword !== "string") return false;
  const normalized = keyword.normalize("NFKC").trim();
  if (!normalized || normalized.length > 500 || /[\p{Cc}\p{Cs}]/u.test(normalized)) return false;
  return !["en", "es"].includes(language) || isSeoKeywordText(normalized);
}

// Production covers every supported locale. Independent keyword research keeps
// its separate English/Spanish rule in the shared keyword-scope helper.
function eligibleForProduction(task, publications) {
  if (!websiteTaskAllowed(task)) return false;
  if (reservedToolLocalizations.has(task.id) && !seoToolLocalizationSource(task)) return false;
  if (!isSeoKeywordWork(task, publications)) return true;
  const keyword = task.keyword || task.researchReview?.keyword;
  if (task.kind === "research") return (isSeoKeywordLanguage(task.language) ||
    task.siteDomain==="flatkey.ai" && localeFor(task)==="pt-BR") && (!keyword || isSeoKeywordText(keyword));
  const language = productionLanguage(task);
  return Boolean(language && (!keyword || productionKeywordText(keyword, language)));
}

function dueTasks(snapshot, scope, now = new Date()) {
  const inScope = scopes[scope];
  if (!inScope) throw Error("unknown_scope");
  if (!snapshot.workWeek) throw Error("operational_worklist_unavailable");
  const asOf = dayFormat.format(now);
  if (!isSeoWorkday(now) || now.getTime() < Date.parse(asOf + "T10:15:00+08:00")) return { asOf, candidates: [] };
  const overdue = new Set(snapshot.workWeek.overdueTaskIds);
  const awaitingReviewOrRelease = new Set(snapshot.workWeek.reviewOrReleaseTaskIds);
  const dependencyStatuses = snapshot.workWeek.dependencyStatuses;
  const timeReservedToday = snapshot.tasks.some(task => !isExtra(task) && eligibleForProduction(task, snapshot.publications) && scopesForTask(task)
    && open.has(task.status) && !awaitingReviewOrRelease.has(task.id) && dayFormat.format(new Date(task.dueAt)) === asOf
    && Date.parse(task.dueAt) > now.getTime());
  const candidates = snapshot.tasks.flatMap(task => {
    if (!eligibleForProduction(task, snapshot.publications) || !open.has(task.status) || !inScope(task)) return [];
    if (managed(task) && ["ready","drafting"].includes(task.status) && !allowedToday(task,snapshot.flatkeyWeeks,now))return [];
    const dueDay = dayFormat.format(new Date(task.dueAt));
    if (task.capacityClass === "authorized_weekly_growth_extra" && (timeReservedToday || asOf > businessWeekEnd(dueDay))) return [];
    if (Date.parse(task.dueAt) > now.getTime()) return [];
    const failed = ["blocked", "failed"].includes(task.status);
    if (!failed) {
      if (awaitingReviewOrRelease.has(task.id)) return [];
      if (task.dependencies.some(id => !["verified", "observing"].includes(dependencyStatuses[id]))) return [];
      if (["planned", "researching"].includes(task.status) && !["research", "technical"].includes(task.kind) && !task.research) return [];
    }
    return [{ task, disposition: failed ? "diagnose" : "continue", overdue: overdue.has(task.id),
      reason: failed ? "failed" : dueDay < asOf ? "overdue" : "today" }];
  }).sort((a, b) => Number(isExtra(a.task)) - Number(isExtra(b.task)) || compareHotspotPriority(a.task, b.task, now)
    || Date.parse(a.task.dueAt) - Date.parse(b.task.dueAt) || a.task.id.localeCompare(b.task.id));
  return { asOf, candidates };
}

const scopesForTask = (task) => Object.keys(scopes).find(scope => scopes[scope](task));
module.exports = { dueTasks, scopes, scopesForTask, websiteTaskAllowed };
