import { correctAnalytics } from "@/lib/services/analytics-correction";
import { analyticsHash, AnalyticsCorrectionConflict, assertAnalyticsImportQuality } from "@/lib/analytics-correction";
import { authenticateImportToken } from "@/lib/services/import-tokens";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { analyticsObservationSchema, analyticsStorageKind, type AnalyticsObservation } from "@/lib/seo-analytics";
import { propertyToday } from "@/lib/seo-date-range";
import { CLUSTER_SITES, clusterDomainForProperty, siteReportToday } from "@/lib/seo-cluster-sites";
import { GROWTH_COUNTRIES } from "@/lib/seo-growth-markets";
import { readExactAnalytics, readExactAudit } from "@/lib/services/analytics-json-storage";
import { restoreNativeJsonPrecision } from "@/lib/services/native-json-repair";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function POST(request: Request) {
  if (!await authenticateImportToken(request)) {
    return Response.json({ message: "需要采集凭据" }, { status: 401, headers });
  }
  if (request.headers.get("origin")) return Response.json({ message: "仅接受服务器采集请求" }, { status: 403, headers });
  const reader = request.body?.getReader();
  if (!reader) return Response.json({ message: "报表为空" }, { status: 400, headers });
  let length = 0;
  const chunks: Buffer[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4_000_000) {
        await reader.cancel();
        return Response.json({ message: "单日报表超过大小限制" }, { status: 413, headers });
      }
      chunks.push(Buffer.from(value));
    }
    const input: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (input && typeof input === "object" && "action" in input && input.action === "restore_native_json_precision")
      return Response.json(await restoreNativeJsonPrecision(input), { headers });
    if (input && typeof input === "object" && "action" in input) return Response.json(await correctAnalytics(input), { headers });
    if (input && typeof input === "object" && "kind" in input && input.kind === "flatkey-keywords-v1") {
      const {importKeywordDay} = await import("@/lib/services/keyword-day-import");
      return await importKeywordDay(input, headers);
    }
    const batch = Array.isArray(input);
    const inputs: unknown[] = batch ? input : [input];
    if (inputs.length < 1 || inputs.length > 100) throw new Error("日期无效");
    const latest = new Map<string, { kind: string; row: AnalyticsObservation }>();
    for (const entry of inputs) {
      const row = analyticsObservationSchema.parse(entry);
      assertAnalyticsImportQuality(row);
      const site = clusterDomainForProperty(row.property);
      const today = row.kind === "ga4-site" || row.kind === "ga4-pages" ? siteReportToday(site) : propertyToday();
      if (row.date >= today || Date.parse(row.observedAt) > Date.now() + 300000) throw new Error("日期无效");
      const kind = analyticsStorageKind(row.kind, row.country, site);
      const key = `${kind}:${row.date}`;
      const saved = latest.get(key)?.row;
      const losesRegistrationEvidence = saved?.kind === "ga4-site" && saved.registrationEvidence && row.kind === "ga4-site" && !row.registrationEvidence;
      const correctsLegacyZero = saved?.kind === "ga4-site" && row.kind === "ga4-site" && saved.source === "google-api" && row.source === "google-api"
        && saved.property === "541304395" && row.hostScope === "production-hosts-v1" && saved.registrations === 0 && !saved.registrationEvidence
        && row.registrationEvidence === "missing_daily_row" && Date.parse(row.observedAt) > Date.parse(saved.observedAt);
      if (!losesRegistrationEvidence && (!saved || correctsLegacyZero || row.complete && !saved.complete || row.complete === saved.complete && Date.parse(row.observedAt) > Date.parse(saved.observedAt))) {
        latest.set(key, { kind, row });
      }
    }
    const records = [...latest.values()].map(({ kind, row }) => ({
      kind, date: row.date, observedAt: new Date(row.observedAt), complete: row.complete, payload: row,
    }));
    if (request.headers.get("if-none-match") === "*") {
      const {count} = await prisma.seoAnalyticsDay.createMany({ data: records.map(r=>({...r,payload:r.payload as Prisma.InputJsonValue})), skipDuplicates:true });
      return Response.json({stored:count,received:records.length},{headers});
    }
    const stored = await prisma.$executeRaw`
      INSERT INTO "SeoAnalyticsDay" ("kind", "date", "observedAt", "complete", "payload")
      SELECT item."kind", item."date", item."observedAt" AT TIME ZONE 'UTC', item."complete", item."payload"
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb)
        AS item("kind" text, "date" text, "observedAt" timestamptz, "complete" boolean, "payload" jsonb)
      ORDER BY item."kind", item."date"
      ON CONFLICT ("kind", "date") DO UPDATE SET
        "observedAt" = EXCLUDED."observedAt", "complete" = EXCLUDED."complete", "payload" = EXCLUDED."payload"
      WHERE NOT ("SeoAnalyticsDay"."payload"->>'registrationEvidence' IS NOT DISTINCT FROM 'single_day_scalar'
          AND EXCLUDED."payload"->>'registrationEvidence' IS DISTINCT FROM 'single_day_scalar')
        AND ("SeoAnalyticsDay"."payload"->>'registrationEvidence' IS NULL
          OR EXCLUDED."payload"->>'registrationEvidence' IS NOT NULL)
        AND "SeoAnalyticsDay"."payload"->'nativeControlVerification' IS NULL
        AND "SeoAnalyticsDay"."payload"->'nativeLandingProof' IS NULL
        AND ((EXCLUDED."payload"->>'hostScope' = 'production-hosts-v1'
          AND "SeoAnalyticsDay"."payload"->>'hostScope' IS DISTINCT FROM 'production-hosts-v1'
          AND EXCLUDED."observedAt" > "SeoAnalyticsDay"."observedAt")
        OR (EXCLUDED."kind" LIKE 'ga4-site%' AND EXCLUDED."payload"->>'property' = '541304395'
          AND EXCLUDED."payload"->>'hostScope' = 'production-hosts-v1'
          AND EXCLUDED."payload"->>'source' = 'google-api'
          AND "SeoAnalyticsDay"."payload"->>'source' = 'google-api'
          AND "SeoAnalyticsDay"."payload"->>'registrations' = '0'
          AND "SeoAnalyticsDay"."payload"->>'registrationEvidence' IS DISTINCT FROM 'reported_daily_row'
          AND EXCLUDED."payload"->>'registrationEvidence' = 'missing_daily_row'
          AND EXCLUDED."payload"->>'registrations' IS NULL
          AND EXCLUDED."observedAt" > "SeoAnalyticsDay"."observedAt")
        OR (("SeoAnalyticsDay"."payload"->>'hostScope' IS DISTINCT FROM 'production-hosts-v1'
          OR EXCLUDED."payload"->>'hostScope' = 'production-hosts-v1') AND ((EXCLUDED."complete" AND NOT "SeoAnalyticsDay"."complete")
        OR (EXCLUDED."complete" = "SeoAnalyticsDay"."complete" AND EXCLUDED."observedAt" > "SeoAnalyticsDay"."observedAt")
        OR (EXCLUDED."kind" LIKE 'ga4-pages%' AND EXCLUDED."observedAt" > "SeoAnalyticsDay"."observedAt"
          AND EXCLUDED."payload"->>'hostnameDimension' = 'hostName'
          AND "SeoAnalyticsDay"."payload"->>'hostnameDimension' IS DISTINCT FROM 'hostName'))))
    `;
    if (batch) return Response.json({ stored, received: records.length }, { headers });
    const row = records[0].payload;
    return Response.json({ stored: Boolean(stored), date: row.date, kind: row.kind }, { headers });
  } catch (error) {
    if (error instanceof AnalyticsCorrectionConflict || error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return Response.json({ message: error instanceof AnalyticsCorrectionConflict ? error.message : "correction_conflict" }, { status: 409, headers });
    const bad = error instanceof SyntaxError || error instanceof Error && (error.name === "ZodError" || ["日期无效", "browser_page_completeness_unverified", "native_control_requires_correction", "invalid_native_daily_control", "invalid_native_landing_proof"].includes(error.message));
    return Response.json({ message: bad ? "报表日期或字段无效" : "归档失败" }, { status: bad ? 400 : 503, headers });
  }
}

export async function GET(request: Request) {
  if (!await authenticateImportToken(request) || request.headers.get("origin")) {
    return Response.json({ message: "需要采集凭据" }, { status: 401, headers });
  }
  const params = new URL(request.url).searchParams;
  if (params.get("requestId")) {
    const audit = params.get("projection") === "exact-json" ? await readExactAudit(prisma, params.get("requestId")!)
      : await prisma.seoWorkflowEvent.findUnique({ where: { requestId: params.get("requestId")! } });
    return Response.json({ audit: audit && ["analytics-correction", "analytics-json-precision-repair"].includes(audit.kind) ? audit : null }, { headers });
  }
  const start = params.get("start") ?? "";
  const end = params.get("end") ?? "";
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || !Number.isInteger(days) || days < 0 || days > 90) {
    return Response.json({ message: "日期范围无效" }, { status: 400, headers });
  }
  const kind = params.get("kind");
  if (params.get("projection") === "exact-json") {
    if (!kind || !/^gsc-pages(?::(?:US|JP|ES|BR))?(?::(?:rackrate\.org|modelfit\.cc|mochichatbot\.com|jev-llm\.com|rougecue\.org))?$/.test(kind) || start !== end)
      return Response.json({ error: "invalid_scope" }, { status: 400, headers });
    const row = await readExactAnalytics(prisma, kind, start);
    return Response.json({ rows: row ? [row] : [] }, { headers });
  }
  if (params.get("projection")==="evidence-hashes") {
    if (!kind || !/^(ga4-site|ga4-pages|gsc-site|gsc-pages|gsc-page-queries)(:[A-Z]{2})?(:[a-z0-9.-]+)?$/.test(kind) || days>27)
      return Response.json({error:"invalid_scope"},{status:400,headers});
    const records=await prisma.seoAnalyticsDay.findMany({
      where:{kind,date:{gte:start,lte:end}},select:{date:true,complete:true,payload:true},
    });
    return Response.json({rows:records.map(r=>({kind,date:r.date,complete:r.complete,hash:analyticsHash(r.payload)}))},{headers});
  }
  const siteMetrics = params.get("projection") === "site-metrics";
  const allowedSiteMetricKinds = new Set([undefined, ...CLUSTER_SITES.map(site => site.domain)].flatMap(site =>
    (["ga4-site", "gsc-site"] as const).flatMap(metric => (["all", ...GROWTH_COUNTRIES] as const).map(country => analyticsStorageKind(metric, country, site)))));
  if (siteMetrics && (!kind || !allowedSiteMetricKinds.has(kind))) {
    return Response.json({ message: "指标投影仅支持明确的站点指标范围" }, { status: 400, headers });
  }
  if (kind === "flatkey-keywords-v1" && start === end) {
    const {readKeywordDay} = await import("@/lib/services/keyword-day-import");
    return Response.json({rows: await readKeywordDay(start)}, {headers});
  }
  const rows = await prisma.seoAnalyticsDay.findMany({
    where: { date: { gte: start, lte: end }, ...(kind ? { kind } : {}) },
    select: { kind: true, date: true, observedAt: true, complete: true, ...(kind && (start === end || siteMetrics) ? { payload: true } : {}) },
    orderBy: [{ date: "desc" }, { kind: "asc" }],
  });
  // Small metadata projection avoids transferring full 90-day query payloads.
  const hosts = await prisma.$queryRaw<Array<{ kind: string; date: string; hostnameDimension: string | null; hostScope: string | null }>>(Prisma.sql`
    SELECT kind, date, payload->>'hostnameDimension' AS "hostnameDimension", payload->>'hostScope' AS "hostScope"
    FROM "SeoAnalyticsDay" WHERE date >= ${start} AND date <= ${end} AND kind LIKE 'ga4-%'
      ${kind ? Prisma.sql`AND kind = ${kind}` : Prisma.empty}
  `);
  const byKey = new Map(hosts.map(row => [`${row.kind}:${row.date}`, { hostnameDimension: row.hostnameDimension, hostScope: row.hostScope }]));
  return Response.json({ rows: rows.map(row => ({ ...row, ...(byKey.has(`${row.kind}:${row.date}`) ? byKey.get(`${row.kind}:${row.date}`) : {}) })) }, { headers });
}
