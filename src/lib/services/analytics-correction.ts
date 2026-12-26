import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { analyticsCorrectionSchema, analyticsHash, prepareAnalyticsCorrection, AnalyticsCorrectionConflict } from "../analytics-correction";
import { analyticsStorageKind } from "../seo-analytics";
import { clusterDomainForProperty } from "../seo-cluster-sites";
import { propertyToday } from "../seo-date-range";
import { readExactAnalytics, readExactAudit, writeExactAnalytics, writeExactAudit } from "./analytics-json-storage";
export async function correctAnalytics(input: unknown) {
  const command = analyticsCorrectionSchema.parse(input), requestHash = analyticsHash(command);
  const dailyControl = command.action === "reconcile_native_page_control" || command.action === "create_native_zero_page_day";
  const nativeHistory = command.action === "reobserve_native_pages" || dailyControl;
  return prisma.$transaction(async tx => {
    const replay = nativeHistory ? await readExactAudit(tx, command.requestId)
      : await tx.seoWorkflowEvent.findUnique({ where: { requestId: command.requestId } });
    if (replay) {
      if (replay.requestHash !== requestHash || replay.kind !== "analytics-correction") throw new AnalyticsCorrectionConflict("request_id_reused");
      return { stored: false, replay: true, audit: replay };
    }
    const keyed = command.action === "revise_gsc_quality" || command.action === "reconcile_native_page_control" || command.action === "create_native_zero_page_day";
    const kind = keyed ? command.kind : analyticsStorageKind(command.observation.kind, command.observation.country, clusterDomainForProperty(command.observation.property));
    const date = keyed ? command.date : command.observation.date;
    if (date >= propertyToday() || "observation" in command && Date.parse(command.observation.observedAt) > Date.now() + 300000) throw new Error("Invalid correction date");
    // Serialize corrections with ordinary SQL imports against the same archive row.
    await tx.$queryRaw`SELECT "kind" FROM "SeoAnalyticsDay" WHERE "kind"=${kind} AND "date"=${date} FOR UPDATE`;
    const before = nativeHistory ? await readExactAnalytics(tx, kind, date)
      : await tx.seoAnalyticsDay.findUnique({ where: { kind_date: { kind, date } } });
    const after = prepareAnalyticsCorrection(command, before);
    const beforeState = before ? { complete: before.complete, observedAt: before.observedAt.toISOString(), payloadHash: analyticsHash(before.payload),
      ...(nativeHistory ? { payload: structuredClone(before.payload) } : {}) } : null;
    const priorControl = nativeHistory
      ? structuredClone((before?.payload as { pageControl?: unknown })?.pageControl ?? null) : null;
    if (nativeHistory) {
      const count = await writeExactAnalytics(tx, after, command.action === "create_native_zero_page_day");
      if (count !== 1) throw new AnalyticsCorrectionConflict("archive_already_exists");
    } else if (command.action === "create_missing_ga4") {
      const result = await tx.seoAnalyticsDay.createMany({ data: [{ ...after, payload: after.payload as Prisma.InputJsonValue }], skipDuplicates: true });
      if (result.count !== 1) throw new AnalyticsCorrectionConflict("archive_already_exists");
    } else {
      await tx.seoAnalyticsDay.update({ where: { kind_date: { kind, date } }, data: { complete: after.complete, observedAt: after.observedAt, payload: after.payload as Prisma.InputJsonValue } });
    }
    const recordKey = `analytics-correction:${kind}:${date}`;
    const previous = await tx.seoWorkflowEvent.findFirst({ where: { recordKey }, orderBy: { version: "desc" } });
    const event = { requestId: command.requestId, requestHash, recordKey, kind: "analytics-correction", version: (previous?.version ?? 0) + 1,
      payload: { action: command.action, reason: command.reason, evidenceHash: command.evidenceHash, actor: "authenticated-import-token", before: beforeState,
        after: { complete: after.complete, observedAt: after.observedAt.toISOString(), payloadHash: analyticsHash(after.payload),
          ...(nativeHistory ? { payload: after.payload } : {}) },
        ...(nativeHistory ? { reconciliation: {
          priorControl,
          nativeControl: (after.payload as { pageControl?: unknown }).pageControl ?? null,
          originalRowsUnchanged: true, originalPayloadRetained: true,
          status: analyticsHash(priorControl) === analyticsHash((after.payload as { pageControl?: unknown }).pageControl ?? null)
            ? "matching-control" : command.action === "create_native_zero_page_day" ? "native-zero-control-created"
              : command.action === "reconcile_native_page_control" ? "native-control-reconciled" : "native-control-reobserved",
        } } : {}),
        ...(dailyControl ? { nativeDailyControl: command.control,
          rowObservation: { source: ((beforeState?.payload ?? after.payload) as { source: string }).source,
            observedAt: ((beforeState?.payload ?? after.payload) as { observedAt: string }).observedAt,
            freshness: command.action === "create_native_zero_page_day" ? "native-zero-date-control" : "original-observation-preserved" } } : {}),
        correctedAt: new Date().toISOString() } as Prisma.InputJsonValue };
    const audit = nativeHistory ? await writeExactAudit(tx, event) : await tx.seoWorkflowEvent.create({ data: event });
    return { stored: true, replay: false, audit };
  });
}
