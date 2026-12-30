"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { prepareAgenda, agendaReceipt } = require("../src/lib/editorial-agenda.ts");
const { workflowHash: hash } = require("../src/lib/seo-workflow-state.ts");
const { signalDigest } = require("../src/lib/seo-signals.ts");
const { buildWeeks } = require("../scripts/lib/flatkey-weekly.cjs");
const intake = require("./editorial-evidence.cjs");

const start = "2026-12-25";
const workDay = "2026-12-30";
const now = new Date("2026-12-30T10:30:00Z");
const observed = "2026-12-30T09:00:00Z";
const flags = { localIntentVerified: true, uniqueIntent: true, factsVerified: true, targetVerified: true };

function fixture({ country = "JP", date = "2026-12-28", lane = "regular", template = false } = {}) {
  const plan = { id: "test-plan", version: 43, weekStart: "2026-12-28", status: "scheduled", taskIds: [],
    targets: { cadence: "growth", executionRange: { start, end: "2026-12-31" } } };
  const index = lane === "regular" ? 0 : 1;
  const keyword = country === "JP" ? "推論速度" : "inference latency";
  const queryLanguage = country === "JP" ? "ja" : "en";
  const pageUrl = "https://flatkey.ai/" + (country === "JP" ? "ja/" : "") + "blog/latency";
  const title = country === "JP" ? "推論時間の測り方" : "Measuring request duration";
  const topicBinding = lane === "regular" ? { keywordId: "keyword-1", topicId: "topic-1" } : undefined;
  const priorTemplate = template ? { id: "ed-old", sourceHash: hash("old") } : undefined;
  const old = { start, version: 10, orders: [], researchPool: template ? [{ ...priorTemplate, date, country,
    index, lane, state: "research", type: "template", model: "original-model", title: "Original template" }] : [] };
  const calendarHash = hash("calendar");
  const report = { day: workDay, observedAt: observed, source: hash("source"), channel: "keyword-plan",
    site: "flatkey.ai", releaseAllowed: false, week: start, calendarHash,
    rows: [{ date, country, lane, index, keyword, target: pageUrl, topic: "Topic", origin: "TopicMap", note: "Note" }] };
  const keywordPlan = { revision: 3, digest: signalDigest(report) };
  const graph = { plans: [plan], publications: [], tasks: [], keywordPlan: { ...keywordPlan, report } };
  const identity = { date, country, lane, index, keyword, queryLanguage, pageUrl, topicBinding };
  const agendaHash = hash(old);
  const order = { ...identity, id: "ed-" + hash(identity).slice(0, 24), type: "tutorial", title, state: "research" };
  delete order.topicBinding;
  if (lane === "extra") order.story = { ...flags, kind: "planned_hotspot", originCountry: country,
    origin: "vendor", sourceUrl: "https://platform.openai.com/docs/guides/latency",
    observedAt: observed, expiresAt: "2027-01-01T09:00:00Z", marketHash: hash("market"), researchHash: hash("research") };
  order.intake = intake(order, observed);
  const binding = { identity, plan: keywordPlan, agendaHash, calendarHash, priorTemplate };
  const sourceHash = hash({ market: country, title, model: null, query: keyword, queryLanguage, pageUrl,
    source: "topic", review: "research-only", outputHash: hash(binding) });
  order.intake.duplicateCheckHash = hash({id:order.id,sourceHash});
  const proposalHash = hash({ ...binding, proposal: order });
  order.sourceHash = sourceHash;
  const review = { ...flags, checkedAt: "2026-12-30T09:30:00Z", reviewer: "reviewer", author: "writer",
    independent: true, verdict: "pass", orderId: order.id, sourceHash, proposalHash, languageVerified: true,
    distinctIntent: true, marketHash: order.intake.sourceReceipt, duplicateCheckHash: order.intake.duplicateCheckHash,
    reviewHash: hash("review"), evidenceHash: hash("evidence") };
  const op = { action: "admitOriginal", start, version: 10, planId: plan.id, planVersion: plan.version,
    agendaHash, calendarHash, workDay, checkedAt: now.toISOString(), keywordPlan, order, topicBinding, priorTemplate, review };
  const prepare = patch => {
    const value = { ...op, ...patch, requestId: "" };
    const { expectedDigest: _expectedDigest, ...rest } = value;
    return prepareAgenda({ ...value, requestId: "admit-" + hash(rest) }, [old], graph, now);
  };
  return { old, graph, op, prepare };
}

test("a new original fills only its native slot, using the actual work date and a matching preview", () => {
  const { old, graph, op, prepare } = fixture();
  const before = structuredClone(old);
  const saved = prepare();
  assert.deepEqual(before, old);
  assert.equal(saved.orders.length, 1);
  assert.equal(saved.orders[0].date, "2026-12-28");
  assert.equal(saved.orders[0].id, op.order.id);
  assert.equal(saved.orders[0].state, "research");
  assert.equal(saved.orders[0].topicBinding.version, 11);
  assert.deepEqual(prepare({ expectedDigest: agendaReceipt(saved).hash }), saved);
  assert.throws(() => prepare({ expectedDigest: hash("stale") }));
  assert.equal(buildWeeks({ ...graph, agendas: [saved], now })[0].summary.readyNew, 0);
});

test("a different future subject preserves the model template and remains research until day-of review", () => {
  const { old, op, graph, prepare } = fixture({ country: "US", date: "2026-12-31", template: true });
  const saved = prepare();
  assert.deepEqual(saved.researchPool, old.researchPool);
  assert.notEqual(saved.orders[0].id, old.researchPool[0].id);
  assert.throws(() => prepare({ priorTemplate: undefined }));
  assert.throws(() => prepare({ priorTemplate: { ...op.priorTemplate, sourceHash: hash("other") } }));
  assert.throws(() => prepareAgenda({ action: "claim", id: op.order.id, sourceHash: op.order.sourceHash,
    version: 11, start, requestId: "premature", runId: "writer", keyword: op.order.keyword,
    pageUrl: op.order.pageUrl, queryLanguage: op.order.queryLanguage, intake: op.order.intake,
    evidenceHash: hash("new"), checkedAt: now.toISOString(), ...flags }, [saved], graph, now));
});

test("the hotspot path requires an exact fresh local story and does not consume rapid capacity", () => {
  const { op, prepare } = fixture({ lane: "extra" });
  assert.equal(prepare().orders[0].lane, "extra");
  for (const delta of [{type:"troubleshooting"}, {intake:{...op.order.intake,intent:"Different reader intent"}},
    {story:{...op.order.story,researchHash:hash("unreviewed")}}]) {
    assert.throws(() => prepare({order:{...op.order,...delta}}));
  }
  for (const change of [{ originCountry: "BR" }, { kind: "rapid_hotspot" }, { expiresAt: observed }]) {
    assert.throws(() => prepare({ order: { ...op.order, story: { ...op.order.story, ...change } } }));
  }
});

test("stale plans, different source or reviewer, occupied slots and pending work block admission", () => {
  const { op, old, graph, prepare } = fixture();
  for (const patch of [{ workDay: "2026-12-29" }, { agendaHash: hash("bad") }, { calendarHash: hash("bad") },
    { keywordPlan: { ...op.keywordPlan, revision: 2 } }, { topicBinding: undefined },
    { order: { ...op.order, id: "ed-" + "b".repeat(24) } }, { order: { ...op.order, queryLanguage: "en" } },
    { review: { ...op.review, reviewer: "WRITER" } }, { review: { ...op.review, independent: false } },
    { review: { ...op.review, proposalHash: hash("bad") } }, { review: { ...op.review, languageVerified: false } }]) {
    assert.throws(() => prepare(patch));
  }
  graph.publications.push({ siteDomain: "flatkey.ai", pageUrl: op.order.pageUrl, status: "published" });
  assert.throws(() => prepare());
  graph.publications.pop();
  old.orders.push({ ...op.order, id: "ed-retained", title: "Retained" });
  assert.throws(() => prepare({ agendaHash: hash(old) }));
});

test("an archived original without a model template cannot be replaced by a new ID", () => {
  const { old, prepare, op } = fixture();
  old.researchPool.push({ ...op.order, id: "ed-original", title: "Original", type: "glossary" });
  assert.throws(() => prepare({ agendaHash: hash(old) }));
});
