"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const readDate = new Date("2026-12-22T08:30:00Z");
const site = "flatkey.ai";
const keyword = "gpu cloud";
const url = "https://flatkey.ai/compute";
const task = {
  id: "original-task", dueAt: "2026-11-20T08:00:00Z", status: "published",
  keyword, keywordId: "original-keyword", pageUrl: url, siteDomain: site, country: "US", language: "en", kind: "landing",
};
const publication = {
  id: "original-publication", taskId: task.id, publishedAt: "2026-11-20T08:15:00Z", status: "verified",
  keyword, pageUrl: url, siteDomain: site, country: "US", language: "en", kind: "landing",
};
const topic = { id: "topic", text: "GPU Cloud", active: true, parentId: null, childEdges: [], sites: [{ siteDomain: site }] };
const member = {
  siteDomain: site, keywordId: task.keywordId, active: true, topicId: topic.id, pool: "FORMAL", origin: "FIRST_PARTY",
  targetUrls: [url], mappingStatus: "MAPPED", sourceUrl: null, topicAssignments: [], keyword: { text: keyword, active: true },
};
const archivedEvidence = {
  id: "historical-serp-task", keyword, region: "US", targetsJson: [{ siteDomain: site, keywordId: task.keywordId, keyword }],
  state: "INCOMPLETE", checkedAt: new Date("2026-10-28T06:00:00Z"), providerTaskId: null, requestJson: null,
  normalizedJson: null, runId: "historical-run", periodKey: "2026-10-20", periodLabel: "Original period", scope: "GROWTH_APPROVED",
  cohortHash: null, targetCount: 1, queryCount: 1,
};
const empty = async () => [];
const rows = [{ kind: "task", payload: task }, { kind: "publication", payload: publication }];
let count = 0, historyRequested, workflowSnapshotCalls = 0;
const prisma = {
  async $queryRaw(statement) {
    if (statement.sql.includes('FROM "SerpMonitorTask"')) return Array(count).fill(archivedEvidence);
    if (statement.sql.includes('WITH topics AS')) return [{ topics: [topic], members: [member] }];
    if (statement.sql.includes('WITH sources AS')) return [{ sources: [], audits: [], hotspots: [] }];
    if (statement.sql.includes('FROM "KeywordSourceRow"')) return [];
    throw Error("Unexpected database read");
  },
  topic: { findMany: async () => [topic] },
  siteKeyword: { findMany: async () => [member] },
  keywordSourceRow: { findMany: empty },
  seoPageInventory: { findMany: async () => [{ url, lastSeen: readDate }] },
  seoSite: { findMany: empty },
  seoWorkflowRecord: {
    findMany: async ({ where }) => {
      if (where.kind === "plan") return [];
      historyRequested = where.kind.in;
      return rows;
    },
    findUnique: async () => null,
  },
  keywordCurationAudit: { findFirst: async () => null },
  dataForSeoRun: { findMany: empty },
  keywordPageObservation: { findMany: empty },
};
const servicePath = path.join(root, "src/lib/services/growth-workspace.ts");
const originalResolve = Module._resolveFilename;
const originalLoad = Module._load;
const originalTs = require.extensions[".ts"];
let loadGrowthWorkspace;
try {
  Module._resolveFilename = function (name, parent, ...args) {
    return originalResolve.call(this, name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : name, parent, ...args);
  };
  Module._load = function (name, parent, ...args) {
    if (name === "server-only") return {};
    if (name === "@/lib/prisma") return { prisma };
    if (parent?.filename === servicePath && name === "./seo-workflow") {
      return { async loadWorkflowSnapshot() {
        workflowSnapshotCalls++;
        return { tasks: [task], publications: [publication] };
      } };
    }
    return originalLoad.call(this, name, parent, ...args);
  };
  require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, file);
  ({ loadGrowthWorkspace } = require(servicePath));
} finally {
  Module._resolveFilename = originalResolve;
  Module._load = originalLoad;
  require.extensions[".ts"] = originalTs;
}

test("a large originals archive keeps its history and full workspace projection", async () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://localhost/harness";
  count = 150_000;
  try {
    const workspace = await loadGrowthWorkspace(false, readDate);
    assert.equal(workspace.version, "growth-v1.5");
    assert.deepEqual(historyRequested, ["task", "publication"]);
    assert.equal(workflowSnapshotCalls, 0);
    const target = workspace.targets.find(row => row.keywordId === task.keywordId && row.country === "US");
    assert.ok(target?.publishedUrls.includes(url));
    assert.ok(workspace.publishedCollection.evidence.some(row => row.source === "publication:" + publication.id && row.url === url));
    assert.ok(workspace.reconciliation.sources.every(source => source.available || source.reason));
    assert.equal(workspace.pageLiveEvidenceComplete, true);
    assert.equal(workspace.monitoringQuote.approved, false);
    assert.equal(workspace.monitoringQuote.paidRequests, 0);
    assert.equal(workspace.reconciliation.historicalLanguageReview.rows, count);
    assert.ok(workspace.reconciliation.historicalLanguageReview.periods.some(row => row.id === archivedEvidence.runId));
  } finally {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});
