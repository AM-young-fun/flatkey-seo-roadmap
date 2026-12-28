// Minimal reviewed intake for positive server transition and projection fixtures.
module.exports = function intake(order, observed = order.date) {
  const refresh = order.lane === "refresh";
  return { country: order.country, raw: order.keyword, language: order.queryLanguage, target: order.pageUrl,
    source: "Local search", observed, intent: "Compare API options", sourceReceipt: order.story?.marketHash ?? "9".repeat(64),
    duplicateCheckHash: "d".repeat(64), pending: 0, redirected: false, cmsMatches: refresh ? 1 : 0, inSitemap: refresh,
    ...(refresh ? { originalCmsId: "article-1", currentVersion: "e".repeat(64) } : {}) };
};
