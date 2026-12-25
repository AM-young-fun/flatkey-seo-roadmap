"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { aggregateLandings } = require("../src/lib/module-traffic.ts");

const zero = {
  home: 0, other: 0, blog: 0, tool: 0, nonPublic: 0, gpu: 0, gpuContent: 0,
  prompt: 0, promptContent: 0, api: 0, apiContent: 0, unassigned: 0, unclassified: 0,
};

function landing(...paths) {
  const items = paths.map((path, i) => ({ path, sessions: i + 1 }));
  const visibleSum = items.reduce((sum, row) => sum + row.sessions, 0);
  return {
    freshness: "observed", source: "a".repeat(64), at: "2026-12-19T16:00:00Z",
    rows: items.length, items, visibleSum, sessions: visibleSum, residual: 0,
    nonPublic: { rows: 0, sessions: 0 }, unassigned: { rows: 0, sessions: 0 }, unclassified: { rows: 0, sessions: 0 },
  };
}

const routes = {
  home: ["/", "/en", "/de/", "/es", "/fr", "/id", "/ja/", "/pt", "/ru", "/vi/", "/zh"],
  other: ["/br", "/in", "/id-market", "/fr/about", "/pricing", "/contact", "/es/privacy", "/careers", "/terms"],
  blog: ["/blog", "/es/blog/category/cost-billing-and-ops", "/ja/blog/ai-agent-pricing", "/blog/gpu-vs-api",
    "/blog/prompt-api-pricing", "/blog/token-budget", "/blog/rapidly", "/blog/model-comparison"],
  tool: ["/tools", "/pt/tools/youtube/video-search", "/tools/token-counter", "/tools/gpu-prompt-builder"],
  gpu: ["/compute", "/zh/compute/prices", "/compute/prices/h100", "/de/compute/prices/rtx-pro-6000/", "/ja/compute/gpus/b300"],
  gpuContent: ["/blog/best-gpus-for-ai", "/vi/blog/gb200-vs-b200", "/blog/local-vram", "/tools/gpu-price",
    "/blog/h100-vs-a100", "/es/tools/cuda-version-check"],
  prompt: ["/prompts", "/es/prompts/image", "/id/prompts/animation", "/prompts/video/intro", "/prompts/model/example",
    "/fr/prompts/use-case/sketch", "/zh/models/gpt-4.1/prompts/portrait", "/models/ai-api/prompts/gpu"],
  promptContent: ["/tools/prompt-builder", "/blog/prompts-for-art", "/pt/blog/image-prompt-examples"],
  api: ["/models", "/model", "/models/seedance-2.5", "/de/models/gpu", "/models/prompt-builder",
    "/es/docs", "/gateway", "/es/deepseek-api", "/chinese-ai-models-api", "/openai-compatible", "/gpt-api-alternative",
    "/pt/compare", "/collections", "/collections/image-generation", "/rankings", "/fr/playground"],
  apiContent: ["/tools/web-scraping-api", "/pt/blog/cheapest-llm-apis", "/blog/api-cost", "/blog/openai-api-key"],
  unclassified: ["/unlisted", "/unknown-api", "/ko/models", "/fr/fr/models", "/compute/random",
    "/compute/prices/fake", "/models/prompts", "/models/example/unlisted", "/prompts/unknown/slug", "/blog/x/y"],
};

for (const [bucket, paths] of Object.entries(routes)) {
  test(`one exclusive ${bucket} bucket for each supported landing route`, () => {
    for (const path of paths) assert.deepEqual(aggregateLandings(landing(path)), { ...zero, [bucket]: 1 }, path);
  });
}

test("count every row past the displayed top 20 and leave the UI difference outside the allocation", () => {
  const cases = Object.entries(routes).flatMap(([key, paths]) => paths.map(path => ({ key, path })));
  const input = landing(...cases.map(c => c.path));
  input.nonPublic = { rows: 2, sessions: 4 };
  input.unassigned = { rows: 3, sessions: 11 };
  input.unclassified = { rows: 1, sessions: 2 };
  input.rows += 7; // Six hidden rows and one public path coalesced across two valid hosts.
  input.visibleSum += 17;
  const expected = { ...zero, nonPublic: 4, unassigned: 11, unclassified: 2 };
  cases.forEach(({ key }, i) => { expected[key] += i + 1; });
  for (const residual of [3, 0, -2]) {
    const data = { ...input, sessions: input.visibleSum + residual, residual };
    const result = aggregateLandings(data);
    assert.deepEqual(result, expected);
    assert.equal(Object.values(result).reduce((a, b) => a + b, 0) + residual, data.sessions);
    assert.deepEqual(aggregateLandings({ ...data, items: [...data.items].reverse() }), expected);
  }
});

test("hidden-only rows never create home or module traffic", () => {
  const data = { ...landing(), rows: 3, visibleSum: 6, sessions: 6,
    nonPublic: { rows: 1, sessions: 3 }, unassigned: { rows: 1, sessions: 2 }, unclassified: { rows: 1, sessions: 1 } };
  assert.deepEqual(aggregateLandings(data), { ...zero, nonPublic: 3, unassigned: 2, unclassified: 1 });
});

test("zero observed sessions need a nonempty observation without ambiguous host fields", () => {
  const empty = landing();
  assert.throws(() => aggregateLandings(empty), { message: "invalid_module_landing" });
  const data = { ...empty, rows: 1, items: [{ path: "/blog", sessions: 0 }] };
  assert.deepEqual(aggregateLandings(data), zero);
  assert.throws(() => aggregateLandings({ ...data, freshness: "empty" }), { message: "invalid_module_landing" });
  assert.throws(() => aggregateLandings({ ...data, rows: 3 }), { message: "invalid_module_landing" });
  const mixed = { ...data, items: [{ ...data.items[0], host: "example.test" }] };
  assert.throws(() => aggregateLandings(mixed), { message: "invalid_module_landing" });
});

test("reject unsafe or non-public inputs without exposing a path", () => {
  for (const path of ["", "(not set)", "https://example.test/blog/api", "//fake/models", "/blog/a//b",
    "/models/..", "/models/../docs", "/models/%2Ftest", "/models/test?x=1", "/blog/a#secret",
    "/blog/example\\x", "/es/sign-in", "/console", "/pt/account", "/models/oauth", "/models/sk-exampletoken",
    "/blog/123456789", "/blog/" + "x".repeat(240), "/blog/example\n", null, {}, 42]) {
    assert.throws(() => aggregateLandings(landing(path)), { message: "invalid_module_landing" });
  }
});

test("fail closed on stale totals, missing rows, duplicate paths and invalid counts", () => {
  const good = landing("/", "/models");
  const bad = [null, {}, { ...good, rows: 1 }, { ...good, items: null }, landing("/blog", "/blog"),
    { ...good, unassigned: null }, { ...good, unclassified: { sessions: 0, rows: 1 } },
    { ...good, sessions: 4 }, { ...good, visibleSum: 4, sessions: 4 }, { ...good, residual: 1 },
    { ...good, nonPublic: { sessions: 2, rows: 0 }, sessions: 5, visibleSum: 5 }];
  for (const n of [-1, "1", null, Infinity, NaN, 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    for (const key of ["rows", "visibleSum", "sessions"]) bad.push({ ...good, [key]: n });
    bad.push({ ...good, items: [{ path: "/", sessions: n }] }, { ...good, unassigned: { rows: n, sessions: 0 } });
  }
  for (const payload of bad) assert.throws(() => aggregateLandings(payload), { message: "invalid_module_landing" });
});
