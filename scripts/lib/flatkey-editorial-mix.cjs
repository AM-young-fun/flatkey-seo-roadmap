"use strict";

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
// Historical snapshots can carry deferred slots. New projections only count topics.
function deferredSlots(slots) {
  return new Set(slots.filter(s=>s.gpuDeferred && s.order).map(s=>s.order.id));
}

module.exports = {classify, rank, deferredSlots};
