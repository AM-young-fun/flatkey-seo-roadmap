import { retiredBinding } from "../../scripts/lib/backlink-destination.cjs";
import { publisher, type Backlink, type BacklinkSeed, type Screening } from "./backlink-types";

export type LinkComparison = {
  checkedAt:string; sampled:number; exact:number; domains:number;
  sources:{url:string;anchor:string;rel:string;verified:boolean;observedAt?:string;kind?:"official"|"independent"|"ad"|"unknown"}[]; note:string;
};
export type GoogleSnapshot = {
  keyword: string;
  market: "US" | "ES";
  queryUrl: string;
  checkedAt: string;
  pages: { position: number; url: string }[];
};
export type SearchReceipt = {
  source?: "google-free";
  queryUrl?: string;
  period:string; checkedAt:string; evidenceId:string;
  pages:{position:number;url:string;comparison?:LinkComparison}[];
};
export type TrackedRank = {
  market:"US"|"ES"|"BR"|"JP"; keyword:string; url:string; position:number; period:string; checkedAt:string; evidenceId:string;
};
export type LandingCheck = { checkedAt:string; status:number; canonical:boolean; indexable:boolean; language:boolean; inSitemap?:boolean };
export function landingIssue(t:BacklinkTarget,now=Date.now()) {
  if (retiredBinding(t.market,t.keyword,t.url))return "历史模型页仅保留记录，待博客上线后核验";
  const c=t.landing;
  if (!c) return "目标页尚未核验";
  const age=now-Date.parse(c.checkedAt);
  return c.status!==200 ? "原页 HTTP "+c.status : c.canonical!==true ? "规范地址不符" :
    c.indexable!==true ? "抓取或索引指令异常" : c.language!==true ? "页面语言不符" :
    c.inSitemap===false ? "对应语言的站点地图中未找到此页" :
    !Number.isFinite(age)||age<0||age>24*60*60*1000?"请重新核验目标页":"";
}

export type BacklinkTarget = {
  landing?:LandingCheck;
  previousRank?:TrackedRank;
  serp?:SearchReceipt;
  keyword:string; market:"US"|"ES"|"BR"|"JP"; language:"en"|"es"|"pt-BR"|"ja"; url:string;
  core:boolean; token:boolean; position?:number; checkedAt?:string; period?:string; evidenceId?:string;
  categoryKeyword?:boolean; brandKeyword?:boolean;
  basis?:string; sample?:string;
};
export type BacklinkScopeData = { targets:BacklinkTarget[]; warning?:string; period?:string; rankingReadFailed?:boolean };
type Entry = BacklinkSeed & Partial<Pick<Backlink,"expenses"|"stage">>;
const languages = { en:"英语", es:"西语", "pt-BR":"葡语", ja:"日语", other:"语种待核" };
const byCountry = {US:"en",ES:"es",BR:"pt-BR",JP:"ja"} as const;
const normalized = (word:string)=>word.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");

// Match the whole public page, not a keyword fragment or a neighbouring article.
// Ignore only tracking parameters. Different filters can be different landing pages.
function page(raw:string) {
  try {
    const url = new URL(raw);
    if (url.protocol!=="https:" || !["flatkey.ai","www.flatkey.ai"].includes(url.host) || url.username || url.password) return;
    const path=url.pathname.replace(/\/+$/,"")||"/";
    const lang=/^\/es(?:\/|$)/.test(path)?"es":/^\/pt(?:\/|$)/.test(path)?"pt-BR":/^\/ja(?:\/|$)/.test(path)?"ja":
      /^\/[a-z]{2}(?:-[a-z]{2})?(?:\/|$)/i.test(path)?"other":"en";
    for(const key of [...url.searchParams.keys()]) if(/^utm_|^(gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return {key:path+url.search,lang,home:/^\/(?:es|pt|ja)?$/.test(path),path} as const;
  } catch { return; }
}

export const spanishGatewayPages = new Map([
  ["gateway de ia", "https://flatkey.ai/es/gateway"],
  ["integración de api de ia", "https://flatkey.ai/es/blog/ai-api-gateway"],
]);

export function targetCategory(t:BacklinkTarget):Backlink["category"] {
  if (/\b(?:gpu[s]?|[ahb](?:100|200)|h20|rtx|vram|cuda|nvidia)\b/i.test(t.keyword)
    || /\/(?:compute|gpus?)(?:[/-]|$)/i.test(page(t.url)?.path??"")) return "gpu";
  if (t.market === "ES" && spanishGatewayPages.get(normalized(t.keyword)) === t.url) return "gateway";
  return t.token?"token":/\bgateway\b/i.test(t.keyword)?"gateway":"other";
}

export { page as backlinkPage };
export function isTopTen(t:BacklinkTarget) {
  return Number.isInteger(t.position) && (t.position??0)>0 && (t.position??0)<=10
    && Boolean(t.period && t.checkedAt && t.evidenceId);
}
export function isTopTwenty(t:BacklinkTarget) {
  return Number.isInteger(t.position) && (t.position??0)>0 && (t.position??0)<=20
    && Boolean(t.period && t.checkedAt && t.evidenceId);
}
export function inCoverage(t:BacklinkTarget) {
  const dest=page(t.url);
  return !retiredBinding(t.market,t.keyword,t.url) && byCountry[t.market]===t.language && dest?.lang===t.language && !dest.home
    && (t.core || t.categoryKeyword || t.brandKeyword || isTopTwenty(t) || Boolean(t.previousRank));
}

export function inFocus(t:BacklinkTarget) {
  return inCoverage(t) && targetCategory(t)!=="gpu" && Boolean(t.core || t.categoryKeyword || t.brandKeyword || isTopTwenty(t));
}

export function paidPriority(t:BacklinkTarget) {
  if ((t.market!=="US" && t.market!=="ES") || !inCoverage(t) || t.previousRank || (!t.core && !isTopTen(t))) return null;
  return (t.core && t.token) || isTopTen(t) ? "P0" : "P1";
}

export function sourcePriority(item:Entry,scope?:BacklinkScopeData) {
  if (item.channel==="sponsor") return null;
  const {target,targets}=classifyBacklink(item,scope);
  if (!target || competitorIssue(item,target) || landingIssue(target) || item.market!==target.market || item.category==="gpu" || !inFocus(target) ||
      targets.length!==1+(item.relatedKeywords?.length??0)) return null;
  // A related word cannot promote an unrelated or unverified primary placement.
  return paidPriority(target);
}

function trackedKey(t:Pick<BacklinkTarget,"market"|"keyword"|"url">) {
  return JSON.stringify([t.market,normalized(t.keyword),page(t.url)?.key]);
}

export function captureRanks(scope:BacklinkScopeData, saved:TrackedRank[] = []) {
  const ranks=new Map(saved.map(t=>[trackedKey(t),t]));
  for (const t of scope.targets) {
    if (!inCoverage(t) || !isTopTwenty(t) || !t.position || !t.checkedAt ||
        !t.evidenceId || !t.period || t.period!==scope.period) continue;
    const key=trackedKey(t);
    if ((ranks.get(key)?.checkedAt??"")>=t.checkedAt) continue;
    const {market,url,keyword,position,period,checkedAt,evidenceId}=t;
    ranks.set(key,{market,url,keyword,position,period,checkedAt,evidenceId});
  }
  return [...ranks.values()];
}

export function retainRanks(scope:BacklinkScopeData, saved:TrackedRank[] = []):BacklinkScopeData {
  const current=new Set(scope.targets.map(trackedKey));
  const carried:BacklinkTarget[]=[];
  for (const rank of saved) {
    const key=trackedKey(rank);
    if (current.has(key)) continue;
    current.add(key);
    // No SERP, live position, paid eligibility or new submission rights are inherited.
    carried.push({keyword:rank.keyword,market:rank.market,url:rank.url,language:byCountry[rank.market],
      token:false,core:false,previousRank:rank});
  }
  return {...scope,targets:[...scope.targets,...carried]};
}

export function samePageTargets(scope:BacklinkScopeData|undefined, market:string, url:string, primary:string) {
  const dest=page(url);
  return scope?.targets.filter(t=>dest && t.market===market && inFocus(t) && page(t.url)?.key===dest.key
    && normalized(t.keyword)!==normalized(primary))??[];
}

export function snapshotKey(period: string, market: string, keyword: string) {
  return JSON.stringify([period, market, normalized(keyword)]);
}

// A free search can fill the research list, never the site's rank or eligibility.
export function bindGoogleSnapshots(scope: BacklinkScopeData, snapshots?: Record<string, GoogleSnapshot>) {
  if (!snapshots || !scope.period || scope.rankingReadFailed) return;
  for (const t of scope.targets) {
    if (t.serp || t.previousRank || !inCoverage(t)) continue;
    const key = snapshotKey(scope.period, t.market, t.keyword);
    const match = snapshots[key];
    if (!match) continue;
    t.serp = {
      source: "google-free", period: scope.period, checkedAt: match.checkedAt, queryUrl: match.queryUrl,
      evidenceId: "google-free:" + key + ":" + match.checkedAt,
      pages: match.pages.map(p => ({ ...p })),
    };
  }
}

export function comparisonKey(period:string,url:string) {
  return JSON.stringify([period,url]);
}

export function bindComparisons(scope:BacklinkScopeData, comparisons?:Record<string,LinkComparison>) {
  if (!comparisons) return scope;
  for (const t of scope.targets) if(t.serp) for(const p of t.serp.pages){
    const comparison=comparisons[comparisonKey(t.serp.period,p.url)];
    if (comparison) p.comparison=comparison;
  }
  return scope;
}

// Compare the referring publisher with the owner of the cited page. A third-party
// tutorial remains eligible when it points at a vendor's own documentation.
export function sourceFamily(raw:string) {
  const host=new URL(raw).hostname.replace(/^www\./,"").replace(/\.$/,"");
  if (host==="github.com") return publisher(raw);
  if (/\.(github\.io|wordpress\.com|blogspot\.com|substack\.com|notion\.site)$/.test(host)) return host;
  const parts=host.split(".");
  return parts.slice(/\.(?:co|com|net|org|edu|gov)\.[a-z]{2}$/i.test(host)?-3:-2).join(".");
}

const ownedSites = new Set(["flatkey.ai", "rackrate.org", "modelfit.cc", "rougecue.org", "jev-llm.com", "mochichatbot.com"]);
export function independentSource(raw:string) {
  return URL.canParse(raw) && !ownedSites.has(sourceFamily(raw));
}

// New admissions require one unambiguous binding. Normalized suggestions in
// the research view cannot authorize another spelling, market or destination.
export function exactAdmissionTarget(item:Entry, scope?:BacklinkScopeData) {
  if (!scope || scope.rankingReadFailed || !independentSource(item.sourceUrl) ||
      !item.targetUrl.startsWith("https://flatkey.ai/") || /[?#]/.test(item.targetUrl)) return;
  const matches = scope.targets.filter(t=>t.market===item.market && t.keyword===item.keyword && t.url===item.targetUrl);
  const target = matches[0];
  if (matches.length!==1 || !inFocus(target) || landingIssue(target) ||
      (item.competitor && item.competitor.keyword!==item.keyword) ||
      item.relatedKeywords?.some(keyword=>!scope.targets.some(t=>t.market===item.market &&
        t.keyword===keyword && t.url===item.targetUrl && inFocus(t)))) return;
  return target;
}

function adEntry(raw:string) {
  if (!URL.canParse(raw)) return false;
  const url=new URL(raw);
  return /^(?:ads|advertise)\./i.test(url.hostname) ||
    /^\/(?:[a-z]{2}\/)?(?:ads|advertis(?:e|ing)|sponsorships?|media-kit|publicidad|anunciate|patrocinios?)(?:\/|$)/i.test(url.pathname);
}

type Reference = LinkComparison["sources"][number];
export function referenceIssue(source:Reference, rival:string, free:boolean) {
  if (!source.verified) return "未现场核实";
  if (source.kind==="official" || sourceFamily(source.url)==="flatkey.ai" || sourceFamily(source.url)===sourceFamily(rival))
    return "官方自发或同站自引";
  if (source.kind==="ad" || adEntry(source.url)) return "广告入口，排除";
  if (free && /(?:^|[,\s])(?:sponsored|both)(?=$|[,\s])/i.test(source.rel)) return "赞助样本，另核免费入口";
  return "";
}

export function competitorIssue(item:Entry, target?:BacklinkTarget) {
  const proof=item.competitor;
  if (!independentSource(item.sourceUrl) || (item.rivalUrl && sourceFamily(item.sourceUrl)===sourceFamily(item.rivalUrl)))
    return "本站或被引方自引，不能作为站外来源";
  if (adEntry(item.sourceUrl) || adEntry(item.contact)) return "广告入口，排除";
  if (!proof && item.profile?.screening?.origin!=="rival") {
    // Independent discovery does not inherit a rival binding. A known ad or
    // official post cannot be recycled by stripping that binding, either.
    const excluded=target?.serp?.pages.some(p=>p.comparison?.sources.some(s=>
      s.url===item.sourceUrl && (s.kind==="official" || s.kind==="ad")));
    return excluded ? "该原文已核实为官方自发或广告" : "";
  }
  const origin=item.profile?.screening?.origin;
  if (!proof || !target?.serp || ((item.channel==="free" || origin) && origin!=="rival")
    || normalized(target.keyword)!==normalized(proof.keyword) || item.rivalUrl!==proof.url
    || proof.period!==target.serp.period || proof.checkedAt!==target.serp.checkedAt)
    return "请核对主词、市场、原期次和竞品排名页";
  const ranked=target.serp.pages.find(p=>p.position===proof.position && p.url===proof.url);
  if (!ranked || sourceFamily(ranked.url)==="flatkey.ai") return "只可选用该词自然前十中的站外页面";
  const sample=ranked.comparison?.sources.find(s=>s.url===item.sourceUrl);
  if (!sample) return "未核实这个来源页指向该竞品排名页的直接链接";
  return referenceIssue(sample,ranked.url,item.channel==="free");
}

function screeningIssue(item:Entry, t:BacklinkTarget, check?:Screening) {
  if (item.channel!=="free") return "当前仅筛免费自荐，其他渠道保留原流程";
  if (item.priceCents || item.expenses?.some(e=>e.state!=="cancelled")) return "存在报价或费用";
  if (item.stage==="closed") return "已关闭";
  if (!check) return "待核渠道条件和稿件语种";
  if (check.availability!=="free") return "未确认无条件免费，排除收费、回链和徽章要求";
  if (!check.origin || !check.access || check.access==="unknown" || !check.type || check.type==="unknown")
    return "请核实发现来源、登录要求和渠道类型";
  if ((item.profile?.method==="account" || item.profile?.method==="pr") && check.access!=="account")
    return "账号提交和 PR 需核对登录方式";
  if (!check.industry || ["unknown","other"].includes(check.industry)) return "待确认行业相关性";
  if (check.destination!=="deep") return "未确认可添加指定内页的直接链接";
  if (check.language!==t.language && (check.language!=="both" || (t.language!=="en" && t.language!=="es"))) return "渠道语言与目标不符或尚未核实";
  if (!item.draft.trim() || check.draftLanguage!==t.language) return "请核对与目标同语种的稿件";
  if (!item.contact.trim() || !item.pitch.trim()) return "缺少联系入口或推荐理由";
  if (check.indexing==="noindex") return "示例页禁止索引";
  if (check.rel==="sponsored" || check.rel==="both") return "示例为赞助链接，需另核免费入口";
  if (!check.exampleUrl || !check.fit?.trim()) return "请附同类页面和稿件与目标页匹配的依据";
  if (check.origin==="rival" && !item.rivalUrl) return "请附竞品原始引用网址";
  const posted=item.draft.match(/https?:\/\/(?:www\.)?flatkey\.ai(?=\/|\s|$)[^\s<>"'，。]*/gi)??[];
  if (posted.length && !posted.some(url=>page(url.replace(/[.,;:)\]]+$/,""))?.key===page(t.url)?.key))
    return "稿件中的 Flatkey 链接未包含目标页";
  return "";
}

export function classifyBacklink(item:Entry,scope?:BacklinkScopeData) {
  const dest=page(item.targetUrl);
  const language=languages[dest?.lang??"other"];
  const related=scope?.targets.filter(t=>normalized(t.keyword)===normalized(item.keyword)
    && (t.market===item.market || item.market==="GLOBAL"));
  const target=related?.find(t=>dest && t.language===dest.lang && page(t.url)?.key===dest.key);
  const extra=new Set(item.relatedKeywords?.map(normalized));
  const secondary=samePageTargets(scope,item.market,item.targetUrl,item.keyword).filter(t=>extra.has(normalized(t.keyword)));
  const targets=target?[target,...secondary]:[];
  const top=target && isTopTwenty(target) ? "前20词 #"+target.position : "";
  const label=dest?.home?"品牌曝光":item.category==="gpu"?"GPU 调研":target?
    [target.core?(target.token?"Token 核心词":"其他核心词"):"",top].filter(Boolean).join(" · ")||"待核原词":
    related?.length?"落点不符":"未匹配原词";
  let reason="";
  if (!dest) reason="请核对正式网址";
  else if (dest.home) reason="首页曝光单列，不计入内页覆盖";
  else if (item.category==="gpu" || (target && targetCategory(target)==="gpu")) reason="GPU 只准备建联资料";
  else if (retiredBinding(item.market,item.keyword,item.targetUrl)) reason="此词的模型页只保留历史记录，博客上线并核验前暂停新增外联";
  else if (item.market==="GLOBAL") reason="请先绑定美国、西班牙、巴西或日本市场";
  else if (byCountry[item.market]!==dest.lang) reason="页面语种和目标市场不符";
  else if (!scope) reason="选词依据暂不可用";
  else if (!target) reason=related?.length?"请核对原词的目标页":"未找到同市场的确切原词";
  else if (!inFocus(target)) reason="仅限目标市场的核心词和自然前20词";
  else if (landingIssue(target)) reason="先复核目标页 · "+landingIssue(target);
  else if (secondary.length!==(item.relatedKeywords?.length??0)) reason="关联词须去重并与主词同市场、同目标页";
  else reason=competitorIssue(item,target)||screeningIssue(item,target,item.profile?.screening);
  return {target,targets,label,language,eligible:!reason,reason};
}
