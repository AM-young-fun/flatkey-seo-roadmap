import { z } from "zod";
import { shiftDay } from "./seo-date-range";
import { backlinkSessionDay, backlinkSessionKind, conflictingSessionDays, placementKey, type Evidence } from "./backlink-performance";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.iso.date();
const count = z.int().nonnegative();
const host = z.string().max(253).regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/);
const listing = z.url().max(512).refine(s => {
  const u = new URL(s);
  return u.protocol === "https:" && u.href === s && !u.search && !u.hash && !u.username && !u.password && !u.port;
});
const path = z.string().max(220).regex(/^\/(?!\/)[a-z0-9._~/-]*$/i);
const placement = z.strictObject({
  publisher: host, listingUrl: listing, targets: z.array(path).max(30), evidence: digest, published: date.nullable(),
}).refine(p => new URL(p.listingUrl).hostname.replace(/^www\./, "") === p.publisher &&
  new Set(p.targets).size === p.targets.length);
const source = z.strictObject({
  publisher: host, medium: z.enum(["referral", "(not set)"]), landing: path, sessions: count, exactPath: z.boolean().optional(),
});
const sourceKey = (publisher: string, medium: string, landing: string) => JSON.stringify([publisher, medium, landing]);
const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
const period = z.strictObject({
  days: z.union([z.literal(7), z.literal(14), z.literal(28)]), period: z.enum(["current", "previous"]),
  start: date, end: date, total: count.positive(), rowSum: count, nativeTotal: count.nullable(),
  unassigned: count.nullable(), sources: z.array(source).max(1000),
}).refine(p => p.start === shiftDay(p.end, 1 - p.days) &&
  new Set(p.sources.map(r => sourceKey(r.publisher, r.medium, r.landing))).size === p.sources.length &&
  p.sources.reduce((sum, r) => sum + r.sessions, 0) <= p.total);
export const coldValuationSchema = z.strictObject({
  schema: z.literal("flatkey-cold-valuation-v1"), site: z.literal("flatkey.ai"),
  timezone: z.literal("America/Los_Angeles"), day: date, cutoff: date, sourceSha256: digest,
  observedAt: z.iso.datetime({ offset: true }), releaseAllowed: z.literal(false),
  placements: z.array(placement).max(1000), periods: z.array(period).length(6),
}).refine(r => r.cutoff < r.day && new Set(r.placements.map(p => p.publisher)).size === r.placements.length &&
  new Set(r.periods.map(p => p.period + p.days)).size === 6 &&
  r.periods.every(p => p.end === shiftDay(r.cutoff, p.period === "current" ? 0 : -p.days)));
export type ColdValuation = z.infer<typeof coldValuationSchema>;

// These are channel aggregates. Keep them separate from placement-level evidence.
export function coldValuationCard(report: ColdValuation, evidence: Evidence[] = [], outreach = new Set<string>()) {
  const byHost = new Map(report.placements.map(p => [p.publisher, p]));
  const conflicts = conflictingSessionDays(evidence);
  const days = new Map(evidence.flatMap(e => {
    if (!e.complete || e.kind !== backlinkSessionKind || conflicts.has(e.date)) return [];
    const parsed = backlinkSessionDay.safeParse(e.payload);
    return parsed.success && parsed.data.date === e.date &&
      la.format(new Date(parsed.data.observedAt)) > e.date
      ? [[e.date, parsed.data] as const] : [];
  }));
  return {
    cutoff: report.cutoff, observedAt: report.observedAt, sourceSha256: report.sourceSha256,
    placements: report.placements,
    periods: report.periods.map(p => {
      const selected = Array.from({ length: p.days }, (_, i) => days.get(shiftDay(p.start, i)));
      const complete = selected.every(d => d !== undefined);
      const denominatorConflict = p.rowSum !== p.total || (p.nativeTotal !== null && p.nativeTotal !== p.total) ||
        (complete && selected.reduce((n, d) => n + d!.totalSessions, 0) !== p.total);
      const overlap = (url: string, landing: string) => outreach.has(url) || outreach.has(placementKey(url, "https://flatkey.ai" + landing));
      const sessions = complete ? selected.flatMap(d => d!.rows) : [];
      const unassigned = complete ? sessions.filter(s => s.channel?.toLowerCase() === "unassigned").length : null;
      const channelConflict = unassigned !== null && p.unassigned !== null && p.unassigned !== unassigned;
      const groups = new Map<string, typeof sessions>();
      const matchedProofs = new Set<string>();
      for (const s of sessions) {
        const publisher = s.source?.toLowerCase().replace(/^www\./, "");
        if (!publisher || !s.landing || !s.medium) continue;
        const key = sourceKey(publisher, s.medium.toLowerCase(), s.landing);
        const group = groups.get(key) ?? [];
        group.push(s);
        groups.set(key, group);
      }
      const sourceConflict = complete && p.sources.some(s => s.exactPath !== false &&
        (groups.get(sourceKey(s.publisher, s.medium, s.landing))?.length ?? 0) !== s.sessions);
      const mismatch = denominatorConflict || sourceConflict || channelConflict;
      const rows = p.sources.map(s => {
        const listing = byHost.get(s.publisher) ?? null;
        const group = groups.get(sourceKey(s.publisher, s.medium, s.landing)) ?? [];
        const eligible = complete && !mismatch && s.exactPath !== false && s.medium === "referral" &&
          listing?.published && listing.published < p.start && listing.targets.includes(s.landing) &&
          !overlap(listing.listingUrl, s.landing);
        const matched = eligible ? group.filter(r => r.placement === listing.listingUrl &&
          r.target === "https://flatkey.ai" + s.landing && r.channel?.toLowerCase() === "referral") : [];
        for (const row of matched) matchedProofs.add(row.proof);
        const measured = !!eligible && (matched.length > 0 || s.sessions === 0);
        const sum = (key: "registrations" | "purchases" | "revenueMicros") => {
          if (!measured || matched.some(r => r[key] === null)) return null;
          const value = matched.reduce((n, r) => n + r[key]!, 0);
          return Number.isSafeInteger(value) ? value : null;
        };
        const registrations = sum("registrations"), purchases = sum("purchases"), revenueMicros = sum("revenueMicros");
        const registeredSessions = registrations === null ? null : matched.filter(r => r.registrations! > 0).length;
        const purchaseSessions = purchases === null ? null : matched.filter(r => r.purchases! > 0).length;
        const auditState = measured && matched.length === s.sessions && registrations !== null &&
          purchases !== null && revenueMicros !== null ? "observed" as const : "partial" as const;
        return { ...s, listing, auditState, sourceSessions: s.medium === "referral" ? s.sessions : null,
          sessions: measured ? matched.length : null, registrations, purchases, revenueMicros, registeredSessions, purchaseSessions,
          revenue: revenueMicros === null ? null : revenueMicros / 1e6 };
      });
      const known = rows.filter(s => s.sourceSessions !== null);
      const measured = rows.filter(s => s.sessions !== null);
      const sum = (key: "sessions" | "registrations" | "purchases" | "revenueMicros" | "registeredSessions" | "purchaseSessions") => {
        if (!measured.length || measured.some(s => s[key] === null)) return null;
        const total = measured.reduce((n, s) => n + s[key]!, 0);
        return Number.isSafeInteger(total) ? total : null;
      };
      const matched = sum("sessions"), revenue = sum("revenueMicros");
      const unresolved = complete ? sessions.filter(s => {
        const publisher = s.source?.toLowerCase().replace(/^www\./, "");
        return !publisher || !s.medium || !s.channel || s.channel.toLowerCase() === "unassigned" ||
          s.medium.toLowerCase() === "(not set)" || (byHost.has(publisher) && !matchedProofs.has(s.proof));
      }).length : null;
      const missingPublishers = report.placements.filter(l => !rows.some(r => r.publisher === l.publisher));
      const auditState = !mismatch && unresolved === 0 && rows.length && !missingPublishers.length &&
        rows.every(r => r.auditState === "observed")
        ? "observed" as const : "partial" as const;
      const total = matched === 0 && auditState === "partial" ? null : matched;
      const registered = sum("registeredSessions"), purchased = sum("purchaseSessions");
      return {
        days: p.days, period: p.period, start: p.start, end: p.end, total: p.total, rowSum: p.rowSum,
        nativeTotal: p.nativeTotal, difference: p.rowSum - p.total, mismatch, denominatorConflict, sourceConflict,
        auditState, unresolved, channelConflict, unassigned: channelConflict ? null : p.unassigned ?? unassigned,
        evidence: selected.flatMap(d => d ? [d.sourceSha256] : []),
        duplicateDays: [...conflicts].filter(d => d >= p.start && d <= p.end),
        sourceSessions: known.length ? known.reduce((sum, r) => sum + r.sourceSessions!, 0) : null,
        sessions: total, share: total === null ? null : total / p.total,
        registrationRate: total && registered !== null ? registered / total : null,
        purchaseRate: total && purchased !== null ? purchased / total : null,
        registrations: total === null ? null : sum("registrations"), purchases: total === null ? null : sum("purchases"),
        revenue: total === null || revenue === null ? null : revenue / 1e6,
        overlap: report.placements.filter(l => l.targets.some(path => overlap(l.listingUrl, path))).length,
        missingDays: selected.filter(d => !d).length,
        rows, missingPublishers,
      };
    }),
  };
}
export type ColdValuationCard = ReturnType<typeof coldValuationCard>;
