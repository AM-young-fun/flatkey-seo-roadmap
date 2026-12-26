import { prisma } from "../prisma";
import { analyticsCorrectionSchema, analyticsHash, AnalyticsCorrectionConflict } from "../analytics-correction";
import { nativeJsonRepairSchema, prepareNativeJsonRepair } from "../native-json-repair";
import { readExactAnalytics, readExactAudit, writeExactAnalytics, writeExactAudit } from "./analytics-json-storage";
export async function restoreNativeJsonPrecision(input: unknown) {
  const command = nativeJsonRepairSchema.parse(input), requestHash = analyticsHash(command);
  return prisma.$transaction(async tx => {
    const replay = await readExactAudit(tx, command.requestId);
    if (replay) {
      if (replay.requestHash !== requestHash || replay.kind !== "analytics-json-precision-repair") throw new AnalyticsCorrectionConflict("request_id_reused");
      return { stored: false, replay: true, audit: replay };
    }
    const raw = analyticsCorrectionSchema.parse(JSON.parse(command.originalCommandJson));
    if (raw.action !== "reconcile_native_page_control") throw new AnalyticsCorrectionConflict("native_json_restore_conflict");
    await tx.$queryRaw`SELECT kind FROM "SeoAnalyticsDay" WHERE kind=${raw.kind} AND date=${raw.date} FOR UPDATE`;
    const saved = await readExactAnalytics(tx, raw.kind, raw.date), audit = await readExactAudit(tx, raw.requestId);
    const prepared = prepareNativeJsonRepair(command, saved, audit);
    if (await writeExactAnalytics(tx, prepared.after, false) !== 1) throw new AnalyticsCorrectionConflict("archive_changed");
    const recordKey = `analytics-correction:${prepared.after.kind}:${prepared.after.date}`;
    const previous = await tx.seoWorkflowEvent.findFirst({ where: { recordKey }, orderBy: { version: "desc" } });
    const event = await writeExactAudit(tx, { requestId: command.requestId, requestHash, recordKey, kind: "analytics-json-precision-repair", version: (previous?.version ?? 0) + 1,
      payload: { action: command.action, reason: command.reason, evidenceHash: command.evidenceHash,
        originalAudit: { requestId: audit!.requestId, requestHash: audit!.requestHash, payloadHash: analyticsHash(audit!.payload) },
        originalCommandJson: command.originalCommandJson, originalBeforeJson: command.originalBeforeJson,
        before: { payload: saved!.payload, payloadHash: analyticsHash(saved!.payload) },
        after: { payload: prepared.after.payload, payloadHash: analyticsHash(prepared.after.payload) },
        originalRowsRestored: true, rowObservationPreserved: true, originalAuditRetained: true, restoredAt: new Date().toISOString() } });
    return { stored: true, replay: false, audit: event };
  });
}
