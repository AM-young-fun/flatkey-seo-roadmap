const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const Module = require("node:module");
const path = require("node:path");
require("./register-ui-modules.cjs");

const root = path.resolve(__dirname, "..");
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  if (name === "server-only") return {};
  return load.call(this, name, parent, ...rest);
};
function mock(file, exports) {
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const siteDomain = "flatkey.ai";
const text = "GPU Direct Storage";
let state, session, tail;
const db = {
  $transaction: async action => {
    const previous = tail;
    let finish;
    tail = new Promise(resolve => { finish = resolve; });
    await previous;
    const before = structuredClone(state);
    try { return await action(db); }
    catch (error) { state = before; throw error; }
    finally { finish(); }
  },
  $executeRaw: async (_strings, lock) => {
    assert.equal(lock, "seo-import:flatkey.ai");
    return 1;
  },
  seoSite: { findUnique: async ({ where }) => where.domain === siteDomain ? { active: state.siteActive } : null },
  topic: {
    findMany: async () => state.topics.map(({ id, text }) => ({ id, text })),
    findUnique: async ({ where, select }) => {
      const topic = state.topics.find(row => where.id ? row.id === where.id : row.text === where.text);
      if (!topic) return null;
      if (!select?.sites) return { ...topic };
      return { ...topic, sites: state.failReadback ? [] :
        state.siteTopics.filter(row => row.topicId === topic.id && row.siteDomain === select.sites.where.siteDomain).map(({ siteDomain }) => ({ siteDomain })) };
    },
    create: async ({ data }) => {
      const topic = { id: "new-topic-id", ...data };
      state.topics.push(topic);
      state.mutations.push("create-topic");
      return topic;
    },
    upsert: async ({ where, create, update }) => {
      const topic = state.topics.find(row => row.text === where.text);
      state.mutations.push("legacy-upsert");
      if (topic) return Object.assign(topic, update);
      const created = { id: "legacy-topic-id", ...create };
      state.topics.push(created);
      return created;
    },
  },
  siteTopic: {
    create: async ({ data }) => { state.siteTopics.push(data); state.mutations.push("create-site-edge"); },
    upsert: async ({ create }) => { state.siteTopics.push(create); state.mutations.push("legacy-site-upsert"); },
  },
  topicRelation: {
    upsert: async ({ create }) => { state.relations.push(create); },
  },
};
mock(path.join(root, "src/lib/prisma.ts"), { prisma: db });
mock(path.join(root, "src/lib/services/display-change.ts"), { displayDataChanged: async () => { state.refreshes++; } });
mock(require.resolve("next/headers"), { cookies: async () => ({
  get: name => name === "seo_rank_auth" && session ? { value: session } : undefined,
}) });
const { POST } = require("../src/app/api/topics/route.ts");
const { getAuthToken } = require("../src/lib/auth.ts");

const scoped = { createOnly: true, siteDomain, type: "MAIN", text };
function request(body = scoped, headers = {}) {
  return new Request("https://seo.example.test/api/topics", { method: "POST",
    headers: { Origin: "https://seo.example.test", "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
}
beforeEach(async () => {
  process.env.DATABASE_URL = "postgresql://unused.invalid/topic";
  process.env.LOGIN_PWD = "topic-create-test-session";
  process.env.RANKING_IMPORT_SECRET = "fictional-test-import-bearer";
  session = await getAuthToken();
  tail = Promise.resolve();
  state = { siteActive: true, topics: [], siteTopics: [], relations: [], mutations: [], refreshes: 0, failReadback: false };
});

test("scoped topic creation commits its Flatkey site edge, reads the saved ID and reuses the live same name without writes", async () => {
  const [retry, first] = (await Promise.all([POST(request()), POST(request())])).sort((a, b) => a.status - b.status);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  const created = await first.json();
  const reused = await retry.json();
  assert.deepEqual(created, { siteDomain, created: true, readbackVerified: true,
    topic: { id: "new-topic-id", text, type: "MAIN", parentId: null, active: true, sites: [{ siteDomain }] } });
  assert.deepEqual(reused, { ...created, created: false });
  assert.deepEqual(state.mutations, ["create-topic", "create-site-edge"]);
  assert.deepEqual(state.relations, []);
  assert.equal(state.refreshes, 1);
});

test("scoped topic creation requires the human session, same origin and Flatkey MAIN scope", async () => {
  assert.equal((await POST(request(scoped, { Origin: "https://unrelated.example.test" }))).status, 403);
  session = undefined;
  assert.equal((await POST(request())).status, 401);
  assert.equal((await POST(request(scoped, { Origin: "", Authorization: "Bearer fictional-test-import-bearer" }))).status, 403);
  session = await getAuthToken();
  for (const change of [{ siteDomain: "modelfit.cc" }, { type: "SUB_TOPIC" }, { parentId: "parent" },
    { text: "待归类" }, { text: "协作表新增目标" }]) {
    assert.equal((await POST(request({ ...scoped, ...change }))).status, 400);
  }
  assert.deepEqual(state.mutations, []);
});

test("scoped topic creation never activates, reparents, relinks or duplicates a conflicting existing name", async () => {
  const main = { id: "existing-id", text, active: true, type: "MAIN", parentId: null };
  for (const [topic, associatedSite] of [
    [main, "modelfit.cc"], [{ ...main, active: false }, siteDomain], [{ ...main, type: "SUB_TOPIC", parentId: "parent" }, siteDomain],
    [{ ...main, text: text.toLowerCase() }, siteDomain],
  ]) {
    state.topics = [structuredClone(topic)];
    state.siteTopics = [{ topicId: topic.id, siteDomain: associatedSite }];
    assert.equal((await POST(request())).status, 409);
    assert.deepEqual(state.topics, [topic]);
    assert.deepEqual(state.siteTopics, [{ topicId: topic.id, siteDomain: associatedSite }]);
    assert.deepEqual(state.mutations, []);
  }
});

test("a failed topic/site-edge readback rolls back scoped creation", async () => {
  state.failReadback = true;
  assert.equal((await POST(request())).status, 409);
  assert.deepEqual(state.topics, []);
  assert.deepEqual(state.siteTopics, []);
  assert.deepEqual(state.mutations, []);
});

test("legacy topic POST still accepts other sites and child topics", async () => {
  state.topics = [{ id: "parent", text: "GPU Storage", type: "MAIN", active: true, parentId: null }];
  const response = await POST(request({ siteDomain: "modelfit.cc", text, type: "SUB_TOPIC", parentId: "parent" }));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).topic.parentId, "parent");
  assert.deepEqual(state.siteTopics, [{ siteDomain: "modelfit.cc", topicId: "legacy-topic-id" }]);
  assert.deepEqual(state.relations, [{ parentId: "parent", childId: "legacy-topic-id" }]);
});
