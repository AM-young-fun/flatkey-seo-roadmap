import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { alignedNativeSessionSchema, alignedSessionBatchSchema, alignedSessionKey, checkAlignedSessionVersion, type AlignedNativeSession } from "../aligned-native-sessions";
import { analyticsHash } from "../analytics-correction";

const kind = "analytics-aligned-session";
export async function readAlignedNativeSessions(site: string, start: string, end: string) {
  const count = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const keys = Array.from({ length: count }, (_, i) => alignedSessionKey({ site: site as AlignedNativeSession["site"], date: new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10) }));
  const events = await prisma.seoWorkflowEvent.findMany({ where: { kind, recordKey: { in: keys } }, orderBy: { version: "desc" } });
  const seen = new Set<string>();
  return events.flatMap(event => {
    if (seen.has(event.recordKey)) return []; seen.add(event.recordKey);
    const observation = alignedNativeSessionSchema.parse((event.payload as { observation: unknown }).observation);
    return [{ observation, version: event.version, hash: analyticsHash(observation), requestId: event.requestId }];
  });
}
export async function recordAlignedNativeSessions(input: unknown) {
  const command = alignedSessionBatchSchema.parse(input), requestHash = analyticsHash(command);
  if (command.observations.some(({ observation: r }) => Date.parse(r.observedAt) > Date.now() + 300000)) throw new Error("invalid_aligned_native_date");
  return prisma.$transaction(async tx => {
    const prior = await tx.seoWorkflowEvent.findUnique({ where: { requestId: command.requestId } });
    if (prior) {
      if (prior.kind !== "analytics-aligned-session-batch" || prior.requestHash !== requestHash) throw new Error("aligned_session_conflict");
      return { stored: false, replay: true, requestId: command.requestId };
    }
    for (const [i, row] of command.observations.entries()) {
      const recordKey = alignedSessionKey(row.observation);
      const previous = await tx.seoWorkflowEvent.findFirst({ where: { kind, recordKey }, orderBy: { version: "desc" } });
      checkAlignedSessionVersion(row.expectedVersion, previous ? { version: previous.version, observation: alignedNativeSessionSchema.parse((previous.payload as { observation: unknown }).observation) } : null);
      await tx.seoWorkflowEvent.create({ data: { requestId: command.requestId + ":" + i, requestHash: analyticsHash(row), recordKey, kind,
        version: row.expectedVersion + 1, payload: { observation: row.observation, previousHash: previous ? analyticsHash(previous.payload) : null } as Prisma.InputJsonValue } });
    }
    await tx.seoWorkflowEvent.create({ data: { requestId: command.requestId, requestHash, recordKey: "analytics-aligned-session-batch:" + requestHash,
      kind: "analytics-aligned-session-batch", version: 1, payload: { observations: command.observations.length } } });
    return { stored: true, replay: false, requestId: command.requestId, observations: command.observations.length };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
}
