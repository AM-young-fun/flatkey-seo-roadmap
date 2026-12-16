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
    const targets = items.map(({market, keyword}) => ({market,keyword}));
    targets[0].serp = {source:"google-free", pages:items[0].pages};
    global.fetch = async (url,options) => {
      if (url.endsWith("?view=scope")) return Response.json({period,targets});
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
    sourceUrl:"https://"+name+".example/",channel:"free",profile:{}}));
  const batch={review:true,items};
  const result=run(t,"propose",batch,400);
  assert.equal(result.status,1);
  const summary=JSON.parse(result.stdout);
  assert.deepEqual(summary.recorded,["first.example","last.example"]);
  assert.equal(summary.rejected[0].publisher,"check.example");
  assert.equal(summary.version,2);
  const conflict=run(t,"propose",batch,409);
  assert.equal(conflict.status,1);
  assert.match(conflict.stderr,/409 review needed/);
  assert.equal(conflict.stdout,"");
});
