import type { WorkflowPublication } from "./seo-workflow";
import type { WorkflowStoredRow } from "./seo-workflow-state";
import { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp } from "../../scripts/lib/seo-keyword-scope.cjs";

export { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp };
export const seoKeywordLanguageMessage = "新增关键词与调研仅限英语和西班牙语，请核对原词语言。";

export function keywordScopePublications(all: readonly WorkflowStoredRow[]) {
  return all.filter(row => row.kind === "publication" && ["published", "verified"].includes(row.record.status))
    .map(row => row.record as WorkflowPublication);
}

export function keywordLanguageGroup(language: string | null | undefined) {
  return isSeoKeywordLanguage(language) ? language!.trim().toLowerCase().slice(0, 2) : null;
}

export function planningKeyword(row: { keyword?: string | null; language?: string | null; wordLanguage?: string | null; languageStatus?: string }, filter = "all") {
  const language = keywordLanguageGroup(row.language);
  return Boolean(language && (!row.keyword || isSeoKeywordText(row.keyword)) && row.languageStatus !== "mismatch"
    && (!row.wordLanguage || keywordLanguageGroup(row.wordLanguage) === language)
    && (filter === "all" || keywordLanguageGroup(filter) === language));
}
