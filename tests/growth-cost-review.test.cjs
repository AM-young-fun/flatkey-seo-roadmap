require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const component = path.resolve(__dirname, "../src/components/GrowthCollectionReview.tsx");
const periodKey = "2026-12-15";
const hash = "29236926b939dabc9da56b9e309c1095ba25ad49a0f0401b193cabeb2f9a539d";
const runId = "serp-growth-" + periodKey + "-" + hash.slice(0, 16);
const receiptHash = "a".repeat(64);
const quote = { receiptHash, paidCount: 100, remainingCount: 1575, bookedMicros: 660000, maxCostMicros: 10110000 };
const manifest = {
  hash, primaryMarketOnly: true, configRevision: 19, maxCostMicros: 10050000, periodKey, targets: [], held: [], reused: [],
  queries: Array.from({ length: 1675 }, (_, key) => ({ key, country: "US", language: "en", targetIds: [], maxCostMicros: 6000 }))
};
const original = {
  state: { id: periodKey, version: 8, manifest, runId, approval: { actor: "human", manifestHash: hash, maxCostMicros: 10050000 } },
  run: { id: runId, status: "UNKNOWN", actualCostMicros: 660000, completedAt: null, errorCode: "COST_LIMIT_EXCEEDED",
    taskCounts: { COMPLETE: 100, PLANNED: 1575 } }, costReview: quote
};
const controls = {
  connection: { configured: true }, gate: { environmentEnabled: true }, budget: { monthReservedCostMicros: 10050000 },
  config: { revision: 19, paidEnabled: false, maxMonthCostMicros: 33594000, maxRunCostMicros: 10050000 }
};
const revised = {
  state: { ...original.state, version: 9, costReview: quote },
  run: { ...original.run, status: "PARTIAL", errorCode: null, taskCounts: { COMPLETE: 1674, INCOMPLETE: 1 }, completedAt: "2026-12-22T04:00:00Z" }
};
const newConfig = { ...controls.config, revision: 20, maxRunCostMicros: 10110000 };
let cursor, slots, effects;
const hooks = {
  useState(start) {
    const key = cursor++;
    if (!(key in slots)) slots[key] = typeof start === "function" ? start() : start;
    return [slots[key], next => { slots[key] = typeof next === "function" ? next(slots[key]) : next; }];
  },
  useCallback: fn => fn, useMemo: fn => fn(), useEffect: effect => effects.push(effect)
};
const load = Module._load;
function FeedbackButton() {}
Module._load = function (name, parent, ...args) {
  if (parent?.filename === component) {
    if (name === "react") return hooks;
    if (name === "@/lib/serp-periods") return { serpPeriod: () => ({ key: periodKey }) };
    if (name === "./FeedbackButton") return { FeedbackButton };
    if (name.endsWith(".css")) return {};
  }
  return load.call(this, name, parent, ...args);
};
const { GrowthCollectionReview } = require(component);
Module._load = load;
function render(props) { cursor = 0; effects = []; return GrowthCollectionReview(props); }
function setup(view = original, config = controls.config) {
  slots = [periodKey, view, "", false, false, 0, { ...controls, config }];
  return render();
}
function nodes(item) {
  if (Array.isArray(item)) return item.flatMap(nodes);
  return item?.props ? [item, ...nodes(item.props.children)] : [];
}
const text = item => Array.isArray(item) ? item.map(text).join("") : item?.props ? text(item.props.children) : String(item ?? "");
const button = (tree, label) => nodes(tree).find(node => node.type === FeedbackButton && text(node) === label);
const reprice = tree => button(tree, "批准剩余查询费用");
const restore = tree => button(tree, "仅更新单轮上限");
const check = tree => nodes(tree).find(node => node.type === "input").props.onChange({ target: { checked: true } });
const tick = () => new Promise(resolve => setImmediate(resolve));

test("loading has no writes and the one-time approval binds only the exact receipt, original, version and aggregate", async t => {
  slots = [];
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (options.method === "POST") writes.push({ url, body: JSON.parse(options.body) });
    if (url === "/api/serp-monitor") return Response.json(writes.length ? { ...controls, config: newConfig } : controls);
    if (url.includes("/discovery?")) return Response.json({ state: null });
    return Response.json(writes.length ? revised : original);
  });
  render();
  effects.forEach(effect => effect());
  await tick();
  const tree = render();
  assert.match(text(tree), /100 条，\$0\.660。剩余 1575 条，上限 \$9\.450/);
  assert.match(text(tree), /\$10\.050 调为 \$10\.110/);
  assert.ok(text(tree).includes(receiptHash));
  assert.equal(reprice(tree).props.disabled, true);
  reprice(tree).props.onClick();
  assert.equal(writes.length, 0);
  check(tree);
  const enabled = reprice(render());
  assert.equal(enabled.props.disabled, false);
  enabled.props.onClick();
  await tick();
  const requestId = writes[0].body.requestId;
  assert.match(requestId, /^review-[a-f0-9-]{36}$/);
  assert.deepEqual(writes, [{ url: "/api/seo/growth/collection", body: {
    action: "approveRemaining", requestId, periodKey, expectedVersion: 8, manifestHash: hash, receiptHash, maxCostMicros: 10110000
  } }]);
  const result = render();
  assert.equal(reprice(result), undefined);
  assert.match(text(result), /本期费用上限\$10\.110/);
  assert.match(text(result), /该确切清单已批准，上限 \$10\.110/);
  assert.equal(restore(result).props.disabled, true);
});

test("mismatched receipts, scope, budget, approval or ledger cannot offer a reprice", () => {
  for (const patch of [{ paidCount: 99 }, { remainingCount: 1574 }, { bookedMicros: 659999 },
    { maxCostMicros: 10110001 }, { receiptHash: "" }, { receiptHash: "no" }]) {
    assert.equal(reprice(setup({ ...original, costReview: { ...quote, ...patch } })), undefined);
  }
  for (const patch of [{ paidEnabled: true }, { revision: 20 }, { maxRunCostMicros: 10110000 }, { maxMonthCostMicros: 33594001 }]) {
    assert.equal(reprice(setup(original, { ...controls.config, ...patch })), undefined);
  }
  for (const patch of [{ hash: "b".repeat(64) }, { periodKey: "2026-12-01" }, { configRevision: 18 }, { queries: [] },
    { supplemental: true }, { primaryMarketOnly: false }, { maxCostMicros: 10050001 }]) {
    const state = { ...original.state, manifest: { ...manifest, ...patch } };
    assert.equal(reprice(setup({ ...original, state })), undefined);
  }
  for (const patch of [{ errorCode: "TIMEOUT" }, { status: "RUNNING" }, { actualCostMicros: 660001 },
    { taskCounts: { COMPLETE: 100, PLANNED: 1574, UNKNOWN: 1 } }, { taskCounts: null }, { completedAt: revised.run.completedAt }]) {
    assert.equal(reprice(setup({ ...original, run: { ...original.run, ...patch } })), undefined);
  }
  for (const patch of [{ costReview: null }, { run: null }, { run: revised.run }, { state: revised.state },
    { state: { ...original.state, version: 7 } },
    { run: { ...original.run, id: "other" } }, { state: { ...original.state, approval: null } }]) {
    assert.equal(reprice(setup({ ...original, ...patch })), undefined);
  }
  setup();
  assert.equal(reprice(render({ supplement: true })), undefined);
});

test("the checkbox cannot be carried to a different saved version or receipt, or retried blindly", async t => {
  let writes = 0;
  t.mock.method(globalThis, "fetch", async () => { writes++; return Response.json({ message: "conflict" }, { status: 409 }); });
  check(setup());
  slots[1] = { ...original, state: { ...original.state, version: 9 } };
  assert.equal(reprice(render()).props.disabled, true);
  slots[1] = { ...original, costReview: { ...quote, receiptHash: "b".repeat(64) } };
  assert.equal(reprice(render()).props.disabled, true);
  check(render());
  reprice(render()).props.onClick();
  await tick();
  assert.equal(writes, 1);
  assert.equal(reprice(render()), undefined);
  assert.match(text(render()), /conflict/);
});

test("only a terminal run restores the prior cap through the existing manual configure action", async t => {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (options.method === "POST") writes.push({ url, body: JSON.parse(options.body) });
    return Response.json(url.includes("/discovery?") ? { state: null } : controls);
  });
  for (const patch of [{ status: "UNKNOWN" }, { status: "RUNNING" }, { completedAt: null },
    { taskCounts: { COMPLETE: 1674, PLANNED: 1 } }, { taskCounts: { COMPLETE: 1675, UNKNOWN: 1 } }]) {
    assert.equal(restore(setup({ ...revised, run: { ...revised.run, ...patch } }, newConfig)), undefined);
  }
  for (const patch of [{ revision: 21 }, { maxRunCostMicros: 10050000 }, { paidEnabled: true }, { maxMonthCostMicros: 1 }]) {
    assert.equal(restore(setup(revised, { ...newConfig, ...patch })), undefined);
  }
  assert.ok(restore(setup({ ...revised, run: { ...revised.run, status: "COMPLETED" } }, newConfig)));
  const tree = setup(revised, newConfig);
  assert.equal(restore(tree).props.disabled, true);
  assert.match(text(tree), /\$10\.110 调为 \$0\.006/);
  check(tree);
  restore(render()).props.onClick();
  await tick();
  assert.deepEqual(writes, [{ url: "/api/serp-monitor", body: {
    action: "configure", paidEnabled: false, expectedRevision: 20, maxRunCostMicros: 6000
  } }]);
});

test("one last saved receipt permits only the versioned cap decrease after all submissions", async t => {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (options.method === "POST") writes.push({ url, body: JSON.parse(options.body) });
    return Response.json(url.includes("/discovery?") ? { state: null } : controls);
  });
  const fee = { ...quote, manifestHash: hash, actor: "human", configRevision: 20, previousVersion: 33, resolvePoisonedResults: false };
  const state = { ...original.state, version: 70, costReview: fee };
  const run = { ...original.run, status: "RUNNING", errorCode: null, actualCostMicros: 8601000, completedAt: null, taskCounts: { COMPLETE: 1674, QUEUED: 1 } };
  const show = (r = {}, s = {}, cfg = {}) => setup({ state: { ...state, ...s }, run: { ...run, ...r } }, { ...newConfig, ...cfg });
  for (const key of ["PLANNED", "SUBMITTING", "UNKNOWN", "FAILED"]) {
    assert.equal(restore(show({ taskCounts: { COMPLETE: 1674, [key]: 1 } })), undefined);
  }
  for (const patch of [{status:"UNKNOWN"}, {id:"other"}, {actualCostMicros:null}, {actualCostMicros:10110001},
    {taskCounts:{COMPLETE:1674,QUEUED:1,PLANNED:1}}, {errorCode:"COST_LIMIT_EXCEEDED"}]) assert.equal(restore(show(patch)), undefined);
  for (const patch of [{version:33},{costReview:null},{costReview:{...fee,manifestHash:"different"}},{costReview:{...fee,remainingCount:0}}])
    assert.equal(restore(show({},patch)), undefined);
  for (const patch of [{revision:21},{paidEnabled:true},{maxMonthCostMicros:1},{maxRunCostMicros:10050000}])
    assert.equal(restore(show({},{},patch)), undefined);
  assert.ok(restore(show({ status:"PARTIAL", errorCode:"SOME_TASKS_NOT_VERIFIED", completedAt:revised.run.completedAt, taskCounts:{COMPLETE:1674,FAILED:1} })));
  assert.ok(restore(show({taskCounts:{COMPLETE:1674,RECEIVED:1}})));
  const tree = show();
  assert.equal(reprice(tree), undefined);
  assert.equal(restore(tree).props.disabled, true);
  assert.doesNotMatch(text(tree), /本期完成后/);
  assert.equal(writes.length, 0);
  check(tree);
  restore(render()).props.onClick();
  await tick();
  assert.deepEqual(writes, [{url:"/api/serp-monitor",body:{action:"configure", paidEnabled:false, expectedRevision:20,maxRunCostMicros:6000}}]);
});
