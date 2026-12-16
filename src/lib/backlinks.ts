import { z } from "zod";
import { budgetFor, publisher, money, stages, reviewDate, type Backlink, type BacklinkBook, type BacklinkSeed, type Stage } from "./backlink-types";
import { seoToday, shiftDay } from "./seo-date-range";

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
const fields = z.strictObject({
  name: required.max(120), market: z.enum(["US", "BR", "GLOBAL"]),
  category: z.enum(["gateway", "token", "directory", "gpu", "other"]),
  channel: z.enum(["editorial", "free", "sponsor", "research"]),
  sourceUrl: url, targetUrl: url.refine(v => {
    try { return /(^|\.)flatkey\.ai$/.test(new URL(v).hostname); } catch { return false; }
  }, "落点需使用 Flatkey 网址"),
  rivalUrl: optionalUrl, contact: text.max(2048), pitch: text.max(1500), draft: text.max(12000),
  materials: text.max(12000).optional(), keyword: required.max(250), owner: text.max(80).optional(),
});
const id = required.max(180);
const note = required.max(2000);
const count = z.int().min(0).max(100_000_000);
const quote = z.strictObject({
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/), amountCents: count.positive(), extraCents: count,
  visits: count, rateBps: z.int().min(0).max(10000), cacCents: count, evidence: note,
});
const seed = fields.extend({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/), taskId: z.string().regex(/^seo-[a-zA-Z0-9_-]{1,175}$/).optional(),
  priceCents: count.optional(),
});
const policy = z.strictObject({ referenceCents: count, ceilingCents: count.positive() })
  .refine(b => b.referenceCents <= b.ceilingCents, "月度参考额不能超过总上限。");
const changes = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("import"), items: z.array(seed).max(100), budget: policy.optional() }),
  z.strictObject({ action: z.literal("create"), values: fields }),
  z.strictObject({ action: z.literal("edit"), id, values: fields }),
  z.strictObject({ action: z.literal("advance"), id, next: z.enum(["pending","approved","candidate","contacted","replied","closed"]), note, date: z.iso.date().optional() }),
  z.strictObject({ action: z.literal("note"), id, note, date: z.iso.date().optional() }),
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

export function changeBacklinkBook(book: BacklinkBook, input: unknown, now = new Date()): BacklinkBook {
  const result = changes.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    reject(issue.code === "custom" ? issue.message : "请检查必填字段、日期、金额和网址格式。");
  }
  const op = result.data;
  const today = seoToday(now);
  if (op.action === "import") {
    if (op.budget && book.budget && (book.budget.referenceCents !== op.budget.referenceCents || book.budget.ceilingCents !== op.budget.ceilingCents))
      reject("导入不能变更现有月度预算。");
    const ids = new Set(book.items.map(i => i.id));
    const keys = new Set(book.items.map(i => publisher(i.sourceUrl)));
    const added: Backlink[] = [];
    for (const row of op.items) {
      const key = publisher(row.sourceUrl);
      if (keys.has(key)) continue;
      if (ids.has(row.id)) reject("来源编号与已有记录冲突，请检查导入文件。");
      ids.add(row.id);
      keys.add(key);
      const entry = initial(row);
      entry.history.push({at: now.toISOString(), label: "导入候选", note: row.name});
      added.push(entry);
    }
    if (!added.length && (!op.budget || book.budget)) reject("没有新增来源，已保留原记录。");
    return { items: [...added, ...book.items], budget: book.budget ?? op.budget };
  }
  const previous = op.action === "create" ? undefined : book.items.find(i => i.id === op.id);
  if (!previous && op.action !== "create") throw new BacklinkError("找不到这条记录，请刷新。", 404);
  const item = previous ? structuredClone(previous) : op.action === "create"
    ? initial({ ...op.values, id: crypto.randomUUID() }) : reject("找不到记录");
  const log = (label: string, note: string) => item.history.unshift({ at: now.toISOString(), label, note });
  const gpu = item.category === "gpu";
  switch (op.action) {
    case "create":
    case "edit": {
      if (item.stage !== "candidate") reject("审核中及已审核的资料已锁定，请先退回修改。");
      const key = publisher(op.values.sourceUrl);
      const duplicate = book.items.find(i => i.id !== item.id && publisher(i.sourceUrl) === key);
      if (duplicate) reject("该发布方已登记，请沿用 " + duplicate.name + " 的记录。");
      if (previous && (item.taskId || item.expenses.length || gpu) &&
          (key !== publisher(item.sourceUrl) || op.values.category !== item.category || op.values.targetUrl !== item.targetUrl))
        reject("已关联原任务、费用或 GPU 的记录须保留发布方、方向及落点。");
      Object.assign(item, op.values);
      log(previous ? "更新资料" : "新增来源", item.name);
      break;
    }
    case "advance": {
      if (!transitions[item.stage].includes(op.next)) reject("当前状态不支持此操作。");
      if (gpu && !["closed","candidate"].includes(op.next)) reject("GPU 仅准备建联材料。");
      if (op.next === "pending" && (!item.contact || !item.targetUrl || !item.draft || !item.pitch))
        reject("请先补齐联系入口、推荐落点、切入点和联系稿。");
      if (op.next === "closed" && item.expenses.some(e => e.state === "reserved" || e.state === "pending"))
        reject("请先处理待审与已承诺费用。");
      if (op.next === "contacted" && op.date && op.date > today) reject("联系日期不能晚于今天。");
      if (op.next === "candidate" && item.stage === "closed" && item.publication)
        reject("已归档的上线记录保留原验收证据。");
      item.stage = op.next;
      item.nextDate = op.next === "contacted" ? shiftDay(op.date ?? today, 7) : undefined;
      log(stages[op.next], op.next === "contacted" ? (op.date ?? today) + " · " + op.note : op.note);
      break;
    }
    case "note":
      if (item.stage === "closed") reject("已关闭的记录不能安排跟进。");
      if (op.date) item.nextDate = op.date;
      log("跟进", op.note);
      break;
    case "offer": {
      if (!book.budget) reject("请先导入月度预算。");
      if (gpu || item.stage === "closed") reject("该记录不接受付费合作。");
      if (item.expenses.some(e => e.month === op.quote.month && e.state !== "cancelled"))
        reject("该来源本月已有报价，请沿原报价处理或取消后重新送审。");
      item.expenses.unshift({ ...op.quote, id: crypto.randomUUID(), state: "pending" });
      log("报价待审", op.quote.month + " · " + money(op.quote.amountCents + op.quote.extraCents) + " · " + op.quote.evidence);
      break;
    }
    case "decide": {
      const cost = item.expenses.find(c => c.id === op.quoteId);
      if (!cost || !["pending","reserved"].includes(cost.state)) reject("报价已处理或不存在。");
      if (op.next === "reserved") {
        if (cost.state !== "pending" || gpu || item.stage === "closed") reject("该报价不能通过。");
        if (!cost.visits || !cost.rateBps || !cost.cacCents) reject("请补充获客依据后再送审。");
        if (cost.amountCents + cost.extraCents > budgetFor(book, cost.month).left) reject("本月已付与待付合计将超过预算上限，请先议价或调整月份。");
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
      if (op.date > today || publisher(op.url) !== publisher(item.sourceUrl)) reject("请核对上线日期和来源域名。");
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
