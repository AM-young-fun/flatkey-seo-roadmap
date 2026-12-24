import { createHash } from "node:crypto";
import { z } from "zod";
import { reviewCandidateKeyword } from "./candidate-keyword-review";
import { originalBlogAssignment, originalManifestHash, originalSupplementHash, restoreReviewedCollection } from "./growth-published-collection";
import type { GrowthTarget, GrowthWorkspace } from "./growth-types";
import { growthPublicUrl, growthTargetId, growthWordKey } from "./growth-workspace";
import { hasPaidSearchOperator } from "./dataforseo-serp";
import { GROWTH_LIVE_PAGE_POLICY, type GrowthLivePageCheck } from "./growth-live-page";
import { nextSerpPeriodKey, serpPeriodFromKey } from "./serp-periods";

export const GROWTH_COLLECTION_KIND = "growth-collection";
export const GROWTH_COLLECTION_SCOPE = "GROWTH_APPROVED";
export const GROWTH_SUPPLEMENT_SCOPE = "GROWTH_APPROVED_SUPPLEMENT";
export const GROWTH_MOBILE_SCOPE = "GROWTH_APPROVED_MOBILE";
export type GrowthDevice = "desktop" | "mobile";
export const growthRunScope = (supplement = false, device: GrowthDevice = "desktop") =>
  supplement ? GROWTH_SUPPLEMENT_SCOPE : device === "mobile" ? GROWTH_MOBILE_SCOPE : GROWTH_COLLECTION_SCOPE;
// Fifteen standard pages at 600 micros each, without paid result recovery.
// Extra pages improve the chance of observing all 100 organic positions.
export const EXTENDED_GROWTH_REQUEST = {depth:150,maxCrawlPages:15,maxCostMicros:9000} as const;
export const GROWTH_COLLECTION_POLICY = "all-published-target-markets-v3";
export const REVIEWED_DECEMBER_PERIOD = "2026-12-01";
const REVIEWED_DECEMBER_SOURCE = "5c9aeafb81bdc675dd5eb8bf369ad58292d71fb2ff31c7aef81e3f25f431df43";
const REVIEWED_SUPPLEMENT_SOURCE = "10a9a68c356bd3de0b6e92010db612a66fd935019dcb8787d88e41a0d245e226";
const REVIEWED_SUPPLEMENT_COUNT = 181;
// This approved core word needs a baseline before its separate production release.
const coreBaseline = { keyword: "api de busca do google", site: "flatkey.ai", country: "BR",
  stagingUrl: "https://staging-website.flatkey.ai/pt/tools/google-search-api" } as const;

export const GROWTH_COLLECTION_MARKETS = {
  US: { language: "en", languageCode: "en", locationCode: 2840, searchDomain: "google.com" },
  JP: { language: "ja", languageCode: "ja", locationCode: 2392, searchDomain: "google.co.jp" },
  BR: { language: "pt-BR", languageCode: "pt", locationCode: 2076, searchDomain: "google.com.br" },
  CN: { language: "zh-CN", languageCode: "zh-CN", locationCode: 2156, searchDomain: "google.com" },
  SG: { language: "zh-CN", languageCode: "zh-CN", locationCode: 2702, searchDomain: "google.com.sg" },
  ES: { language: "es-ES", languageCode: "es", locationCode: 2724, searchDomain: "google.es" },
  FR: { language: "fr", languageCode: "fr", locationCode: 2250, searchDomain: "google.fr" },
  DE: { language: "de", languageCode: "de", locationCode: 2276, searchDomain: "google.de" },
  VN: { language: "vi", languageCode: "vi", locationCode: 2704, searchDomain: "google.com.vn" },
  ID: { language: "id", languageCode: "id", locationCode: 2360, searchDomain: "google.co.id" },
} as const;
export type GrowthCollectionCountry = keyof typeof GROWTH_COLLECTION_MARKETS;
export class GrowthCollectionError extends Error { constructor(public code: string, message: string, public status = 409) { super(message); } }
export const collectionHash = (value: unknown): string => {
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, stable(child)])) : value;
  return createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");
};
const strings = (items: string[]) => [...new Set(items)].sort();
export type GrowthCollectionTarget = Pick<GrowthTarget, "id" | "keywordId" | "site" | "topicId" | "keyword" | "country" | "language" | "publishedUrls">;
export type GrowthCollectionQuery = {
  key: string; keyword: string; country: GrowthCollectionCountry; language: string; targetIds: string[];
  maxCostMicros: 6000 | 9000; device?: GrowthDevice; depth?: 150; maxCrawlPages?: 15;
};
export type GrowthCollectionManifest = {
  primaryMarketOnly?: true;
  scopePolicy?: typeof GROWTH_COLLECTION_POLICY; pageEvidence?: NonNullable<GrowthWorkspace["publishedCollection"]>["evidence"]; coverage?: NonNullable<GrowthWorkspace["publishedCollection"]>["coverage"];
  version: "growth-collection-v1"; periodKey: string; periodLabel: string; periodDueAt: string; preparedAt: string; expiresAt: string;
  supplemental?: true; reviewedCsvHash?: string; sourceHash: string; configRevision: number; connectionVersion: number; targets: GrowthCollectionTarget[];
  reused: { targetId: string; checkedAt: string; rank: number | null; captureState: string; originalScope: string | null; originalPeriodKey: string | null; originalRunId: string | null }[];
  held: { targetId: string; reason: string }[]; queries: GrowthCollectionQuery[]; maxCostMicros: number;
  provider: "dataforseo_serp"; device: GrowthDevice; depth: 100 | 150; maxCrawlPages?: 15; hash: string;
  livePagePolicy?: typeof GROWTH_LIVE_PAGE_POLICY; pageLiveChecks?: GrowthLivePageCheck[]; pageLiveEvidenceComplete?: boolean;
};
export type GrowthCollectionState = { costReview?:import("./growth-cost-review").FeeReview; id: string; version: number; manifest: GrowthCollectionManifest; approval: { actor: "human"; approvedAt: string; manifestHash: string; maxCostMicros: number; reason: string } | null; runId: string | null };
const id = z.string().min(1).max(200), hash = z.string().regex(/^[a-f0-9]{64}$/), version = z.number().int().nonnegative();
const reviewedSite = z.enum(["flatkey.ai", "modelfit.cc", "rackrate.org"]);
const reviewedPage = z.tuple([reviewedSite, z.string().max(2048), id.nullable(), z.string().min(1).max(600)]);
const reviewedWord = z.tuple([z.string().min(1).max(700), z.string().length(2), z.string().min(2).max(8), z.array(reviewedPage).min(1).max(100)]);
const reviewedQuote = z.tuple([z.literal(REVIEWED_DECEMBER_PERIOD), hash, z.array(reviewedWord).length(1842)]);
const supplementalSite = z.enum(["flatkey.ai", "modelfit.cc", "rackrate.org", "mochichatbot.com", "jev-llm.com", "rougecue.org"]);
const supplementalPage = z.tuple([supplementalSite, z.string().max(2048), id.nullable(), z.string().min(1).max(600)]);
const supplementalWord = z.tuple([z.string().min(1).max(700), z.string().length(2), z.string().min(2).max(8),
  z.array(supplementalPage).min(1).max(100)]);
const supplementalQuote = z.tuple([z.literal(REVIEWED_DECEMBER_PERIOD), hash, z.array(supplementalWord).length(REVIEWED_SUPPLEMENT_COUNT)]);
const commandFields = {
  requestId: id, expectedVersion: version, periodKey: z.string().length(10),
  supplement: z.literal(true).optional(), device: z.enum(["desktop","mobile"]).optional(),
};
export const growthCollectionCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("prepare"), ...commandFields, reviewedQuote: reviewedQuote.optional(), supplementalQuote: supplementalQuote.optional() }).strict(),
  z.object({ action: z.literal("approve"), ...commandFields, manifestHash: hash, maxCostMicros: z.number().int().nonnegative(), reason: z.string().trim().min(1).max(2000) }).strict(),
  z.object({ action: z.literal("reserve"), ...commandFields, manifestHash: hash }).strict(),
  z.object({ action: z.literal("resume"), ...commandFields, manifestHash: hash, allowSubmit: z.boolean().default(false) }).strict(),
]).refine(c => c.device !== "mobile" || (c.periodKey > REVIEWED_DECEMBER_PERIOD && !c.supplement &&
  (c.action !== "prepare" || (!c.reviewedQuote && !c.supplementalQuote))));
export type GrowthCollectionCommand = z.infer<typeof growthCollectionCommandSchema>;
export function growthCollectionTargets(workspace: GrowthWorkspace) {
  return workspace.publishedCollection?.targets ?? workspace.targets.filter(target=>target.pageState==="published"&&target.publishedUrls.length>0);
}
export function growthCollectionSourceHash(workspace: GrowthWorkspace) {
  return collectionHash({scopePolicy:GROWTH_COLLECTION_POLICY,targets:growthCollectionTargets(workspace).map(target=>[target.id,target.keywordId,target.site,target.keyword,target.country,target.language,[...target.publishedUrls].sort()]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))});
}
// The reviewed worksheets are private ledger records. Reuse independently
// audited keyword-to-page bindings only, never approvals or historic ranks.
type Published=NonNullable<GrowthWorkspace["publishedCollection"]>;
function reviewedManifest(previous:GrowthCollectionState,supplement:boolean) {
  const m=previous.manifest;
  assertGrowthCollectionManifest(m);
  if(previous.runId!==`serp-growth-${supplement?"supplement-":""}${REVIEWED_DECEMBER_PERIOD}-${m.hash.slice(0,16)}`||
    previous.id!==REVIEWED_DECEMBER_PERIOD||m.hash!==(supplement?originalSupplementHash:originalManifestHash)||
    previous.approval?.actor!=="human"||previous.approval.manifestHash!==m.hash||
    previous.approval.maxCostMicros!==m.maxCostMicros)
    throw new GrowthCollectionError("invalid_reviewed_evidence","invalid_reviewed_evidence");
  return m;
}
export function corroborateReviewedPages(current:Published,previous:GrowthCollectionState,
  input?:Parameters<typeof restoreReviewedCollection>[2],supplement?:GrowthCollectionState):Published {
  const m=reviewedManifest(previous,false);
  const extra=supplement?reviewedManifest(supplement,true):null;
  const key=(row:Published["evidence"][number])=>JSON.stringify([row.targetId,row.keywordId,row.keyword,row.url]);
  const currentPages=new Set(current.evidence.map(key));
  const blocked=new Set(current.evidence.filter(row=>row.primaryConflict).map(row=>JSON.stringify([row.targetId,row.keywordId])));
  const disagreements=new Set<string>();
  const eligible=new Set(current.evidence.filter(row=>row.primarySource).map(row=>row.targetId));
  const originalMarkets=new Map([...m.queries,...(extra?.queries??[])].map(q=>[growthWordKey(q.keyword),q.key]));
  for(const row of current.evidence){
    const word=growthWordKey(row.keyword),scope=originalMarkets.get(word);
    if(row.primarySource&&scope&&scope!==[row.country,row.language,word].join(":"))disagreements.add(word);
  }
  const evidence=current.evidence.map(row=>{
    if(!row.primarySource||!disagreements.has(growthWordKey(row.keyword)))return row;
    const copy={...row};
    delete copy.primarySource;
    copy.primaryConflict=true;
    return copy;
  });
  for(const row of m.pageEvidence??[]){
    if(blocked.has(JSON.stringify([row.targetId,row.keywordId]))||disagreements.has(growthWordKey(row.keyword))||
      eligible.has(row.targetId)||!row.keywordId||!currentPages.has(key(row))||
      !/^(member-inventory|page-audit|source-sync|publication|task):/.test(row.source)||
      originalMarkets.get(growthWordKey(row.keyword))!==[row.country,row.language,growthWordKey(row.keyword)].join(":"))continue;
    evidence.push({...row,primarySource:"reviewed",reviewedPrimaryHash:m.hash});
  }
  const corroborated={...current,evidence};
  if(!input)return corroborated;
  const reviewed=[m,...(extra?[extra]:[])].flatMap(ledger=>(ledger.pageEvidence??[]).flatMap(row=>{
    const word=growthWordKey(row.keyword);
    if(disagreements.has(word)||originalMarkets.get(word)!==[row.country,row.language,word].join(":"))return [];
    const source=ledger===extra ? originalBlogAssignment(row)??row.source : row.source;
    if(ledger===extra?!source.startsWith("published:"):!row.keywordId&&!source.startsWith("source-sync:"))return [];
    return [{...row,source,reviewedPrimaryHash:ledger.hash}];
  }));
  return restoreReviewedCollection(corroborated,reviewed,input);
}
function unverifiedLiteral(keyword:string,language:string|null){
  // A market label cannot turn an embedded analytics note into a query.
  // Keep the raw string for review, never strip or translate it for billing.
  return /[（(][^()（）]*(?:展示|均位|搜索量|美国量|点击量)[^()（）]*[）)]/u.test(keyword)
    || (language==="en" && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(keyword));
}
// Only the paid projection is restricted. Historical observations, pages and
// secondary-market targets are retained in the source and held evidence.
function primaryTargets(evidence:NonNullable<GrowthCollectionManifest["pageEvidence"]>) {
  const markets=new Map<string,Set<string>>();
  const sources=new Map<string,Set<string>>();
  for(const row of evidence){
    if(row.primaryConflict||!row.primarySource||!["assignment","task","publication","reviewed"].includes(row.primarySource)||!row.country||!row.language||row.source.startsWith("historical-"))continue;
    if(row.primarySource==="reviewed"&&row.reviewedPrimaryHash===originalSupplementHash){
      if(row.site!=="flatkey.ai"||!row.source.startsWith("published:"))continue;
    }else{
      if(!["member-inventory:","publication:","task:","source-sync:","page-audit:"].some(p=>row.source.startsWith(p)))continue;
      if(row.primarySource==="reviewed"){
        if(row.reviewedPrimaryHash!==originalManifestHash||
           !row.keywordId&&!(row.site==="flatkey.ai"&&row.source.startsWith("source-sync:")))continue;
      }else if(row.primarySource!=="assignment"&&!row.source.startsWith(row.primarySource+":"))continue;
    }
    if(row.targetId!==growthTargetId(row.site,row.keyword,row.country,row.language)||!growthPublicUrl(row.url,row.site))continue;
    const key=growthWordKey(row.keyword),scopes=markets.get(key)??new Set<string>();
    scopes.add(row.country+":"+row.language);
    markets.set(key,scopes);
    const keyId=JSON.stringify([row.targetId,row.keywordId]);
    const pages=sources.get(keyId)??new Set<string>();
    pages.add(row.url);
    sources.set(keyId,pages);
  }
  return (t:Pick<GrowthTarget,"keyword"|"country"|"language"|"id"|"keywordId"|"publishedUrls">)=>{
    const scopes=markets.get(growthWordKey(t.keyword));
    if(scopes?.size!==1||!scopes.has(t.country+":"+t.language))return false;
    return t.publishedUrls.some(url=>sources.get(JSON.stringify([t.id,t.keywordId]))?.has(url));
  };
}
export function buildGrowthCollectionManifest(workspace: GrowthWorkspace, periodKey: string, configuration: {
  revision: number; connectionVersion: number; device?: GrowthDevice; depth?: 100 | 150;
}, now = new Date()): GrowthCollectionManifest {
  const period = serpPeriodFromKey(periodKey);
  const nextPeriod = serpPeriodFromKey(nextSerpPeriodKey(periodKey));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period.key)) throw new GrowthCollectionError("legacy_period", "本轮使用保留的14天期次身份，不创建旧半月期替代批次");
  const targets: GrowthCollectionTarget[] = [], reused: GrowthCollectionManifest["reused"] = [], held: GrowthCollectionManifest["held"] = [], groups = new Map<string, GrowthCollectionQuery>();
  const candidates = growthCollectionTargets(workspace);
  const single=period.key>REVIEWED_DECEMBER_PERIOD;
  const device=configuration.device??"desktop",depth=configuration.depth??(single?150:100);
  const profile=depth===150?{...EXTENDED_GROWTH_REQUEST,device}:{maxCostMicros:6000 as const};
  if((device==="mobile"&&depth!==150)||(depth===150&&!single))
    throw new GrowthCollectionError("invalid_capture_profile","invalid_capture_profile");
  const primary=primaryTargets(workspace.publishedCollection?.evidence??[]);
  const literals=new Map<string,Set<string>>();
  const primaryUrls=new Map<string,Set<string>>();
  for(const e of workspace.publishedCollection?.evidence??[]){
    if(!single||!e.primarySource)continue;
    const id=JSON.stringify([e.targetId,e.keywordId]);
    const values=literals.get(id)??new Set<string>();
    values.add(e.keyword);
    literals.set(id,values);
    // Historical landing pages remain in the observation ledger. They must
    // not silently replace the commissioned URL in the next paid request.
    if(!e.primaryConflict&&!e.source.startsWith("historical-")){
      const urls=primaryUrls.get(e.targetId)??new Set<string>();
      urls.add(e.url);
      primaryUrls.set(e.targetId,urls);
    }
  }
  const reusable=(target: GrowthTarget)=>{
    const checkedAt=target.checkedAt?Date.parse(target.checkedAt):NaN;
    // Existing workspace observations are desktop only. A mobile run is
    // independently keyed and its own same-device duplicates are checked
    // under the budget lock before reservation.
    return device==="desktop" && target.observationEligible && target.checkedAt && target.rankSource==="serp" &&
      checkedAt>=Date.parse(period.dueAt)&&checkedAt<Date.parse(nextPeriod.dueAt)&&
      checkedAt<=now.getTime()&&now.getTime()-checkedAt<=14*86400000;
  };
  const captureKey=(t:GrowthTarget)=>JSON.stringify([t.country,t.language,growthWordKey(t.keyword)]);
  const captured=new Set(single?candidates.filter(reusable).map(captureKey):[]);
  for (const raw of [...candidates].sort((a,b) => a.id.localeCompare(b.id))) {
    if(device==="mobile"&&raw.site!=="flatkey.ai")continue;
    const ids=single?[...new Set([raw.keywordId,...(raw.aliasKeywordIds??[])])]
      .sort((a,b)=>(a??"").localeCompare(b??"")).filter(id=>primary({...raw,keywordId:id})):[];
    // Pick a deterministic ID with its own original evidence, never the first
    // conflicting membership encountered in the input.
    const variants=literals.get(JSON.stringify([raw.id,ids[0]]));
    const literal=variants?.has(raw.keyword)?raw.keyword:variants?.size===1?[...variants][0]:undefined;
    const target=ids.length?{...raw,keywordId:ids[0],keyword:literal??raw.keyword}:raw;
    const market = target.country ? GROWTH_COLLECTION_MARKETS[target.country as GrowthCollectionCountry] : null;
    const originals=single&&target.site==="flatkey.ai"?primaryUrls.get(target.id):undefined;
    const urls = target.publishedUrls.filter(url => growthPublicUrl(url, target.site)&&(!originals||originals.has(url)));
    if(single&&target.site==="flatkey.ai"&&reviewCandidateKeyword(target.keyword).kind==="UNRELATED"){
      held.push({targetId:target.id,reason:"business_unrelated"});
      continue;
    }
    const reason = !["flatkey.ai", "rackrate.org", "modelfit.cc"].includes(target.site) ? "本站不在付费排名或内容执行范围" : !market || market.language !== target.language ? "原市场/语言尚不支持，禁止回落其他国家" : target.pageState !== "published" || !urls.length ? "没有真实已建页面证据，保留目标但不进入付费队列" : hasPaidSearchOperator(target.keyword) ? "真实搜索运算符需要供应商独立费率与预算；完整列为待核费用，不按普通查询盲收费" : null;
    if (reason) { held.push({ targetId: target.id, reason }); continue; }
    if (single&&!primary(target)) {
      held.push({targetId:target.id,reason:"primary_market_evidence_required"});
      continue;
    }
    if(single&&(!literal||growthWordKey(literal)!==growthWordKey(raw.keyword)||unverifiedLiteral(literal,target.language))){
      held.push({targetId:target.id,reason:"original_query_review_required"});
      continue;
    }
    if (target.checkedAt&&reusable(target)) {
      targets.push({ id: target.id, keywordId: target.keywordId, site: target.site, topicId: target.topicId, keyword: target.keyword, country: target.country, language: target.language, publishedUrls: strings(urls) });
      reused.push({ targetId: target.id, checkedAt: target.checkedAt, rank: target.rank, captureState: target.captureState, originalScope: target.captureScope ?? null, originalPeriodKey: target.capturePeriodKey ?? null, originalRunId: target.captureRunId ?? null }); continue;
    }
    if(captured.has(captureKey(target))){
      held.push({targetId:target.id,reason:"existing_capture_link_required"});
      continue;
    }
    targets.push({ id:target.id,keywordId:target.keywordId,site:target.site,topicId:target.topicId,keyword:target.keyword,country:target.country,language:target.language,publishedUrls:strings(urls) });
    const key = `${target.country}:${target.language}:${growthWordKey(target.keyword)}`, existing = groups.get(key);
    if (existing) existing.targetIds.push(target.id);
    else groups.set(key, { key, keyword: target.keyword, country: target.country as GrowthCollectionCountry, language: target.language!, targetIds: [target.id], ...profile });
  }
  const queries = [...groups.values()].sort((a,b) => a.key.localeCompare(b.key));
  const content: Omit<GrowthCollectionManifest,"hash"> = { ...(single?{primaryMarketOnly:true}:{}),scopePolicy:GROWTH_COLLECTION_POLICY,pageEvidence:workspace.publishedCollection?.evidence??[],...(workspace.publishedCollection?{coverage:workspace.publishedCollection.coverage}:{}),version: "growth-collection-v1", periodKey: period.key, periodLabel: period.label, periodDueAt: period.dueAt, preparedAt: now.toISOString(), expiresAt: new Date(now.getTime()+24*3600000).toISOString(),
    sourceHash: growthCollectionSourceHash(workspace), configRevision: configuration.revision, connectionVersion: configuration.connectionVersion, targets, reused, held, queries, maxCostMicros: queries.length*profile.maxCostMicros, provider: "dataforseo_serp", device, depth,
    ...(depth===150?{maxCrawlPages:EXTENDED_GROWTH_REQUEST.maxCrawlPages}:{}),
    livePagePolicy: GROWTH_LIVE_PAGE_POLICY, pageLiveChecks: workspace.pageLiveChecks ?? [], pageLiveEvidenceComplete: workspace.pageLiveEvidenceComplete === true };
  return { ...content, hash: collectionHash(content) };
}
/** Freeze the independently reviewed single-market list without turning
 * old four-country observations into new paid targets. The public code
 * contains only the approved fingerprint, never the private worksheet. */
export function buildReviewedDecemberManifest(
  quote: z.infer<typeof reviewedQuote> | z.infer<typeof supplementalQuote>,
  periodKey: string,
  configuration: { revision: number; connectionVersion: number },
  now: Date,
  supplement = false,
): GrowthCollectionManifest {
  const [quotedPeriod, csvHash, rows] = quote;
  const reviewedHash = supplement ? REVIEWED_SUPPLEMENT_SOURCE : REVIEWED_DECEMBER_SOURCE;
  if (periodKey !== quotedPeriod || collectionHash(quote) !== reviewedHash) {
    throw new GrowthCollectionError("reviewed_quote_changed", "导入内容与 12 月第 1 期已核报价的指纹不符");
  }
  const period = serpPeriodFromKey(periodKey);
  const targets: GrowthCollectionTarget[] = [];
  const queries: GrowthCollectionQuery[] = [];
  const held: GrowthCollectionManifest["held"] = [];
  const pageEvidence: NonNullable<GrowthCollectionManifest["pageEvidence"]> = [];
  const words = new Set<string>();
  for (const [keyword,country,language,pages] of rows) {
    const word = growthWordKey(keyword);
    if (!word || words.has(word)) throw new GrowthCollectionError("duplicate_query", "已核报价中存在重复原词");
    words.add(word);
    const market = GROWTH_COLLECTION_MARKETS[country as GrowthCollectionCountry];
    if (market?.language !== language && !(country === "RU" && language === "ru")) {
      throw new GrowthCollectionError("market_changed", "原词没有唯一受支持主市场或俄语留证");
    }
    const bySite = new Map<string,GrowthCollectionTarget>();
    for (const [site,value,keywordId,source] of pages) {
      const baseline = supplement && word === coreBaseline.keyword && site === coreBaseline.site &&
        country === coreBaseline.country && value === coreBaseline.stagingUrl && source.startsWith("core-baseline:");
      const url = baseline ? value : growthPublicUrl(value,site);
      const trustedSource = supplement ? /^(published|core|verified-serp):/.test(source) || baseline
        : /^(member-inventory|page-audit|source-sync|publication|task|historical-publication|historical-task|original-plan-inventory):/.test(source);
      if (!url || !trustedSource) {
        throw new GrowthCollectionError("published_page_evidence_required", "已核报价中的页面地址或独立来源无效");
      }
      let target = bySite.get(site);
      if (!target) {
        target = { id:growthTargetId(site,keyword,country,language), keywordId, site, keyword, topicId:null, country, language, publishedUrls:[] };
        bySite.set(site,target);
      }
      target.keywordId ??= keywordId;
      if (!baseline && (!supplement || !target.publishedUrls.includes(url))) target.publishedUrls.push(url);
      pageEvidence.push({ targetId:target.id,keywordId,site,keyword,country,language,url,source });
    }
    if (!market) {
      held.push(...[...bySite.values()].map(target=>({targetId:target.id,reason:"DataForSEO 不支持俄罗斯主市场"})));
      continue;
    }
    targets.push(...bySite.values());
    const query: GrowthCollectionQuery = {key:`${country}:${language}:${word}`,keyword,country:country as GrowthCollectionCountry,language,
      targetIds:[...bySite.values()].map(target=>target.id),maxCostMicros:6000};
    buildGrowthCollectionRequest(query,"validate-only");
    queries.push(query);
  }
  if (queries.length !== (supplement ? REVIEWED_SUPPLEMENT_COUNT : 1839) || held.length !== (supplement ? 0 : 3)) {
    throw new GrowthCollectionError("reviewed_quote_changed", "查价数量与已核逐词清单不一致");
  }
  const content: Omit<GrowthCollectionManifest,"hash"> = {
    version:"growth-collection-v1", scopePolicy:GROWTH_COLLECTION_POLICY, reviewedCsvHash:csvHash,
    ...(supplement ? { supplemental: true } : {}),
    periodKey, periodLabel:period.label, periodDueAt:period.dueAt, preparedAt:now.toISOString(),
    expiresAt:new Date(now.getTime()+24*3600000).toISOString(), sourceHash:reviewedHash,
    configRevision:configuration.revision, connectionVersion:configuration.connectionVersion,
    targets, queries, pageEvidence, reused:[], held, maxCostMicros:queries.length*6000,
    provider:"dataforseo_serp", device:"desktop", depth:100,
  };
  return {...content,hash:collectionHash(content)};
}

/** UI and the payable manifest share the exact target, reuse and price rules. */
export function growthCollectionMonitoringQuote(manifest: GrowthCollectionManifest): GrowthWorkspace["monitoringQuote"] {
  return { approved: false, paidRequests: 0, queryCount: manifest.queries.length, reusedCount: manifest.reused.length, heldCount: manifest.held.length, maxCostMicros: manifest.maxCostMicros,
    queries: manifest.queries.map(query => {
      const targets = manifest.targets.filter(target => query.targetIds.includes(target.id));
      const sites = strings(targets.map(target => target.site));
      return { id: `query:${query.key}`, site: sites[0], sites, keyword: query.keyword, country: query.country, language: query.language, targetIds: query.targetIds, urls: strings(targets.flatMap(target => target.publishedUrls)), approved: false, maxCostMicros: query.maxCostMicros, reason: "各国全部历史真实已建页面的原词目标；缺本期完整同词同市场SERP，清单与费用须先审" };
    }), reason: "本页与正式采集清单共用规则；只读估算，未授权或提交新查询。" };
}
export function assertGrowthCollectionManifest(manifest: GrowthCollectionManifest) {
  const {hash: digest, ...content}=manifest;
  const extended=manifest.depth===150;
  const validProfile=extended
    ? (manifest.device==="desktop"||manifest.device==="mobile") && manifest.maxCrawlPages===EXTENDED_GROWTH_REQUEST.maxCrawlPages &&
      manifest.periodKey>REVIEWED_DECEMBER_PERIOD && manifest.primaryMarketOnly && !manifest.reviewedCsvHash &&
      !manifest.supplemental && (manifest.device!=="mobile" || (!manifest.reused.length && manifest.targets.every(t=>t.site==="flatkey.ai")))
    : manifest.device==="desktop" && manifest.depth===100 && manifest.maxCrawlPages===undefined;
  const queryLimit=extended?EXTENDED_GROWTH_REQUEST.maxCostMicros:6000;
  if (digest !== collectionHash(content) || !validProfile || manifest.maxCostMicros !== manifest.queries.length*queryLimit || manifest.version !== "growth-collection-v1" || !Number.isFinite(Date.parse(manifest.preparedAt)) || !Number.isFinite(Date.parse(manifest.expiresAt))) throw new GrowthCollectionError("manifest_changed", "冻结清单或费用已变化，须重新审核");
  if ((manifest.reviewedCsvHash || manifest.supplemental) && (!manifest.reviewedCsvHash || manifest.periodKey !== REVIEWED_DECEMBER_PERIOD
    || manifest.sourceHash !== (manifest.supplemental ? REVIEWED_SUPPLEMENT_SOURCE : REVIEWED_DECEMBER_SOURCE)
    || manifest.queries.length !== (manifest.supplemental ? REVIEWED_SUPPLEMENT_COUNT : 1839)
    || manifest.held.length !== (manifest.supplemental ? 0 : 3) || manifest.reused.length
    || new Set(manifest.queries.map(query=>growthWordKey(query.keyword))).size !== manifest.queries.length)) {
    throw new GrowthCollectionError("reviewed_quote_changed", "已核报价的期次、来源、唯一词或查询数量不符");
  }
  if(manifest.primaryMarketOnly){
    const primary=primaryTargets(manifest.pageEvidence??[]);
    const paid=new Set(manifest.queries.map(q=>growthWordKey(q.keyword)));
    const reused=new Set(manifest.reused.map(r=>r.targetId));
    if(paid.size!==manifest.queries.length||manifest.targets.some(t=>
      !primary(t)||(reused.has(t.id)&&paid.has(growthWordKey(t.keyword)))))
      throw new GrowthCollectionError("primary_market_conflict","primary_market_conflict",409);
  }
  const targetMap = new Map(manifest.targets.map(target => [target.id,target]));
  const period=serpPeriodFromKey(manifest.periodKey),nextPeriod=serpPeriodFromKey(nextSerpPeriodKey(manifest.periodKey));
  if(manifest.periodDueAt!==period.dueAt||manifest.reused.some(row=>{const checkedAt=Date.parse(row.checkedAt);return !Number.isFinite(checkedAt)||checkedAt<Date.parse(period.dueAt)||checkedAt>=Date.parse(nextPeriod.dueAt)||checkedAt>Date.parse(manifest.preparedAt)||Date.parse(manifest.preparedAt)-checkedAt>14*86400000;}))throw new GrowthCollectionError("reuse_period_mismatch","复用回执不在本期真实采集窗口；保留原期次，不能作为本期占位");
  if (targetMap.size !== manifest.targets.length || new Set(manifest.queries.map(query=>query.key)).size !== manifest.queries.length) throw new GrowthCollectionError("duplicate_query", "清单目标或同国家同语种原词查询重复");
  const covered = new Set(manifest.reused.map(item=>item.targetId));
  for (const query of manifest.queries) {
    const market=GROWTH_COLLECTION_MARKETS[query.country];
    if (!market || market.language !== query.language || query.key !== `${query.country}:${query.language}:${growthWordKey(query.keyword)}` ||
        query.maxCostMicros !== queryLimit || query.device !== (extended?manifest.device:undefined) ||
        query.depth !== (extended?150:undefined) || query.maxCrawlPages !== manifest.maxCrawlPages || !query.targetIds.length)
      throw new GrowthCollectionError("market_changed", "国家、原词或语言与冻结查询不一致");
    for (const targetId of query.targetIds) { const target=targetMap.get(targetId);
      if (!target || target.country!==query.country || target.language!==query.language || growthWordKey(target.keyword)!==growthWordKey(query.keyword) || covered.has(targetId)) throw new GrowthCollectionError("target_changed", "查询扩大或重复了冻结目标"); covered.add(targetId); }
  }
  if (covered.size!==targetMap.size || [...covered].some(targetId=>!targetMap.has(targetId))) throw new GrowthCollectionError("coverage_changed", "目标与复用/付费清单无法对平");
}
export function approveGrowthCollection(state: GrowthCollectionState, command: Extract<GrowthCollectionCommand,{action:"approve"}>, actor: "human"|"collector", now = new Date()): GrowthCollectionState {
  if (actor!=="human") throw new GrowthCollectionError("human_required", "付费清单必须由已登录用户在同源页面确认",403);
  assertGrowthCollectionManifest(state.manifest);
  assertGrowthCollectionLivePages(state.manifest, now);
  if ((command.device??"desktop")!==state.manifest.device || state.version!==command.expectedVersion || command.periodKey!==state.id || command.manifestHash!==state.manifest.hash || command.maxCostMicros!==state.manifest.maxCostMicros) throw new GrowthCollectionError("approval_mismatch", "须批准当前确切清单、版本和费用上限");
  if (Date.parse(state.manifest.expiresAt)<=now.getTime() || state.runId) throw new GrowthCollectionError("approval_expired", "清单已过期或已转入原采集账本，请核对原记录");
  return {...state,version:state.version+1,approval:{actor:"human",approvedAt:now.toISOString(),manifestHash:command.manifestHash,maxCostMicros:command.maxCostMicros,reason:command.reason}};
}
export function assertGrowthCollectionLivePages(manifest:GrowthCollectionManifest,now=new Date(),checks=manifest.pageLiveChecks??[]){
  void now;void checks;
  if (manifest.periodKey === REVIEWED_DECEMBER_PERIOD && !manifest.reviewedCsvHash)
    throw new GrowthCollectionError("collection_scope_obsolete","旧四国清单未获批准，须保存同一原词只查一个国家的 12 月第 1 期报价",403);
  if(manifest.scopePolicy!==GROWTH_COLLECTION_POLICY)throw new GrowthCollectionError("collection_scope_obsolete","旧清单按已撤回的季度/24小时QA门槛缩窄；须按各国全部已建页重新冻结费用，不能执行旧31词清单",403);
  for(const target of manifest.targets){
    const baseline = manifest.supplemental && !target.publishedUrls.length && target.keyword === coreBaseline.keyword &&
      target.site === coreBaseline.site && target.country === coreBaseline.country &&
      manifest.pageEvidence?.some(row=>row.targetId===target.id && row.url===coreBaseline.stagingUrl && row.source.startsWith("core-baseline:"));
    if(baseline)continue;
    if(!target.publishedUrls.length||target.publishedUrls.some(url=>!growthPublicUrl(url,target.site)))throw new GrowthCollectionError("published_page_identity_required","缺少原词对应的本站真实已建页面身份",403);
    for(const url of target.publishedUrls)if(!manifest.pageEvidence?.some(e=>e.targetId===target.id&&e.site===target.site&&growthWordKey(e.keyword)===growthWordKey(target.keyword)&&e.country===target.country&&e.language===target.language&&e.url===url&&Boolean(e.source)))throw new GrowthCollectionError("published_page_evidence_required","每条收费目标及其实际页面须有原发布/映射/历史排名来源，不能只用语法有效URL",403);
  }
  if(manifest.periodKey>REVIEWED_DECEMBER_PERIOD && manifest.primaryMarketOnly!==true)
    throw new GrowthCollectionError("primary_market_review_required","primary_market_review_required",403);
}

export function assertGrowthCollectionApproval(state: GrowthCollectionState, now=new Date(), options: { newSubmission?: boolean; pageLiveChecks?: GrowthLivePageCheck[] } = {}) {
  assertGrowthCollectionManifest(state.manifest);
  if (options.newSubmission) assertGrowthCollectionLivePages(state.manifest, now, options.pageLiveChecks);
  // Expiry limits the initial reservation. A started single-use run continues
  // under its original frozen cap/IDs, including free retrieval after 24h.
  if (!state.approval || state.approval.actor!=="human" || state.approval.manifestHash!==state.manifest.hash || state.approval.maxCostMicros!==state.manifest.maxCostMicros || !state.runId && Date.parse(state.manifest.expiresAt)<=now.getTime()) throw new GrowthCollectionError("approval_required", "当前清单尚未获确切人工费用批准或已过期",403);
}
export function buildGrowthCollectionRequest(query: GrowthCollectionQuery, tag:string) {
  const market=GROWTH_COLLECTION_MARKETS[query.country];
  if (!market || market.language!==query.language || !query.keyword.trim() || query.keyword.length>700 || [...query.keyword].some(character=>character.charCodeAt(0)<32) || hasPaidSearchOperator(query.keyword) || query.key!==`${query.country}:${query.language}:${growthWordKey(query.keyword)}`) throw new GrowthCollectionError("invalid_query", "原词、国家、语言或收费参数不一致");
  const device=query.device??"desktop";
  const validProfile=query.depth===150
    ? (query.device==="desktop"||query.device==="mobile") && query.maxCrawlPages===15 && query.maxCostMicros===9000
    : query.device===undefined && query.depth===undefined && query.maxCrawlPages===undefined && query.maxCostMicros===6000;
  if(!validProfile)throw new GrowthCollectionError("invalid_capture_profile","invalid_capture_profile");
  return {keyword:query.keyword.replace(/%/g,"%25").replace(/\+/g,"%2B"),location_code:market.locationCode,language_code:market.languageCode,se_domain:market.searchDomain,
    device,os:device==="mobile"?"android":"windows",depth:query.depth??100,max_crawl_pages:query.maxCrawlPages??10,
    priority:1,tag,calculate_rectangles:false,load_async_ai_overview:false,resolve_poisoned_results:false};
}
