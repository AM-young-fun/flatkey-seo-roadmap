"use strict";
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const test = require("node:test");
const { replayReview, review } = require("../scripts/seo-loop/cluster-migration-review.cjs");

const packet = process.env.CLUSTER_MIGRATION_REVIEW_PACKET;
const options = { skip: packet ? false : "Set CLUSTER_MIGRATION_REVIEW_PACKET to run the private replay" };

function evidence() {
  const { sources } = JSON.parse(fs.readFileSync(packet));
  const read = role => JSON.parse(fs.readFileSync(sources[role].path));
  const sites = ["modelfit.cc", "rackrate.org", "rougecue.org"];
  return {
    historical: { plan: read("historicalPlan"), proposal: read("historicalProposal"),
      research: Object.fromEntries(sites.map(site => [site, read("historical:" + site)])) },
    morning: { plan: read("morningPlan"), agenda: read("morningAgenda"), proposal: read("morningProposal") },
    latest: { plan: read("latestPlan"), agenda: read("latestAgenda") },
    acknowledgements: { receipt: read("databaseReceipt"), locks: read("databaseStatuses"), plan: read("databasePlan") },
    research: Object.fromEntries(sites.map(site => [site, read(site)])),
    prior: { result: read("priorReview"), rows: read("priorRows") },
  };
}

test("read back the exact protected originals and all blocked ready records without production slots", options, () => {
  const result = replayReview(packet);
  const input = evidence();
  const expected = input.historical.plan.weeks.flatMap(w => w.tasks)
    .filter(task => Object.hasOwn(input.research, task.siteDomain));
  assert.deepEqual(result.totals, { originals: 64, protected: 12, blocked: 52,
    eligibleForChange: 0, verifiedHistoryOutside: 21, duplicateCandidates: 1 });
  assert.deepEqual(new Set(result.rows.map(r => r.id)), new Set(expected.map(t => t.id)));
  const originals = new Map(expected.map(t => [t.id, t]));
  for (const row of result.rows) {
    const task = originals.get(row.id);
    for (const key of ["version", "contentVersion", "dueAt", "status", "pageUrl", "keywordId", "topicId", "country"]) {
      assert.equal(row[key], task[key]);
    }
    assert.equal(row.assignment.sourceBucket, task.weekStart);
    assert.equal(row.query, task.keyword);
    assert.equal(row.ownership.protected, task.status === "drafting");
    assert.equal(row.ownership.owner, "unknown");
    assert.equal(row.ownership.lease, "unknown");
    assert.equal(row.eligibleForChange, false);
    assert.equal(row.productionSlot, null);
    assert.ok(row.blockers.includes("current-independent-research-check-missing"));
  }
  assert.equal(result.rows.filter(r => r.research.languageEvidence.length).length, 40);
  assert.equal(result.rows.filter(r => r.queryLanguage === "unknown").length, 24);
  assert.equal(result.rows.filter(r => r.research.searchArtifactSha256).length, 63);
  assert.equal(Object.keys(result.researchArtifacts).length, 80);
  assert.equal(result.rows.filter(r => r.previousProposal.action === "revalidate" && r.observedProposal === "waitlist").length, 3);
  const overlap = result.rows.find(row => row.duplicateReview.relatedHistory).duplicateReview.relatedHistory;
  assert.equal(overlap.independentContentReview, false);
  assert.equal(overlap.counterpart.status, "verified");
  assert.equal(overlap.counterpart.version, 4);
  assert.equal(overlap.sourceEdits, 0);
  const script = require.resolve("../scripts/seo-loop/cluster-migration-review.cjs");
  assert.equal(execFileSync(process.execPath, [script, packet], { encoding: "utf8" }),
    JSON.stringify(result, null, 2) + "\n");
});

test("block same-version due-date drift even if the agenda would be held", options, () => {
  const input = evidence();
  input.latest.plan.weeks[0].tasks.find(t => t.siteDomain === "rackrate.org").dueAt = "2026-12-22T11:00:00+08:00";
  assert.throws(() => review(input), /original-version-drift/);
});

test("block assignment, agenda and active-scope drift", options, () => {
  const changedAssignment = evidence();
  changedAssignment.latest.plan.weeks[0].version++;
  assert.throws(() => review(changedAssignment), /assignment-drift/);
  const changedAgenda = evidence();
  changedAgenda.latest.agenda.weeks[0].agendaVersion++;
  assert.throws(() => review(changedAgenda), /plan-readback-drift/);
  const changedQueue = evidence();
  changedQueue.latest.agenda.queue[0].taskId = changedQueue.prior.rows.tasks[0].id;
  assert.throws(() => review(changedQueue), /out-of-scope-active-assignment/);
});

test("reject duplicate status evidence and conflicting historical research", options, () => {
  const duplicated = evidence();
  duplicated.acknowledgements.locks.push(duplicated.acknowledgements.locks[0]);
  assert.throws(() => review(duplicated), /duplicate-evidence-id/);
  const drifted = evidence();
  const id = drifted.prior.rows.tasks.find(row => row.site === "rackrate.org").id;
  drifted.historical.research["rackrate.org"].items.find(item => item.id === id).matchingExports = [];
  assert.throws(() => review(drifted), /historical-research-drift/);
});
