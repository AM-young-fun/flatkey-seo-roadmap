import { seoToday, shiftDay } from "./seo-date-range";

export const markets = { US: "美国", BR: "巴西", GLOBAL: "全球" };
export const categories = { gateway: "品类词", token: "Token 费用", directory: "垂直目录", gpu: "GPU", other: "其他" };
export const channels = { editorial: "编辑推荐", free: "免费自荐", sponsor: "赞助合作", research: "建联调研" };
export const stages = {
  candidate: "待准备", pending: "待审核", approved: "待联系", contacted: "已联系",
  replied: "已回复", live: "已上线", closed: "已关闭",
};
export const costStages = { pending: "待审核", reserved: "已承诺", paid: "已付", cancelled: "已取消" };
export const relLabels = { editorial: "普通链接", nofollow: "nofollow", sponsored: "sponsored", both: "sponsored nofollow", ugc: "ugc" };

export type BacklinkSeed = {
  id: string; name: string; category: keyof typeof categories; channel: keyof typeof channels;
  market: keyof typeof markets; sourceUrl: string; targetUrl: string; contact: string; keyword: string;
  pitch: string; draft: string; rivalUrl?: string; materials?: string; taskId?: string; priceCents?: number;
};
export type Stage = keyof typeof stages;
export type Quote = {
  id: string; month: string; amountCents: number; extraCents: number; visits: number;
  rateBps: number; cacCents: number; evidence: string; state: keyof typeof costStages;
  decision?: string; receipt?: string;
};
export type Backlink = BacklinkSeed & {
  stage: Stage; owner?: string; nextDate?: string; expenses: Quote[];
  history: { at: string; label: string; note: string }[];
  publication?: { url: string; anchor: string; rel: keyof typeof relLabels; date: string };
  metrics?: { visits: number; signups: number; payers: number; date: string };
};
export type BacklinkBook = { items: Backlink[]; budget?: {referenceCents: number; ceilingCents: number} };
export type BacklinkResponse = {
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
export function budgetFor(book: BacklinkBook, month: string) {
  let paid = 0, reserved = 0, pending = 0;
  for (const item of book.items) for (const cost of item.expenses) {
    if (cost.month !== month) continue;
    const amount = cost.amountCents + cost.extraCents;
    if (cost.state === "paid") paid += amount;
    if (cost.state === "reserved") reserved += amount;
    if (cost.state === "pending") pending += amount;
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
