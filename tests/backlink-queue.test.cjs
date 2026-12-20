const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const client = join(__dirname, "../scripts/backlink-collection.mjs");
function run(t, command, input, status=0) {
  const dir = mkdtempSync(join(tmpdir(), "backlink-replay-"));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  writeFileSync(join(dir,"input.json"),JSON.stringify(input));
  writeFileSync(join(dir,"fixture.cjs"), `
    const assert = require("node:assert/strict");
    const {items,period} = require("./input.json");
    const queue = {publishers:["prior.example"],due:[],version:0};
    const targets = items[0].targetUrl ? [{market:"US",keyword:"test",language:"en",url:"https://flatkey.ai/blog/example",
      landingIssue:"",auditAt:new Date().toISOString()}] : items.map(({market, keyword}) => ({market,keyword}));
    targets[0].serp = {source:"google-free", pages:items[0].pages};
    const receipts=new Map();
    if (items[0].sources) targets[0].serp.pages=items.map(({url,checkedAt,exact,sources})=>{
      receipts.set(url,new Set(sources.slice(0,5).map(s=>s.url)));
      return {url,comparedAt:checkedAt,storedSources:receipts.get(url).size,exactSources:exact};
    });
    global.fetch = async (url,options) => {
      if (url.endsWith("?view=scope")) return Response.json({period:period||"2026-12-17",targets});
      if(url==="https://flatkey.ai/blog/example") {
        assert(!options.headers.Authorization);
        assert.equal(options.redirect,"manual");
        return Object.defineProperty(new Response('<html lang="en"><link rel="canonical" href="'+url+'"><h1>Sample</h1></html>',
          {headers:{"content-type":"text/html"}}),"url",{value:url});
      }
      if (options.body) {
        const {version,change} = JSON.parse(options.body);
        assert.equal(version,queue.version);
        if (change.action==="import") {
          assert.equal(change.review,true);
          assert.equal(change.items.length,1);
          const key = new URL(change.items[0].sourceUrl).hostname;
          assert.ok(!queue.publishers.includes(key));
          if (key==="check.example" && Number(process.env.STATUS)) {
            return Response.json({message:"review needed"},{status:Number(process.env.STATUS)});
          }
          queue.publishers.push(key);
        } else if(change.action==="compare") {
          assert.ok(Buffer.byteLength(options.body)<128*1024);
          assert.ok(change.items.length<=40);
          for (const item of change.items) {
            const page=targets[0].serp.pages.find(p=>p.url===item.url);
            const seen=receipts.get(item.url);
            assert.equal(page.exactSources,item.exact);
            for (const source of item.sources) seen.add(source.url);
            page.storedSources=seen.size;
          }
        } else {
          assert.equal(change.action,"supplement");
          assert.ok(change.items.length<=25);
          assert.ok(Buffer.byteLength(options.body)<126*1024);
          for (const item of change.items) {
            const target = targets.find(row=>row.keyword===item.keyword);
            assert.ok(!target.serp);
            target.serp = {...item,period,source:"google-free"};
          }
        }
        queue.version++;
      }
      return Response.json(queue);
    };
  `);
  return spawnSync(process.execPath,["--require","./fixture.cjs",client,command,"input.json"],
    {cwd:dir,env:{SEO_IMPORT_TOKEN:"fixture",STATUS:String(status)},encoding:"utf8"});
}
test("collect all missing word receipts across batches, skipping an existing snapshot",t=>{
  const items = Array.from({length:53},(_,i)=>({market:"US",keyword:"word"+i,checkedAt:"2026-12-16T05:00:00Z",
    queryUrl:"https://www.google.com/search?q=word"+i,
    pages:Array.from({length:10},(_,j)=>({position:j+1,url:"https://example.com/"+j}))}));
  const result=run(t,"supplement",{period:"2026-12-01",items});
  assert.equal(result.status,0,result.stderr);
  const summary=JSON.parse(result.stdout.split("\n")[0]);
  assert.equal(summary.verified,52);
  assert.equal(summary.version,3);
});
test("resume by publisher, retain validation failures and stop on conflicts",t=>{
  const items=["prior","first","first","check","last"].map(name=>({
    sourceUrl:"https://"+name+".example/",channel:"free",profile:{},market:"US",keyword:"test",targetUrl:"https://flatkey.ai/blog/example"}));
  items.push({...items[1],sourceUrl:"https://absent.example/",targetUrl:"https://flatkey.ai/blog/missing"});
  const batch={review:true,items};
  const result=run(t,"propose",batch,400);
  assert.equal(result.status,1);
  const summary=JSON.parse(result.stdout);
  assert.deepEqual(summary.recorded,["first.example","last.example"]);
  assert.equal(summary.rejected[0].publisher,"check.example");
  assert.equal(summary.rejected[1].reason,"unmatched_target");
  assert.equal(summary.version,2);
  const conflict=run(t,"propose",batch,409);
  assert.equal(conflict.status,1);
  assert.match(conflict.stderr,/409 review needed/);
  assert.equal(conflict.stdout,"");
});

test("large citation pages split on UTF-8 bytes, resume at equal timestamps and keep all pages",t=>{
  const items=Array.from({length:86},(_,i)=>({
    url:"https://rival.org/page/"+i,checkedAt:"2026-12-10T12:00:00Z",note:"test",
    sampled:i?9:1050,exact:i?9:1050,domains:1,
    sources:Array.from({length:i?9:1050},(_,j)=>({
      url:"https://publisher.org/articles/"+j,anchor:"词".repeat(i?1:260),rel:"nofollow",verified:true,
    })),
  }));
  const result=run(t,"compare",{period:"2026-12-01",items});
  assert.equal(result.status,0,result.stderr);
  const summary=JSON.parse(result.stdout.split("\n")[0]);
  assert.ok(summary.version>5);
  assert.equal(summary.compared,86);
  assert.equal(summary.stored,1050+85*9);
  assert.equal(summary.remaining,0);
});
