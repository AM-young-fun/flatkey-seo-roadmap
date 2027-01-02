import { z } from "zod";
import { previouslyAdmitted, attachReply, guardOpportunities, replyUpdate } from "./backlink-receipts";
import { editorialLabels as copy } from "./editorial-labels";
import { dueForVisit, budgetFor, canQuoteArticle, isArticleQuote, publisher, money, stages, reviewDate, submissionMethods, visitLabels, type Backlink, type BacklinkBook, type BacklinkSeed, type Stage } from "./backlink-types";
import { seoToday, shiftDay } from "./seo-date-range";
import { followUpOutcomes, screeningOptions, type FollowUpOutcome } from "./backlink-types";
import { allowedOutcomes } from "./backlink-status";
import { independentSource, sourceFamily, backlinkPage, comparisonKey, type LinkComparison, inCoverage, snapshotKey, spanishGatewayPages, type BacklinkScopeData, type GoogleSnapshot } from "./backlink-scope";
import { nextSerpPeriodKey, periodDue } from "./serp-periods";
import {backlinkFlow, currentPrice, decisionLabels} from "./backlink-flow";

export type { BacklinkBook, Backlink, BacklinkSeed } from "./backlink-types";

export class BacklinkError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const text = z.string().trim();
const required = text.min(1);
const url = required.max(2048).refine(value => {
  try {
    const u = new URL(value);
    return /^https?:\/\//i.test(value) && !u.username && !u.password && u.hostname.includes(".");
  } catch { return false; }
}, "请输入完整的网页地址");
const optionalUrl = z.union([url, z.literal("")]).optional();
const publicHost=(raw:string)=>new URL(raw).hostname.replace(/^www\./,"").replace(/\.$/,"");
function choice<K extends keyof typeof screeningOptions>(name:K) {
  return z.enum(Object.keys(screeningOptions[name]) as (keyof (typeof screeningOptions)[K] & string)[]).optional();
}
const screening = z.strictObject({
  origin:choice("origin"), availability:choice("availability"), access:choice("access"), type:choice("type"),
  industry:choice("industry"), destination:choice("destination"), language:choice("language"),
  draftLanguage:choice("draftLanguage"), rel:choice("rel"), indexing:choice("indexing"),
  exampleUrl:optionalUrl, fit:text.max(1000).optional(),
});
const profile = z.strictObject({
  screening: screening.optional(),
  method: z.enum(Object.keys(submissionMethods) as (keyof typeof submissionMethods)[]), evidenceUrl: url, checkedAt: z.iso.date(),
  requirements: required.max(2000), turnaround: required.max(240), caution: text.max(1500).optional(),
});
const keywordText = z.string().max(250).refine(s=>s.trim().length>0);
const fields = z.strictObject({
  relatedKeywords:z.array(keywordText).max(30).optional(),
  competitor:z.strictObject({
    keyword:keywordText,period:z.iso.date(),position:z.int().min(1).max(10),url,checkedAt:z.iso.datetime(),
  }).optional(),
  name: required.max(120), market: z.enum(["US", "ES", "BR", "JP", "GLOBAL"]),
  category: z.enum(["gateway", "token", "directory", "gpu", "other"]),
  channel: z.enum(["editorial", "free", "sponsor", "research"]),
  sourceUrl: url, targetUrl: url.refine(v => {
    try { return /(^|\.)flatkey\.ai$/.test(new URL(v).hostname); } catch { return false; }
  }, "落点需使用 Flatkey 网址"),
  rivalUrl: optionalUrl, contact: text.max(2048), pitch: text.max(1500), draft: text.max(12000),
  materials: text.max(12000).optional(), keyword: keywordText, owner: text.max(80).optional(),
  profile: profile.optional(),
});
const id = required.max(180);
const note = required.max(2000);
const count = z.int().min(0).max(100_000_000);
const quote = z.strictObject({
  editorial: z.strictObject({
    email: z.email().max(254), noSelfSubmission: z.literal(true), placement: z.literal("single_in_body"),
  }),
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/), amountCents: count.positive(), extraCents: count,
  visits: count, rateBps: z.int().min(0).max(10000), cacCents: count, evidence: note,
});
const seed = fields.extend({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/), taskId: z.string().regex(/^seo-[a-zA-Z0-9_-]{1,175}$/).optional(),
  priceCents: count.optional(),
});
const policy = z.strictObject({ referenceCents: count, ceilingCents: count.positive() })
  .refine(b => b.referenceCents <= b.ceilingCents, "月度参考额不能超过总上限。");
const visit = z.strictObject({
  action: z.literal("visit"), id, result: z.enum(Object.keys(visitLabels) as (keyof typeof visitLabels)[]), url: optionalUrl, note,
});
// Source samples are separate from candidates: a row here cannot create a publisher or approve outreach.
export const retain = z.strictObject({
  action:z.literal("retain"),period:z.iso.date(),landingOnly:z.literal(true).optional(),
  checks:z.array(z.strictObject({url,checkedAt:z.iso.datetime(),status:z.int().min(100).max(599),
    canonical:z.boolean(),indexable:z.boolean(),language:z.boolean(),inSitemap:z.boolean().optional()})).max(250).optional()
});
const compare = z.strictObject({action:z.literal("compare"),period:z.iso.date(),items:z.array(z.strictObject({
  url, checkedAt:z.iso.datetime(), sampled:z.int().nonnegative(), exact:z.int().nonnegative(), domains:z.int().nonnegative(), note:required.max(500),
  sources:z.array(z.strictObject({url,kind:z.enum(["official","independent","ad","unknown"]).optional(),anchor:text.max(320),rel:required.max(80),verified:z.boolean()})),
})).min(1).max(40)});
function publicResultKey(raw: string) {
  const parsed = new URL(raw);
  const host = publicHost(raw);
  if (parsed.port || /[\s\\]/.test(raw) || !z.regexes.domain.test(host) ||
      /\.(?:internal|localhost|local|invalid|example|lan|test|home|arpa|onion)$/.test(host) ||
      (/^google\.(?:com|es)$/.test(host) && /^\/(?:url|search|aclk)\/?$/.test(parsed.pathname))) return;
  return articleKey(raw);
}
function articleKey(raw: string) {
  const parsed = new URL(raw);
  parsed.hash = "";
  parsed.hostname = publicHost(raw);
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  for (const key of [...parsed.searchParams.keys()]) {
    if (/^(utm_|gclid$|fbclid$)/i.test(key)) parsed.searchParams.delete(key);
  }
  parsed.searchParams.sort();
  // Treat redirects between the HTTP and HTTPS forms of the same result as one slot.
  return parsed.host + parsed.pathname + parsed.search;
}

function matchesGoogleQuery(item: GoogleSnapshot) {
  const query = new URL(item.queryUrl);
  const hosts = item.market === "US" ? ["google.com"] : ["google.com", "google.es"];
  const params = query.searchParams;
  return query.protocol === "https:" && !query.port && !query.hash && hosts.includes(publicHost(item.queryUrl)) &&
    query.pathname === "/search" && params.size === 4 && params.get("q") === item.keyword &&
    params.get("gl") === item.market.toLowerCase() && params.get("hl") === (item.market === "US" ? "en" : "es") &&
    params.get("pws") === "0";
}

export const supplement = z.strictObject({
  action: z.literal("supplement"),
  period: z.iso.date(),
  items: z.array(z.strictObject({
    keyword: required.max(250), market: z.enum(["US", "ES"]), queryUrl: url, checkedAt: z.iso.datetime(),
    pages: z.array(z.strictObject({ position: z.int().min(1).max(10), url })).length(10),
  })).min(1).max(25),
});

export function supplementBook(book: BacklinkBook, scope: BacklinkScopeData, op: z.infer<typeof supplement>, now: Date) {
  if (scope.rankingReadFailed || scope.period !== op.period) reject("请先确认当期正式排名回执可用。");
  const start = periodDue(op.period).getTime();
  const end = periodDue(nextSerpPeriodKey(op.period)).getTime();
  const googleSnapshots = { ...book.googleSnapshots };
  const seen = new Set<string>();
  let changed = false;
  for (const item of op.items) {
    const key = snapshotKey(op.period, item.market, item.keyword);
    const targets = scope.targets.filter(t => t.market === item.market && t.keyword === item.keyword &&
      !t.previousRank && inCoverage(t));
    if (!targets.length || targets.some(t => t.serp) || seen.has(key)) {
      reject("仅补查当期缺完整前十的英西语原词，每词每市场限一份。");
    }
    seen.add(key);
    const at = Date.parse(item.checkedAt);
    if (at < start || at >= end || at > now.getTime() || !matchesGoogleQuery(item)) {
      reject("请核对 Google 原词、市场、语言和本期实际采集时间。");
    }
    const pages = new Set(item.pages.map(p => publicResultKey(p.url)));
    if (pages.has(undefined) || pages.size !== 10 || item.pages.some((p, i) => p.position !== i + 1)) {
      reject("需按自然顺位 1 至 10 提供十个不同的公开页面。");
    }
    const existing = googleSnapshots[key];
    if (existing) {
      if (existing.checkedAt !== item.checkedAt || existing.queryUrl !== item.queryUrl ||
          existing.pages.some((p, i) => p.url !== item.pages[i].url)) reject("本期已有补查，请沿用原快照。");
      continue;
    }
    googleSnapshots[key] = item;
    changed = true;
  }
  return changed ? { ...book, googleSnapshots } : book;
}

// Keep this allowlist separate from the interactive commands, even as those evolve.
const proposal = seed.omit({ taskId: true, priceCents: true, owner: true }).extend({
  id: seed.shape.id.refine(v => v.startsWith("free-")), channel: z.literal("free"),
  category: z.enum(["gateway","token","directory","other"]), profile,
});
export const collectionInput = z.strictObject({
  version: z.int().nonnegative(),
  change: z.discriminatedUnion("action", [
    z.strictObject({action: z.literal("import"), review: z.literal(true), items: z.array(proposal).min(1).max(25)}),
    visit, compare, retain, supplement, replyUpdate,
  ]),
});
const changes = z.discriminatedUnion("action", [
  compare, retain,
  z.strictObject({action:z.literal("reviewPrice"),id,quote:z.string().max(32),receivedAt:z.iso.datetime({offset:true}),
    decision:z.enum(["approve","clarify","decline"])}),
  z.strictObject({ action:z.literal("addSpanishCore"),items:z.array(z.strictObject({
    keyword:required.max(250),url:url.refine(raw=>{
      const target=backlinkPage(raw);
      return target?.lang==="es" && !target.home && raw==="https://flatkey.ai"+target.key;
    },"请使用 Flatkey 正式西语内页的规范网址。"),
    basis:required.max(500),sample:required.max(3000),
  })).min(1).max(25) }),
  z.strictObject({ action: z.literal("import"), items: z.array(seed).max(100), budget: policy.optional(), review: z.boolean().optional() }),
  visit,
  z.strictObject({ action: z.literal("create"), values: fields }),
  z.strictObject({ action: z.literal("edit"), id, values: fields }),
  z.strictObject({ action: z.literal("advance"), id, next: z.enum(["pending","approved","candidate","contacted","replied","closed"]), note, date: z.iso.date().optional() }),
  z.strictObject({ action: z.literal("note"), id, note, date: z.iso.date().optional(),
    outcome: z.enum(Object.keys(followUpOutcomes) as FollowUpOutcome[]).optional() }),
  z.strictObject({ action: z.literal("offer"), id, quote }),
  z.strictObject({ action: z.literal("decide"), id, quoteId: id, next: z.enum(["reserved","paid","cancelled"]), note }),
  z.strictObject({ action: z.literal("verify"), id, url, anchor: required.max(300), rel: z.enum(["editorial","nofollow","sponsored","both","ugc"]), date: z.iso.date(), note }),
  z.strictObject({ action: z.literal("measure"), id, visits: count, signups: count, payers: count, note }),
]);

function initial(seed: BacklinkSeed): Backlink {
  return { ...seed, stage: "candidate", history: [], expenses: [] };
}
export function readBacklinkBook(payload: unknown): BacklinkBook {
  const data = payload === null ? { items: [] } : payload as BacklinkBook;
  if (!data || !Array.isArray(data.items)) throw new BacklinkError("外链台账无法读取", 503);
  if (data.budget) policy.parse(data.budget);
  return data;
}
const transitions: Record<Stage, Stage[]> = {
  candidate: ["pending","closed"], pending: ["approved","candidate","closed"], approved: ["candidate","contacted","closed"],
  contacted: ["replied","closed"], replied: ["closed"], live: ["closed"], closed: ["candidate"],
};
function reject(message: string): never { throw new BacklinkError(message); }

// Shared intake forms can serve several domains. Never use an arbitrary contact
// note or a provider's homepage as a key for a whole channel.
export function intakeKey(item: Backlink) {
  const contact=item.contact?.trim()??"";
  if (item.channel==="editorial" || item.profile?.method==="email") {
    const email=contact.replace(/^mailto:/i,"").toLowerCase();
    if (z.email().safeParse(email).success) return email;
  }
  return formKey(contact);
}
export function formKey(contact: string) {
  if (url.safeParse(contact).success && new URL(contact).pathname!=="/") return articleKey(contact);
}
function requireUniqueChannel(item:Backlink, others:Backlink[]) {
  const key=intakeKey(item);
  if (!key) return;
  const duplicate=others.some(other=>other.id!==item.id &&
    (other.stage!=="candidate" && other.stage!=="closed" || other.watch || other.publication) && intakeKey(other)===key);
  if (duplicate) reject("同一投稿表单或编辑邮箱已有在途或已提交记录，请核对原单。");
}

function requireDraft(item: Backlink) {
  if (!item.contact || !item.targetUrl || !item.draft || !item.pitch)
    reject("请先补齐联系入口、推荐落点、切入点和联系稿。");
}

function checkFee(book: BacklinkBook, item: Backlink, month: string, except?: string) {
  const family = sourceFamily(item.sourceUrl);
  const duplicate = book.items.some(other =>
    (other.id === item.id || sourceFamily(other.sourceUrl) === family && articleKey(other.targetUrl) === articleKey(item.targetUrl)) &&
    other.expenses.some(cost => cost.month === month && cost.state !== "cancelled" &&
      (item.id !== other.id || cost.id !== except)));
  if (duplicate) reject("该来源本月已有报价，请沿原报价处理或取消后重新送审。");
}

export function changeBacklinkBook(book: BacklinkBook, input: unknown, now = new Date()): BacklinkBook {
  if (typeof input==="object" && input!==null && "action" in input && input.action==="replyEvidence")
    return attachReply(book,input,now) ?? reject(copy.mismatch);
  const next=applyChange(book,input,now);
  if (next!==book && seoToday(now)>="2026-12-21") {
    const prior=new Map(book.items.map(i=>[i.id,i]));
    for (const item of next.items) {
      const old=prior.get(item.id);
      if (old===item) continue;
      // A returned proposal can change materials, never transfer a historical
      // receipt or a counted slot to a different publisher, term or page.
      if (old && previouslyAdmitted(old) && (old.sourceUrl!==item.sourceUrl ||
          old.targetUrl!==item.targetUrl || old.market!==item.market || old.keyword!==item.keyword)) reject(copy.mismatch);
      if (old?.stage===item.stage || !["pending","approved"].includes(item.stage)) continue;
      if (!independentSource(item.sourceUrl) || !item.targetUrl.startsWith("https://flatkey.ai/") ||
          /[?#]/.test(item.targetUrl) || item.market==="GLOBAL") reject(copy.mismatch);
      const family=sourceFamily(item.sourceUrl), intake=intakeKey(item);
      const duplicate=next.items.some(other=>other.id!==item.id && previouslyAdmitted(other) &&
        (sourceFamily(other.sourceUrl)===family || (intake && intake===intakeKey(other))));
      if (duplicate) reject("同一投稿表单或编辑邮箱已有在途或已提交记录，请核对原单。");
    }
  }
  return guardOpportunities(book,next,now) ?? reject(copy.cap);
}

function applyChange(book:BacklinkBook,input:unknown,now:Date):BacklinkBook {
  const result = changes.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    reject(issue.code === "custom" ? issue.message : "请检查必填字段、日期、金额和网址格式。");
  }
  const op = result.data;
  const today = seoToday(now);
  if (op.action==="retain") return book; // Server derives every binding from saved receipts.
  if (op.action==="compare") {
    const comparisons={...book.comparisons};
    let changed=false;
    let first:number;
    try { first=periodDue(op.period).getTime(); } catch { return reject("请核实采集期次。"); }
    for(const {url,...data} of op.items) {
      const key=comparisonKey(op.period,url);
      const prev=comparisons[key];
      const host=publicHost(url);
      const checked=Date.parse(data.checkedAt);
      if (/(^|\.)flatkey\.ai$/.test(host) || checked>now.getTime() || checked<first ||
          data.exact>data.sampled || data.domains>data.exact || (data.exact>0 && (!data.domains || !data.sources.length)) ||
          data.sources.some(s=>sourceFamily(s.url)===sourceFamily(url) || sourceFamily(s.url)==="flatkey.ai" ||
            !/\.[a-z]{2,}$/i.test(publicHost(s.url)) || /\.(?:local|internal|localhost)$/.test(publicHost(s.url))) ||
          new Set(data.sources.map(s=>s.url)).size!==data.sources.length)
        reject("请核对竞品页、实际引用来源、核查时间和去重数量。");
      if (prev && (checked<Date.parse(prev.checkedAt) || data.exact<prev.exact || data.domains<prev.domains ||
          data.sampled<prev.sampled)) reject("请沿用同一期次页面的累计数量，勿倒序写入。");

      // A single page can span requests. Retain omitted URLs and their original
      // observation time, including legacy rows that only had a page timestamp.
      const sources=new Map<string,LinkComparison["sources"][number]>();
      for (const source of prev?.sources??[]) sources.set(source.url,source);
      let modified=!prev || checked!==Date.parse(prev.checkedAt) || data.sampled!==prev.sampled ||
        data.exact!==prev.exact || data.domains!==prev.domains;
      for (const source of data.sources) {
        const prior=sources.get(source.url);
        const kind=source.kind??prior?.kind;
        if (prior && checked===Date.parse(prior.observedAt??prev.checkedAt)) {
          if (source.anchor!==prior.anchor || source.rel!==prior.rel || source.verified!==prior.verified || kind!==prior.kind)
            reject("同一时间的来源证据冲突，请核实后按新的实际时间复查。");
          continue;
        }
        sources.set(source.url,{...source,...(kind?{kind}:{}),observedAt:data.checkedAt});
        modified=true;
      }
      const seenDomains=new Set([...sources.keys()].map(publicHost));
      if (sources.size>data.exact || seenDomains.size>data.domains ||
          data.domains-seenDomains.size>data.exact-sources.size)
        reject("累计命中数或来源域数与已存明细不符，请核实后续传。");
      if (!modified) continue;
      const merged=[...sources.values()].map(s=>s.observedAt ? s : {...s,observedAt:prev.checkedAt});
      comparisons[key]={...data,sources:merged};
      changed=true;
    }
    return changed ? {...book,comparisons} : book;
  }
  if (op.action==="addSpanishCore") {
    const key=(s:string)=>s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
    const spanishCore=[...book.spanishCore??[]];
    const words=new Set(spanishCore.map(i=>key(i.keyword)));
    for(const i of op.items) {
      if (words.has(key(i.keyword))) reject("西语核心词重复，保留原词和落点。请移除重复项后再保存。");
      words.add(key(i.keyword));
      const gatewayPage = spanishGatewayPages.get(key(i.keyword));
      if (gatewayPage ? gatewayPage !== i.url : [...spanishGatewayPages.values()].includes(i.url)) {
        reject("网关品类词须与已核实的西语规范页对应。");
      }
      if (!gatewayPage && !/\b(?:precios?|costes?|costos?|tarifas?)\b/iu.test(i.keyword)) {
        reject("请使用西语费用词或已核实的网关品类词。");
      }
      spanishCore.push({...i,market:"ES",language:"es",token:!gatewayPage,core:true,addedAt:now.toISOString()});
    }
    return {...book,spanishCore};
  }
  if (op.action === "import") {
    if (op.review && (op.budget || !op.items.length)) reject("免费送审只接受候选名单，不涉及预算。");
    if (op.budget && book.budget && (book.budget.referenceCents !== op.budget.referenceCents || book.budget.ceilingCents !== op.budget.ceilingCents))
      reject("导入不能变更现有月度预算。");
    const ids = new Set(book.items.map(i => i.id));
    const keys = new Set(book.items.map(i => publisher(i.sourceUrl)));
    const added: Backlink[] = [];
    for (const row of op.items) {
      if (row.profile && row.profile.checkedAt > today) reject("核查日期不能晚于今天。");
      const key = publisher(row.sourceUrl);
      if (keys.has(key)) continue;
      if (row.channel === "sponsor" || row.priceCents)
        reject("请移除广告赞助和公开标价。正文报价须在收到编辑回复后单独登记。");
      if (ids.has(row.id)) reject("来源编号与已有记录冲突，请检查导入文件。");
      ids.add(row.id);
      keys.add(key);
      const entry = initial(row);
      if (op.review) {
        if (row.channel !== "free" || row.category === "gpu" || row.priceCents || !row.profile)
          reject("批量送审只接受已核实免费条件的非 GPU 来源。");
        requireDraft(entry);
        requireUniqueChannel(entry,[...book.items,...added]);
        entry.stage = "pending";
      }
      entry.history.push({at: now.toISOString(), label: op.review ? "免费候选待审核" : "导入候选", note: row.name});
      added.push(entry);
    }
    if (!added.length && (!op.budget || book.budget)) reject("没有新增来源，已保留原记录。");
    return { ...book, items: [...added, ...book.items], budget: book.budget ?? op.budget };
  }
  const previous = op.action === "create" ? undefined : book.items.find(i => i.id === op.id);
  if (!previous && op.action !== "create") throw new BacklinkError("找不到这条记录，请刷新。", 404);
  const item = previous ? structuredClone(previous) : op.action === "create"
    ? initial({ ...op.values, id: crypto.randomUUID() }) : reject("找不到记录");
  const log = (label: string, note: string, outcome?: FollowUpOutcome) =>
    item.history.unshift({ at: now.toISOString(), label, note, ...(outcome && {outcome}) });
  const gpu = item.category === "gpu";
  switch (op.action) {
    case "reviewPrice": {
      const price=currentPrice(item,now);
      const flow=backlinkFlow(item,book.landingChecks?.[item.targetUrl],now);
      if (!price || price.choice || item.flow?.pending || price.quote!==op.quote || price.receivedAt!==op.receivedAt ||
          flow.bucket!=="quote")
        reject("报价或跟进状态已变更，请刷新后核对。");
      if (op.decision==="approve"&&flow.failure)reject("目标或发布方联系问题未解决无法审核");
      if (op.decision==="approve"&&price.ambiguous)reject("币种尚未确认，请先要求对方补充。");
      item.flow={...item.flow,review:{proof:price.proof,choice:op.decision}};
      log(decisionLabels[op.decision], price.quote+" · "+price.receivedAt);
      break;
    }
    case "create":
    case "edit": {
      if (op.values.channel === "sponsor") reject("广告赞助渠道已停用。");
      if (item.stage !== "candidate") reject("审核中及已审核的资料已锁定，请先退回修改。");
      if (op.values.profile && op.values.profile.checkedAt > today) reject("核查日期不能晚于今天。");
      const key = publisher(op.values.sourceUrl);
      const duplicate = book.items.find(i => i.id !== item.id && publisher(i.sourceUrl) === key);
      if (duplicate) reject("该发布方已登记，请沿用 " + duplicate.name + " 的记录。");
      if (previous && (item.taskId || item.expenses.length || gpu) &&
          (key !== publisher(item.sourceUrl) || op.values.category !== item.category || op.values.targetUrl !== item.targetUrl))
        reject("已关联原任务、费用或 GPU 的记录须保留发布方、方向及落点。");
      if (previous) {
        if (!op.values.competitor) delete item.competitor;
        if (!op.values.relatedKeywords) delete item.relatedKeywords;
      }
      Object.assign(item, op.values);
      log(previous ? "更新资料" : "新增来源", item.name);
      break;
    }
    case "advance": {
      if (!transitions[item.stage].includes(op.next)) reject("当前状态不支持此操作。");
      if (item.flow?.pending && op.next !== "replied") reject("先核对原记录，不重复发送");
      if (item.channel === "sponsor" && !["closed","candidate","replied"].includes(op.next))
        reject("历史赞助记录不能再送审、批准或建联。");
      if (gpu && !["closed","candidate"].includes(op.next)) reject("GPU 仅准备建联材料。");
      if (op.next === "pending") requireDraft(item);
      if (op.next === "pending" || op.next === "approved") requireUniqueChannel(item,book.items);
      if (op.next === "closed" && item.expenses.some(e => e.state === "reserved" || e.state === "pending"))
        reject("请先处理待审与已承诺费用。");
      if (op.next === "contacted" && op.date && op.date > today) reject("联系日期不能晚于今天。");
      if (op.next === "candidate" && item.stage === "closed" && item.publication)
        reject("已归档的上线记录保留原验收证据。");
      item.stage = op.next;
      if (op.next === "contacted") {
        const submittedAt = op.date ?? today;
        item.watch = item.channel === "free" ? { submittedAt, checks: [] } : undefined;
        item.nextDate = shiftDay(submittedAt, item.watch ? 1 : 7);
      } else if (op.next !== "replied" || !item.watch) {
        item.nextDate = undefined;
      }
      log(stages[op.next], op.next === "contacted" ? (op.date ?? today) + " · " + op.note : op.note);
      break;
    }
    case "visit": {
      if (!item.watch || !dueForVisit(item, today)) reject("仅可回访已实际提交且到期的免费来源，同日不重复。");
      if (op.result === "found" && !op.url) reject("请附上实际出现链接的页面。");
      if (op.url && publisher(op.url) !== publisher(item.sourceUrl)) reject("回访页面与来源不符。");
      item.watch.checks.push({ date: today, result: op.result, url: op.url || undefined, note: op.note });
      const attempts = item.watch.checks.filter(check => check.result !== "unknown").length;
      const done = ["found","rejected"].includes(op.result) || attempts >= 7;
      // A positive observation remains separate from manual publication acceptance.
      item.nextDate = done ? undefined : shiftDay(today, 1);
      log("回访 · " + visitLabels[op.result], (op.url ? op.url + " " : "") + op.note
        + (attempts >= 7 && op.result === "waiting" ? "（已查满七次，暂停回访）" : ""));
      break;
    }
    case "note":
      if (item.stage === "closed") reject("已关闭的记录不能安排跟进。");
      if (op.outcome && !allowedOutcomes(item).includes(op.outcome)) reject("当前进度不支持此跟进结果。");
      if (op.date) item.nextDate = op.date;
      log("跟进", op.note, op.outcome);
      break;
    case "offer": {
      if (!book.budget) reject("请先导入月度预算。");
      if (!canQuoteArticle(item)) reject("只登记具体英西语文章中单条正文链接的编辑邮件回价，请先记录回复。");
      checkFee(book, item, op.quote.month);
      const price = currentPrice(item, now);
      item.expenses.unshift({ ...op.quote, id: crypto.randomUUID(), state: "pending",
        ...(price && { priceProof: price.proof }) });
      log("报价待审", op.quote.month + " · " + money(op.quote.amountCents + op.quote.extraCents) + " · " + op.quote.evidence);
      break;
    }
    case "decide": {
      const cost = item.expenses.find(c => c.id === op.quoteId);
      if (!cost || !["pending","reserved"].includes(cost.state)) reject("报价已处理或不存在。");
      if (op.next !== "cancelled") checkFee(book, item, cost.month, cost.id);
      if (op.next === "reserved") {
        const price = currentPrice(item, now);
        const amount = price?.quote.match(/^USD (\d+)(?:[.,](\d{1,2}))?$/);
        const cents = amount && Number(amount[1]) * 100 + Number((amount[2] ?? "").padEnd(2, "0"));
        if (item.flow?.pending || backlinkFlow(item, book.landingChecks?.[item.targetUrl], now).bucket === "returned" ||
            cost.priceProof !== price?.proof || price && (price.ambiguous || price.choice === "decline" ||
              price.choice === "clarify" || cents !== cost.amountCents))
          reject("报价或跟进状态已变更，请刷新后核对。");
        if (cost.state !== "pending" || !canQuoteArticle(item) || !isArticleQuote(item, cost))
          reject("仅可核准已确认无自助入口、由编辑邮件回复的单条正文链接报价。");
        if (!cost.visits || !cost.rateBps || !cost.cacCents) reject("请补充获客依据后再送审。");
        if (cost.amountCents + cost.extraCents > budgetFor(book, cost.month).left) reject("本月已付与待付合计将超过预算上限，请先议价或调整月份。");
        if (item.publication && articleKey(item.publication.url) !== articleKey(item.sourceUrl))
          reject("已上线页面与正文报价文章不符。");
        if (item.publication && !["sponsored","both"].includes(item.publication.rel)) reject("已上线链接不符合赞助标注要求。");
        cost.decision = op.note;
      } else if (op.next === "paid") {
        if (cost.state !== "reserved") reject("仅已通过的承诺可以登记付款。");
        cost.receipt = op.note;
      }
      cost.state = op.next;
      log(({reserved: "已核准并占用预算",paid: "登记已付",cancelled: "取消报价"})[op.next], cost.month + " · " + money(cost.amountCents + cost.extraCents) + " · " + op.note);
      break;
    }
    case "verify":
      if (!["contacted","replied"].includes(item.stage) || gpu) reject("需先记录实际联系或提交情况。");
      if (item.watch && op.date < item.watch.submittedAt) reject("上线时间不能早于提交日期。");
      if (op.date > today || publisher(op.url) !== publisher(item.sourceUrl)) reject("请核对上线日期和来源域名。");
      if (item.expenses.some(e => isArticleQuote(item, e) && (e.state === "paid" || e.state === "reserved")) &&
          articleKey(op.url) !== articleKey(item.sourceUrl)) reject("请核对报价所对应的具体文章。");
      if ((item.channel === "sponsor" || item.expenses.some(e => e.state === "paid" || e.state === "reserved")) &&
          !["sponsored","both"].includes(op.rel)) reject("赞助展示需要核实 sponsored 标注。");
      item.stage = "live";
      item.publication = { url: op.url, anchor: op.anchor, rel: op.rel, date: op.date };
      item.nextDate = shiftDay(op.date, 7);
      log("人工验收上线", op.note);
      break;
    case "measure":
      if (item.stage !== "live" || !item.publication) reject("请先验收上线链接。");
      if (op.payers > op.signups || op.signups > op.visits) reject("请检查同批有效访问、注册与付费人数。");
      item.metrics = { visits: op.visits, signups: op.signups, payers: op.payers, date: today };
      item.nextDate = reviewDate(item.publication.date, today);
      log("复查", op.visits + " 访客 · " + op.signups + " 注册 · " + op.payers + " 付费 · " + op.note);
      break;
  }
  return { ...book, items: previous ? book.items.map(i => i.id === item.id ? item : i) : [item, ...book.items] };
}
