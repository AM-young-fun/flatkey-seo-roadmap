import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { intakeKey } from "./backlinks";
import { countOpportunities, currentReply, opportunityWeek, previouslyAdmitted, visibleReply } from "./backlink-receipts";
import { backlinkPage, independentSource, sourceFamily } from "./backlink-scope";
import { currentStatus, statusLabels, type Status } from "./backlink-status";
import { backlinkFlow, currentPrice } from "./backlink-flow";
import {
  categories, channels, costStages, dueForVisit, followUpOutcomes, markets, relLabels, screeningOptions,
  stages, stoppedContact, submissionMethods, visitLabels, type Backlink, type BacklinkBook,
} from "./backlink-types";
import { seoToday } from "./seo-date-range";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const date = z.iso.date();
const present = (s?: string) => typeof s === "string" && s.trim().length > 0;
function web(raw?: string) {
  if (!raw || !URL.canParse(raw)) return false;
  const u = new URL(raw);
  return /^https?:$/.test(u.protocol) && !!u.hostname && !u.username && !u.password;
}
function choice<T extends string>(options: Record<T, unknown>, value: T | undefined): T | "unknown" {
  if (value === undefined) return "unknown";
  if (typeof value !== "string" || !Object.hasOwn(options, value)) throw Error("invalid_audit_value");
  return value;
}
function assertItem(t: Backlink) {
  if (!t || !present(t.id) || !present(t.keyword) || !web(t.sourceUrl) || !web(t.targetUrl) ||
      !t.stage || !t.market || !t.channel || !t.category || !Array.isArray(t.expenses) || !Array.isArray(t.history) ||
      (t.opportunityWeeks !== undefined && !z.array(date.refine(d => new Date(d).getUTCDay() === 5)).safeParse(t.opportunityWeeks).success) ||
      (t.nextDate && !date.safeParse(t.nextDate).success)) throw Error("invalid_audit_row");
  choice(stages, t.stage);
  choice(markets, t.market);
  choice(channels, t.channel);
  choice(categories, t.category);
  for (const c of t.expenses) if (choice(costStages, c.state) === "unknown") throw Error("invalid_expense");
  for (const h of t.history) {
    if (typeof h.note !== "string" || typeof h.label !== "string") throw Error("invalid_history");
    choice(followUpOutcomes, h.outcome);
  }
  if (t.watch) {
    if (!date.safeParse(t.watch.submittedAt).success || !Array.isArray(t.watch.checks)) throw Error("invalid_watch");
    for (const check of t.watch.checks) {
      if (!check.result || !date.safeParse(check.date).success) throw Error("invalid_visit");
      choice(visitLabels, check.result);
    }
  }
}

function stopReason(t: Backlink, status: Status, now:Date) {
  if (status === "rejected" || t.watch?.checks.at(-1)?.result === "rejected") return "rejected";
  if (["bounced", "uncertain", "limited", "unconfirmed"].includes(status)) return status;
  if (stoppedContact(t.history, t.watch)||backlinkFlow(t,undefined,now).failure) return "contact-hold";
  return t.stage === "closed" ? "closed" : "none";
}

// This projection includes closed and not-yet-due rows. A stored publication is historical
// evidence only. No contact, intake key (including its hash), free text, amount or URL leaves here.
export function auditBacklinks(book: BacklinkBook, version: number, now: Date) {
  if (!Number.isSafeInteger(version) || version < 1) throw Error("missing_ledger");
  const day = seoToday(now), week = opportunityWeek(now);
  const seen = new Set<string>(), intakes = new Map<string, number>();
  for (const item of book.items) {
    assertItem(item);
    if (seen.has(item.id)) throw Error("duplicate_identity");
    seen.add(item.id);
    const key = intakeKey(item);
    if (key) intakes.set(key, (intakes.get(key) ?? 0) + 1);
  }
  const rows = book.items.map(t => {
    const intake = intakeKey(t), profile = t.profile, s = profile?.screening, pub = t.publication;
    const reply = currentReply(t), visible = visibleReply(t), target = backlinkPage(t.targetUrl);
    const evidence = visible && reply && Date.parse(visible.receivedAt) <= now.getTime() &&
      Date.parse(reply.event.at) <= now.getTime() ? visible : undefined;
    const status = currentStatus(t).key;
    choice(statusLabels, status);
    const reason = stopReason(t, status, now), stop = reason !== "none";
    const checked = date.safeParse(profile?.checkedAt), published = date.safeParse(pub?.date);
    const priced = evidence?.quote??currentPrice(t,now)?.quote;
    const price = !priced ? "unknown" : evidence?.currencyUnspecified || /^[$¥]/.test(priced) ? "unspecified" : "specified";
    return {
      key: hash(["row", t.id]), family: hash(["family", sourceFamily(t.sourceUrl)]),
      binding: hash(["binding", t.market, t.keyword, t.targetUrl]),
      independent: independentSource(t.sourceUrl), sharedIntake: !!intake && (intakes.get(intake) ?? 0) > 1,
      market: t.market, category: t.category, channel: t.channel, stage: t.stage, status, stop, reason,
      admitted: previouslyAdmitted(t), due: !stop && dueForVisit(t, day), next: t.nextDate || null,
      firstWeek: t.opportunityWeeks?.length && independentSource(t.sourceUrl) && t.targetUrl.startsWith("https://flatkey.ai/")
        ? [...t.opportunityWeeks].sort()[0] : null,
      target: !target ? "unknown" : target.home ? "home" : "deep",
      checked: checked.success && checked.data <= day ? checked.data : null,
      terms: web(profile?.evidenceUrl) && present(profile?.requirements),
      method: choice(submissionMethods, profile?.method), type: choice(screeningOptions.type, s?.type),
      availability: choice(screeningOptions.availability, s?.availability),
      destination: choice(screeningOptions.destination, s?.destination),
      language: choice(screeningOptions.language, s?.language), indexing: choice(screeningOptions.indexing, s?.indexing),
      declaredRel: choice(screeningOptions.rel, s?.rel), fit: present(s?.fit), example: web(s?.exampleUrl),
      reply: reply?.kind ?? "none", receipt: !!evidence, replyTerms: present(evidence?.terms), price,
      paidPlacement: t.channel === "sponsor" || t.expenses.some(c => c.state === "paid" || c.state === "reserved"),
      publication: !!pub, published: published.success && published.data <= day ? published.data : null,
      samePublisher: !!pub && web(pub.url) && sourceFamily(pub.url) === sourceFamily(t.sourceUrl),
      anchor: present(pub?.anchor), rel: choice(relLabels, pub?.rel),
    };
  }).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const data = {
    schema: "backlink-audit-v1", version, day, week, used: countOpportunities(book, now), limit: 2,
    total: rows.length, families: new Set(rows.map(t => t.family)).size, rows,
  };
  return { ...data, digest: hash(data) };
}
