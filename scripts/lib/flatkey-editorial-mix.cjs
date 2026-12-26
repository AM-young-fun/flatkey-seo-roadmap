"use strict";

// Called on one Friday–Thursday agenda at a time. The authoritative order
// and its source hash stay untouched even when the execution slot is deferred.
const GPU_LIMIT = 3;
const hardware = new RegExp(require("./flatkey-hardware.json").pattern, "iu");
const tokens = /\b(?:tokens?|tokeni[sz]\w*|kv cache|prompt caching|cache hit|cached input|prefix caching|input pricing|output pricing|metering|prefijos|prefixos|context window|context truncation|truncado de contexto)\b|输入输出价格|词元|按量计费|トークン|プロンプトキャッシュ/iu;
const api = /\b(?:apis?|sdk|gateways?|routers?|openrouter|litellm|webhooks?|http|endpoints?|payloads?|pasarelas?|curl|401|429)\b|接口|网关|接入|ゲートウェイ|エンドポイント/iu;
function classify(order = {}) {
  if (!order) return "Other";
  const text = [order.title, order.keyword, order.pageUrl, order.model, order.category, order.topic]
    .filter(v => typeof v === "string").join(" ").normalize("NFKC").replace(/[-_]/g, " ");
  if (order.business === "CLOUD_GPU" || hardware.test(text)) return "GPU";
  if (tokens.test(text)) return "Token";
  if (api.test(text)) return "API";
  return "Other";
}
const rank = order => ({Token:0, API:1, Other:2, GPU:3})[classify(order)];
const blog = o => o?.id && o.lane !== "tool" && o.type !== "tool" && o.kind !== "tool" &&
  (!o.siteDomain || o.siteDomain === "flatkey.ai");
const started = o => Boolean(o.draftHash || o.draftStartedAt || ["drafting","review","held"].includes(o.state) ||
  ["drafting","review_pending","approved","published","verified","observing"].includes(o.status) ||
  (o.state === "blocked" && o.evidenceHash));
const markets = {US:0, ES:1, BR:2, JP:3};
const gpuOrders = rows => rows.filter(o => blog(o) && classify(o) === "GPU");
function weeklyMix(orders) {
  const gpu = new Map();
  for (const o of gpuOrders(orders)) {
    if (!gpu.has(o.id) || started(o)) gpu.set(o.id, o);
  }
  const sorted = [...gpu.values()].sort((a,b) => Number(started(b))-Number(started(a)) ||
    (a.date || "").localeCompare(b.date || "") || (markets[a.country] ?? 3)-(markets[b.country] ?? 3) ||
    (a.index ?? 0)-(b.index ?? 0) || a.id.localeCompare(b.id));
  const selected = new Set(sorted.slice(0, GPU_LIMIT).map(o => o.id));
  const deferred = new Set(sorted.filter(o => !selected.has(o.id) && !started(o)).map(o => o.id));
  return {selected, deferred, gpuCount:gpu.size};
}
function deferredSlots(slots) {
  const {deferred} = weeklyMix(slots.map(s => s.order));
  for (const s of slots) if (s.gpuDeferred && s.order) deferred.add(s.order.id);
  return deferred;
}
// A claim cannot award itself priority by switching its own state to drafting.
// Old agendas above the cap can be reduced and their drafts can be reconciled.
function permitsUpdate(previous, next, action, id) {
  const before = new Map(gpuOrders(previous).map(o => [o.id,o]));
  const proposed = gpuOrders(next);
  if (proposed.length > GPU_LIMIT && proposed.some(o => {
    const old = before.get(o.id);
    return !old || old.sourceHash !== o.sourceHash ||
      (action === "replace" && ["date","index","country","lane","title","keyword","pageUrl","model","taskId"]
        .some(key => old[key] !== o[key]));
  })) return false;
  if (action === "claim" || action === "bind") {
    const original = previous.find(o => o.id === id);
    const asProposed = next.map(o => o.id === id ? {...original, keyword:o.keyword, pageUrl:o.pageUrl} : o);
    return !weeklyMix(asProposed).deferred.has(id);
  }
  return true;
}

module.exports = {GPU_LIMIT, classify, rank, weeklyMix, deferredSlots, permitsUpdate};
