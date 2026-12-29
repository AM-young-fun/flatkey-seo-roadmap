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

test("page performance sorts before pagination, keeps one lead per active page and never changes ranks",()=>{
  const {orderRankings}=require("../src/lib/combined-rankings.ts");
  const one=row("quiet",1),two=row("active",1),three=row("another",3),four=row("duplicate",6,{url:two.url});
  const five=row("converts",10),six=row("unknown",1);
  const original=[one,six,two,three,four,five],copy=structuredClone(original);
  const pages=new Map([
    [one.url,{clicks:0,impressions:10,sessions:null}],
    [two.url,{clicks:11,impressions:2192,sessions:9}],
    [three.url,{clicks:2,impressions:6,sessions:2}],
    [five.url,{clicks:2,impressions:6,sessions:2}],
  ]);
  const paths=new Map([["/blog/converts",{users:2,registrations:1,registrationRate:.5}]]);
  const sorted=order=>orderRankings(original,order,pages,paths).map(r=>r.keyword);
  assert.deepEqual(sorted("performance"),["active","converts","another","duplicate","quiet","unknown"]);
  assert.deepEqual(sorted("clicks"),["active","duplicate","another","converts","quiet","unknown"]);
  assert.equal(sorted("registrationRate")[0],"converts");
  assert.equal(sorted("rank")[0],"quiet");
  assert.deepEqual(orderRankings(original,"performance",new Map(),new Map()),copy);
  assert.deepEqual(orderRankings([one,four],"performance",pages,paths),[four,one]);
  assert.deepEqual(original,copy);
});

test("query and fragment URLs never inherit path conversions for sorting or display",()=>{
  const {rankingPath,orderRankings}=require("../src/lib/combined-rankings.ts");
  const plain=row("observed",9);
  const path={users:6,registrations:2,registrationRate:2/6};
  const paths=new Map([["/blog/observed",path]]);
  assert.equal(rankingPath(plain.url,paths),path);
  for(const suffix of ["?q=other","#section"]){
    const variant=row("variant",1,{url:plain.url+suffix});
    assert.equal(rankingPath(variant.url,paths),undefined);
    assert.deepEqual(orderRankings([variant,plain],"registrationRate",new Map(),paths),[plain,variant]);
  }
});

test("band entries use chart identity and distinguish net changes from missing observations",()=>{
 const {bandMovement}=require("../src/lib/combined-rankings.ts");
 const before=[row("Ａ  API",2),row("rise",9),row("fall",1),row("absent",3)];
 const after=[row("a api",1,{country:"BR"}),row("rise",3),row("fall",5),row("new",2)];
 assert.equal(bandMovement(after,null,1,3),null);
 const top=bandMovement(after,before,1,3);
 assert.deepEqual([...top.entered.values()],[9,null]);
 assert.equal(top.absent,2);
 assert.equal(top.net,0);
 assert.deepEqual([...bandMovement(after,before,1,10).entered.keys()],[after[3]]);
 assert.deepEqual([...bandMovement(after,before,4,10).entered.values()],[1]);
});

test("Ahrefs organic positions fill gaps once across markets and never override measured exclusions",()=>{
 const period={serp:snapshot([row("ABC",7)]),mobile:null,database:snapshot([row("gone",5,{superseded:true}),row("known",2)])};
 const result=combinedSnapshot(period,{observedAt:"2026-12-24T07:52:31Z",
   rankings:[row("abc",1),row("gone",1),row("known",3),row("New",3),row("new",1,{country:"BR"}),row("tail",99)]});
 assert.deepEqual(result.ranked.map(r=>[r.keyword,r.rank,r.source]),[["new",1,"ahrefs"],["known",2,"database"],["ABC",7,"serp"],["tail",99,"ahrefs"]]);
 assert.equal(result.measured,1);
 assert.equal(combinedSnapshot(period).ranked.length,2);
});
test("the directory preserves markets and URLs without changing the historical word series",()=>{
  const {rankingDirectory}=require("../src/lib/combined-rankings.ts");
  const first=row("GPU rental",12);
  const second={...first,country:"JP",rank:4};
  const third={...first,url:"https://flatkey.ai/ja/blog/gpu",rank:6};
  const period={periodKey:"2026-12-15",serp:snapshot([first]),database:null,mobile:null};
  const ahrefs={observedAt:"2026-12-29T06:19:46Z",rankings:[{...first,rank:2},second,third,third]};
  assert.deepEqual(rankingDirectory(period,ahrefs).map(r=>[r.rank,r.country,r.source]),[[4,"JP","ahrefs"],[6,"US","ahrefs"],[12,"US","serp"]]);
  assert.equal(combinedSnapshot(period).ranked.length,1);
});
