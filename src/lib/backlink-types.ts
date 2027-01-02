import { seoToday, shiftDay } from "./seo-date-range";
import type { BacklinkScopeData, BacklinkTarget, GoogleSnapshot, LinkComparison } from "./backlink-scope";

export const markets = { US: "美国", ES: "西班牙", BR: "巴西", JP: "日本", GLOBAL: "全球" };
export const categories = { gateway: "品类词", token: "Token 费用", directory: "垂直目录", gpu: "GPU", other: "其他" };
export const channels = { editorial: "编辑正文合作", free: "免费自荐", sponsor: "历史赞助（已停用）", research: "建联调研" };
export const stages = {
  candidate: "待准备", pending: "待审核", approved: "待联系", contacted: "已联系",
  replied: "已回复", live: "已上线", closed: "已关闭",
};
export const costStages = { pending: "待审核", reserved: "已承诺", paid: "已付", cancelled: "已取消" };
export const relLabels = { editorial: "普通链接", nofollow: "nofollow", sponsored: "sponsored", both: "sponsored nofollow", ugc: "ugc" };
export const submissionMethods = {
  form: "直接填表", account: "注册后提交", manual: "人工提交", pr: "贡献 PR", email: "邮件推荐", content: "发布内容",
};
export const visitLabels = {
  waiting: "尚未展示", found: "发现链接，待验收", rejected: "对方拒绝", unknown: "暂时无法核实",
};
export const screeningOptions = {
  origin: { skill:"seo-ai-link 本地线索", rival:"竞品引用", search:"公开检索", manual:"人工补录" },
  availability: { free:"明确免费", paid:"需要付费", reciprocal:"回链、徽章或其他交换", blocked:"不可用", unknown:"待核实" },
  access: { direct:"无需登录", account:"需要账号", unknown:"待核实" },
  type: { directory:"目录或产品发布", community:"社区或论坛", owned:"自主发布", editorial:"编辑推荐", unknown:"待核实" },
  industry: { ai:"AI 产品", tech:"开发与技术", general:"综合平台", other:"其他行业", unknown:"待核实" },
  destination: { home:"仅首页", product:"仅产品页", deep:"支持指定内页", none:"不能留链接", unknown:"待核实" },
  language: { en:"英语", es:"西语", "pt-BR":"巴西葡语", ja:"日语", both:"英语和西语", other:"其他语言", unknown:"待核实" },
  draftLanguage: { en:"英语", es:"西语", "pt-BR":"巴西葡语", ja:"日语", other:"其他语言", unknown:"待核实" },
  rel: { ...relLabels, unknown:"待核实" },
  indexing: { allowed:"未见禁止索引", noindex:"禁止索引", unknown:"待核实" },
} as const;
export type Screening = { [K in keyof typeof screeningOptions]?: keyof (typeof screeningOptions)[K] } & {
  exampleUrl?: string; fit?: string; sourceLocale?:string; draftLocale?:string;
};
export type SiteProfile = {
  method: keyof typeof submissionMethods; evidenceUrl: string; checkedAt: string;
  requirements: string; turnaround: string; caution?: string;
  screening?: Screening;
};
export type BacklinkWatch = {
  submittedAt: string;
  checks: { date: string; result: keyof typeof visitLabels; url?: string; note: string }[];
};

export type ContactReview = {
  publisherUrl: string;
  checkedAt: string;
  sourceSha256: string;
  allPublicRoutesChecked: true;
  reachable: 0;
  routes: { method: "email" | "form" | "other"; result: "unreachable"; evidenceSha256: string }[];
};

export type BacklinkSeed = {
  discoveryBindings?: {market:"US"|"ES"|"BR"|"JP";keyword:string;targetUrl:string;sourceUrl:string;rankedPage:string;
    position:number;period:string;rankedAt:string;observedAt:string;reviewedAt:string;reviewSha256:string;sourceSha256:string}[];
  discovery?: {sourceSha256:string;reviewSha256:string;policyUrl:string;observedAt:string;reviewedAt:string;fit:string;industry:"tech"|"ai"};
  relatedKeywords?:string[];
  competitor?:{keyword:string;position:number;url:string;period:string;checkedAt:string};
  id: string; name: string; category: keyof typeof categories; channel: keyof typeof channels;
  market: keyof typeof markets; sourceUrl: string; targetUrl: string; contact: string; keyword: string;
  pitch: string; draft: string; rivalUrl?: string; materials?: string; taskId?: string; priceCents?: number;
  profile?: SiteProfile;
};
export type Stage = keyof typeof stages;
export const followUpOutcomes = {
  bounced: "退信", uncertain: "送达待核", auto: "自动回复",
  limited: "提交受限", unconfirmed: "提交待核", cleared: "恢复原进度",
};
export type FollowUpOutcome = keyof typeof followUpOutcomes;
export type Quote = {
  id: string; month: string; amountCents: number; extraCents: number; visits: number;
  rateBps: number; cacCents: number; evidence: string; state: keyof typeof costStages;
  decision?: string; receipt?: string;
  priceProof?: string;
  // Legacy costs have no editor confirmation. Keep them for accounting only.
  editorial?: { email: string; noSelfSubmission: true; placement: "single_in_body" };
};
export type Backlink = BacklinkSeed & {
  flow?:import("./backlink-flow").LedgerFlow;
  stage: Stage; owner?: string; nextDate?: string; expenses: Quote[];
  watch?: BacklinkWatch;
  opportunityWeeks?: string[];
  history: { at: string; label: string; note: string; outcome?: FollowUpOutcome; receipt?:import('./backlink-receipts').ReplyReceipt;
    flowProof?:string; flowDigest?:string; messageKey?:string; observedAt?:string; failure?:import("./backlink-flow").FlowFailure;
    contactReview?: ContactReview;
    quality?: {proof:string;sourceUrl:string;target:string;rankedPage:string;checkedAt:string;
      reportProof:string;proofs:string[];score:number;dimensions:number[]} }[];
  publication?: { url: string; anchor: string; rel: keyof typeof relLabels; date: string };
  metrics?: { visits: number; signups: number; payers: number; date: string };
};
export type BacklinkBook = {
  constructionBindings?: {market:"US"|"ES"|"BR"|"JP";keyword:string;url:string;period:string;registeredAt:string;source:string}[];
  // Latest confirmed top-twenty receipt per word and page. Never a current rank on its own.
  landingChecks?:Record<string,import("./backlink-scope").LandingCheck>;
  trackedRanks?:import("./backlink-scope").TrackedRank[];
  comparisons?:Record<string,LinkComparison>;
  googleSnapshots?:Record<string, GoogleSnapshot>;
  items: Backlink[]; budget?: {referenceCents: number; ceilingCents: number};
  spanishCore?: (BacklinkTarget & {addedAt:string})[];
};
export type BacklinkResponse = {
  performance?: import("./backlink-performance").BacklinkPerformance | null;
  scope?: BacklinkScopeData;
  version: number; book: BacklinkBook; storage: "local" | "database";
  tasks: Record<string, {title: string; status: string}>;
};

export function publisher(value: string) {
  const url = new URL(value);
  const host = url.hostname.replace(/^www\./, "").replace(/\.$/, "");
  return host === "github.com" ? host + url.pathname.split("/").slice(0, 3).join("/").toLowerCase() : host;
}
export function money(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });
}
export function canQuoteArticle(item: Backlink) {
  return item.channel === "editorial" && item.category !== "gpu" && (item.market === "US" || item.market === "ES") &&
    (item.stage === "replied" || item.stage === "live") && new URL(item.sourceUrl).pathname !== "/";
}
export function isArticleQuote(item: Backlink, cost: Quote) {
  return item.channel === "editorial" && cost.editorial?.placement === "single_in_body" &&
    cost.editorial.noSelfSubmission && !!cost.editorial.email;
}
export function budgetFor(book: BacklinkBook, month: string) {
  let paid = 0, reserved = 0, pending = 0;
  for (const item of book.items) for (const cost of item.expenses) {
    if (cost.month !== month) continue;
    const amount = cost.amountCents + cost.extraCents;
    if (cost.state === "paid") paid += amount;
    if (cost.state === "reserved") reserved += amount;
    if (cost.state === "pending" && isArticleQuote(item, cost)) pending += amount;
  }
  return { paid, reserved, pending, used: paid + reserved, left: (book.budget?.ceilingCents ?? 0) - paid - reserved };
}
export function estimate(cost: Omit<Quote, "id" | "state">, left: number, ceilingCents: number) {
  const expected = cost.visits * cost.rateBps / 10_000;
  const recovery = Math.floor(cost.visits * cost.rateBps * cost.cacCents / 10_000);
  const total = cost.amountCents + cost.extraCents;
  return {
    expected, total, exceeds: total > left,
    maximum: Math.max(0, Math.min(recovery, left) - cost.extraCents),
    newTotal: ceilingCents - left + total,
    recommendation: total > left ? "超出月度上限，需议价或延后" : !expected || !recovery ? "缺少获客依据" :
      total > recovery ? "预计获客成本偏高" : "符合目标获客成本",
  };
}
export const followUps = [7, 14, 28, 30, 90];
export function reviewDate(date: string, today = seoToday()) {
  return followUps.map(n => shiftDay(date, n)).find(day => day > today);
}

// The original receipt format optionally prefixes the marker with a timestamp
// and operator. Do not scan free text for quoted markers or mentions of bounces.
export function legacyOutcome(note: string): FollowUpOutcome | undefined {
  const body = note.trim().replace(/^\d{4}-\d{2}-\d{2} \d\d:\d\d(?::\d\d)? 北京时间\s*·\s*[^·\n]{1,64}·\s*/, "");
  // Original form receipts predate the structured outcome field. Only a
  // recorded attempt, the native error and the missing acceptance count.
  if (/^Codex · \d{4}-\d{2}-\d{2}。已获用户明确授权，在 /.test(body) &&
      /(?:提交|重试)[^。\n]*显示 “Submission failed\. Check the required fields and URLs, then try again\.” 未取得受理回执，未计入已投稿。/.test(body))
    return "unconfirmed";
  if (/^投递失败，暂停原地址。.*找不到地址.*未送达/.test(body)) return "bounced";
  const tag = /^mail-\d+\/(bounce|question|auto|hold|confirmed|queue)-\d+(?=$|[\s·])/i.exec(body)?.[1].toLowerCase();
  switch (tag) {
    case "bounce": return "bounced";
    case "question": return "uncertain";
    case "auto": return "auto";
    case "hold": return /too many submissions|提交.{0,6}上限|当日限额/i.test(note) ? "limited" : "unconfirmed";
    case "confirmed":
    case "queue": return "cleared";
  }
}

export function stoppedContact(history: Backlink["history"], watch?:BacklinkWatch) {
  if (watch?.checks.at(-1)?.result==="rejected")return true;
  for (const event of history) {
    if (/^(退信|拒绝联系|退订|拒收|地址无效|投递结果未知|发送结果未知)$/.test(event.label))return true;
    if (event.label!=="跟进")continue;
    const result=event.outcome??legacyOutcome(event.note);
    if (result==="cleared")return false;
    if (result==="bounced"||result==="uncertain"||result==="unconfirmed"||result==="limited")return true;
  }
  return false;
}
export function dueForVisit(item: Backlink, today: string) {
  if (!item.watch || item.channel !== "free" || !["contacted", "replied"].includes(item.stage)
    || item.category === "gpu" || !item.nextDate || item.nextDate > today || item.watch.submittedAt >= today) return false;
  const last = item.watch.checks.at(-1);
  return (!last || (last.date < today && !["found","rejected"].includes(last.result)))
    && item.watch.checks.filter(check => check.result !== "unknown").length < 7;
}
