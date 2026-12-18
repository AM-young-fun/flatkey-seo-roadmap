import type { WorkflowPublication } from "./seo-workflow";
import type { WorkflowStoredRow } from "./seo-workflow-state";
import { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp } from "../../scripts/lib/seo-keyword-scope.cjs";

export { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp };
export const seoKeywordLanguageMessage = "新增关键词与调研限英语、西班牙语和巴西葡语，请核对原词语言。";

export function keywordScopePublications(all: readonly WorkflowStoredRow[]) {
  return all.filter(row => row.kind === "publication" && ["published", "verified"].includes(row.record.status))
    .map(row => row.record as WorkflowPublication);
}

export function keywordLanguageGroup(language: string | null | undefined) {
  return isSeoKeywordLanguage(language) ? language!.trim().toLowerCase().slice(0, 2) : null;
}

export function planningKeyword(row: { country?: string | null; site?: string | null; siteDomain?: string | null; keyword?: string | null; language?: string | null; wordLanguage?: string | null; languageStatus?: string }, filter = "all") {
  const language = keywordLanguageGroup(row.language);
  if (language === "pt" && row.country && row.country !== "BR") return false;
  if (language === "pt" && (row.siteDomain || row.site) && (row.siteDomain || row.site) !== "flatkey.ai") return false;
  return Boolean(language && (!row.keyword || isSeoKeywordText(row.keyword)) && row.languageStatus !== "mismatch"
    && (!row.wordLanguage || keywordLanguageGroup(row.wordLanguage) === language)
    && (filter === "all" || keywordLanguageGroup(filter) === language));
}
