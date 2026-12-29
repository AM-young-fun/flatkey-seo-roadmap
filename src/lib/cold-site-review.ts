import { createHash } from "node:crypto";
import { z } from "zod";
import { CLUSTER_SITES } from "./seo-cluster-sites";
import { coldSiteInfo } from "./keyword-library-sites";
import { shiftDay } from "./seo-date-range";
import type { ColdLibraryReport } from "./cold-library";

const pin = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.iso.date();
const time = z.iso.datetime({ offset: true });
const count = z.int().nonnegative();
export const coldTargets = {
  "flatkey.ai": ["/"],
  "rackrate.org": ["/"],
  "modelfit.cc": ["/"],
  "rougecue.org": ["/"],
} as const;
const siteName = z.enum(Object.keys(coldTargets) as (keyof typeof coldTargets)[]);
export type ColdSite = z.infer<typeof siteName>;
const url = z.url().max(512).refine(s => {
  const u = new URL(s);
  return u.protocol === "https:" && u.href === s && !u.username && !u.password && !u.port && !u.hash;
});
const host = (s: string) => new URL(s).hostname.replace(/^www\./, "");
const dayInLA = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(at));
const key = (parts: (string | null)[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const owned = (domain: string) => ["flatkey.ai", ...CLUSTER_SITES.map(s => s.domain)].some(s => domain === s || domain.endsWith("." + s));

const currency = z.enum(["USD", "EUR", "GBP"]);
export const sourceRef = z.strictObject({
  path: z.string().regex(/^\.local\/[a-zA-Z0-9_./-]+$/).refine(s => !s.split("/").includes("..")),
  sha256: pin, version: z.string().trim().min(1).max(100), readback: pin,
});
const terms = z.strictObject({
  checkedAt: time.nullable(), evidence: pin, free: z.boolean(), priceCents: count.nullable(), currency: currency.nullable(),
  priceUrl: url.nullable(), duration: z.string().trim().min(1).max(100).nullable(),
  impressions: count.positive().nullable(), example: url.nullable(),
  oneTime: z.boolean().nullable(), exchange: z.boolean(), badge: z.boolean(), link: z.boolean(), widget: z.boolean(),
  audience: z.enum(["match", "mismatch", "unknown"]), slot: z.string().trim().min(1).max(120).nullable(),
});
const sample = z.strictObject({
  source: url, target: url, slot: z.string().min(1).max(120), start: date, end: date,
  evidence: pin, impressions: count.positive(), clicks: count, complete: z.literal(true),
  market: z.string(), duration: z.string(), audience: z.string().trim().min(1),
  comparable: z.strictObject({
    source: url, evidence: pin, currency, priceCents: count.positive(), clicks: count.positive(),
    market: z.string(), duration: z.string(), slot: z.string(), audience: z.string(),
  }).nullable(),
});
const directory = z.strictObject({
  publisher: z.string().max(253), source: url.nullable(), target: url.nullable(), lane: z.enum(["free", "paid"]).nullable(),
  status: z.enum(["candidate", "submitted", "existing", "live", "contacted", "excluded", "paused"]),
  confirmedSubmission: z.boolean().optional(),
  channel: z.enum(["directory", "community", "product-library", "partner"]),
  reviewState: z.enum(["pending", "accepted", "rejected", "unknown"]),
  evidenceGaps: z.array(z.string().max(150)).optional(),
  nextCheck: date.nullable(), sourceRef,
  confirmedCostCents: count.nullable(), costEvidence: pin.nullable(),
  observedAt: time.nullable(), evidence: pin, targetProof: pin.nullable(), terms: terms.nullable(), sample: sample.nullable(),
  quote: z.strictObject({currency, cents: count, source: url.nullable(), historic: z.boolean()}).nullable(),
  listing: url.nullable(), placementProof: pin.nullable(), submittedAt: date.nullable(), placementDate: date.nullable(),
  market: z.enum(["US", "ES", "BR", "JP", "GLOBAL"]).nullable(),
});
const session = z.strictObject({
  proof: pin, publisher: z.string().max(253), medium: z.literal("referral"),
  landing: z.string().regex(/^\/(?!\/)[a-z0-9._~/-]*$/i), source: url, target: url, listing: url,
  events: z.strictObject({
    registrations: count.nullable(), purchases: count.nullable(), revenueUSD: z.number().nonnegative().nullable(),
    proof: pin,
  }).nullable(),
  campaign: z.string().trim().min(1).max(120).nullable(),
});
const period = z.strictObject({
  days: z.union([z.literal(7), z.literal(14), z.literal(28)]), period: z.enum(["current", "previous"]),
  start: date, end: date, total: count.positive().nullable(), rowSum: count.nullable(),
  unassigned: count.nullable(), sourceSha256: pin.nullable(), complete: z.boolean(),
  scope: z.literal("all-site-sessions"), sameSession: z.boolean(), rows: z.array(session).max(10000),
  sourceTotal: count.positive().nullable().optional(),
});
const data = z.strictObject({
  schema: z.literal("cold-site-review-v1"), site: siteName, property: z.string(), timezone: z.literal("America/Los_Angeles"),
  sourceTimezone: z.enum(["America/Los_Angeles", "Asia/Shanghai"]), alignment: z.enum(["native", "source-hour-filter"]),
  day: date, cutoff: date, observedAt: time, sourceSha256: pin, owner: z.string().min(1).max(100),
  releaseAllowed: z.literal(false), rows: z.array(directory).max(1000), periods: z.array(period).max(6),
  inventoryComplete: z.boolean(), ledger: sourceRef.nullable(), homepage: sourceRef.nullable(),
  history: z.array(z.strictObject({publisher: z.string(), target: url.nullable(), evidence: pin})),
});
type Review = z.infer<typeof data>;
type Directory = z.infer<typeof directory>;
const identity = (r: Pick<Directory, "publisher" | "target">) => key([r.publisher, r.target]);
const siteKey = (site: string, r: Pick<Directory, "publisher" | "target">) => key(["cold-directory", site, r.publisher, r.target]);
function allowedTarget(site: ColdSite, target: string | null) {
  if (!target || site === "flatkey.ai") return true;
  return coldSiteInfo[site].targetPages.some(page => page.path === "/" && target === "https://" + site + page.path);
}
function validateSite(report: Review) {
  const peer = CLUSTER_SITES.find(s => s.domain === report.site);
  const property = peer?.ga4 ?? "541304395";
  const zone = peer?.ga4TimeZone ?? "America/Los_Angeles";
  if (report.property !== property || report.sourceTimezone !== zone ||
      report.alignment !== (zone === "Asia/Shanghai" ? "source-hour-filter" : "native") ||
      report.cutoff >= report.day || report.cutoff >= dayInLA(report.observedAt) ||
      (report.inventoryComplete && !report.ledger) ||
      report.history.some(h => h.target && new URL(h.target).hostname !== report.site)) return false;
  const keys = new Set<string>();
  const records = new Map<string, Directory>();
  for (const row of report.rows) {
    const publisher = row.publisher;
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(publisher) || (row.source && host(row.source) !== publisher) ||
        owned(publisher) || (publisher === "submitdirs.com" && row.status !== "excluded" &&
          (report.site !== "flatkey.ai" || !["live", "existing", "submitted"].includes(row.status))) ||
        (row.target && new URL(row.target).hostname !== report.site) || keys.has(identity(row)) ||
        (row.target?.includes("?") && report.site === "flatkey.ai") ||
        (!allowedTarget(report.site, row.target) && !["submitted", "live", "existing", "contacted", "excluded"].includes(row.status)) ||
        (row.nextCheck && row.nextCheck < report.day) ||
        (row.confirmedCostCents !== null && (!row.costEvidence || !row.terms?.currency || row.lane !== "paid")) ||
        (row.terms?.priceUrl && host(row.terms.priceUrl) !== publisher) ||
        (row.terms?.example && host(row.terms.example) !== publisher) ||
        (row.observedAt && Date.parse(row.observedAt) > Date.parse(report.observedAt)) ||
        (row.quote?.source && host(row.quote.source) !== publisher) ||
        (row.terms && ((row.terms.checkedAt && Date.parse(row.terms.checkedAt) > Date.parse(report.observedAt)) ||
          row.terms.free !== (row.lane === "free") || (row.terms.free && row.terms.priceCents !== 0))) ||
        (row.submittedAt && row.submittedAt > report.day) ||
        (row.status === "live" && (!row.listing || !row.placementProof)) ||
        (!!row.placementProof !== !!row.listing) || (row.listing && host(row.listing) !== publisher) ||
        (row.placementDate && (!row.listing || row.placementDate > report.day))) return false;
    if (row.sample && (row.sample.source !== row.source || row.sample.target !== row.target ||
        row.sample.slot !== row.terms?.slot || row.sample.evidence === row.terms?.evidence ||
        row.sample.market !== row.market || row.sample.duration !== row.terms?.duration ||
        row.sample.clicks > row.sample.impressions || row.sample.end > report.cutoff ||
        row.sample.start !== shiftDay(row.sample.end, -27))) return false;
    keys.add(identity(row));
    records.set(identity(row), row);
  }
  const periods = new Set<string>();
  for (const p of report.periods) {
    const id = p.period + p.days;
    if (periods.has(id) || p.end !== shiftDay(report.cutoff, p.period === "current" ? 0 : -p.days) ||
        p.start !== shiftDay(p.end, 1 - p.days) || (p.complete && (!p.sourceSha256 || !p.total || p.rowSum === null)) ||
        (p.unassigned !== null && (p.total === null || p.unassigned > p.total)) ||
        (p.sourceTotal != null && (!p.sourceSha256 || p.rowSum === null)) ||
        (p.rows.length && (!p.complete || !p.sameSession || !p.total || p.rows.length > p.total))) return false;
    periods.add(id);
    const seen = new Set<string>();
    for (const r of p.rows) {
      const directory = records.get(identity(r));
      if (!directory || directory.status !== "live" || directory.listing !== r.listing ||
          directory.source !== r.source || !directory.placementDate || directory.placementDate >= p.start ||
          !directory.targetProof || !allowedTarget(report.site, r.target) ||
          r.target !== "https://" + report.site + r.landing || seen.has(r.proof) ||
          (r.events && (report.site !== "flatkey.ai" || r.events.proof === r.proof))) return false;
      seen.add(r.proof);
    }
  }
  return true;
}
export const coldSiteReviewSchema = data.refine(validateSite, "invalid_site_review");
export type ColdSiteReview = z.infer<typeof coldSiteReviewSchema>;
type SiteInventory = ColdLibraryReport["sites"][number];

function assess(row: Directory, report: ColdSiteReview, inventory?: SiteInventory) {
  const { terms, sample } = row;
  const previous = inventory?.rows.filter(r => r.host === row.publisher) ?? [];
  const recorded = previous.some(r => r.submitted === true || r.listingUrl || r.stage === "existing" ||
    r.reason === "existing" || r.holds.includes("vendor-overlap"));
  const known = recorded || report.history.some(r => r.publisher === row.publisher && (!r.target || r.target === row.target));
  const existing = known || ["submitted", "live", "existing", "contacted"].includes(row.status) || !!row.submittedAt || !!row.listing;
  const gaps: string[] = [...(row.evidenceGaps ?? [])];
  if (!report.homepage && report.site !== "flatkey.ai") gaps.push("homepage-acceptance");
  if (!report.inventoryComplete) gaps.push("ledger-coverage");
  if (!row.target || !row.targetProof || !allowedTarget(report.site, row.target)) gaps.push("target");
  if (!row.source) gaps.push("source");
  if (!row.lane) gaps.push("lane");
  if (!terms?.checkedAt || Date.parse(report.observedAt) - Date.parse(terms.checkedAt) > 86400000) gaps.push("terms");
  if (!terms?.slot || terms.audience !== "match" || !row.market) gaps.push("audience");
  if (row.lane === "paid" && (!terms?.duration || !terms.example)) gaps.push("placement-terms");
  if (row.lane === "paid" && (!terms?.priceCents || !terms.currency || !terms.oneTime || !terms.priceUrl)) gaps.push("price");
  const blocked = row.status === "excluded" || row.reviewState === "rejected" ||
    !!terms && (terms.exchange || terms.badge || terms.link || terms.widget || terms.audience === "mismatch") ||
    previous.some(r => r.holds.some(h => ["exchange", "product", "excluded", "unavailable"].includes(h)));
  const eligibleSample = sample && sample.end === report.cutoff && sample.clicks > 0;
  const estimatedClicks = !existing && !blocked && !gaps.length && eligibleSample ? sample.clicks : null;
  const costPerClickCents = estimatedClicks && terms?.priceCents ? terms.priceCents / estimatedClicks : null;
  const comparable = sample?.comparable;
  const match = comparable && sample && comparable.market === row.market && comparable.duration === terms?.duration &&
    comparable.slot === terms?.slot && comparable.audience === sample.audience && comparable.currency === terms?.currency &&
    comparable.evidence !== sample.evidence && comparable.evidence !== terms?.evidence && comparable.source !== row.source;
  const benchmark = match ? comparable.priceCents / comparable.clicks : null;
  if (row.lane === "paid" && !existing) {
    if (!eligibleSample) gaps.push("reach");
    if (!match) gaps.push("comparable-price");
  }
  const priceDecision = row.lane === "free" ? "free" : blocked ? "rejected" :
    costPerClickCents === null || benchmark === null ? "unknown" :
    costPerClickCents <= benchmark ? "reasonable" : "high";
  const followup = existing ? "status-only" : blocked ? "excluded" : row.status === "paused" ? "paused" :
    gaps.length ? "hold" : priceDecision === "high" ? "negotiate" : "review-only";
  const state = row.status === "live" || row.status === "submitted" || row.confirmedSubmission ? "observed" :
    estimatedClicks !== null ? "estimated" : existing || blocked || terms || row.quote ? "assessed" : "unknown";
  const price = terms?.priceCents != null && terms.currency ?
    terms.currency + " " + (terms.priceCents / 100).toFixed(2) : row.quote ?
      row.quote.currency + " " + (row.quote.cents / 100).toFixed(2) : row.lane === "free" && terms?.free ? "free" : null;
  return {
    ...row, key: siteKey(report.site, row), site: report.site, price, priceDecision,
    costPerClickCents, comparableCostPerClickCents: benchmark, estimatedClicks, state, gaps,
    followup, nextAction: followup === "status-only" && row.status === "submitted" && !row.listing ? "verify-placement" : followup,
    submissionStatus: row.submittedAt || row.confirmedSubmission || row.status === "submitted" ? "OK" : row.status,
    priorRecord: known, executionAllowed: false as const, sourceKey: key(["cold-directory", report.site, row.publisher]),
  } as const;
}

export function coldSiteCard(report: ColdSiteReview, inventory?: SiteInventory, homepageOnly=false) {
  report = coldSiteReviewSchema.parse(report);
  if (inventory && report.site !== inventory.site) throw Error("source_conflict");
  const home = "https://" + report.site + "/";
  const rows = report.rows.filter(r => !homepageOnly || !r.target || r.target===home)
    .map(r => assess(r, report, inventory));
  const periods = [7, 14, 28].flatMap(days => ["current", "previous"].map(period => {
    const end = shiftDay(report.cutoff, period === "current" ? 0 : -days);
    const p = report.periods.find(row => row.days === days && row.period === period);
    const verified = !!p?.complete && p.sameSession && p.total === p.rowSum && p.total !== null &&
      (p.sourceTotal == null || p.sourceTotal === p.total) && !!p.sourceSha256;
    const sources = p?.rows.filter(r => !homepageOnly || r.target===home).map(r => ({ publisher: r.publisher, target: r.target, landing: r.landing, source: r.source,
      listing: r.listing, medium: r.medium, campaign: r.campaign })) ?? [];
    const grouped = new Map<string, z.infer<typeof session>[]>();
    if (verified) for (const r of p!.rows) {
      if (homepageOnly && r.target!==home) continue;
      const matches = grouped.get(identity(r)) ?? [];
      matches.push(r);
      grouped.set(identity(r), matches);
    }
    const targets = rows.map(r => {
      const matches = grouped.get(identity(r)) ?? [];
      const sessions = matches.length || null;
      const events = (name: "registrations" | "purchases" | "revenueUSD") =>
        matches.length && matches.every(s => s.events?.[name] != null)
          ? matches.reduce((sum, s) => sum + s.events![name]!, 0) : null;
      return { key: r.key, target: r.target, publisher: r.publisher, sessions,
        share: sessions !== null && p?.total ? sessions / p.total : null,
        registrations: events("registrations"), purchases: events("purchases"), revenueUSD: events("revenueUSD"),
        state: sessions === null ? "unknown" : "observed",
        gap: sessions !== null ? null : !verified ? "missing-session-proof" : "missing-placement-match" };
    });
    const sessions = verified && sources.length ? sources.length : null;
    return { days, period, start: shiftDay(end, 1 - days), end, total: p?.total ?? null,
      sourceTotal: p?.sourceTotal ?? null, rowSum: p?.rowSum ?? null, unassigned: p?.unassigned ?? null,
      sessions, share: sessions !== null && p?.total ? sessions / p.total : null, sourceSha256: p?.sourceSha256 ?? null,
      state: sessions !== null ? "observed" : p ? "partial" : "unknown", targets, sources,
      gap: !p ? "missing-period" : !verified ? "unverified-sessions" : !sources.length ? "missing-placement-match" : null } as const;
  }));
  const active = rows.filter(r => ["review-only", "hold", "negotiate"].includes(r.followup));
  const free = active.filter(r => r.lane === "free");
  const paid = active.filter(r => r.lane === "paid").sort((a, b) =>
    (a.costPerClickCents ?? Infinity) - (b.costPerClickCents ?? Infinity));
  const complete = report.inventoryComplete;
  const total = (predicate: (r: typeof rows[number]) => boolean) => complete ? rows.filter(predicate).length : null;
  const fee = currency.options.map(code => {
    const quotes = paid.filter(r => r.terms?.currency === code && r.terms.priceCents && !r.gaps.includes("price") && !r.gaps.includes("terms"));
    const amounts = quotes.map(r => r.terms!.priceCents!);
    const confirmed = rows.filter(r => r.terms?.currency === code && r.confirmedCostCents !== null);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    return { currency: code, confirmedCents: confirmed.length ? sum(confirmed.map(r => r.confirmedCostCents!)) : null,
      quoted: complete ? amounts.length : null, minCents: amounts.length ? Math.min(...amounts) : null,
      maxCents: amounts.length ? Math.max(...amounts) : null,
      meanCents: amounts.length ? sum(amounts) / amounts.length : null };
  });
  const knownTargets = new Set(rows.flatMap(r => r.target ? [r.target] : []));
  const summary = {
    targetPages: complete && rows.every(r => r.target) ? knownTargets.size : null,
    knownTargets: [...knownTargets], unknownTargets: total(r => !r.target),
    discovered: complete ? rows.length : null, assessed: total(r => r.state !== "unknown"),
    pending: total(r => r.followup === "review-only"), submitted: total(r => r.submissionStatus === "OK"),
    live: total(r => r.status === "live"), paused: total(r => r.followup === "paused"),
    unresolved: total(r => r.followup === "hold" || r.nextAction === "verify-placement"),
    free: complete && active.every(r => r.lane) ? free.length : null,
    paid: complete && active.every(r => r.lane) ? paid.length : null, fee,
    knownFree: free.length, knownPaid: paid.length, unknownLane: active.filter(r => !r.lane).length,
    reasonable: total(r => r.followup === "review-only" && r.priceDecision === "reasonable"),
    high: total(r => r.followup === "negotiate"),
    rejected: total(r => r.lane === "paid" && r.followup === "excluded"),
    unknownPrice: total(r => r.lane === "paid" && r.followup === "hold" && r.priceDecision === "unknown"),
    missingPrice: total(r => r.lane === "paid" && r.followup === "hold" && (!r.price || r.gaps.includes("price"))),
    missingListing: total(r => r.submissionStatus === "OK" && !r.placementProof),
    missingSession: complete ? periods[0].targets.filter((t, index) => t.sessions === null && rows[index].status === "live").length : null,
  };
  return { site: report.site, cutoff: report.cutoff, observedAt: report.observedAt, summary,
    homepage: report.homepage, ledger: report.ledger, inventoryComplete: complete,
    state: !complete || summary.unknownTargets || summary.missingSession || summary.missingListing ||
      summary.unknownLane || summary.missingPrice ? "partial" : report.homepage ? "observed" : "unknown",
    sourceSha256: report.sourceSha256, rows, periods, free, paid,
    statusOnly: rows.filter(r => r.followup === "status-only"), releaseAllowed: false as const,
    submissionAllowed: false as const, paymentAllowed: false as const, contactAllowed: false as const } as const;
}
export type ColdSiteCard = ReturnType<typeof coldSiteCard>;

export function coldSiteRows(cards: ColdSiteCard[], filters: {
  site?: string; target?: string; status?: string; lane?: "free" | "paid";
} = {}) {
  const sites = new Set<string>();
  return cards.flatMap(card => {
    if (sites.has(card.site)) throw Error("duplicate-site");
    sites.add(card.site);
    if (filters.site && card.site !== filters.site) return [];
    const current = new Map(card.periods[0].targets.map(item => [item.key, item]));
    return card.rows.filter(r => (!filters.target || filters.target === r.target) &&
      (!filters.status || filters.status === r.status || filters.status === r.submissionStatus || filters.status === r.followup) &&
      (!filters.lane || filters.lane === r.lane)).map(r => ({ ...r, outcome: current.get(r.key) }));
  }).sort((a, b) => Number(a.lane !== "free") - Number(b.lane !== "free"));
}
