const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { prepareAgenda } = require("../src/lib/editorial-agenda.ts");
const { workflowHash } = require("../src/lib/seo-workflow-state.ts");
const { buildWeeks, allowedToday } = require("../scripts/lib/flatkey-weekly.cjs");
const intake = require("./editorial-evidence.cjs");

const start = "2026-12-25";
const clock = new Date("2026-12-29T17:00:00+08:00");
const hash = key => workflowHash({ key });
const checks = {
  verdict: "pass", independent: true, localIntentVerified: true,
  uniqueIntent: true, factsVerified: true, targetVerified: true,
};

function week(start, end, weekStart, taskIds) {
  return {
    id: "plan-" + start, weekStart, version: 4, status: "scheduled", taskIds,
    targets: { cadence: "growth", executionRange: { start, end } },
  };
}

function fixture(type = "glossary") {
  const glossary = type === "glossary";
  const pageUrl = "https://flatkey.ai/blog/" + (glossary ? "cache-tiering" : "gpu-invoice");
  const original = {
    id: "ed-" + type, type, pageUrl, country: "US", queryLanguage: "en",
    date: glossary ? "2026-12-31" : "2026-12-29", index: glossary ? 3 : 4,
    lane: "refresh", state: "research", sourceHash: hash("original"),
    title: glossary ? "Cache tiers" : "GPU invoices",
    keyword: glossary ? "what does cache offload mean" : "what is included in the invoice",
  };
  const cms = { originalCmsId: "article-" + type, currentVersion: hash("published-body") };
  const taskId = "legacy-" + type;
  const baselineId = taskId + "-baseline";
  const weekStart = glossary ? "2027-01-11" : "2027-01-04";
  const owner = {
    siteDomain: "flatkey.ai", country: "US", language: "en", pageUrl, weekStart,
    keyword: glossary ? "cache offload" : "gpu hidden costs",
  };
  const task = {
    ...owner, id: taskId, version: 2, status: "ready", kind: "optimization", pageType: "blog",
    workClass: "content_refresh", capacityClass: "routine", channel: "website",
    source: "automation", owner: "Codex SEO", workflowContract: "growth-v1.5",
    topicId: "topic-" + type, keywordId: "keyword-" + type,
    problemKey: "content-freshness:flatkey.ai:US:en:" + cms.originalCmsId + ":" + type,
    title: original.title, dependencies: [], approval: null, artifactUrl: null, contentVersion: null,
    recordedAt: "2026-11-29T08:29:57Z", updatedAt: "2026-11-29T08:30:01Z",
    dueAt: (glossary ? "2027-01-14" : "2027-01-08") + "T15:15:00+08:00",
    maintenance: { refresh: {
      baselineId, reason: "intent_gap", baseContentVersion: "sha256:" + cms.currentVersion,
      originalPublishedAt: "2026-10-16T09:38:10Z", changes: ["Review the original article"],
      evidence: [],
    } },
  };
  const baseline = {
    ...owner, id: baselineId, taskId, version: 1, status: "drafting", changes: [], observations: [],
    recordedAt: "2026-11-29T08:29:59Z", updatedAt: "2026-11-29T08:29:59Z",
    objective: "Check the original page", evidence: [],
    baseline: { source: "GSC", country: "US", device: "all", timezone: "America/Los_Angeles",
      capturedAt: "2026-11-29T08:19:43Z", sourceDate: "2026-11-26", dataStatus: "complete",
      periodStart: "2026-11-01", periodEnd: "2026-11-26", impressions: 100, clicks: 2,
      ctr: 0.02, averagePosition: 4, organicVisits: null, registrations: null, payment: null,
      activation: null, evidence: [] },
  };
  const plan = week(start, "2026-12-31", "2026-12-28", []);
  const future = week("2027-01-08", "2027-01-14", weekStart, [taskId]);
  const graph = {
    plans: [plan, future], tasks: [task], optimizations: [baseline], approvals: [],
    publications: [], activeTaskIds: new Set(),
  };
  const before = { start, version: 4, orders: [original] };
  const input = {
    start, version: before.version, planId: plan.id, planVersion: plan.version,
    agendaHash: workflowHash(before),
  };
  const identity = { id: original.id, sourceHash: original.sourceHash };
  const priorRefresh = {
    taskId, taskVersion: task.version, taskHash: workflowHash(task),
    baselineId, baselineHash: workflowHash(baseline),
  };
  const checkedAt = clock.toISOString();
  const approval = {
    ...checks, ...cms, checkedAt, reviewer: "independent-reviewer", reviewHash: hash("review"),
    evidenceHash: hash("evidence"), duplicateCheckHash: hash("duplicate"), marketHash: hash("market"),
    sourceReceipt: original.sourceHash, nativeHash: hash("native"),
  };
  const item = {
    ...identity, checkedAt, runId: "author", reviewRun: approval.reviewer,
    approvalHash: hash("authorization"), terminalHash: hash("terminal"), writerReceiptHash: hash("writer"),
    scopeHash: hash("scope"), cmsReadbackHash: hash("cms"),
    intake: { ...intake(original, "2026-12-18"), ...cms, source: "GSC Web final",
      sourceReceipt: original.sourceHash, duplicateCheckHash: approval.duplicateCheckHash },
    review: { ...checks, taskId: original.id, sourceHash: original.sourceHash, checkedAt,
      draftHash: hash("body"), evidenceHash: approval.evidenceHash, formatHash: hash("format"),
      reviewHash: approval.reviewHash, score: 96 },
  };
  function apply(data = graph, pin = priorRefresh) {
    const link = pin ? { priorRefresh: pin } : {};
    const op = glossary
      ? { ...input, ...identity, action: "approveGlossary", approval, ...link, requestId: "" }
      : { ...input, action: "recoverReviewedRefresh", rows: [{ ...item, ...link }], requestId: "" };
    const prefix = glossary ? "glossary-review-" : "manual-review-";
    return prepareAgenda({ ...op, requestId: prefix + workflowHash(op) }, [before], data, clock);
  }
  return { original, task, baseline, graph, future, before, priorRefresh, item, apply };
}

function checkFutureSlot({ graph, future, task }, agenda) {
  const weeks = buildWeeks({ ...graph, agendas: [agenda], now: clock });
  const later = weeks.find(w => w.start === future.targets.executionRange.start);
  const entry = later.items.find(i => i.taskId === task.id);
  assert.equal(entry.date, null);
  assert.equal(entry.reason, "superseded");
  assert.equal(entry.started, false);
  assert.equal(later.slots.some(slot => slot.taskId === task.id), false);
  assert.equal(later.summary.readyRefresh, 0);
  return weeks.find(w => w.start === start);
}

test("a pinned original glossary retains its own slot and rechecks the old owner on claim day", () => {
  const c = fixture();
  const { original, task, baseline, graph, priorRefresh, apply } = c;
  checkFutureSlot(c, c.before);
  assert.throws(() => apply(graph, null));
  const saved = apply();
  assert.equal(saved.version, c.before.version + 1);
  assert.deepEqual(saved.orders[0].priorRefresh, priorRefresh);
  assert.equal(saved.orders[0].state, "research");
  assert.equal(saved.orders[0].taskId, undefined);
  assert.equal(saved.orders[0].runId, undefined);
  const current = checkFutureSlot(c, saved);
  assert.equal(current.summary.readyRefresh, 1);
  assert.equal(current.slots.filter(s => s.order?.id === original.id).length, 1);
  const day = new Date(original.date + "T10:16:00+08:00");
  const claim = {
    action: "claim", start, version: saved.version, requestId: "claim-original", id: original.id,
    runId: "day-writer", keyword: original.keyword, queryLanguage: "en", pageUrl: original.pageUrl,
    sourceHash: original.sourceHash, evidenceHash: hash("day-evidence"), checkedAt: day.toISOString(),
    intake: { ...c.item.intake, duplicateCheckHash: hash("day-duplicates") },
    localIntentVerified: true, uniqueIntent: true, factsVerified: true, targetVerified: true,
  };
  const submit = (data = graph, now = day) => prepareAgenda(claim, [saved], data, now);
  assert.throws(() => submit(graph, clock));
  assert.throws(() => submit({ ...graph, activeTaskIds: new Set([task.id]) }));
  assert.throws(() => submit({ ...graph, tasks: [{ ...task, version: task.version + 1 }] }));
  assert.throws(() => submit({ ...graph, optimizations: [{ ...baseline, changes: [{ id: "new" }] }] }));
  assert.throws(() => submit({ ...graph, tasks: [task, { ...task, id: "another-owner" }] }));
  const claimed = submit();
  assert.equal(claimed.orders[0].state, "drafting");
  assert.equal(claimed.orders[0].runId, claim.runId);
  assert.deepEqual(claimed.orders[0].priorRefresh, priorRefresh);
  assert.equal(checkFutureSlot(c, claimed).summary.readyRefresh, 1);
  const due = new Date(task.dueAt);
  const future = buildWeeks({ ...graph, agendas: [claimed], now: due });
  assert.equal(allowedToday(task, future, due), false);
  assert.equal(task.status, "ready");
  assert.deepEqual(baseline.changes, []);
});

test("a pinned pricing recovery holds the exact revision without a second writer or task", () => {
  const c = fixture("pricing");
  const { graph, apply, priorRefresh, original, item } = c;
  assert.throws(() => apply(graph, null));
  assert.throws(() => apply({ ...graph, activeTaskIds: new Set([c.task.id]) }));
  const saved = apply();
  assert.equal(saved.orders.length, 1);
  const [held] = saved.orders;
  assert.equal(held.id, original.id);
  assert.equal(held.state, "held");
  assert.equal(held.taskId, undefined);
  assert.deepEqual(held.priorRefresh, priorRefresh);
  assert.equal(held.draftHash, item.review.draftHash);
  assert.equal(held.manualRecovery.terminalHash, item.terminalHash);
  const current = checkFutureSlot(c, saved);
  assert.equal(current.summary.readyRefresh, 0);
  assert.equal(current.releaseAllowed, false);
});

test("a legacy pin cannot hide changes, competing work or missing owner evidence", () => {
  const { graph, apply, task, baseline, priorRefresh } = fixture();
  for (const patch of [
    { taskId: "other" }, { taskVersion: task.version + 1 }, { taskHash: hash("other-task") },
    { baselineId: "other" }, { baselineHash: hash("other-baseline") },
  ]) assert.throws(() => apply(graph, { ...priorRefresh, ...patch }));
  for (const patch of [
    { activeTaskIds: undefined }, { optimizations: undefined }, { approvals: undefined },
    { plans: [graph.plans[0]] },
    { activeTaskIds: new Set([task.id]) }, { tasks: [] }, { optimizations: [] },
    { tasks: [task, { ...task, id: "another-owner" }] },
    { optimizations: [baseline, { ...baseline, id: "another-baseline" }] },
    { approvals: [{ id: "approval", status: "pending", items: [{ taskId: task.id, pageUrl: task.pageUrl }] }] },
    { publications: [{ id: "release", taskId: task.id, siteDomain: task.siteDomain, pageUrl: task.pageUrl,
      status: "verified", kind: "optimization", publishedAt: clock.toISOString() }] },
  ]) assert.throws(() => apply({ ...graph, ...patch }));
  // Even a freshly hashed record must still describe the untouched original owner.
  for (const patch of [
    { status: "drafting" }, { draftStartedAt: clock.toISOString() }, { contentVersion: "new" },
    { artifactUrl: "https://flatkey.ai/blog/other" }, { approval: "approved" }, { dependencies: ["work"] },
    { owner: "another owner" }, { recordedAt: clock.toISOString() },
    { pageUrl: "https://flatkey.ai/blog/other" },
    { maintenance: { refresh: { ...task.maintenance.refresh, baseContentVersion: "sha256:" + hash("other") } } },
  ]) {
    const changed = { ...task, ...patch };
    assert.throws(() => apply({ ...graph, tasks: [changed] }, { ...priorRefresh, taskHash: workflowHash(changed) }));
  }
  for (const patch of [
    { taskId: "other-task" }, { changes: [{ id: "new" }] }, { observations: [{ id: "new" }] },
  ]) {
    const changed = { ...baseline, ...patch };
    assert.throws(() => apply({ ...graph, optimizations: [changed] }, { ...priorRefresh, baselineHash: workflowHash(changed) }));
  }
});
