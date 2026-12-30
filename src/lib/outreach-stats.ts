import { retiredBinding } from "../../scripts/lib/backlink-destination.cjs";
import { backlinkFlow, verifiedPublication } from "./backlink-flow";
import { currentReply, visibleReply } from "./backlink-receipts";
import { backlinkPage, independentSource, sourceFamily, type BacklinkScopeData } from "./backlink-scope";
import { currentStatus } from "./backlink-status";
import { stages, type Backlink, type BacklinkBook, type Quote } from "./backlink-types";
import { intakeKey } from "./backlinks";
import { seoToday } from "./seo-date-range";

type Entry = Backlink["history"][number];
type Target = "modelDetail" | "blogArticle" | "other" | "unbound";
const sha = (s?: string) => !!s && /^[a-f0-9]{64}$/.test(s);
const time = (s?: string) => s && /(?:Z|[+-]\d\d:\d\d)$/.test(s) ? Date.parse(s) : NaN;
const languages = { US: "en", ES: "es", BR: "pt-BR", JP: "ja", GLOBAL: null };

// This classifies the exact recorded destination. No redirects, related words,
// sample URLs, publisher names or drafts can supply a missing binding.
function target(item: Backlink, scope?: BacklinkScopeData): Target {
  const { market, keyword, targetUrl } = item;
  const page = backlinkPage(targetUrl);
  if (!page || page.home || !keyword?.trim() || languages[market] !== page.lang ||
      targetUrl !== "https://flatkey.ai" + page.path || retiredBinding(market, keyword, targetUrl) ||
      !/^\/(?:[a-zA-Z0-9_~-][a-zA-Z0-9_.~-]*\/)*[a-zA-Z0-9_~-][a-zA-Z0-9_.~-]*$/.test(page.path)) return "unbound";
  if (scope) {
    const exact = scope.targets.filter(t => t.market === market && t.keyword === keyword && t.url === targetUrl);
    if (scope.rankingReadFailed || exact.length !== 1 || exact[0].language !== page.lang) return "unbound";
  }
  const path = page.path.replace(/^\/(es|pt|ja)\//, "/");
  if (/^\/models\/(?!prompts$)[^/]+$/.test(path)) return "modelDetail";
  if (/^\/blog\/(?!category$|tag$|topic$)[^/]+$/.test(path)) return "blogArticle";
  if (/^\/(?:blog|models|tools|admin|auth|login|api|_next|dashboard)(?:\/|$)/.test(path) &&
      !/^\/tools\/[^/]+$/.test(path)) return "unbound";
  return "other";
}

// Only recordFlow's sealed delivered event confirms the original delivery.
// A manual contact marker, reply, reservation or sent follow-up is insufficient.
function sealed(e: Entry, now: Date) {
  return sha(e.flowProof) && sha(e.flowDigest) && time(e.observedAt) <= time(e.at) && time(e.at) <= +now;
}

function deliveryTime(item: Backlink, now: Date, conflicts: Set<string>) {
  const last = time(item.flow?.lastContact);
  if (!sha(item.flow?.conversation) || !(last <= +now)) return;
  const first = item.history.find(e => e.label === stages.contacted || e.label === "核实投递");
  if (!first || !sealed(first, now) || !sha(first.messageKey) ||
      conflicts.has("message:" + first.messageKey) || conflicts.has("proof:" + first.flowProof)) return;
  // A later inquiry updates lastContact. Keep the initial contact as the
  // boundary so earlier valid human replies remain in the cohort.
  const observed = time(first.observedAt);
  if (last <= observed) return last;
  if (item.history.some(e => ["询价已发出", "已跟进回复"].includes(e.label) &&
      sealed(e, now) && sha(e.messageKey) && time(e.observedAt) >= last)) return observed;
}

function accepted(item: Backlink, now: Date, conflicts: Set<string>) {
  if (!verifiedPublication(item, now)) return false;
  const acceptance = item.history.find(e => ["已核验上线", "复查通过", "人工验收上线"].includes(e.label));
  if (!acceptance || !(time(acceptance.at) <= +now)) return false;
  const manual = acceptance.label === "人工验收上线";
  const stamp = manual ? acceptance.at : acceptance.observedAt;
  return (manual ? !!acceptance.note?.trim() : sealed(acceptance, now) && stamp === item.flow?.verifiedAt &&
    !conflicts.has("proof:" + acceptance.flowProof)) &&
    item.publication!.date <= seoToday(new Date(stamp!));
}

function empty() {
  return { publishers: 0, confirmedDelivered: 0, humanReplies: 0, verifiedLive: 0,
    autoOnly: 0, bounced: 0, uncertain: 0, deliveryUnknown: 0, notContacted: 0,
    ambiguousPublishers: 0, unpairedHumanReplies: 0, unpairedLive: 0,
    paidCount: 0, paidCents: null as number | null, unverifiedPayments: 0 };
}
type Counts = ReturnType<typeof empty>;

function rates(c: Counts) {
  const n = c.confirmedDelivered;
  const missing = c.uncertain + c.deliveryUnknown;
  const unpaired = c.unpairedHumanReplies + c.unpairedLive;
  const rateState = !n ? (missing || unpaired ? "missing-delivery" : "no-deliveries")
    : missing || unpaired ? "partial-delivery" : "verified";
  const verified = rateState === "verified";
  return { ...c, rateState,
    humanReplyRate: verified ? c.humanReplies / n : null,
    humanReplyTargetMet: verified ? c.humanReplies * 10 > n : null,
    verifiedSuccessRate: verified ? c.verifiedLive / n : null };
}

function paid(c: Counts, q: Quote) {
  const total = (c.paidCents ?? 0) + q.amountCents + q.extraCents;
  if (!q.id?.trim() || !q.receipt?.trim() || !q.evidence?.trim() ||
      !Number.isSafeInteger(q.amountCents) || q.amountCents <= 0 ||
      !Number.isSafeInteger(q.extraCents) || q.extraCents < 0 || !Number.isSafeInteger(total)) {
    c.unverifiedPayments++;
    return;
  }
  c.paidCount++;
  c.paidCents = total;
}

/** Snapshot of the complete book before tab filtering. Each independent
 * publisher has one denominator slot and one target group. Both rates use
 * delivered publishers. Diagnostic counts can overlap those cohorts.
 * Paid USD cents are an evidenced subtotal across all stages, not a quote,
 * a commitment, or an estimate of missing payments. No private fields leave.
 */
export function outreachStats(book: BacklinkBook, now: Date, scope?: BacklinkScopeData,
  onPlacement?: (item: Backlink, group: Target, verified: boolean, live: boolean) => void,
  included?: ReadonlySet<string>) {
  const asOf = now.toISOString();
  const overall = empty();
  const groups = { modelDetail: empty(), blogArticle: empty(), other: empty(), unbound: empty() };
  const families = new Map<string, Backlink[]>();
  const owners = new Map<string, string>();
  const conflicts = new Set<string>();
  let excludedSourceRows = 0;
  function bind(key: string, owner: string) {
    if (owners.has(key) && owners.get(key) !== owner) conflicts.add(key);
    owners.set(key, owner);
  }
  for (const item of book.items) {
    const url = URL.canParse(item.sourceUrl) ? new URL(item.sourceUrl) : null;
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password ||
        !url.hostname.includes(".") || !independentSource(item.sourceUrl)) {
      if(!included||included.has(item.id)) excludedSourceRows++;
      continue;
    }
    const family = sourceFamily(item.sourceUrl);
    if (!families.has(family)) families.set(family, []);
    families.get(family)!.push(item);
    const key = intakeKey(item);
    if (key) bind("intake:" + key, family);
    bind("id:" + item.id, family);
    if (item.flow?.conversation) bind("thread:" + item.flow.conversation, family);
    for (const e of item.history) {
      if (e.receipt) bind("reply:" + e.receipt.proof, item.id);
      if (e.messageKey) bind("message:" + e.messageKey, item.id);
      if (e.flowProof) bind("proof:" + e.flowProof, item.id);
    }
    for (const q of item.expenses) if (q.state === "paid" && q.id)
      bind("payment:" + q.id, JSON.stringify([family, q.amountCents, q.extraCents, q.receipt, q.month]));
  }

  const seenPayments = new Set<string>();
  for (const family of families.values()) {
    const items=included?family.filter(i=>included.has(i.id)):family;
    if(!items.length)continue;
    const ambiguous = family.some(i => conflicts.has("intake:" + intakeKey(i)) ||
      conflicts.has("id:" + i.id) || conflicts.has("thread:" + i.flow?.conversation));
    const destinations = new Set(items.map(i => i.targetUrl));
    const group = !ambiguous && destinations.size === 1 && items.every(i => target(i, scope) !== "unbound")
      ? target(items[0], scope) : "unbound";
    const facts = items.map(item => {
      const flow = backlinkFlow(item, book.landingChecks?.[item.targetUrl], now);
      const status = currentStatus(item).key;
      const bounced = flow.failure === "bounce" || status === "bounced";
      const uncertain = item.flow?.pending?.kind === "contact" || status === "uncertain" ||
        status === "unconfirmed" || ["投递结果未知", "发送结果未知"].includes(item.history[0]?.label);
      const sent = deliveryTime(item, now, conflicts);
      const delivered = !ambiguous && !bounced && !uncertain && sent !== undefined &&
        !["address", "contact", "submission", "limited", "unreachable"].includes(flow.failure ?? "");
      let human = false, pairedHuman = false, auto = false;
      for (const e of item.history) {
        if (!(time(e.at) <= +now)) continue;
        const single = { ...item, history: [e] };
        if (currentReply(single)?.kind === "auto") auto = true;
        // attachReply stores a validated receipt only. recordFlow additionally
        // binds a message, an observation time and the same proof to the event.
        if (!e.receipt || conflicts.has("reply:" + e.receipt.proof)) continue;
        if ((e.flowProof || e.flowDigest || e.messageKey || e.observedAt) &&
            (!sealed(e, now) || e.flowProof !== e.receipt.proof || !sha(e.messageKey) ||
              conflicts.has("message:" + e.messageKey) || conflicts.has("proof:" + e.flowProof) ||
              time(e.receipt.receivedAt) > time(e.observedAt))) continue;
        const reply = visibleReply(single);
        if (reply?.kind !== "human" || !(time(reply.receivedAt) <= +now)) continue;
        human = true;
        if (delivered && time(reply.receivedAt) >= sent) pairedHuman = true;
      }
      const live = flow.bucket === "live" && accepted(item, now, conflicts);
      const verified = !ambiguous && live && group !== "unbound";
      const pairedLive = delivered && verified &&
        item.publication!.date >= seoToday(new Date(sent));
      onPlacement?.(item, group, verified, !ambiguous && live);
      const attempted = !!item.watch || !!item.flow?.lastContact ||
        ["bounce","contact","submission","inquiry","limited"].includes(flow.failure??"") ||
        ["contacted", "replied", "live"].includes(item.stage) || human || auto ||
        item.history.some(e => e.label === stages.contacted);
      return { delivered, bounced, uncertain, attempted, human, auto, pairedHuman, live, pairedLive };
    });
    const payments = items.flatMap(i => i.expenses).filter(q => {
      if (q.state !== "paid" || (q.id && seenPayments.has(q.id))) return false;
      if (q.id) seenPayments.add(q.id);
      return true;
    });
    for (const c of [overall, groups[group]]) {
      c.publishers++;
      if (ambiguous) c.ambiguousPublishers++;
      if (facts.some(f => f.delivered)) c.confirmedDelivered++;
      else if (facts.some(f => f.bounced)) c.bounced++;
      else if (facts.some(f => f.uncertain)) c.uncertain++;
      else if (facts.some(f => f.attempted)) c.deliveryUnknown++;
      else c.notContacted++;
      if (facts.some(f => f.pairedHuman)) c.humanReplies++;
      else if (facts.some(f => f.human)) c.unpairedHumanReplies++;
      else if (facts.some(f => f.auto)) c.autoOnly++;
      if (facts.some(f => f.pairedLive)) c.verifiedLive++;
      else if (facts.some(f => f.live)) c.unpairedLive++;
      for (const q of payments) {
        if (conflicts.has("payment:" + q.id)) c.unverifiedPayments++;
        else paid(c, q);
      }
    }
  }
  return { schema: "outreach-stats-v1" as const, asOf, sourceRows: included?included.size:book.items.length, excludedSourceRows,
    overall: rates(overall), byTarget: {
      modelDetail: rates(groups.modelDetail), blogArticle: rates(groups.blogArticle),
      other: rates(groups.other), unbound: rates(groups.unbound),
    } };
}
