"use strict";
const assert = require("node:assert/strict");
const {test} = require("node:test");
const {createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {run, parseArgs, preflight} = require("../scripts/seo-loop/dashboard.cjs");

const day = "2026-12-16";
const prefix = "seo-loop-20261216";
const options = (...args) => parseArgs(args,day);
const silent = () => {};

function files(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"loop-offline-"));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const file = name => path.join(dir,name+".json");
  const read = name => JSON.parse(fs.readFileSync(file(name)));
  function put(name,obj) { fs.writeFileSync(file(name),JSON.stringify(obj)); }
  const action = id => ({id,title:id,reason:"展示增长",taskId:null});
  put("daily",{id:prefix,day,title:"巡检",actions:[action("a"),action("b")],rankings:[{}]});
  const parts = ["movements","movements-2"];
  for (const name of parts) put(name,{id:prefix+"-"+name,day,title:name,actions:[action(name)]});
  function seal(names=parts) {
    const sha256 = Object.fromEntries(["daily",...names].map(name =>
      [name,createHash("sha256").update(fs.readFileSync(file(name))).digest("hex")]));
    put("movement-batches",{day,parts:names,sha256});
  }
  seal();
  return {dir,put,read,file,seal};
}

test("publish daily sends every listed movement once and verifies work IDs from readback",async t=>{
  const {dir,read} = files(t);
  const sent = [];
  const queries = [];
  let current;
  await run(dir,options("publish","movements","daily","movements-2"),async (params,body) => {
    if (body) {
      current = body.report;
      sent.push(current.id);
      return {id:current.id,version:1,changed:true};
    }
    queries.push(params);
    return {reports:[{...current,version:1,read:false}],taskLinks:{[prefix]:{a:"same",b:"same"}}};
  },silent);
  assert.deepEqual(sent,[prefix,prefix+"-movements",prefix+"-movements-2"]);
  assert.deepEqual(queries,["?rankings=1","",""]);
  const receipt = read("daily-ack");
  assert.deepEqual(receipt.taskLinks,{a:"same",b:"same"});
  assert.deepEqual(receipt.taskIds,["same"]);
  assert.equal(receipt.linkedActions,2);
  assert.equal(receipt.taskCount,1);
  assert.equal(read("movements-2-ack").taskCount,0);
});

test("a new empty period publishes one empty movement and skips old shards",t=>{
  const {dir,put,read,seal} = files(t);
  put("movements",{...read("movements"),actions:[]});
  seal(["movements"]);
  const reports = preflight(dir,options("publish","daily"));
  assert.deepEqual(reports.map(r=>r.name),["daily","movements"]);
  assert.deepEqual(reports[1].body.report.actions,[]);
  assert.throws(()=>preflight(dir,options("publish","movements-2")),/stale/);
});

test("preflight rejects incomplete, stale, mismatched and unverified batches before posting",async t=>{
  const {dir,put,read,seal,file} = files(t);
  let calls = 0;
  const check = async () => {
    await assert.rejects(run(dir,options("publish","daily"),async()=>{calls++},silent));
    assert.equal(calls,0);
  };
  put("movement-batches",{day,parts:["movements","movements-3"]});
  await check();
  put("movement-batches",{day:"2026-12-15",parts:["movements"]});
  await check();
  seal();
  put("daily",{...read("daily"),title:"new"});
  await check();
  seal();
  put("movements-2",{...read("movements-2"),title:"new"});
  await check();
  put("movements-2",{...read("movements-2"),id:prefix+"-movements"});
  seal();
  await check();
  seal(["movements"]);
  put("daily-evidence-gap",{day,status:"unverified"});
  await check();
  put("daily-evidence-gap",{day,status:"resolved"});
  fs.unlinkSync(file("movement-batches"));
  await check();
});

test("invalid task link readback never produces a verified receipt",async t=>{
  const {dir,read,file} = files(t);
  const report = read("movements");
  await assert.rejects(run(dir,options("publish","movements"),async (_,body) => body
    ? {id:report.id,version:1} : {reports:[{...report,version:1}],taskLinks:{[report.id]:{wrong:"no"}}},silent),/task links/);
  assert.equal(fs.existsSync(file("movements-ack")),false);
});

test("queue stores only verified fields privately and logs aggregate counts",async t=>{
  const {dir,file,read} = files(t);
  const signal = {id:"s",kind:"增长加推",title:"term",reason:"evidence",next:"check",day,
    reportId:prefix,window:day,decision:"pending",note:"",taskId:null,extra:"hidden"};
  const work = ["growth","growth","delivery","hotfix","models"].map((group,i)=>({
    group,taskId:"seo-improve-"+group+"-"+i,title:"private",status:"planned",pageUrl:null,
    dueAt:"2026-12-17T14:15:00+08:00",signals:[signal],extra:"hidden"
  }));
  const logs = [];
  await run(dir,options("queue"),async (params,body)=>{
    assert.equal(params,"?work=1");
    assert.equal(body,undefined);
    return {work,extra:"hidden"};
  },s=>logs.push(s));
  const stored = read("work-queue");
  assert.deepEqual(stored.groups,{growth:2,delivery:1,models:1,hotfix:1});
  assert.equal(stored.work.length,5);
  assert.equal(stored.work[0].signals[0].next,"check");
  assert.equal(fs.statSync(file("work-queue")).mode & 0o777,0o600);
  assert.doesNotMatch(JSON.stringify(stored),/hidden/);
  assert.doesNotMatch(logs.join(""),/private|hidden|seo-improve/);
  await run(dir,options("queue","--preview"),async()=>({work:[]}),silent);
  assert.equal(read("preview-work-queue").count,0);
  for (const data of [{},{work:[...work,work[0]]},{work:[{...work[0],signals:[{}]}]}]) {
    await assert.rejects(run(dir,options("queue"),async()=>data,silent),/work/);
  }
  assert.deepEqual(read("work-queue"),stored);
  assert.throws(()=>options("queue","--day","2026-12-15"));
  assert.throws(()=>options("queue","more"));
});
