import {START,localeFor} from "../../scripts/lib/flatkey-task-scope.cjs";
import type { WorkflowPublication } from "./seo-workflow";
import type { WorkflowStoredRow } from "./seo-workflow-state";
import { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp } from "../../scripts/lib/seo-keyword-scope.cjs";

export { isSeoKeywordLanguage, isSeoKeywordText, isSeoKeywordWork, isSeoPageFollowUp };
export const seoKeywordLanguageMessage = "请核对原词语言和市场。Flatkey 博客重点做美国英语、西班牙语、巴西葡语和日本日语。";

export function keywordScopePublications(all: readonly WorkflowStoredRow[]) {
  return all.filter(row => row.kind === "publication" && ["published", "verified"].includes(row.record.status))
    .map(row => row.record as WorkflowPublication);
}

export function keywordLanguageGroup(language: string | null | undefined) {
  return isSeoKeywordLanguage(language) ? language!.trim().toLowerCase().slice(0, 2) : null;
}

type Selection = {site?:string|null;siteDomain?:string;dueAt?:string;country?:string|null;keyword?:string|null;language?:string|null;
  wordLanguage?:string|null;languageStatus?:string};
export function flatkeyPlanningLanguage(row:Selection) {
  return row.siteDomain==="flatkey.ai" && !!row.dueAt &&
    Date.parse(row.dueAt)>=Date.parse(START+"T00:00:00+08:00") && !!localeFor(row);
}
export function japaneseKeywordText(term:string) {
  return Boolean(term.trim()) && !/[\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(term.normalize("NFKC"));
}
export function planningKeyword(row: Selection, filter = "all") {
  if(flatkeyPlanningLanguage(row)&&row.country==="JP")return !!row.keyword&&japaneseKeywordText(row.keyword)
    && ["ja","ja-JP"].includes(row.wordLanguage??"")&&row.languageStatus!=="mismatch"
    && (filter==="all" || ["ja","ja-jp"].includes(filter.toLowerCase()));
  if(flatkeyPlanningLanguage(row)&&row.country==="BR")return (!row.keyword||isSeoKeywordText(row.keyword))
    && row.languageStatus!=="mismatch" && (filter==="all" || ["pt","pt-br"].includes(filter.toLowerCase()));
  const language = keywordLanguageGroup(row.language);
  return Boolean(language && (!row.keyword || isSeoKeywordText(row.keyword)) && row.languageStatus !== "mismatch"
    && (!row.wordLanguage || keywordLanguageGroup(row.wordLanguage) === language)
    && (filter === "all" || keywordLanguageGroup(filter) === language));
}
