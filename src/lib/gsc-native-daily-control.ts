import { z } from "zod";

const count = z.number().int().nonnegative().safe(), hash = z.string().regex(/^[a-f0-9]{64}$/);
export const nativeDailyControlSchema = z.strictObject({
  kind: z.literal("gsc-native-daily-control-v1"), manifestHash: hash, workbookHash: hash,
  finalityHash: hash, finalThrough: z.iso.date(), property: z.string(), country: z.enum(["US", "ES", "BR", "JP"]).optional(),
  sourceUrl: z.url(), spreadsheetUrl: z.url(), start: z.iso.date(), end: z.iso.date(), exportedAt: z.iso.datetime(), verifiedAt: z.iso.datetime(),
  totals: z.strictObject({ clicks: count, impressions: count, aggregation: z.literal("byPage") }),
  daily: z.array(z.strictObject({ date: z.iso.date(), clicks: count, impressions: count })).min(1).max(28),
});
export const nativeControlVerificationSchema = z.strictObject({
  requestId: z.string().regex(/^analytics-correction:[a-zA-Z0-9:_-]{8,160}$/),
  proofHash: hash, originalPayloadHash: hash, verifiedAt: z.iso.datetime(),
});
export type NativeDailyControl = z.infer<typeof nativeDailyControlSchema>;
export function nativeControlDay(proof: NativeDailyControl, scope: { property: string; country?: string; date: string }) {
  const u = new URL(proof.sourceUrl), q = u.searchParams, sheet = new URL(proof.spreadsheetUrl);
  const allowed = new Set(["resource_id", "start_date", "end_date", "page", "country", "breakdown", "metrics", "type"]);
  const countries: { [key: string]: string } = { US: "usa", ES: "esp", BR: "bra", JP: "jpn" };
  const n = (Date.parse(proof.end) - Date.parse(proof.start)) / 86400000 + 1;
  const laDate = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(at));
  if (proof.property !== scope.property || proof.country !== scope.country || !Number.isInteger(n) || n < 1 || n > 28
      || proof.daily.length !== n || proof.end > proof.finalThrough || scope.date < proof.start || scope.date > proof.end
      || Date.parse(proof.exportedAt) > Date.parse(proof.verifiedAt) || laDate(proof.exportedAt) <= proof.end
      || Date.parse(proof.verifiedAt) > Date.now() + 300000
      || u.origin !== "https://search.google.com" || u.pathname !== "/search-console/performance/search-analytics"
      || u.username || u.password || u.port || u.hash
      || [...q.keys()].some(key => !allowed.has(key) || q.getAll(key).length !== 1)
      || q.get("resource_id") !== scope.property || q.get("start_date") !== proof.start.replaceAll("-", "")
      || q.get("end_date") !== proof.end.replaceAll("-", "") || q.get("page") !== "~.*"
      || (q.get("country") ?? null) !== (scope.country ? countries[scope.country] : null)
      || q.has("type") && q.get("type") !== "web"
      || sheet.protocol !== "https:" || sheet.hostname !== "docs.google.com" || sheet.username || sheet.password || sheet.port
      || !/^\/spreadsheets\/d\/[A-Za-z0-9_-]+\//.test(sheet.pathname)) throw new Error("invalid_native_daily_control");
  let clicks = 0, impressions = 0;
  for (const [index, row] of proof.daily.entries()) {
    const date = new Date(Date.parse(proof.start) + index * 86400000).toISOString().slice(0, 10);
    if (row.date !== date) throw new Error("invalid_native_daily_control");
    clicks += row.clicks; impressions += row.impressions;
  }
  if (!Number.isSafeInteger(clicks) || !Number.isSafeInteger(impressions)
      || clicks !== proof.totals.clicks || impressions !== proof.totals.impressions) throw new Error("invalid_native_daily_control");
  return proof.daily.find(row => row.date === scope.date)!;
}
