import { z } from "zod";
import { shiftDay, validRange } from "./seo-date-range";
import { sourceFamily } from "./backlink-scope";

const url = z.url().max(2048).refine(s => /^https?:\/\//.test(s) && !/[?#@]/.test(s));
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const population = z.int().nonnegative();
const sample = {
  market: z.enum(["US", "ES", "BR", "JP"]),
  placement: url,
  slot: z.string().trim().min(1).max(160).regex(/^[^@<>\p{Cc}\p{Cf}]+$/u),
  start: z.iso.date(),
  end: z.iso.date(),
  evidenceUrl: url,
  sourceSha256: digest,
  complete: z.literal(true),
};
export const prePurchaseEvidence = z.strictObject({
  quoteProof: digest,
  durationDays: z.int().positive().optional(),
  reach: z.strictObject({ ...sample, metric: z.literal("visible-slot-impressions"), impressions: population }).optional(),
  clicks: z.strictObject({ ...sample, metric: z.literal("link-clicks"), target: url,
    impressions: population, clicks: population }).optional(),
  signups: z.strictObject({ ...sample, target: url, property: z.literal("541304395"),
    event: z.literal("sign_up_success"), sameSession: z.literal(true), channel: z.literal("Referral"),
    sessions: population, registeredSessions: population }).optional(),
});
type Evidence = z.infer<typeof prePurchaseEvidence>;
type Quote = {
  quoteProof: string; sourceUrl: string; publisher: string; target: string; market: string;
  blocked: boolean; conflict: boolean; fit: boolean; audienceVerified: boolean;
  observedAt?: string; duration?: string; currency: string | null; totalCents: number | null;
};
const la = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

// Bounds describe a sensitivity scenario using each observed binomial rate.
// They are not a joint confidence interval or a claim about actual traffic.
function bounds(successes: number, trials: number) {
  const p = successes / trials;
  const z = 1.96, correction = z * z / trials;
  const mid = p + correction / 2;
  const radius = z * Math.sqrt((p * (1 - p) + correction / 4) / trials);
  return [Math.max(0, (mid - radius) / (1 + correction)), Math.min(1, (mid + radius) / (1 + correction))] as const;
}

function durationDays(term?: string) {
  const match = /^(\d+)\s*(days?|天|months?|meses|个月|years?|年)$/i.exec(term?.trim() ?? "");
  if (!match) return null;
  // A month is sufficient for a 28-day scenario, without converting a
  // calendar contract into a fixed number of billable days.
  return /^(days?|天)$/i.test(match[2]) ? Number(match[1]) : Number(match[1]) > 0 ? 28 : 0;
}

export function assessPrePurchase(quote: Quote, evidence?: Evidence) {
  const missing: string[] = [];
  const reach = evidence?.reach, clicks = evidence?.clicks, signups = evidence?.signups;
  const samples = { reach: reach ?? null, clicks: clicks ?? null, signups: signups ?? null };
  const result = { samples, missing, horizonDays: null as number | null, sessions: null as [number, number] | null,
    registrations: null as [number, number] | null, costPerRegistration: null as { currency: string; lowCents: number; highCents: number | null } | null };
  if (quote.blocked) return { ...result, state: "blocked" as const };
  if (quote.conflict || evidence && evidence.quoteProof !== quote.quoteProof)
    return { ...result, samples: null, state: "conflict" as const, missing: ["quote-binding"] };
  if (!quote.fit) missing.push("target-binding");
  if (!quote.audienceVerified) missing.push("audience-market-quality");
  if (!reach?.impressions) missing.push("slot-impressions");
  if (!clicks?.impressions || !clicks.clicks) missing.push("comparable-clicks");
  if (!signups?.sessions) missing.push("same-session-signups");
  if (!quote.currency) missing.push("currency");
  if (!quote.totalCents) missing.push("all-in-fee");
  const term = durationDays(quote.duration);
  const duration = evidence?.durationDays ?? term;
  if (!duration || !quote.duration) missing.push("contract-duration");
  if (evidence?.durationDays && term !== null && Math.min(term, 28) !== Math.min(evidence.durationDays, 28))
    missing.push("contract-duration-conflict");
  const observedDay = quote.observedAt ? la.format(new Date(quote.observedAt)) : null;
  const inputs = [reach, clicks, signups].filter(s => !!s);
  const horizon = duration ? Math.min(28, duration) : 28;
  if (inputs.some(s => !validRange(s) || !observedDay || s.end >= observedDay ||
      s.end !== shiftDay(s.start, horizon - 1))) missing.push("closed-window");
  if (inputs.some(s => s.market !== quote.market || sourceFamily(s.placement) !== quote.publisher ||
      s.slot !== inputs[0].slot) || reach && reach.placement !== quote.sourceUrl ||
      clicks && clicks.target !== quote.target || signups && signups.target !== quote.target)
    missing.push("placement-market-match");
  if (clicks && signups && (clicks.placement !== signups.placement || clicks.start !== signups.start ||
      clicks.end !== signups.end)) missing.push("matched-session-cohort");
  if (new Set(inputs.map(s => s.sourceSha256)).size !== inputs.length) missing.push("independent-sources");
  if (clicks && clicks.clicks > clicks.impressions || signups && signups.registeredSessions > signups.sessions ||
      clicks && signups && signups.sessions > clicks.clicks) missing.push("inconsistent-counts");
  const invalid = missing.some(k => ["contract-duration-conflict", "closed-window", "placement-market-match",
    "matched-session-cohort", "independent-sources", "inconsistent-counts"].includes(k));
  if (invalid || !reach?.impressions || !clicks?.clicks || !signups?.sessions || !quote.fit || !quote.audienceVerified ||
      !duration || !quote.duration) {
    return { ...result, state: invalid ? "conflict" as const : "unknown" as const };
  }
  const clickRate = bounds(clicks.clicks, clicks.impressions);
  const sessionRate = bounds(signups.sessions, clicks.clicks);
  const registrationRate = bounds(signups.registeredSessions, signups.sessions);
  const sessions: [number, number] = [
    Math.floor(reach.impressions * clickRate[0] * sessionRate[0]),
    Math.ceil(reach.impressions * clickRate[1] * sessionRate[1]),
  ];
  const registrations: [number, number] = [
    Math.floor(sessions[0] * registrationRate[0]), Math.ceil(sessions[1] * registrationRate[1]),
  ];
  const costPerRegistration = quote.currency && quote.totalCents && registrations[1] > 0
    ? { currency: quote.currency, lowCents: Math.floor(quote.totalCents / registrations[1]),
      highCents: registrations[0] ? Math.ceil(quote.totalCents / registrations[0]) : null } : null;
  return { ...result, state: "estimated" as const, horizonDays: horizon, sessions, registrations,
    costPerRegistration, rates: { clickRate, sessionRate, registrationRate } };
}
