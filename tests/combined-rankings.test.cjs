const { test } = require("node:test");
const assert = require("node:assert/strict");
require("./register-ui-modules.cjs");
const { combinedSnapshot } = require("../src/lib/combined-rankings.ts");

const row = (keyword, rank, source = {}) => ({
  keyword, country: "US", rank, url: "https://flatkey.ai/blog/" + keyword.replaceAll(" ", "-"),
  checkedAt: "2026-12-22T05:00:00Z", ...source,
});
const snapshot = (ranked, extra = {}) => ({
  ranked, collectedAt: "2026-12-22T05:00:00Z", markets: ["US"], basis: "growth",
  outside: 0, unconfirmed: 0, complete: false, ...extra,
});

test("desktop measured rows win over mobile and Labs, while mobile fills measured gaps", () => {
  const result = combinedSnapshot({
    periodKey: "2026-12-15",
    serp: snapshot([row("GPU API", 10), row("Desktop only", 80)]),
    mobile: snapshot([row("GPU  API", 30), row("Mobile only", 3)]),
    database: snapshot([row("GPU API", 1), row("Desktop only", 2), row("Labs only", 5)]),
  });
  assert.equal(result.measured, 3);
  assert.equal(result.indexed, 1);
  assert.deepEqual(result.ranked.map(row => [row.keyword, row.rank, row.source]), [
    ["Mobile only",3,"mobile"],["Labs only",5,"database"],["GPU API",10,"serp"],["Desktop only",80,"serp"],
  ]);
});

test("a superseded Labs row never returns and undated rows do not add terms", () => {
  const result = combinedSnapshot({
    periodKey: "2026-12-15",
    serp: snapshot([row("Measured", 2)]),
    mobile: null,
    database: snapshot([row("Old", 1, {superseded:true}), row("No date", 2, {checkedAt:null}), row("Measured", 1)]),
  });
  assert.deepEqual(result.ranked.map(row => [row.keyword,row.source]), [["Measured","serp"]]);
});

test("empty measured snapshots can use Labs, but brand-excluded Labs remains unavailable", () => {
  const result = combinedSnapshot({
    periodKey:"2026-12-15", serp:null, mobile:null,
    database:snapshot([row("Indexed", 50)], {brandExcludedAtSource:true}),
  });
  assert.deepEqual(result.ranked.map(row=>row.keyword),["Indexed"]);
  assert.equal(result.measured,0);
  assert.equal(result.indexed,1);
  assert.equal(result.brandUnavailable,true);
  assert.equal(combinedSnapshot(null),null);
});

test("invalid and duplicate rows are ignored without mutating source snapshots", () => {
  const source = snapshot([row("GPU API", 2), row("GPU  API", 5), row("Bad", 0), row("Future", 3,{checkedAt:""})]);
  const before = JSON.stringify(source);
  const result = combinedSnapshot({periodKey:"2026-12-15",serp:source,mobile:null,database:null});
  assert.deepEqual(result.ranked.map(row=>[row.keyword,row.rank]),[["GPU API",2]]);
  assert.equal(JSON.stringify(source),before);
});

test("the best device wins, including mobile, and a measured zero differs from no data", () => {
  const result = combinedSnapshot({
    periodKey:"2026-12-15", serp:snapshot([row("GPU API", 12)]),
    mobile:snapshot([row("ＧＰＵ  api", 7, {country:"ES",url:"https://flatkey.ai/es/blog/gpu"})]),
    database:snapshot([row("GPU API", 1)], {brandExcludedAtSource:true}),
  });
  assert.deepEqual(result.ranked.map(r=>[r.keyword,r.rank,r.source,r.country,r.url]),
    [["ＧＰＵ  api",7,"mobile","ES","https://flatkey.ai/es/blog/gpu"]]);
  assert.equal(result.brandUnavailable,false);
  const period={periodKey:"2026-12-15",serp:null,mobile:null,database:null};
  assert.equal(combinedSnapshot(period),null);
  assert.deepEqual(combinedSnapshot({...period,serp:snapshot([])}),{ranked:[],measured:0,indexed:0,brandUnavailable:false});
  assert.equal(combinedSnapshot({...period,serp:snapshot([]),database:snapshot([],{brandExcludedAtSource:true})}).brandUnavailable,false);
});
