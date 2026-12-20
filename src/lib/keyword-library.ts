import {createHash} from "node:crypto";
import type { KeywordDay } from "../../scripts/lib/keyword-day.cjs";
import { shift } from "../../scripts/lib/keyword-day.cjs";
import type { GrowthTarget } from "./growth-types";
import type { ReviewSnapshot as WorkflowSnapshot } from "./flatkey-editorial";
import { editorialState } from "./flatkey-editorial";
import { classify, countryCode, countryLabel } from "./keyword-topics";

export type Measure = { impressions: number; clicks: number; position: number; days: number };
export type Series = (Measure | null)[];
export type Signal = "growth" | "hot" | "steady" | "opportunity";
export type Stage = "pending" | "made" | "discovered";
export type Delivery = "none" | "draft" | "reviewed" | "published";
export type TermSignal = { hot: boolean; growth: boolean; steady: boolean; opportunity: boolean };
type Binding = { taskId: string; url: string; version: string; language: string; state: string; date: string; need: string; taskLink?: boolean; previous?: boolean };
type Target = Pick<GrowthTarget,"keyword"|"country"|"site"|"wordLanguage"|"language"|"languageStatus"|"topicId"|"topicName"|
  "publishedUrls"|"plannedUrls"|"taskIds"|"rank"|"rankSource"|"rankUrl"|"checkedAt"|"membership"> &
  Partial<Pick<GrowthTarget,"pageState">>;
export type Source = {
  targets: Target[]; topics?: { topicId: string; name: string; site: string }[]; asOf: string | null;
  signals?: { country: string; query: string; queryLanguage: string | null }[];
  drafts?: { country: string; query: string; queryLanguage: string; language: string; taskId: string; version: string; url: string; need: string; state?: string; observedAt?: string; reviewDigest?: string | null }[];
};
type QueryRank = { rank: number; checkedAt: string; url: string };
type Identity = {
  languages: Set<string>; catalogLanguages: Set<string>; languagesFrom: Set<string>; topicNames: Map<string,string>;
  businesses: Set<string>; termIds: Set<string>; planned: Set<string>; delivered: Set<string>; bindings: Map<string,Binding>;
  ranks: QueryRank[]; catalog: boolean; mismatch: boolean;
  drafts: Map<string,{at:number; reviewed:boolean}>;
};
export type Term = {
  id: string; text: string; country: string; category: string; topic: string; intent: string;
  language: string; conflict: boolean; savedTopic: boolean; savedCategory: boolean;
  stats: Measure | null; weeks: Series; signals: TermSignal; pages: Map<string,Map<string,Measure>>;
  recorded: boolean; mismatch: boolean; source: Identity | null; stage: Stage; delivery: Delivery;
};
type Initial = Pick<Term,"text"|"country"|"weeks"|"pages"|"source">;
export type Library = {
  terms: Term[]; end: string | null; start: string | null; dates: string[]; missing: string[];
  observed: string | null; catalogAt: string | null; warnings: string[]; local: boolean;
};
const key = (c:string, q:string) => JSON.stringify([c,q]);
export const baseUrl = (s:string) => s.split("#",1)[0];
function owned(s?: string | null) {
  if (!s) return "";
  try {
    const u = new URL(s);
    return ["https:","http:"].includes(u.protocol) && !u.username && !u.password && !u.port &&
      (u.hostname === "flatkey.ai" || u.hostname.endsWith(".flatkey.ai")) ? s : "";
  } catch { return ""; }
}
export function sum(values: Iterable<Measure | null>): Measure | null {
  let clicks = 0, impressions = 0, weighted = 0, days = 0;
  for (const row of values) if (row) {
    clicks += row.clicks; impressions += row.impressions; weighted += row.position * row.impressions; days += row.days;
  }
  return impressions > 0 ? { clicks, impressions, position: weighted / impressions, days } : null;
}
export function trend(weeks: Series, stats: Measure | null): TermSignal {
  const a = weeks[2], b = weeks[3];
  return {
    hot: Boolean(a && b && a.impressions >= 20 && b.impressions >= 50 && b.impressions - a.impressions >= 30 &&
      b.impressions * 2 >= a.impressions * 3),
    growth: Boolean(a && b && a.clicks >= 5 && b.clicks - a.clicks >= 5 && b.clicks * 10 >= a.clicks * 13 && b.position - a.position <= 1),
    steady: Boolean(stats && stats.clicks >= 20 && weeks.length === 4 && weeks.every(w => w && w.clicks >= 2)),
    opportunity: Boolean(stats && stats.impressions >= 10 && stats.position >= 5 && stats.position <= 30 && stats.clicks === 0)
  };
}
export function hasHeat(row: Pick<Term,"signals">) {
  return row.signals.hot || row.signals.growth || row.signals.steady;
}
function identity(row: Initial): Identity {
  return row.source ??= {
    languages: new Set(), catalogLanguages: new Set(), languagesFrom: new Set(), topicNames: new Map(), businesses: new Set(),
    termIds: new Set(), planned: new Set(), delivered: new Set(), bindings: new Map(), ranks: [], catalog: false, mismatch: false, drafts:new Map(),
  };
}
function setLanguage(entry: Identity, lang: string | null | undefined, source: string) {
  if (!lang || /^(?:unknown|und|zzz)$/i.test(lang) || !/^[a-z]{2,3}(?:[-_][a-zA-Z]{2,4})?$/.test(lang)) return;
  entry.languages.add(lang); entry.languagesFrom.add(source);
}
function bind(entry: Identity, binding: Binding) {
  const k = JSON.stringify([binding.taskId, binding.url, binding.version, binding.state]);
  entry.bindings.set(k,binding);
  if (binding.taskId) entry.termIds.add(binding.taskId);
}
const draftKey = (id:string, language?:string | null) => JSON.stringify([id,language==="en"?"en-US":language]);
function deliveryOf(src:Identity | null):Delivery {
  if (src?.delivered.size) return "published";
  if (!src?.drafts.size) return "none";
  return [...src.drafts.values()].some(d=>d.reviewed) ? "reviewed" : "draft";
}
function collectIdentity(get: (country:string | null, q:string)=>Initial, source: Source, workflow?: WorkflowSnapshot) {
  const topics = new Map(source.topics?.filter(t=>t.site==="flatkey.ai").map(t=>[t.topicId,t.name]));
  for (const t of source.targets) {
    if (t.site !== "flatkey.ai" || !t.keyword?.trim()) continue;
    const entry = identity(get(t.country,t.keyword));
    entry.catalog = true;
    setLanguage(entry,t.wordLanguage,"词库");
    if (t.language) entry.catalogLanguages.add(t.language);
    if (t.languageStatus === "mismatch") entry.mismatch = true;
    if (t.topicName && t.topicId) {
      entry.topicNames.set(t.topicId,t.topicName);topics.set(t.topicId,t.topicName);
    }
    if (!t.pageState || t.pageState==="published") {
      for (const item of t.publishedUrls) if (owned(item)) entry.delivered.add(item);
    }
    for (const item of t.plannedUrls) if (owned(item)) entry.planned.add(item);
    for (const id of t.taskIds) entry.termIds.add(id);
    if (t.country && t.rankSource === "serp" && t.rank && t.rank > 0 && t.checkedAt &&
      Number.isFinite(Date.parse(t.checkedAt)) && t.languageStatus === "match") {
      entry.ranks.push({ rank:t.rank, checkedAt:t.checkedAt, url:owned(t.rankUrl) });
    }
  }
  const knownTasks = new Set<string>();
  for (const t of workflow?.tasks || []) {
    if (t.siteDomain !== "flatkey.ai" || !t.keyword?.trim() || t.deletedAt || t.loopWork?.withdrawn || t.channel === "github" || t.channel === "product") continue;
    const entry = identity(get(t.country,t.keyword));
    knownTasks.add(t.id);
    const review = editorialState(t);
    if (review !== "invalid" && review !== "stale") setLanguage(entry,t.editorialReview?.queryLanguage,"原单审核");
    setLanguage(entry,(t as { wordLanguage?: string }).wordLanguage,"原单");
    if (t.topicId && topics.has(t.topicId)) entry.topicNames.set(t.topicId,topics.get(t.topicId)!);
    if (t.business) entry.businesses.add(String(t.business)==="FLATKEY_API"?"API":String(t.business)==="CLOUD_GPU"?"GPU":t.business);
    const url = owned(t.pageUrl);
    if (url) entry.planned.add(url);
    if (t.contentVersion) {
      entry.drafts.set(draftKey(t.id,t.language), {at:Date.parse(t.updatedAt)||0, reviewed:review==="held"});
    }
    const state = review === "held" ? "AI 已通过 · 待确认" : review === "revise" ? "退回修改" :
      review === "stale" || review === "invalid" ? "需复审" : t.contentVersion && !["verified","observing","published"].includes(t.status)
        ? "已有稿件 · 待核" : "原任务";
    bind(entry,{taskId:t.id,taskLink:true,version:t.contentVersion||"",url,language:t.language||"",state,date:t.dueAt||"",need:t.research?.intent||""});
  }
  for (const p of workflow?.publications || []) {
    if (p.siteDomain !== "flatkey.ai" || !p.keyword?.trim() || !["verified","published"].includes(p.status)) continue;
    const entry = identity(get(p.country,p.keyword)), url = owned(p.pageUrl);
    if (url && Date.parse(p.publishedAt)<=Date.now()) entry.delivered.add(url);
    bind(entry,{taskId:p.taskId,taskLink:knownTasks.has(p.taskId),url,language:p.language||"",version:p.contentVersion,state:p.status==="verified"?"已验收":"已上线",date:p.publishedAt,need:""});
  }
  for (const archive of workflow?.historicalImports || []) {
    if (archive.siteDomain !== "flatkey.ai") continue;
    for (const p of archive.publications) {
      if (p.verificationState === "published_unverified" || !p.keyword?.trim()) continue;
      const entry = identity(get(p.country,p.keyword)), url = owned(p.pageUrl);
      if (url && (p.verificationState==="live_verified" || p.verificationState==="artifact_verified") &&
          Date.parse(p.publishedAt)<=Date.now()) entry.delivered.add(url);
      bind(entry,{taskId:p.sourceTaskId,url,language:p.language,version:p.contentVersion,state:"历史交付",date:p.publishedAt,need:""});
    }
  }
  const seen=new Set<string>(), latest=new Set<string>();
  for (const d of [...source.drafts||[]].sort((a,b)=>Date.parse(b.observedAt||"")-Date.parse(a.observedAt||""))) {
    if (!d.taskId || !d.version || !d.query || !owned(d.url)) continue;
    const hash = JSON.stringify([d.taskId,d.version,d.language,d.country,d.query,d.url]);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const entry = identity(get(d.country,d.query));
    const id=JSON.stringify([d.taskId,d.language,d.country,d.query]);
    const key=draftKey(d.taskId,d.language), current=entry.drafts.get(key), at=Date.parse(d.observedAt||"")||0;
    const previous=latest.has(id) || !!current && current.at>=at;
    latest.add(id);
    if (!previous) {
      entry.planned.add(d.url);
      const reviewed=d.state==="held" && /^[a-f0-9]{64}$/.test(d.reviewDigest||"") && at>0 && at<=Date.now();
      entry.drafts.set(key,{at,reviewed});
    }
    setLanguage(entry,d.queryLanguage,"本地样稿");
    const state=d.state==="held"?"本地样稿 · AI 已通过 · 待确认":d.state==="revise"?"本地样稿 · 退回修改":"本地样稿 · 待独立审核";
    bind(entry,{taskId:d.taskId,previous,url:d.url,language:d.language,version:d.version,state,date:d.observedAt||"",need:d.need});
  }
}
export function primaryUrls(entry: Identity | null) {
  const bindings=Array.from(entry?.bindings.values() || [], b=>b.previous?"":b.url).filter(Boolean);
  return new Set((bindings.length ? bindings : [...(entry?.planned||[]),...(entry?.delivered||[])]).map(baseUrl));
}
export function buildLibrary(days: KeywordDay[], source: Source, workflow?: WorkflowSnapshot, warnings: string[] = [], local = false): Library {
  const map = new Map<string,Initial>();
  function get(country: string | null, text: string) {
    const c = country || "?", id = key(c,text);
    let row = map.get(id);
    if (!row) { row={text,country:c,weeks:[null,null,null,null],pages:new Map(),source:null};map.set(id,row); }
    return row;
  }
  collectIdentity(get,source,workflow);
  const byDay = new Map(days.map(day=>[day.date,day]));
  if (byDay.size !== days.length) throw Error("duplicate_day");
  const end = [...byDay.keys()].sort().at(-1) || null;
  const start = end && shift(end,-27);
  const dates: string[] = [], missing: string[] = [];
  const complete = [true,true,true,true];
  let observed: string | null = null;
  if (start) for (let i=0; i<28; i++) {
    const d = shift(start,i), day = byDay.get(d), w = Math.floor(i/7);
    if (!day) { missing.push(d); complete[w]=false; continue; }
    dates.push(d);
    if (!observed || day.observedAt>observed) observed=day.observedAt;
    for (const [region, q, clicks, impressions, position] of day.byProperty.rows) {
      const row = get(countryCode(region),q);
      row.weeks[w] = sum([row.weeks[w],{ clicks, impressions, position, days:1 }]);
    }
    for (const [region, url, q, clicks, impressions, position] of day.byPage.rows) {
      const row = get(countryCode(region),q), base = baseUrl(url);
      let pages = row.pages.get(base);
      if (!pages) { pages=new Map();row.pages.set(base,pages); }
      pages.set(url,sum([pages.get(url)||null, {clicks,impressions,position,days:1}])!);
    }
  }
  for (const s of source.signals || []) {
    const term = map.get(key(s.country,s.query));
    if (s.queryLanguage && term) setLanguage(identity(term),s.queryLanguage,"原词证据");
  }
  const terms = Array.from(map.values(), (row): Term => {
    const { source: src, text, country, pages } = row;
    const id = createHash('sha256').update(key(country,text)).digest('hex').slice(0,32);
    const languages = [...src?.languages || []];
    const conflict = new Set(languages.map(v=>v.split(/[-_]/)[0])).size > 1 || !!src?.mismatch;
    const language = conflict ? "" : languages.sort((a,b)=>b.length-a.length)[0] || "";
    const savedTopic = src?.topicNames.size === 1;
    const savedCategory = src?.businesses.size === 1;
    const labels = classify(text, savedTopic ? [...src.topicNames.values()][0] : src && src.topicNames.size>1 ? "多话题待核" : undefined,
      savedCategory ? [...src.businesses][0] : src && src.businesses.size>1 ? "分类待核" : undefined);
    const weeks = row.weeks.map((w,i)=>complete[i]?w:null);
    const stats = missing.length ? null : sum(weeks);
    const bound = primaryUrls(src);
    const mismatch = !missing.length && Boolean(bound.size && pages.size && ![...bound].some(url=>pages.has(url)));
    const recorded=Boolean(src?.catalog || src?.bindings.size), delivery=deliveryOf(src);
    const stage=delivery==="published" || delivery==="reviewed" ? "made" : recorded ? "pending" : "discovered";
    return { id,text,country,...labels,language,conflict,savedTopic,savedCategory,stats,weeks,stage,delivery,
      signals:trend(weeks,stats), pages, recorded, mismatch,source:src };
  });
  return { terms, end,start,dates,missing,observed,catalogAt:source.asOf,warnings,local };
}
export const dimensionKeys = ["country","category","topic","intent"] as const;
export type Dimension = typeof dimensionKeys[number];
export function termLabel(row: Term, key: Dimension) {
  return key === "country" ? countryLabel(row.country) : row[key];
}
