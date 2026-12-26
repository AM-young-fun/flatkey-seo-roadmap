import { z } from "zod";
import { reportDayStart } from "./seo-report-time.cjs";
import { analyticsHash } from "./analytics-correction";

const count = z.number().int().nonnegative().safe(), digest = z.string().regex(/^[a-f0-9]{64}$/);
const properties = { "rackrate.org": "558899190", "modelfit.cc": "558978062" } as const;
const next = (date: string) => new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
export const alignedNativeSessionSchema = z.strictObject({
  site: z.enum(["rackrate.org", "modelfit.cc"]), property: z.string(), date: z.iso.date(),
  sourceTimezone: z.literal("Asia/Shanghai"), reportingZone: z.literal("America/Los_Angeles"),
  intervalStart: z.iso.datetime(), intervalEnd: z.iso.datetime(), observedAt: z.iso.datetime(),
  method: z.literal("source_hour_filter_scalar"), source: z.literal("browser-export"),
  sourceUrl: z.url(), sourceCsvSha256: digest, manifestHash: digest,
  sessions: count, nativeTotal: count, nativeRows: z.tuple([z.tuple([z.literal("Organic Search"), count])]),
  quality: z.strictObject({ availablePercent: z.literal(100), sampled: z.literal(false), thresholded: z.literal(false), truncated: z.literal(false) }),
}).superRefine((r, ctx) => {
  const fail = () => ctx.addIssue({ code: "custom", message: "invalid_aligned_native_scope" });
  const end = next(r.date), compact = r.date.replaceAll("-", ""), after = end.replaceAll("-", "");
  if (r.property !== properties[r.site] || r.intervalStart !== reportDayStart(r.date) || r.intervalEnd !== reportDayStart(end)
    || Date.parse(r.observedAt) < Date.parse(r.intervalEnd) || r.sessions !== r.nativeTotal || r.sessions !== r.nativeRows[0][1]) { fail(); return; }
  // These registered Shanghai properties are sixteen hours ahead of LA during
  // the original recovery window. Refuse DST dates instead of relabeling them.
  const hours = (Date.parse(r.date + "T16:00:00+08:00") - Date.parse(reportDayStart(r.date))) / 3600000;
  if (hours !== 0 || (Date.parse(r.intervalEnd) - Date.parse(r.intervalStart)) !== 86400000) { fail(); return; }
  const u = new URL(r.sourceUrl), outer = new URLSearchParams(u.hash.split("?")[1]);
  const q = new Map((outer.get("params") ?? "").split("&").map(s => [s.slice(0, s.indexOf("=")), s.slice(s.indexOf("=") + 1)]));
  if (u.origin !== "https://analytics.google.com" || !u.hash.startsWith("#/a248149353p" + r.property + "/reports/explorer?")
    || outer.get("r") !== "lifecycle-traffic-acquisition-v2" || q.get("_u.date00") !== compact || q.get("_u.date01") !== after
    || q.get("_u.comparisonOption") !== "disabled" || q.get("_r.explorerCard..seldim") !== '["sessionPrimaryChannelGroup"]') { fail(); return; }
  try {
    const filters = JSON.parse(q.get("_r..dataFilters") ?? "null");
    const host = r.site.replaceAll(".", "[.]");
    const expected = { eventName: "^session_start$", hostname: "^(" + host + "|www[.]" + host + ")$",
      dateHour: "^(" + compact + "(1[6-9]|2[0-3])|" + after + "(0[0-9]|1[0-5]))$", sessionDefaultChannelGrouping: "^Organic Search$" };
    if (!Array.isArray(filters) || filters.length !== 4 || !Object.entries(expected).every(([key, value]) => filters.some(f =>
      f.fieldName === key && f.type === 1 && f.evaluationType === 2 && f.complement === false && f.isCaseSensitive === true
      && JSON.stringify(f.expressionList) === JSON.stringify([value])))) fail();
  } catch { fail(); }
});
export type AlignedNativeSession = z.infer<typeof alignedNativeSessionSchema>;
export const alignedSessionKey = (r: Pick<AlignedNativeSession, "site" | "date">) => `analytics-aligned-session:${r.site}:${r.date}`;
export const alignedSessionBatchSchema = z.strictObject({
  requestId: z.string().regex(/^aligned-session-batch:[a-f0-9]{64}$/),
  observations: z.array(z.strictObject({ expectedVersion: count, observation: alignedNativeSessionSchema })).min(1).max(56),
}).refine(b => new Set(b.observations.map(r => alignedSessionKey(r.observation))).size === b.observations.length);
export function checkAlignedSessionVersion(expected: number, previous: { version: number; observation: AlignedNativeSession } | null) {
  if ((previous?.version ?? 0) !== expected) throw new Error("aligned_session_conflict");
}
export const alignedSessionHash = (r: AlignedNativeSession) => analyticsHash(r);
