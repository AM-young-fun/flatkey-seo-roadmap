export function isSeoKeywordLanguage(language: string | null | undefined): boolean;
export function isSeoKeywordText(keyword: string): boolean;

type KeywordWork = {
  id?: string; kind?: string; keyword?: string | null; keywordId?: string | null; capacityClass?: string;
  country?: string | null; language?: string | null; researchReview?: { keyword?: string | null } | null;
  taskId?: string; pageUrl?: string | null; contentVersion?: string | null; changeScope?: string;
  sourcePublicationId?: string | null; siteDomain?: string;
};
type Publication = Pick<KeywordWork, "id" | "taskId" | "siteDomain" | "kind" | "pageUrl" | "contentVersion" | "country" | "language" | "keyword"> & { status: string };
export function isSeoPageFollowUp(task?: KeywordWork | null, publications?: readonly Publication[]): boolean;
export function isSeoKeywordWork(task?: KeywordWork | null, publications?: readonly Publication[]): boolean;
export function seoToolLocalizationSource(task?: KeywordWork | null): { url: string; checkedAt: string } | null;
