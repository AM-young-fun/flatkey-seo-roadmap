"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { collectRow, disposition, summarizeDetail, summarizeHistory } = require("../scripts/seo-loop/cluster-migration-task-read.cjs");

const row = { id: "test-original", siteDomain: "modelfit.cc", country: "US", pageLanguage: "en",
  pageUrl: "https://modelfit.cc/blog/test-original", query: "Local example", keywordId: "keyword", topicId: "topic",
  version: 1, dueAt: "2026-12-22T11:00:00+08:00", assignment: { sourceBucket: "2026-12-21" },
  contentVersion: null, status: "ready" };
const task = { id: row.id, siteDomain: row.siteDomain, country: row.country, language: row.pageLanguage,
  pageUrl: row.pageUrl, keyword: row.query, keywordId: row.keywordId, topicId: row.topicId, weekStart: row.assignment.sourceBucket,
  version: row.version, dueAt: row.dueAt, contentVersion: null, status: "ready", owner: "private-owner-sentinel",
  source: "automation", updatedAt: "2026-11-28T10:00:00Z" };
const packet = (record = task, fields = {}) => ({ storage: "database", task: record,
  approvals: [], publications: [], optimizations: [], dependencies: [], ...fields });
const history = (...records) => summarizeHistory(row, { records });

test("exact GET-only evidence establishes an assigned ready task while the execution lease remains unknown", async () => {
  const calls = [], stored = [];
  const reply = await collectRow(async route => {
    calls.push(route);
    return route.includes("/history?") ? { records: [task] } : packet();
  }, row, () => true, (name, obj) => stored.push({ name, obj: structuredClone(obj) }));
  assert.deepEqual(calls, ["/api/seo/workflow?taskId=test-original",
    "/api/seo/workflow/history?kind=task&id=test-original"]);
  assert.equal(reply.disposition, "retain-ready-assigned");
  assert.equal(reply.task.task.ownerRecorded, true);
  assert.equal(reply.operationalLease, "no-read-only-projection");
  assert.equal(reply.claimAllowed, false);
  assert.doesNotMatch(JSON.stringify(stored), /private-owner-sentinel/);
});

test("preserve supersession, completion and deletion only with exact related or historic records", () => {
  const link = { id: "publication", taskId: row.id, siteDomain: row.siteDomain, pageUrl: row.pageUrl,
    language: row.pageLanguage, country: row.country, status: "verified", contentVersion: "v1",
    publishedAt: "2026-12-19T00:00:00Z" };
  assert.equal(disposition(row, summarizeDetail(row, packet(task, { publications: [link] })), history(task)),
    "retain-completed-original");
  const other = { ...link, pageUrl: "https://modelfit.cc/blog/another-original" };
  assert.equal(disposition(row, summarizeDetail(row, packet(task, { publications: [other] })), history(task)),
    "retain-ready-assigned");
  const approval = { id: "approval", status: "pending",
    items: [{ taskId: row.id, pageUrl: row.pageUrl, language: row.pageLanguage }] };
  const replacement = { ...approval, id: "replacement", supersedesApprovalIds: [approval.id] };
  const detail = summarizeDetail(row, packet(task, { approvals: [approval, replacement] }));
  assert.equal(disposition(row, detail, history(task)), "retain-approval-history");
  assert.equal(disposition(row, null, history({ ...task, deletedAt: "2026-12-21T00:00:00Z" })), "retain-deletion-history");
  assert.equal(disposition(row, null, history()), "task-detail-unresolved");
});

test("reject database, identity, and history drift without inheriting ownership", () => {
  assert.throws(() => summarizeDetail(row, packet(task, { storage: "local_preview" })), /not-database/);
  assert.throws(() => summarizeDetail(row, packet({ ...task, id: "different" })), /task-identity/);
  const changed = summarizeDetail(row, packet({ ...task, dueAt: "2026-12-23T11:00:00+08:00" }));
  assert.equal(disposition(row, changed, history(task)), "preserve-conflicting-task");
  assert.throws(() => history(task, task), /history-version-order/);
  assert.equal(disposition(row, summarizeDetail(row, packet()), history({ ...task, version: 2 })),
    "task-history-unresolved");
});

test("authentication failure suppresses the next read and drops raw error details", async () => {
  const calls = [];
  const reply = await collectRow(async route => {
    calls.push(route);
    throw Error("403 private error detail");
  }, row, () => true, () => {});
  assert.equal(calls.length, 1);
  assert.equal(reply.disposition, "task-detail-unresolved");
  assert.equal(reply.requests[0].status, "http-403");
  assert.doesNotMatch(JSON.stringify(reply), /private error detail/);
});
