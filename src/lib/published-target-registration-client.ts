import { publishedTargetRegistrationSchema, type PublishedTargetRegistrationCommand } from "./published-target-registration";

const endpoint = "/api/keywords/published-target-registration";
const identityKeys = ["siteDomain", "keyword", "country", "language", "pageUrl", "topicId", "cmsId"] as const;
const changeKeys = ["keyword", "country", "language", "pageUrl", "topicId"] as const;

type TargetIdentity = Record<(typeof identityKeys)[number], string>;
export type PublishedTargetRegistrationBatch = Pick<PublishedTargetRegistrationCommand, "kind" | "requestId" | "rows">;

export const publishedTargetRegistrationActions = {
  create_keyword: "新增原词及站点关联",
  add_site_member: "新增站点关联",
  promote_research: "核定研究词",
  reuse_formal: "沿用已登记原词",
} as const;

export type PublishedTargetRegistrationResult = {
  status: "PREVIEW" | "APPLIED";
  requestId: string;
  stateHash: string;
  changes: (Pick<TargetIdentity, (typeof changeKeys)[number]> & {
    keywordId: string | null;
    action: keyof typeof publishedTargetRegistrationActions;
  })[];
  targets: (TargetIdentity & { keywordId: string | null })[];
  readbackVerified: boolean;
  replay?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const isStateHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);

export function parsePublishedTargetRegistration(value: unknown): PublishedTargetRegistrationBatch {
  const parsed = publishedTargetRegistrationSchema.safeParse(isRecord(value)
    ? { ...value, action: "preview", expectedStateHash: undefined }
    : value);
  if (!parsed.success) throw Error(parsed.error.issues.map(issue => issue.message).slice(0, 3).join("；"));
  const { kind, requestId, rows } = parsed.data;
  return { kind, requestId, rows };
}

function matchesRows(
  actual: unknown[],
  expected: PublishedTargetRegistrationBatch["rows"],
  keys: readonly (keyof TargetIdentity)[],
) {
  const rowKey = (row: Record<string, unknown>) => JSON.stringify(keys.map(key => row[key]));
  const remaining = new Set(expected.map(rowKey));
  return actual.length === expected.length && remaining.size === expected.length
    && actual.every(row => isRecord(row) && remaining.delete(rowKey(row)));
}

export class PublishedTargetRegistrationError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

export async function submitPublishedTargetRegistration(
  batch: PublishedTargetRegistrationBatch,
  preview: PublishedTargetRegistrationResult | null,
  send: typeof fetch = fetch,
): Promise<PublishedTargetRegistrationResult> {
  const action = preview ? "apply" : "preview";
  if (preview && (preview.status !== "PREVIEW" || preview.requestId !== batch.requestId
    || !isStateHash(preview.stateHash) || !matchesRows(preview.targets, batch.rows, identityKeys))) {
    throw Error("预览与当前文件不一致，请重新预览");
  }
  const response = await send(endpoint, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...batch, action, ...(preview && { expectedStateHash: preview.stateHash }) }),
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new PublishedTargetRegistrationError(
      isRecord(result) && isText(result.message) ? result.message : `登记请求失败（${response.status}）`,
      isRecord(result) && typeof result.code === "string" ? result.code : undefined,
    );
  }
  if (!isRecord(result) || result.requestId !== batch.requestId
    || result.status !== (action === "apply" ? "APPLIED" : "PREVIEW")
    || result.readbackVerified !== (action === "apply") || !isStateHash(result.stateHash)
    || !Array.isArray(result.targets) || !matchesRows(result.targets, batch.rows, identityKeys)
    || !result.targets.every(target => isText(target.keywordId) || (action === "preview" && target.keywordId === null))
    || !Array.isArray(result.changes) || !matchesRows(result.changes, batch.rows, changeKeys)
    || !result.changes.every(change => typeof change.action === "string" && Object.hasOwn(publishedTargetRegistrationActions, change.action))) {
    throw Error(action === "apply" ? "未取得完整读回回执，请保留原文件和预览，重试同一批次" : "预览回执与原文件不一致，请核对后重试");
  }
  return result as PublishedTargetRegistrationResult;
}
