require("./register-ui-modules.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { outreachStats } = require("../src/lib/outreach-stats.ts");
const { flowTabs } = require("../src/lib/backlink-flow.ts");

const now = new Date("2026-12-25T03:05:00Z");
const at = now.toISOString();
const hash = s => createHash("sha256").update(s).digest("hex");
const report = (...items) => outreachStats({ items }, now);
function row(id, changes = {}) {
  return { id, sourceUrl: "https://" + id + ".example/post", contact: id + "@publisher.example",
    market: "US", channel: "editorial", category: "other", keyword: "private term",
    targetUrl: "https://flatkey.ai/blog/prices", history: [], stage: "contacted", expenses: [], ...changes };
}
function delivered(id, changes = {}) {
  return row(id, { flow: { conversation: hash(id + "thread"), lastContact: at },
    history: [{ at, label: "已联系", note: "", observedAt: at, flowProof: hash(id + "delivery"),
      flowDigest: hash(id + "digest"), messageKey: hash(id + "message") }], ...changes });
}
function reply(id) {
  return { at, label: "已回复", note: "private note", receipt: {
    kind: "human", receivedAt: at, proof: hash(id + "reply"), excerpt: "Private acceptance" } };
}

test("a real reserve, delivery, reply, placement and lost-link sequence keeps six tabs and one cohort", t => {
  const Module = require("node:module");
  const load = Module._load;
  const { flowSnapshot, recordFlow } = (() => {
    Module._load = function (name, ...args) {
      return name === "server-only" ? {} : load.call(this, name, ...args);
    };
    try { return require("../src/lib/backlink-events.ts"); }
    finally { Module._load = load; }
  })();
  t.mock.timers.enable({ apis: ["Date"], now: +now });
  const item = row("real", { stage: "approved", draft: "private copy", pitch: "private pitch" });
  const landing = { checkedAt: at, status: 200, canonical: true, indexable: true, language: true, inSitemap: true };
  const rankedPage = "https://rival.org/api";
  const serp = {period:"2026-12-25",checkedAt:at,pages:Array.from({length:10},(_,i)=>({position:i+1,url:i?rankedPage+"/"+i:rankedPage}))};
  const quality = {sourceUrl:item.sourceUrl,target:item.targetUrl,rankedPage,checkedAt:at,score:86,dimensions:[25,20,16,15,8,2],
    reportProof:hash("report"),proofs:["domain","page","relevance","source"].map(hash)};
  const scope = {period:serp.period, targets: [{ serp, market: "US", language: "en", keyword: item.keyword, core: true,
    token: false, url: item.targetUrl, landing }] };
  let book = { items: [item], landingChecks: { [item.targetUrl]: landing } }, version = 1;
  function apply(event) {
    const { digest, rows: [{ key, family, binding }] } = flowSnapshot(book, version, now);
    book = recordFlow(book, version, { version, digest, event: { key, family, binding, observedAt: at, ...event } }, now, scope);
    version++;
    return outreachStats(book, now, scope).overall;
  }
  const authorization = hash("auth"), material = hash("draft"), conversation = hash("thread");
  const pending = apply({ action: "reserve", kind: "contact", proof: hash("reserve"), authorization, material, qualityProof:hash("quality"), quality,
    replyProof: null, conversation: null });
  assert.equal(pending.uncertain, 1);
  assert.equal(pending.humanReplyRate, null);
  assert.equal(pending.humanReplyTargetMet, null);
  const deliveredStats = apply({ action: "delivered", proof: hash("send"), reservation: hash("reserve"),
    authorization, material, conversation, sentAt: at, message: hash("outbound") });
  assert.equal(deliveredStats.confirmedDelivered, 1);
  assert.equal(deliveredStats.humanReplyRate, 0);
  const { receipt } = reply("real");
  assert.equal(apply({ action: "inbound", conversation, message: hash("inbound"),
    receipt, proof: receipt.proof, priceChecked: true }).humanReplies, 1);
  const live = apply({ action: "placement", proof: hash("live"), published: "2026-12-25", url: item.sourceUrl,
    target: item.targetUrl, anchor: "API", rel: "editorial", status: 200, indexable: true, visible: true,
    exactDestination: true, paid: false });
  assert.equal(live.verifiedSuccessRate, 1);
  assert.equal(apply({ action: "failure", proof: hash("lost"), code: "lost" }).verifiedSuccessRate, 0);
  assert.deepEqual(Object.keys(flowTabs), ["all", "contact", "waiting", "quote", "returned", "live"]);
});

test("the threshold is strictly above one in ten, never rounded, and automatic replies cannot inflate it", () => {
  const rows = Array.from({ length: 10 }, (_, i) => delivered("pub" + i));
  rows[0].history.unshift(reply("pub0"));
  rows[0].history.unshift({ at, label: "跟进", outcome: "auto", note: "" });
  rows[1].history.unshift({ at, label: "跟进", outcome: "auto", note: "" });
  rows[2].history.unshift({ at, label: "已回复", note: "human" });
  const result = report(...rows).overall;
  assert.equal(result.confirmedDelivered, 10);
  assert.equal(result.humanReplies, 1);
  assert.equal(result.autoOnly, 1);
  assert.equal(result.humanReplyRate, 0.1);
  assert.equal(result.humanReplyTargetMet, false);
  assert.equal(report(...rows.slice(0, 9)).overall.humanReplyTargetMet, true);
});

test("legacy contact, bounce, uncertain, pending, and self-published rows provide no delivery proof", () => {
  const bounced = delivered("b");
  bounced.flow.failure = "bounce";
  const uncertain = delivered("c");
  uncertain.history.unshift({ at, label: "跟进", outcome: "uncertain", note: "" });
  const stats = report(row("a", { history: [reply("a")] }), bounced, uncertain, row("d", { stage: "approved" }),
    row("e", { sourceUrl: "https://docs.flatkey.ai/article" }), row("f", { sourceUrl: "invalid" }));
  const c = stats.overall;
  assert.equal(stats.excludedSourceRows, 2);
  assert.equal(c.publishers, 4);
  assert.equal(c.unpairedHumanReplies, 1);
  assert.equal(c.confirmedDelivered, 0);
  assert.equal(c.notContacted, 1);
  assert.equal(c.bounced, 1);
  assert.equal(c.uncertain, 1);
  assert.equal(c.deliveryUnknown, 1);
  assert.equal(c.verifiedSuccessRate, null);
});

test("publisher aliases are deduplicated without transferring replies across targets", () => {
  const a = delivered("one", { sourceUrl: "https://news.same.example/a" });
  const b = row("two", { sourceUrl: "https://same.example/b", targetUrl: "https://flatkey.ai/models/a",
    history: [reply("two")] });
  const result = report(a, b);
  assert.equal(result.overall.publishers, 1);
  assert.equal(result.overall.confirmedDelivered, 1);
  assert.equal(result.overall.humanReplies, 0);
  assert.equal(result.overall.unpairedHumanReplies, 1);
  assert.equal(result.overall.rateState, "partial-delivery");
  assert.equal(result.overall.humanReplyRate, null);
  assert.equal(result.overall.verifiedSuccessRate, null);
  assert.equal(result.byTarget.unbound.publishers, 1);
  assert.deepEqual(result, report(b, a));
});

test("missing and mixed delivery proofs suppress rates and target decisions without losing evidenced counts", () => {
  const verified = delivered("one");
  const unknown = row("two", { stage: "replied", history: [reply("two")] });
  const missing = report(unknown).overall;
  assert.equal(missing.rateState, "missing-delivery");
  assert.equal(missing.unpairedHumanReplies, 1);
  const partial = report(verified, unknown).overall;
  assert.equal(partial.rateState, "partial-delivery");
  assert.equal(partial.confirmedDelivered, 1);
  assert.equal(partial.deliveryUnknown, 1);
  assert.equal(partial.humanReplyRate, null);
  assert.equal(partial.humanReplyTargetMet, null);
  assert.equal(partial.verifiedSuccessRate, null);
  assert.equal(report(verified).overall.rateState, "verified");
  assert.equal(report().overall.rateState, "no-deliveries");
});

test("a quote and a signed delivery alone never establish a published placement", () => {
  const item = delivered("one", { stage: "replied" });
  const quote = reply("one");
  quote.receipt.quote = "USD 80";
  quote.receipt.excerpt = "USD 80 for one insertion";
  item.history.unshift(quote);
  const counts = report(item).overall;
  assert.equal(counts.humanReplies, 1);
  assert.equal(counts.verifiedLive, 0);
  assert.equal(counts.verifiedSuccessRate, 0);
  assert.equal(counts.paidCents, null);
});

test("shared intake and repeated proof across publishers do not create credit", () => {
  const a = delivered("one"), b = delivered("two");
  assert.equal(report(a, { ...b, contact: a.contact }).overall.ambiguousPublishers, 2);
  assert.equal(report(a, { ...b, contact: a.contact }).overall.confirmedDelivered, 0);
  a.history.unshift(reply("same"));
  b.history.unshift(reply("same"));
  assert.equal(report(a, b).overall.humanReplies, 0);
});

test("an approved receipt attachment survives a later inquiry, but its timestamp cannot precede delivery", () => {
  const { attachReply } = require("../src/lib/backlink-receipts.ts");
  const item = delivered("one", { stage: "replied" });
  const earlier = "2026-12-24T04:00:00Z", later = "2026-12-24T05:00:00Z";
  item.flow.lastContact = earlier;
  item.history[0].at = item.history[0].observedAt = earlier;
  item.history.unshift({ at: later, label: "已回复", note: "" });
  const op = { action: "replyEvidence", id: item.id, loggedAt: later, keyword: item.keyword, market: item.market,
    sourceUrl: item.sourceUrl, targetUrl: item.targetUrl, receipt: { ...reply("one").receipt, receivedAt: later } };
  const saved = attachReply({ items: [item] }, op, now);
  assert.equal(outreachStats(saved, now).overall.humanReplies, 1);
  const followup = structuredClone(saved.items[0]);
  followup.flow.lastContact = at;
  followup.history.unshift({ label: "询价已发出", at, observedAt: at, note: "",
    messageKey: hash("inquiry message"), flowDigest: hash("inquiry digest"), flowProof: hash("inquiry proof") });
  assert.equal(report(followup).overall.humanReplies, 1);
  followup.history[1].receipt.receivedAt = "2026-12-23T05:00:00Z";
  assert.equal(report(followup).overall.humanReplies, 0);
});

test("inconsistent or incomplete flow metadata never certifies delivery or reply", () => {
  for (const bad of [{ messageKey: "" }, { flowProof: "bad" }, { flowDigest: "" },
    { observedAt: "2026-12-25T03:05:00" }, { observedAt: "2026-12-25T04:05:00Z" }]) {
    const item = delivered("one");
    Object.assign(item.history[0], bad);
    assert.equal(report(item).overall.confirmedDelivered, 0);
  }
  const item = delivered("two");
  item.history.unshift({ ...reply("one"), flowProof: hash("wrong proof"), flowDigest: hash("digest"),
    observedAt: at, messageKey: hash("reply message") });
  assert.equal(report(item).overall.humanReplies, 0);
});

test("model and article groups require the exact target and market, with optional registry corroboration", () => {
  const model = delivered("one", { market: "BR", targetUrl: "https://flatkey.ai/pt/models/org~2Fmodel-4.1" });
  const blog = delivered("two", { market: "ES", targetUrl: "https://flatkey.ai/es/blog/api" });
  const other = delivered("three", { targetUrl: "https://flatkey.ai/gateway" });
  const invalid = ["/models", "/blog", "/models/prompts", "/models/a/prompts/b", "/blog/test?query=1",
    "/es/blog/test", "/blog/test/", "/blog/../blog/a", "/blog/%2F", "/dashboard/test"];
  const groups = report(model, blog, other, ...invalid.map((path, i) => delivered("bad" + i,
    { targetUrl: "https://flatkey.ai" + path }))).byTarget;
  assert.equal(groups.modelDetail.publishers, 1);
  assert.equal(groups.blogArticle.publishers, 1);
  assert.equal(groups.other.publishers, 1);
  assert.equal(groups.unbound.publishers, invalid.length);
  const match = { market: "BR", language: "pt-BR", keyword: model.keyword, url: model.targetUrl };
  for (const targets of [[], [match, match], [{ ...match, keyword: "different" }], [{ ...match, language: "pt" }]]) {
    assert.equal(outreachStats({ items: [model] }, now, { targets }).byTarget.unbound.publishers, 1);
  }
  assert.equal(outreachStats({ items: [model] }, now, { targets: [match] }).byTarget.modelDetail.publishers, 1);
});

test("only a valid same-row acceptance can become a live success; future replies and stale targets stay out", () => {
  const item = delivered("one", { stage: "live" });
  item.publication = { url: item.sourceUrl, anchor: "API", rel: "editorial", date: "2026-12-25" };
  assert.equal(report(item).overall.verifiedLive, 0);
  item.history.unshift({ at, label: "人工验收上线", note: "manual check" });
  assert.equal(report(item).overall.verifiedLive, 1);
  assert.equal(outreachStats({ items: [item], landingChecks: { [item.targetUrl]: { status: 410, checkedAt: at } } },
    now).overall.verifiedLive, 0);
  item.publication.url = "https://other.example/post";
  item.history.unshift({ ...reply("later"), at: "2026-12-26T00:00:00Z" });
  assert.equal(report(item).overall.verifiedLive, 0);
  assert.equal(report(item).overall.humanReplies, 0);
});

test("only evidenced payments are summed once, including extras, with no private data or mutations", () => {
  const quote = { state: "paid", id: "payment", month: "2026-12", amountCents: 1000, extraCents: 25,
    receipt: "private payment receipt", evidence: "private price evidence" };
  const item = delivered("one", { expenses: [quote, { ...quote }, { ...quote, id: "reserved", state: "reserved" },
    { ...quote, id: "missing", receipt: "" }, { ...quote, id: "invalid", amountCents: 12.25 }] });
  item.history.unshift(reply("one"));
  const original = structuredClone(item);
  const result = report(item);
  assert.equal(result.overall.paidCents, 1025);
  assert.equal(result.overall.paidCount, 1);
  assert.equal(result.overall.unverifiedPayments, 2);
  assert.equal(report(row("empty")).overall.paidCents, null);
  assert.doesNotMatch(JSON.stringify(result), /private|@|https:|[a-f0-9]{64}/i);
  assert.deepEqual(item, original);
});

test("the JP path prefix is removed only after exact market and language checks", () => {
  const jp=delivered("jp",{market:"JP",targetUrl:"https://flatkey.ai/ja/blog/gemini-api-pricing"});
  assert.equal(report(jp).byTarget.blogArticle.publishers,1);
  assert.equal(report({...jp,market:"US"}).byTarget.unbound.publishers,1);
  assert.equal(report({...jp,targetUrl:"https://flatkey.ai/ja/blog"}).byTarget.unbound.publishers,1);
});
