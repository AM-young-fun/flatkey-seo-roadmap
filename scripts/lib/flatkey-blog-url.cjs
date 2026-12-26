"use strict";

// Only the final path component is a slug. Dates in the original query,
// headings, source citations and historical canonicals remain untouched.
function hasBlogYear(url) {
  if (typeof url !== "string" || !url) return false;
  const slug = url.split(/[?#]/, 1)[0].replace(/\/+$/, "").split("/").pop();
  // Include compact year/month and calendar-date slugs, but not model
  // identifiers such as gpt-4, h200, 4090 or a 20260-token limit.
  return /(?:^|-)(?:19|20)\d{2}(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?)?(?:-|$)/.test(slug);
}

module.exports = { hasBlogYear };
