const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");

require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, file);
const { createClientReadCache } = require("../src/lib/client-read-cache.ts");
const { interactionFeedback } = require("../src/lib/interaction-feedback.ts");
const hookPath = path.resolve(__dirname, "../src/components/useSeoAnalytics.ts");
let harness, cache;
const react = {
  useState(initial) {
    const owner = harness, index = owner.cursor++;
    if (!owner.slots[index]) owner.slots[index] = { value: typeof initial === "function" ? initial() : initial };
    return [owner.slots[index].value, next => {
      owner.updates++;
      const previous = owner.slots[index].value;
      owner.slots[index].value = typeof next === "function" ? next(previous) : next;
    }];
  },
  useRef(initial) {
    const owner = harness, index = owner.cursor++;
    if (!owner.slots[index]) owner.slots[index] = { current: initial };
    return owner.slots[index];
  },
  useEffect(effect, dependencies) {
    const owner = harness, index = owner.cursor++, previous = owner.slots[index];
    if (previous && dependencies.every((value, i) => Object.is(value, previous.dependencies[i]))) return;
    owner.effects.push(() => {
      previous?.cleanup?.();
      owner.slots[index] = { dependencies, cleanup: effect() };
    });
  },
  useSyncExternalStore(subscribe, getSnapshot) {
    const owner = harness, index = owner.cursor++;
    if (!owner.slots[index]) owner.slots[index] = { cleanup: subscribe(() => { owner.invalidations++; }) };
    return getSnapshot();
  },
};
const load = Module._load;
Module._load = function (name, parent, ...rest) {
  if (parent?.filename === hookPath && name === "react") return react;
  if (parent?.filename === hookPath && name === "@/lib/client-read-cache") return { get clientReadCache() { return cache; } };
  return load.call(this, name, parent, ...rest);
};
const { useSeoRead } = require(hookPath);
Module._load = load;

function mount(store) {
  cache = store;
  const listeners = new Set();
  global.document = { hidden: false,
    addEventListener(type, callback) { if (type === "visibilitychange") listeners.add(callback); },
    removeEventListener(type, callback) { if (type === "visibilitychange") listeners.delete(callback); },
  };
  const owner = { slots: [], effects: [], cursor: 0, invalidations: 0, updates: 0,
    render(url, options) {
      harness = owner; owner.cursor = 0;
      const result = useSeoRead(url, options);
      owner.effects.splice(0).forEach(effect => effect());
      return result;
    },
    visible() { listeners.forEach(listener => listener()); },
    unmount() { owner.slots.forEach(slot => slot?.cleanup?.()); delete global.document; },
  };
  return owner;
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("warm mounts and visible tabs skip redundant state updates but adopt a peer's refreshed value", async t => {
  let calls = 0;
  const store = createClientReadCache(async () => Response.json({ version: ++calls }));
  const key = "/api/seo/worklist";
  await store.read(key);
  const ui = mount(store);
  t.after(ui.unmount);
  assert.equal(ui.render(key).data.version, 1);
  for (let index = 0; index < 10; index++) {
    ui.visible();
    await settle();
  }
  assert.equal(calls, 1);
  assert.equal(ui.updates, 0);
  await store.read(key, true);
  ui.visible();
  await settle();
  assert.equal(ui.render(key).data.version, 2);
  assert.equal(ui.updates, 1);
});

test("closing a panel and returning after expiry never flashes its old snapshot", async t => {
  let time = 0, calls = 0;
  const store = createClientReadCache(async () => Response.json({ version: ++calls }), () => time);
  const key = "/api/seo/analytics?site=rackrate.org&start=2026-12-08&end=2026-12-14";
  const ui = mount(store);
  t.after(ui.unmount);
  ui.render(key);
  await settle();
  assert.equal(ui.render(key).data.version, 1);
  ui.render(null);
  time = 60_000;
  assert.equal(ui.render(key).data, null);
  await settle();
  assert.equal(ui.render(key).data.version, 2);
});

test("rapid page, country and site switches keep same-site paging only and ignore late errors", async t => {
  const releases = new Map();
  const store = createClientReadCache(url => new Promise(resolve => releases.set(url, resolve)));
  const ui = mount(store);
  t.after(ui.unmount);
  const render = url => ui.render(url, { keepPreviousData: true });
  const first = "/api/seo/optimized-pages?site=flatkey.ai&country=US&page=1";
  const second = first.replace("page=1", "page=2");
  const other = first.replace("flatkey.ai", "rackrate.org");
  render(first);
  releases.get(first)(Response.json({ site: "flatkey.ai" }));
  await settle();
  assert.equal(render(second).previousData.site, "flatkey.ai");
  assert.equal(render(first.replace("US", "JP")).previousData, null);
  assert.equal(render(other).previousData, null);
  releases.get(other)(Response.json({ site: "rackrate.org" }));
  releases.get(second)(Response.json({ message: "old failure" }, { status: 503 }));
  releases.get(first.replace("US", "JP"))(Response.json({ site: "flatkey.ai" }));
  await settle();
  assert.equal(render(other).data.site, "rackrate.org");
  assert.equal(render(other).error, null);
  assert.equal(render(second).pending, true);
  releases.get(second)(Response.json({ message: "retry this page" }, { status: 503 }));
  await settle();
  assert.equal(render(second).error, "retry this page");
  render(second).retry();
  assert.equal(render(second).pending, true);
  releases.get(second)(Response.json({ site: "flatkey.ai", page: 2 }));
  await settle();
  assert.equal(render(second).data.page, 2);
  assert.equal(render(second).pending, false);
});

test("fresh snapshots render synchronously on mount and URL changes without mixing ranges", async () => {
  let calls = 0;
  const store = createClientReadCache(async url => Response.json({ url, version: ++calls }));
  await store.read("/api/seo/analytics?country=US");
  await store.read("/api/seo/analytics?country=JP");
  const ui = mount(store);
  assert.equal(ui.render("/api/seo/analytics?country=US").data.url, "/api/seo/analytics?country=US");
  await settle();
  assert.equal(ui.render("/api/seo/analytics?country=JP").data.url, "/api/seo/analytics?country=JP");
  await settle();
  assert.equal(calls, 2);
  assert.equal(ui.render(null).data, null);
  ui.unmount();
});

test("manual refresh is consumed once; visibility and a different URL still reuse fresh data", async () => {
  let calls = 0;
  const store = createClientReadCache(async url => Response.json({ url, version: ++calls }));
  await store.read("/a"); await store.read("/b");
  const ui = mount(store);
  ui.render("/a"); await settle();
  ui.render("/a").retry();
  ui.render("/a"); await settle();
  assert.equal(ui.render("/a").data.version, 3);
  ui.visible(); await settle();
  assert.equal(calls, 3);
  assert.equal(ui.render("/b").data.version, 2); await settle();
  assert.equal(calls, 3);
  ui.unmount();
});

test("invalidating a session immediately hides old state and discards its late response", async () => {
  const releases = [];
  const store = createClientReadCache(() => new Promise(resolve => releases.push(resolve)));
  const ui = mount(store);
  assert.equal(ui.render("/private").data, null);
  store.clear(); assert.equal(ui.invalidations, 1);
  releases[0](Response.json({ session: "old" })); await settle();
  assert.equal(ui.render("/private").data, null);
  releases[1](Response.json({ session: "current" })); await settle();
  assert.equal(ui.render("/private").data.session, "current");
  store.clear();
  assert.equal(ui.render("/private").data, null);
  ui.unmount();
});

test("a failed refresh displays an error and removes the previous success from cache", async () => {
  let failed = false;
  const store = createClientReadCache(async () => failed
    ? Response.json({ message: "temporarily unavailable" }, { status: 503 }) : Response.json({ total: 17 }));
  await store.read("/report");
  const ui = mount(store);
  assert.equal(ui.render("/report").data.total, 17); await settle();
  failed = true;
  ui.render("/report").retry(); ui.render("/report"); await settle();
  const result = ui.render("/report");
  assert.equal(result.data, null);
  assert.equal(result.error, "temporarily unavailable");
  assert.equal(store.peek("/report"), null);
  ui.unmount();
});

test("pending display snapshots expire at four seconds and invalidation subscriptions can be removed", async () => {
  let now = 0, calls = 0, invalidations = 0;
  const store = createClientReadCache(async () => Response.json({ version: ++calls, displaySnapshot: { pending: true } }), () => now);
  const unsubscribe = store.subscribe(() => invalidations++);
  await store.read("/pending");
  now = 3999; assert.equal(store.peekFresh("/pending").version, 1);
  now = 4000; assert.equal(store.peekFresh("/pending"), null);
  await store.read("/pending"); assert.equal(calls, 2);
  store.clear(); assert.equal(store.revision(), 1); assert.equal(invalidations, 1);
  unsubscribe(); store.clear(); assert.equal(invalidations, 1);
});

test("a manual refresh keeps the current view, reports pending immediately, and rejects repeated clicks until it settles", async () => {
  let complete, calls=0;
  const store=createClientReadCache(async()=>{calls++;return calls===1?Response.json({total:17}):new Promise(resolve=>{complete=resolve;});});
  await store.read('/slow-refresh');const ui=mount(store);ui.render('/slow-refresh');await settle();
  const before=ui.render('/slow-refresh');assert.equal(before.pending,false);
  before.retry();before.retry();before.retry();
  const waiting=ui.render('/slow-refresh');assert.equal(waiting.pending,true);assert.equal(waiting.refreshing,true);assert.equal(waiting.data.total,17);
  waiting.retry();assert.equal(calls,2);
  complete(Response.json({total:18}));await settle();
  const done=ui.render('/slow-refresh');assert.equal(done.pending,false);assert.equal(done.data.total,18);ui.unmount();
});

test("unmount releases the visible loading indicator while a shared request finishes in the background", async () => {
  let complete;
  const store=createClientReadCache(()=>new Promise(resolve=>{complete=resolve;}));
  const ui=mount(store);assert.equal(ui.render('/left-page').pending,true);
  assert.equal(interactionFeedback.snapshot().activities.length,1);
  ui.unmount();assert.equal(interactionFeedback.snapshot().activities.length,0);
  complete(Response.json({total:19}));await settle();assert.equal(interactionFeedback.snapshot().activities.length,0);
});

test("an expired visible-page read exposes pending state so its refresh button cannot become a silent no-op", async()=>{
  let now=0,calls=0,complete;
  const store=createClientReadCache(async()=>{calls++;return calls===1?Response.json({total:17}):new Promise(resolve=>{complete=resolve;});},()=>now);
  await store.read('/background-refresh');const ui=mount(store);ui.render('/background-refresh');await settle();
  now=61000;ui.visible();
  const waiting=ui.render('/background-refresh');assert.equal(waiting.pending,true);assert.equal(waiting.refreshing,true);assert.equal(waiting.data.total,17);
  waiting.retry();assert.equal(calls,2);complete(Response.json({total:18}));await settle();
  assert.equal(ui.render('/background-refresh').pending,false);ui.unmount();
});
