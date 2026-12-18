"use strict";

// Inspect the explicit language tag. Search geography is independent evidence.
const regions = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
function isSeoKeywordLanguage(language) {
  if (typeof language !== "string") return false;
  const tag = /^(en|es|pt)(?:[-_](?:Latn[-_])?([a-z]{2}|\d{3}))?$/i.exec(language.trim());
  if (!tag) return false;
  if (tag[1].toLowerCase()==="pt") return !tag[2] || tag[2].toUpperCase()==="BR";
  if (!tag[2]) return true;
  const region = tag[2].toUpperCase();
  return region !== "ZZ" && regions.of(region) !== undefined;
}

// These pre-existing landing tasks localize English tools. Each source was
// verified on 2026-12-16 (HTTP 200, en-US, self canonical and matching H1).
// This is evidence of the source only, never a delivery or approval receipt.
const toolLocalizations = [
  { id: "seo-20261224-flatkey-jp-google-search-rank-api-japanese-localization",
    country: "JP", language: "ja", keyword: "google 検索 順位 api", keywordId: "cmx05mkn3000vjv07o5syjioj",
    pageUrl: "https://flatkey.ai/ja/tools/google-search-api",
    sourceUrl: "https://flatkey.ai/tools/google-search-api", checkedAt: "2026-12-16T08:31:19.059Z" },
  { id: "seo-20261224-flatkey-br-web-scraping-api-brazil-localization",
    country: "BR", language: "pt-BR", keyword: "web scraping api", keywordId: "cmx05xii40001jw08gb24ggnm",
    pageUrl: "https://flatkey.ai/pt/tools/web-scraping-api",
    sourceUrl: "https://flatkey.ai/tools/web-scraping-api", checkedAt: "2026-12-16T08:31:19.691Z" },
];

function seoToolLocalizationSource(task) {
  if (task?.kind !== "landing" || task.siteDomain !== "flatkey.ai" || task.changeScope === "search_intent"
    || task.capacityClass && task.capacityClass !== "routine") return null;
  const source = toolLocalizations.find(row => row.id === task.id && row.pageUrl === task.pageUrl
    && row.keywordId === task.keywordId && row.keyword === task.keyword
    && row.language === task.language && row.country === task.country);
  return source ? { url: source.sourceUrl, checkedAt: source.checkedAt } : null;
}

// This only scopes keyword research. Publishing, page ownership, source identity,
// version approval and maintenance evidence are checked in the existing workflow.
function isSeoPageFollowUp(task, publications = []) {
  if (!task || task.kind === "research") return false;
  if (task.kind === "technical" || task.kind === "review") return true;
  if (!task.pageUrl || !task.siteDomain) return false;
  if (seoToolLocalizationSource(task)) return true;
  const accepted = row => row.siteDomain === task.siteDomain && ["published", "verified"].includes(row.status);
  if (task.kind === "translation" || task.kind === "backfill_translation") {
    return Boolean(task.taskId && task.sourcePublicationId && publications.some(row => accepted(row)
      && row.kind === "source_blog" && row.taskId === task.taskId && row.id === task.sourcePublicationId
      && row.language !== task.language && row.pageUrl !== task.pageUrl));
  }
  if (!["blog", "landing", "cluster", "optimization"].includes(task.kind)) return false;
  // An unfinished delivery may already have shipped its original source.
  // A translated publication from the same run cannot stand in for that source.
  if (task.id && task.contentVersion && publications.some(row => accepted(row) && row.taskId === task.id
    && row.pageUrl === task.pageUrl && row.language === task.language && row.country === task.country
    && row.keyword === task.keyword && row.contentVersion === task.contentVersion
    && (row.kind === "optimization" || row.kind === (task.kind === "blog" ? "source_blog" : task.kind)))) return true;
  // Refreshes, localized content synchronization and reciprocal links use the
  // optimization queue. Search-intent changes still follow the original term.
  return task.kind === "optimization" && task.changeScope !== "search_intent"
    && !task.id?.startsWith("seo-hotspot:") && task.capacityClass !== "authorized_hotspot_extra";
}

function isSeoKeywordWork(task, publications) {
  if (!task || isSeoPageFollowUp(task, publications)) return false;
  return Boolean(task.keyword?.trim() || task.keywordId || task.researchReview?.keyword
    || task.id?.startsWith("seo-hotspot:") || task.capacityClass === "authorized_hotspot_extra"
    || (task.kind === "research" && task.language));
}

// Language tags are required. A script conflict can disprove a tag, never infer one.
function isSeoKeywordText(keyword) {
  if (typeof keyword !== "string") return false;
  return !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(keyword.normalize("NFKC"));
}

module.exports = { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp, seoToolLocalizationSource };
