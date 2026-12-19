import { isSeoKeywordLanguage, planningKeyword } from "./seo-keyword-scope";
import { createKeywordLookup } from "./growth-keyword-lookup";
import type { QuarterCalendarDisplay } from "./growth-quarter-display";
import type { GrowthTarget, GrowthWorkspace } from "./growth-types";
import { growthPublicUrl, growthTargetId } from "./growth-workspace";
import type { KeywordPageBinding, KeywordPageRank } from "./keyword-page-ranking";
import { marketKeywordPlan } from "./overview-market-keyword-plan";
import { closeoutCoreKeywords } from "./seo-quarter-targets";
import { seoTablePage } from "./seo-table-page";

export type ConfirmedSource = "core" | "formal" | "scheduled" | "backlinks";
type Identity = Pick<GrowthTarget, "site" | "country" | "language" | "keyword">;
type Scope = { site: string; country: string; language: string; search: string };
type TargetRow = Identity & {
  id: string; sources: ConfirmedSource[]; urls: string[]; publishedUrls: string[];
  tasks: { id: string; date?: string; originalKeyword?: string | null }[];
  topicName: string | null; workState: GrowthTarget["workState"];
};
export type ConfirmedTarget = TargetRow & { bindings: KeywordPageBinding[]; ranking: KeywordPageRank | null };
export type ConfirmedTargetPage = Omit<ReturnType<typeof confirmedKeywordPage>, "rows"> & {
  rows: ConfirmedTarget[]; rankPartial: boolean; incomplete: string[];
};

const identity = ({ site, keyword, country, language }: Identity) => growthTargetId(site, keyword, country, language);
const flatkey = "flatkey.ai";

/** A read-only union. The frozen quarterly baseline, paid collection and discovery pools stay independent. */
export function confirmedKeywordPage(workspace: GrowthWorkspace, scheduled: QuarterCalendarDisplay["scheduled"],
  spanish: { keyword: string; url: string }[], scope: Scope, source: ConfirmedSource | "all", page: number) {
  const rows = new Map<string, TargetRow>();
  const sites = workspace.sites.filter(site => site.keywordGoals).map(({ name, domain }) => ({ name, domain }));
  const allowed = new Set(sites.map(item => item.domain));
  function add({ site, country, language, keyword }: Identity, origin: ConfirmedSource, url?: string) {
    if (!allowed.has(site) || !keyword.trim() || !planningKeyword({ site, country, language, keyword }, scope.language)) return;
    const id = growthTargetId(site, keyword, country, language);
    const row: TargetRow = rows.get(id) ?? { id, site, country, language, keyword, sources: [], urls: [], publishedUrls: [],
      tasks: [], topicName: null, workState: "unknown" };
    if (!row.sources.includes(origin)) row.sources.push(origin);
    const own = url && growthPublicUrl(url, site);
    if (own && !row.urls.includes(own)) row.urls.push(own);
    rows.set(id, row);
    return row;
  }
  // Use the overview's current destination before older quarterly bindings.
  for (const { country, language, keywords } of marketKeywordPlan) {
    for (const { keyword, destination, preview } of keywords) {
      if (!preview) add({ site: flatkey, country, language, keyword }, "core", "https://" + flatkey + destination);
    }
  }
  for (const { country, language, keyword, path } of closeoutCoreKeywords) {
    const word = { site: flatkey, country, language, keyword };
    if (!rows.has(identity(word))) add(word, "core", "https://" + flatkey + path);
  }
  for (const { keyword, url } of spanish) {
    if (growthPublicUrl(url, flatkey) && new URL(url).pathname.startsWith("/es/")) {
      add({ site: flatkey, country: "ES", language: "es-ES", keyword }, "backlinks", url);
    }
  }
  for (const task of scheduled) {
    const row = add(task, "scheduled");
    if (!row || row.tasks.some(item => item.id === task.id)) continue;
    row.tasks.push({ id: task.id, date: task.deliveryDate });
    row.workState = "scheduled";
    row.topicName ??= task.topicName;
  }
  for (const target of workspace.targets) {
    if (!planningKeyword(target, scope.language)) continue;
    // Related observations and a task's due date alone never admit a candidate.
    const formal = target.membership === "formal" && target.topicId && target.sourceActive !== false;
    const row = formal ? add(target, "formal") : rows.get(identity(target));
    if (!row || (!formal && !row.tasks.some(t => target.taskIds.includes(t.id)))) continue;
    row.topicName ??= target.topicName;
    for (const raw of [...target.publishedUrls, ...target.plannedUrls]) {
      const url = growthPublicUrl(raw, target.site);
      if (url && !row.urls.includes(url)) row.urls.push(url);
      if (url && target.publishedUrls.includes(raw) && !row.publishedUrls.includes(url)) row.publishedUrls.push(url);
    }
    for (const id of target.taskIds) {
      const relation = target.taskRelations?.find(link => link.taskId === id && link.status === "confirmed");
      if (!row.tasks.some(item => item.id === id)) row.tasks.push({ id, originalKeyword: relation?.originalKeyword });
    }
    if (!row.sources.includes("scheduled") || ["completed", "in_progress", "researching"].includes(target.workState)) {
      row.workState = target.workState;
    }
    if (target.workState === "scheduled" && target.workStateProof?.planIds.length) add(target, "scheduled");
  }
  const lookup = createKeywordLookup(scope.search);
  const matches = [...rows.values()].filter(row => (scope.site === "all" || row.site === scope.site)
    && (source === "all" || row.sources.includes(source))
    && (!scope.search || lookup.matchText(row.keyword, row.topicName ?? "") || row.urls.some(lookup.matchPage)));
  const { rows: slice, ...pagination } = seoTablePage(matches, page);
  return {
    sites, markets: workspace.markets.filter(item => isSeoKeywordLanguage(item.language)).map(({ country, language, label }) => ({ country, language, label })),
    pagination, rows: slice.map(row => {
      const { site, keyword, country, language } = row;
      const bindings = country && language ? row.urls.map(url => ({ site, keyword, country, language, url })) : [];
      return { ...row, bindings };
    }),
  };
}
