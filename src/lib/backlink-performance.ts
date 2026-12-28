import { z } from "zod";
import { dashboardRange, shiftDay, type DateRange } from "./seo-date-range";
import { trafficSummaryDaySchema, trafficSummaryPeriodSchema, TRAFFIC_SUMMARY_KIND, trafficSummaryPeriodKind } from "./seo-traffic-summary";
import { visibleReply } from "./backlink-receipts";
import { backlinkFlow, currentPrice } from "./backlink-flow";
import { independentSource, sourceFamily, type BacklinkScopeData } from "./backlink-scope";
import { relLabels, type Backlink, type BacklinkBook } from "./backlink-types";
import { outreachStats } from "./outreach-stats";

const zone = "America/Los_Angeles";
const la = new Intl.DateTimeFormat("en-CA", { timeZone: zone });
const count = z.int().nonnegative();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const dimension = z.string().trim().min(1).max(160).regex(/^[^@?#\p{Cc}]+$/u).nullable();
const url = z.url().max(2048).refine(s => /^https?:\/\//.test(s) && !/[?#@]/.test(s));
export const backlinkSessionKind = "flatkey-backlink-session-day-v1";

// A verified browser export contains only opaque, day-scoped session proofs.
// An unmatched session stays visible, even if its source resembles a publisher.
const session = z.strictObject({
  proof: digest, channel: dimension, source: dimension, medium: dimension, campaign: dimension,
  landing: z.string().max(2048).regex(/^\/(?!\/)[^?#@\p{Cc}]*$/u).nullable(), placement: url.nullable(), target: url.nullable(),
  registrations: count.nullable(), purchases: count.nullable(), revenueMicros: count.nullable(),
});
export const backlinkSessionDay = z.strictObject({
  kind: z.literal(backlinkSessionKind), date: z.iso.date(), property: z.literal("541304395"),
  timezone: z.literal(zone), site: z.literal("flatkey.ai"), currency: z.literal("USD"),
  scope: z.literal("all-flatkey-sessions"), source: z.literal("browser-export"),
  observedAt: z.iso.datetime({ offset: true }), sourceSha256: digest,
  complete: z.literal(true), sameSession: z.literal(true), totalSessions: count, rows: z.array(session),
}).refine(d => d.totalSessions === d.rows.length && new Set(d.rows.map(r => r.proof)).size === d.rows.length);

const siteEvidence = z.strictObject({
  publisher: z.string().min(1), sourceUrl: url, target: url, quoteProof: digest,
  observedAt: z.iso.datetime({ offset: true }), sourceSha256: digest, evidenceUrl: url,
  authority: z.number().min(0).max(100).nullable(), authorityMetric: z.enum(["DR", "UR", "DA"]).nullable(),
  quality: z.enum(["pass", "fail", "unknown"]),
  audience: z.enum(["match", "mismatch", "unknown"]), market: z.enum(["match", "mismatch", "unknown"]),
  fitReason: z.string().trim().min(12).max(500).regex(/^[^<>@\p{Cc}\p{Cf}]+$/u).optional(),
  captureHash: digest.optional(),
  agreement: z.strictObject({
    currency: z.enum(["USD", "EUR", "GBP", "BRL", "CNY"]), totalCents: count.positive(),
    taxIncluded: z.literal(true), duration: z.string().trim().min(1), renewal: z.string().trim().min(1),
    disclosure: z.enum(["sponsored", "both", "none"]), singleArticle: z.boolean(),
  }).nullable(),
}).refine(r => (r.authority === null) === (r.authorityMetric === null));
export const backlinkSiteKind = "flatkey-backlink-quote-review-v1";
export const backlinkSiteReviews = z.array(siteEvidence);
type Review = z.infer<typeof siteEvidence>;
type Session = z.infer<typeof session>;
type Placement = { id: string; publisher: string; placement: string; target: string; published: string; rel: keyof typeof relLabels };
type Evidence = { kind: string; date: string; complete: boolean; payload: unknown };
type Totals = { sessions: number; registrations: number | null; purchases: number | null; revenueMicros: number | null };
const blank = (): Totals => ({ sessions: 0, registrations: 0, purchases: 0, revenueMicros: 0 });

function add(totals: Totals, row: Session) {
  totals.sessions++;
  for (const key of ["registrations", "purchases", "revenueMicros"] as const) {
    const value = (totals[key] ?? 0) + (row[key] ?? 0);
    totals[key] = totals[key] === null || row[key] === null || !Number.isSafeInteger(value) ? null : value;
  }
}

export function backlinkRanges(now: Date) {
  const cutoff = dashboardRange(7, now).end;
  return [7, 14, 28].map(days => {
    const start = shiftDay(cutoff, 1 - days);
    return { days, current: { start, end: cutoff }, prior: { start: shiftDay(start, -days), end: shiftDay(start, -1) } };
  });
}

function summarize(range: DateRange, evidence: Evidence[], placements: Placement[], now: Date, subperiod = false) {
  const days: string[] = [];
  for (let d = range.start; d <= range.end; d = shiftDay(d, 1)) days.push(d);
  const valid = (at: string) => Date.parse(at) <= +now && la.format(new Date(at)) > range.end;
  const daily = new Map<string, number>();
  const inputs = new Map<string, z.infer<typeof backlinkSessionDay>>();
  const sources = new Set<string>();
  const pin = (hash: string) => {
    if (sources.has(hash)) inconsistent = true;
    sources.add(hash);
  };
  let denominatorConflict = false;
  let native: number | null = null;
  let inconsistent = false;
  for (const e of evidence) {
    if (!days.includes(e.date)) continue;
    const period = trafficSummaryPeriodSchema.safeParse(e.payload);
    if (e.kind === trafficSummaryPeriodKind(range) && period.success && period.data.start === range.start && period.data.end === range.end && e.date === range.end) {
      const total = period.data.totalSessions;
      if (total && valid(total.observedAt)) {
        if (native !== null) inconsistent = true;
        native = total.value;
        pin(total.sourceSha256);
      }
    }
    const day = trafficSummaryDaySchema.safeParse(e.payload);
    if (e.kind === TRAFFIC_SUMMARY_KIND && day.success && day.data.date === e.date) {
      const total = day.data.site.totalSessions;
      if (total && Date.parse(total.observedAt) <= +now && la.format(new Date(total.observedAt)) > e.date) {
        if (daily.has(e.date)) inconsistent = true;
        daily.set(e.date, total.value);
        pin(total.sourceSha256);
      }
    }
    if (!e.complete || e.kind !== backlinkSessionKind) continue;
    const parsed = backlinkSessionDay.safeParse(e.payload);
    if (!parsed.success || parsed.data.date !== e.date) {
      inconsistent = true;
      continue;
    }
    if (parsed.success && parsed.data.date === e.date && Date.parse(parsed.data.observedAt) <= +now &&
        la.format(new Date(parsed.data.observedAt)) > e.date) {
      if (inputs.has(e.date)) inconsistent = true;
      inputs.set(e.date, parsed.data);
      pin(parsed.data.sourceSha256);
    }
  }
  const dailyTotal = daily.size === days.length ? [...daily.values()].reduce((a, b) => a + b, 0) : null;
  const conflict = native !== null && dailyTotal !== null && native !== dailyTotal;
  const allSessions = conflict ? null : native ?? dailyTotal;
  const missing = days.filter(d => !inputs.has(d));
  const groups = new Map<string, { published: string | null; publisher: string | null; placement: string | null; target: string | null;
    rel: string | null; source: string | null; medium: string | null; campaign: string | null;
    channel: string | null; landing: string | null; attributed: boolean } & Totals>();
  const observed = blank();
  const byPlacement = new Map<string, Totals>();
  let unassigned = 0, unknown = 0, total = 0;
  const seen = new Set<string>();
  inconsistent ||= conflict;
  denominatorConflict ||= conflict;
  for (const [date, input] of inputs) {
    total += input.totalSessions;
    if (daily.has(date) && daily.get(date) !== input.totalSessions) denominatorConflict = true;
    for (const row of input.rows) {
      if (seen.has(row.proof)) inconsistent = true;
      seen.add(row.proof);
      const candidate = placements.filter(p => p.placement === row.placement && p.target === row.target &&
        p.published < date && new URL(p.target).pathname === row.landing);
      const match = candidate.length === 1 ? candidate[0] : null;
      const assigned = !!row.channel && !!row.source && !!row.medium &&
        ![row.channel, row.source, row.medium].some(s => /^(unknown|unassigned|\(not set\))$/i.test(s!));
      const source = row.source?.toLowerCase().replace(/^www\./, "");
      const host = match && new URL(match.placement).hostname.replace(/^www\./, "");
      const attributed = !!match && assigned && source === host &&
        row.medium?.toLowerCase() === "referral" && row.channel?.toLowerCase() === "referral";
      if (attributed) {
        add(observed, row);
        const totals = byPlacement.get(match.id) ?? blank();
        add(totals, row);
        byPlacement.set(match.id, totals);
      }
      else if (row.channel?.toLowerCase() === "unassigned") unassigned++;
      else if (!assigned || row.placement || row.channel?.toLowerCase() === "referral") unknown++;
      else continue;
      const dimensions = { publisher: attributed ? match.publisher : null, published: attributed ? match.published : null, placement: row.placement, target: row.target,
        rel: attributed ? match.rel : null, source: row.source, medium: row.medium, campaign: row.campaign,
        channel: row.channel, landing: row.landing, attributed };
      const id = JSON.stringify(dimensions);
      if (!groups.has(id)) groups.set(id, { ...dimensions, ...blank() });
      add(groups.get(id)!, row);
    }
  }
  if (allSessions !== null && (total > allSessions || (!missing.length && total !== allSessions))) denominatorConflict = true;
  inconsistent ||= denominatorConflict;
  const complete = !inconsistent && !missing.length && (allSessions !== null || subperiod);
  const measured = complete && placements.some(p => p.published < range.end);
  const placementTotals = placements.map(p => {
    const totals = measured && p.published < range.start ? byPlacement.get(p.id) ?? blank() : null;
    return { id: p.id, totals, share: totals && allSessions ? totals.sessions / allSessions : null };
  });
  return { ...range, status: inconsistent ? "conflict" as const : complete ? "verified" as const : "partial" as const,
    denominatorConflict, allSessions: inconsistent ? null : allSessions, placementTotals, missing, missingTotals: native !== null ? [] : days.filter(d => !daily.has(d)),
    sessions: measured ? observed.sessions : null,
    share: measured && allSessions ? observed.sessions / allSessions : null,
    registrations: measured ? observed.registrations : null, purchases: measured ? observed.purchases : null,
    revenueMicros: measured ? observed.revenueMicros : null,
    unassigned: complete ? unassigned : null, unknown: complete ? unknown : null,
    rows: !complete ? [] : [...groups.values()].map(row => row.attributed ? row : { ...row, registrations:null, purchases:null, revenueMicros:null }), sources: [...sources] };
}

function difference(a: number | null, b: number | null) {
  return a === null || b === null ? null : a - b;
}

type Window = ReturnType<typeof summarize>;
function estimateRange(id: string, weeks: Window[], current: Window) {
  const rows = weeks.map(w => w.placementTotals.find(p => p.id === id)?.totals);
  const observed = current.placementTotals.find(p => p.id === id)?.totals;
  if (!observed?.sessions || current.unknown || current.unassigned || rows.some(r => !r)) return null;
  const range = (key: keyof Totals) => {
    const values = rows.map(r => r![key]);
    if (values.some(v => v === null) || observed[key] === null) return null;
    const numbers = values as number[];
    if (numbers.reduce((a, b) => a + b, 0) !== observed[key] ||
        !Number.isSafeInteger(Math.max(...numbers) * 4)) return null;
    return [Math.min(...numbers) * 4, Math.max(...numbers) * 4] as const;
  };
  return { sessions: range("sessions"), registrations: range("registrations"),
    purchases: range("purchases"), revenueMicros: range("revenueMicros") };
}

function evaluate(item: Backlink, now: Date, reviews: Review[], current: ReturnType<typeof summarize>,
  book: BacklinkBook, target: string, forecast: ReturnType<typeof estimateRange>) {
  const quote = currentPrice(item, now);
  if (!quote) return [];
  const publisher = sourceFamily(item.sourceUrl);
  const matches = reviews.filter(r => r.publisher === publisher && r.sourceUrl === item.sourceUrl &&
    r.target === item.targetUrl && r.quoteProof === quote.proof && Date.parse(r.observedAt) >= Date.parse(quote.receivedAt) &&
    Date.parse(r.observedAt) <= +now);
  const review = matches.length === 1 ? matches[0] : null;
  const agreement = review?.agreement;
  const parsed = /^(USD |EUR |GBP |BRL |CNY |€|£)(\d+)(?:[.,](\d{1,2}))?$/.exec(quote.quote);
  // Preserve the unit in the original structured quote even when the free
  // text needs review. Ambiguous amounts still cannot enter a comparison.
  const currency = parsed && !quote.display.currencyUnspecified
    ? parsed[1] === "€" ? "EUR" : parsed[1] === "£" ? "GBP" : parsed[1].trim() : null;
  const amount = parsed ? Number(parsed[2]) * 100 + Number((parsed[3] || "").padEnd(2, "0")) : null;
  const confirmed = !quote.ambiguous && !!agreement && agreement.currency === currency && agreement.totalCents === amount &&
    agreement.singleArticle && agreement.disclosure !== "none";
  // A quoted amount is a revenue hurdle, not a prediction of traffic or profit.
  const breakEven = currency && amount && !quote.ambiguous ? { currency, amountCents: amount, taxIncluded: confirmed } : null;
  const flow = backlinkFlow(item, book.landingChecks?.[item.targetUrl], now);
  const placement = item.publication;
  const potential = placement && placement.date < current.start && forecast ? forecast : null;
  const revenue = potential?.revenueMicros;
  const ratio = confirmed && currency === "USD" && revenue ? revenue[0] / (agreement.totalCents * 10000) : null;
  const upperRatio = confirmed && currency === "USD" && revenue ? revenue[1] / (agreement.totalCents * 10000) : null;
  const noDisclosure = /\bno sponsored label\b|\bwithout (?:a )?sponsored (?:label|disclosure)\b/i.test(
    [quote.display.excerpt, quote.display.terms].join(" "));
  const blocked = flow.bucket === "returned" || flow.bucket === null || noDisclosure ||
    quote.choice === "decline" || review?.quality === "fail" ||
    review?.audience === "mismatch" || review?.market === "mismatch" || agreement?.disclosure === "none" ||
    agreement?.singleArticle === false;
  const fit = target === "modelDetail" || target === "blogArticle";
  const checks = {
    price: currency && amount && !quote.ambiguous ? 1 : null, terms: confirmed ? 1 : null,
    authority: review?.authority ?? null, quality: review?.quality ?? "unknown",
    audience: review?.audience ?? "unknown", market: review?.market ?? "unknown",
    traffic: potential?.sessions ?? null, registrations: potential?.registrations ?? null,
    purchases: potential?.purchases ?? null, revenueMicros: revenue ?? null,
  };
  // The score is evidence coverage. Commercial value is measured in comparable
  // currency and never extrapolated from authority, rankings or a rate card.
  const score = Object.values(checks).filter(v => v !== null && v !== "unknown").length * 10;
  const decision: "decline" | "hold" | "pursue" = blocked ? "decline" : !fit || !confirmed || ratio === null ||
    current.unknown !== 0 || current.unassigned !== 0 || review?.quality !== "pass" ||
    review.audience !== "match" || review.market !== "match" ? "hold" : ratio >= 1 ? "pursue" : upperRatio !== null && upperRatio < 1 ? "decline" : "hold";
  return [{ id: item.id, publisher, market: item.market, sourceUrl: item.sourceUrl, target: item.targetUrl,
    targetType: target, quote: quote.quote, quoteProof: quote.proof, receivedAt: quote.receivedAt,
    currency, amountCents: currency ? amount : null, ambiguous: quote.ambiguous,
    terms: quote.display.terms ?? null, agreement,
    authorityMetric: review?.authorityMetric ?? null, noDisclosure,
    siteProfile: item.profile ? { evidenceUrl: item.profile.evidenceUrl, checkedAt: item.profile.checkedAt,
      fit: item.profile.screening?.fit ?? null, language: item.profile.screening?.language ?? null } : null,
    checks, score, decision, ratio, upperRatio, potential, breakEven, evidence: review?.sourceSha256 ?? null,
    fitReason: review?.fitReason ?? null, captureHash: review?.captureHash ?? null,
    evidenceUrl: review?.evidenceUrl ?? null, observedAt: review?.observedAt ?? null,
    trafficSources: potential ? current.sources : [], reason: flow.failure ?? null }];
}

export function backlinkPerformance(book: BacklinkBook, now: Date, evidence: Evidence[] = [], scope?: BacklinkScopeData) {
  const placements: Placement[] = [];
  const targets = new Map<string, string>();
  outreachStats(book, now, scope, (item, group, verified) => {
    targets.set(item.id, group);
    if (verified && item.publication) {
      const { url, date, rel } = item.publication;
      placements.push({ id: item.id, publisher: sourceFamily(item.sourceUrl), placement: url, target: item.targetUrl, published: date, rel });
    }
  });
  const comparisons = backlinkRanges(now).map(({ days, current, prior }) => {
    const a = summarize(current, evidence, placements, now);
    const b = summarize(prior, evidence, placements, now);
    return { days, current: a, prior: b, delta: {
      sessions: difference(a.sessions, b.sessions), share: difference(a.share, b.share),
      registrations: difference(a.registrations, b.registrations), purchases: difference(a.purchases, b.purchases),
      revenueMicros: difference(a.revenueMicros, b.revenueMicros),
    } };
  });
  const last = comparisons[2].current;
  const weeks = Array.from({ length: 4 }, (_, i) => {
    const start = shiftDay(last.start, i * 7);
    return summarize({ start, end: shiftDay(start, 6) }, evidence, placements, now, true);
  });
  const forecasts = new Map(placements.map(p => [p.id, p.published < last.start ? estimateRange(p.id, weeks, last) : null]));
  const reviews = evidence.filter(e => e.complete && e.kind === backlinkSiteKind)
    .flatMap(e => (backlinkSiteReviews.safeParse(e.payload).data ?? []).filter(r =>
      la.format(new Date(r.observedAt)) === e.date && Date.parse(r.observedAt) <= +now &&
      Date.parse(r.observedAt) >= +now - 28 * 86400000));
  const quotes = book.items.flatMap(item => independentSource(item.sourceUrl) ?
    evaluate(item, now, reviews, comparisons[2].current, book, targets.get(item.id) ?? "unbound", forecasts.get(item.id) ?? null) : []);
  const quoteIndex = new Map(quotes.map(q => [q.id, q]));
  const verified = new Map(placements.map(p => [p.id, p]));
  const publishers = book.items.filter(i => targets.has(i.id)).map(i => {
    const q = quoteIndex.get(i.id);
    const flow = backlinkFlow(i, book.landingChecks?.[i.targetUrl], now);
    const profile = i.profile?.screening;
    const reply = visibleReply(i);
    const publication = verified.get(i.id);
    const observation = comparisons.map(c => ({
      days: c.days, ...c.current.placementTotals.find(p => p.id === i.id)
    }));
    const paid = i.expenses.some(e => e.state === "paid" || e.state === "reserved");
    const recent = observation[2].totals;
    const auditState: "observed" | "partial" | "assessed" | "unknown" = recent && recent.registrations !== null && recent.purchases !== null && recent.revenueMicros !== null
      ? "observed" : publication || recent ? "partial"
        : q?.evidence || (profile?.fit && profile.exampleUrl && i.profile?.checkedAt) ? "assessed"
          : q || reply || i.watch ? "partial" : "unknown";
    const decision = q?.decision ?? (flow.bucket === "returned" || flow.bucket === null ||
      profile?.indexing === "noindex" ? "decline" : "hold");
    return {
      id: i.id, publisher: sourceFamily(i.sourceUrl), target: i.targetUrl, sourceUrl: i.sourceUrl,
      targetType: targets.get(i.id), publication, verification: flow.reason, decision, auditState,
      confirmedReply: reply?.kind === "human" && Date.parse(reply.receivedAt) <= +now,
      price: q?.quote ?? null, terms: q?.terms ?? i.profile?.requirements ?? null,
      quality: profile?.indexing ?? null, fit: profile?.fit ?? null, declaredRel: profile?.rel ?? null,
      evidenceUrl: i.profile?.evidenceUrl ?? null, observation, forecast: forecasts.get(i.id) ?? null,
      paid, availability: profile?.availability ?? null,
    };
  });
  const ranked = publishers.filter(p => p.publication && p.forecast?.revenueMicros &&
    p.observation[2].totals?.revenueMicros != null && p.observation[2].totals.revenueMicros > 0)
    .sort((a, b) => b.observation[2].totals!.revenueMicros! - a.observation[2].totals!.revenueMicros!)
    .map(p => p.id);
  return { schema: "backlink-performance-v2" as const, timezone: zone, currency: "USD", comparisons, quotes, publishers, ranked };
}

export type BacklinkPerformance = ReturnType<typeof backlinkPerformance>;
