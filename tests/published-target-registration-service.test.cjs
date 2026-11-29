const { beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const originalLoad = Module._load;
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);
const copy = value => structuredClone(value);
const siteDomain = "flatkey.ai";
const siteKey = (site, id) => `${site}:${id}`;
const assignmentKey = where => `${where.siteDomain}:${where.sourceId}:${where.rowKey}`;
let state;
let corruptAudit;
let writes;
const tx = {
  $executeRaw: async () => 1,
  $queryRaw: async () => [{ now: new Date() }],
  seoSite: { findUnique: async ({ where }) => copy(state.sites.get(where.domain) ?? null) },
  siteTopic: { findMany: async ({ where }) => copy(where.topicId.in.flatMap(id => {
    const topic = state.topics.get(siteKey(where.siteDomain, id));
    return topic ? [{ topic }] : [];
  })) },
  seoPageInventory: { findMany: async ({ where }) => copy(where.url.in.flatMap(url => state.inventory.has(url) ? [state.inventory.get(url)] : [])) },
  keyword: {
    findMany: async () => copy([...state.words.values()]),
    create: async ({ data }) => {
      const record = { ...copy(data), id: "registered-word" };
      state.words.set(record.id, record);
      writes.push("word");
      return copy(record);
    },
  },
  siteKeyword: {
    findMany: async ({ where }) => copy([...state.members.values()].filter(row => row.siteDomain === where.siteDomain && where.keywordId.in.includes(row.keywordId))),
    findUnique: async ({ where }) => {
      const { siteDomain, keywordId } = where.siteDomain_keywordId;
      const member = state.members.get(siteKey(siteDomain, keywordId));
      return member ? copy({ ...member, keyword: state.words.get(keywordId) }) : null;
    },
    create: async ({ data }) => {
      const member = { ...copy(data), active: true, candidateUrls: [], topicAssignments: [], topic: null };
      state.members.set(siteKey(data.siteDomain, data.keywordId), member);
      writes.push("member");
      return copy(member);
    },
    update: async ({ where, data }) => {
      const { siteDomain, keywordId } = where.siteDomain_keywordId;
      const member = state.members.get(siteKey(siteDomain, keywordId));
      Object.assign(member, copy(data));
      writes.push("member");
      return copy(member);
    },
  },
  siteKeywordTopic: { upsert: async ({ create }) => {
    const member = state.members.get(siteKey(create.siteDomain, create.keywordId));
    if (!member.topicAssignments.some(edge => edge.topicId === create.topicId)) {
      member.topicAssignments.push({ topicId: create.topicId });
      writes.push("edge");
    }
  } },
  keywordSourceRow: {
    findMany: async ({ where }) => copy([...state.assignments.values()].filter(row => row.siteDomain === where.siteDomain &&
      row.sourceId === where.sourceId && where.rowKey.in.includes(row.rowKey))),
    findUnique: async ({ where }) => copy(state.assignments.get(assignmentKey(where.siteDomain_sourceId_rowKey)) ?? null),
    upsert: async ({ where, create, update }) => {
      const key = assignmentKey(where.siteDomain_sourceId_rowKey);
      const existing = state.assignments.get(key);
      const row = copy(existing ? { ...existing, ...update } : create);
      state.assignments.set(key, row);
      writes.push("market");
      return copy(row);
    },
  },
  seoWorkflowRecord: { findMany: async ({ where }) => copy(state.work.filter(row => row.siteDomain === where.siteDomain
    && row.kind === where.kind && where.status.in.includes(row.status)
    && where.OR.some(condition => row.payload[condition.payload.path[0]] === condition.payload.equals))) },
  keywordCurationAudit: {
    create: async ({ data }) => { state.audits.set(data.id, copy(data)); writes.push("audit"); return copy(data); },
    findUnique: async ({ where }) => {
      const row = copy(state.audits.get(where.id) ?? null);
      if (row && corruptAudit) row.summary.receiptHash = "0".repeat(64);
      return row;
    },
  },
};
const prisma = { $transaction: async (action, options) => {
  assert.ok(["RepeatableRead", "Serializable"].includes(options.isolationLevel));
  const before = copy(state);
  const writeCount = writes.length;
  try { return await action(tx); } catch (error) { state = before; writes.splice(writeCount); throw error; }
} };
Module._load = function (id, parent, ...rest) {
  if (id === "server-only") return {};
  if (id === "@/lib/prisma") return { prisma };
  if (id.startsWith("@/")) return originalLoad.call(this, path.join(root, "src", id.slice(2)) + ".ts", parent, ...rest);
  return originalLoad.call(this, id, parent, ...rest);
};
const { registerPublishedTargets } = require("../src/lib/services/published-target-registration.ts");
const { quarterMembershipHash } = require("../src/lib/quarter-membership.ts");
const { publishedTargetRegistrationSchema } = require("../src/lib/published-target-registration.ts");
const { MARKET_ASSIGNMENT_SOURCE_ID } = require("../src/lib/keyword-market-policy.ts");
const serpResults = Array.from({ length: 10 }, (_, i) => `https://example.com/result/${i}`);
const row = { siteDomain, keyword: "anthropic api key 取得", topicId: "anthropic", country: "JP", language: "ja",
  pageUrl: "https://flatkey.ai/ja/blog/anthropic-api-key", pageVerifiedAt: "2026-11-29T10:00:00Z",
  firstPublishedAt: "2026-10-22T09:29:19+08:00", cmsId: "published-cms-id", contentSha256: "a".repeat(64),
  evidence: [{ label: "Fixture actual original and same exact market", url: "https://flatkey.ai/ja/blog/anthropic-api-key" }],
  serpResults, openedResults: serpResults.slice(0, 5) };
const previewInput = () => publishedTargetRegistrationSchema.parse({ kind: "published-target-registration", action: "preview",
  requestId: "test:published-target-001", rows: [copy(row)] });
const applyInput = (input, preview) => ({ ...input, action: "apply", expectedStateHash: preview.stateHash });
const original = new Date("2026-11-27T10:00:00Z");
beforeEach(() => {
  state = { sites: new Map([[siteDomain, { active: true }]]),
    topics: new Map([[siteKey(siteDomain, row.topicId), { id: row.topicId, text: "Anthropic API", active: true }]]),
    inventory: new Map([[row.pageUrl, { url: row.pageUrl, firstSeen: original, lastSeen: original, sourceUrl: "https://flatkey.ai/sitemap.xml" }]]),
    words: new Map(), members: new Map(), work: [], assignments: new Map(), audits: new Map() };
  writes = [];
  corruptAudit = false;
});

test("preview is read-only while an exact apply and its retry retain one durable receipt", async () => {
  const input = previewInput(), before = copy(state);
  const preview = await registerPublishedTargets(input);
  assert.deepEqual(state, before);
  assert.equal(preview.readbackVerified, false);
  assert.equal(preview.targets[0].keywordId, null);
  assert.equal(preview.changes[0].action, "create_keyword");
  const command = applyInput(input, preview), result = await registerPublishedTargets(command);
  assert.equal(result.status, "APPLIED");
  assert.equal(result.readbackVerified, true);
  assert.equal(result.stateHash, preview.stateHash);
  assert.notEqual(result.appliedStateHash, preview.stateHash);
  assert.deepEqual(writes, ["word", "member", "edge", "market", "audit"]);
  assert.equal(result.targets[0].keywordId, "registered-word");
  assert.deepEqual(state.members.get(siteKey(siteDomain, "registered-word")).targetUrls, [row.pageUrl]);
  const receipt = [...state.audits.values()][0];
  assert.deepEqual(receipt.summary.registration, input.rows);
  assert.deepEqual(await registerPublishedTargets(command), { ...result, replay: true });
  assert.equal(writes.length, 5);
  await assert.rejects(registerPublishedTargets({ ...command, rows: [{ ...row, contentSha256: "b".repeat(64) }] }),
    { code: "published_target_request_conflict", status: 409 });
});

test("CAS binds both the exact evidence and the current inventory with no writes on either mismatch", async () => {
  const input = previewInput(), preview = await registerPublishedTargets(input);
  const command = applyInput(input, preview);
  await assert.rejects(registerPublishedTargets({ ...command, rows: [{ ...row, contentSha256: "b".repeat(64) }] }),
    { code: "state_changed", status: 409 });
  state.inventory.get(row.pageUrl).lastSeen = new Date("2026-11-28T10:00:00Z");
  await assert.rejects(registerPublishedTargets(command), { code: "state_changed", status: 409 });
  assert.deepEqual(writes, []);
});

test("promotes an eligible research member while keeping the real global identity, other site, and recorded market", async () => {
  const id = "shared-keyword";
  state.words.set(id, { id, text: row.keyword, topicId: "foreign-topic", active: true });
  const shared = { siteDomain: "modelfit.cc", keywordId: id, pool: "FORMAL", topicId: "foreign-topic", active: true };
  state.members.set(siteKey("modelfit.cc", id), copy(shared));
  state.members.set(siteKey(siteDomain, id), { siteDomain, keywordId: id, topicId: "anthropic", active: true, pool: "RESEARCH",
    candidateUrls: [row.pageUrl], targetUrls: [], topicAssignments: [{ topicId: "prior-edge" }] });
  const primary = { primaryCountry: "US", language: "en", evidence: "Original authorized market identity", secondaryMarkets: [],
    reviewedAt: "2026-11-28T10:00:00Z" };
  const source = { siteDomain, sourceId: MARKET_ASSIGNMENT_SOURCE_ID, rowKey: `keyword:${id}`, snapshot: primary,
    snapshotHash: quarterMembershipHash(primary) };
  state.assignments.set(assignmentKey(source), copy(source));
  const command = previewInput();
  const preview = await registerPublishedTargets(command);
  assert.equal(preview.changes[0].action, "promote_research");
  const result = await registerPublishedTargets(applyInput(command, preview));
  assert.equal(result.targets[0].keywordId, id);
  assert.equal(state.words.get(id).topicId, "foreign-topic");
  assert.deepEqual(state.members.get(siteKey("modelfit.cc", id)), shared);
  const member = state.members.get(siteKey(siteDomain, id));
  assert.deepEqual([member.pool, member.reviewStatus, member.mappingStatus], ["FORMAL", "SOURCE_CONFIRMED", "READY"]);
  assert.deepEqual(member.topicAssignments.map(edge => edge.topicId).sort(), ["anthropic", "prior-edge"]);
  const { snapshot } = state.assignments.get(assignmentKey(source));
  assert.equal(snapshot.primaryCountry, "US");
  assert.equal(snapshot.evidence, primary.evidence);
  assert.deepEqual(snapshot.secondaryMarkets.map(item => item.country), ["JP"]);
});

test("absence, unrelated active work, archival, and another canonical cannot silently become a formal link", async () => {
  const command = previewInput();
  const inventory = state.inventory.get(row.pageUrl);
  state.inventory.clear();
  await assert.rejects(registerPublishedTargets(command), { code: "published_target_inventory_required", status: 422 });
  state.inventory.set(row.pageUrl, inventory);
  const key = siteKey(siteDomain, row.topicId), activeTopic = state.topics.get(key);
  state.topics.set(key, { ...activeTopic, text: "协作表新增目标" });
  await assert.rejects(registerPublishedTargets(command), { code: "published_target_topic_required", status: 422 });
  state.topics.set(key, activeTopic);
  state.work.push({ siteDomain, kind: "task", recordId: "already-planned", status: "ready",
    payload: { kind: "optimization", country: "JP", language: "ja", keyword: "different exact word", pageUrl: row.pageUrl } });
  await assert.rejects(registerPublishedTargets(command), { code: "published_target_task_conflict", status: 409 });
  state.work = [];
  const id = "old-word";
  state.words.set(id, { id, text: row.keyword, active: false });
  await assert.rejects(registerPublishedTargets(command), { code: "published_target_keyword_conflict", status: 409 });
  state.words.get(id).active = true;
  state.members.set(siteKey(siteDomain, id), { siteDomain, keywordId: id, topicId: row.topicId, active: true,
    pool: "FORMAL", mappingStatus: "READY", targetUrls: ["https://flatkey.ai/ja/blog/pricing"], topicAssignments: [] });
  await assert.rejects(registerPublishedTargets(command), { code: "published_target_canonical_conflict", status: 409 });
  assert.deepEqual(writes, []);
});

test("a corrupted receipt readback rolls back the atomic membership and audit", async () => {
  const input = previewInput(), preview = await registerPublishedTargets(input), before = copy(state);
  corruptAudit = true;
  await assert.rejects(registerPublishedTargets(applyInput(input, preview)), { code: "published_target_request_conflict", status: 409 });
  assert.deepEqual(state, before);
  assert.deepEqual(writes, []);
});
