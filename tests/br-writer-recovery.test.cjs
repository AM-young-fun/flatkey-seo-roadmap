"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const fs = require("node:fs");
require("./register-ui-modules.cjs");
const {workflowHash} = require("../src/lib/seo-workflow-state.ts");
const {agendaInput, prepareAgenda, agendaReceipt} = require("../src/lib/editorial-agenda.ts");
const {brRecoveryDigest, authorizedBrRecovery, brWriterIntake, verifiedBrHistory} = require("../src/lib/br-writer-recovery.ts");

const now = new Date("2026-12-30T11:19:00Z");
const input = process.env.SEO_BR_RECOVERY_CASE;
const ledger = process.env.SEO_BR_RECOVERY_LEDGER;
const calendar = process.env.SEO_BR_RECOVERY_CALENDAR;
const fixture = input && ledger && calendar;
const read = file => JSON.parse(fs.readFileSync(file));
const source = () => {
  const {op,receipt} = read(input);
  const {agendas} = read(ledger).ledger;
  const plans = read(calendar);
  const graph = {plans:plans.weeks.map(w => ({id:w.planId,version:w.version,weekStart:w.weekStart,
    status:w.planStatus,targets:w.targets,taskIds:w.taskIds})),
    tasks:plans.weeks.flatMap(w=>w.tasks),publications:plans.publications};
  return {op,receipt,agendas,graph};
};

test("the private action cannot be used with an unbound request, a different writer or a retry",()=>{
  const loose = {action:"recoverBrWriter",id:"ed-unrelated",version:10,requestId:"test",releaseAllowed:false};
  assert.equal(agendaInput.safeParse(loose).success,false);
  const preview = {action:"recoverBrWriter",id:"ed-br",version:12,runId:"session"};
  const expectedDigest = brRecoveryDigest(preview);
  const fields = {scopeHash:expectedDigest,owner:"coordinator",userThread:"thread",
    userTurn:"approved-turn",checkedAt:now.toISOString()};
  const authorization = {...fields,sha256:workflowHash({schema:"br-manual-authorization-v1",
    action:preview.action,id:preview.id,writerRunId:preview.runId,...fields})};
  const confirmed = {...preview,expectedDigest,authorization};
  assert.equal(authorizedBrRecovery(preview,true),true);
  assert.equal(authorizedBrRecovery(preview,false),false);
  assert.equal(authorizedBrRecovery(confirmed,true),false);
  assert.equal(authorizedBrRecovery(confirmed,false),true);
  assert.equal(authorizedBrRecovery({...confirmed,version:10},false),false);
  assert.equal(authorizedBrRecovery({...confirmed,authorization:{...authorization,owner:"another"}},false),false);
});

test("the original BR keeps its position while the JP sibling and all other rows stay byte-identical",
  {skip:!fixture},()=>{
    const {op,receipt,agendas,graph} = source();
    const old = agendas.find(w => w.start === op.start);
    const before = structuredClone(agendas);
    const next = prepareAgenda(op,agendas,graph,now);
    assert.deepEqual(agendaReceipt(next),receipt);
    assert.deepEqual(agendas,before);
    assert.deepEqual(next.orders.filter(o=>o.id!==op.id),old.orders.filter(o=>o.id!==op.id));
    assert.deepEqual(next.researchPool,old.researchPool);
    const prior = old.orders.find(o=>o.id===op.id);
    const recovered = next.orders.find(o=>o.id===op.id);
    assert.equal(recovered.state,"drafting");
    assert.equal(recovered.runId,op.runId);
    assert.equal(recovered.evidenceHash,op.evidence.sha256);
    assert.equal(recovered.intake.duplicateCheckHash,op.delta.duplicateCheckHash);
    assert.equal(next.version,13);
    assert.equal(next.orders.find(o=>o.id.endsWith("3aae2")).reviewScore,96);
    for (const field of ["id","sourceHash","date","country","lane","index","title","keyword","pageUrl","flexApproval"]) {
      assert.deepEqual(recovered[field],prior[field]);
    }
    const changed = agendas.map(w=>w.start===op.start?next:w);
    assert.throws(()=>prepareAgenda(op,changed,graph,now),{code:"agenda_conflict"});
  });

test("only the exact verified incident, review, blank CMS slug, live plan and fresh acknowledgements qualify",
  {skip:!fixture},()=>{
    const {op,agendas,graph} = source();
    const invalid = [
      {id:"ed-wrong"}, {runId:op.original.originalRunId}, {version:10}, {version:11}, {planVersion:44},
      {original:{...op.original,retryAllowed:true}}, {original:{...op.original,binding:op.original.reservation}},
      {original:{...op.original,slotReopenAllowed:true}}, {evidence:{...op.evidence,sha256:op.sourceHash}},
      {review:{...op.review,runId:op.original.originalRunId}}, {review:{...op.review,independent:false}},
      {review:{...op.review,blockers:["unknown"]}}, {cms:{...op.cms,returned:1}},
      {cms:{...op.cms,checkedAt:"2026-12-30T11:00:00Z"}}, {releaseAllowed:true}, {slot:"14:15"},
      {delta:{...op.delta,reviewOperation:op.delta.holdOperation}},
      {delta:{...op.delta,duplicateCheckHash:op.evidence.duplicateCheckHash}},
    ];
    for(const delta of invalid) assert.throws(()=>prepareAgenda({...op,...delta},agendas,graph,now));
    assert.deepEqual(prepareAgenda(op,agendas,graph,new Date("2026-12-30T11:30:00Z")),
      prepareAgenda(op,agendas,graph,now));
    assert.throws(()=>prepareAgenda(op,agendas,graph,new Date("2026-12-31T07:30:00Z")));
    const changed = structuredClone(agendas);
    changed.find(w=>w.start===op.start).orders.find(o=>o.id===op.id).flexApproval.intent = "different";
    assert.throws(()=>prepareAgenda(op,changed,graph,now));
    const affected = {...graph,publications:[...graph.publications,{taskId:op.id,status:"unknown"}]};
    assert.throws(()=>prepareAgenda(op,agendas,affected,now));
    const competing = {...graph,tasks:[...graph.tasks,{id:"another",pageUrl:op.cms.page,status:"drafting"}]};
    assert.throws(()=>prepareAgenda(op,agendas,competing,now));
  });

test("cross-day production limit counts each active ID once, skips only exact delivery evidence and protects reserved sessions",
  {skip:!fixture},()=>{
    const {op,agendas,graph} = source();
    const extra = {id:"ed-in-progress",lane:"regular",state:"review",runId:"previous-run"};
    const old = {start:"2026-12-11",version:3,orders:[extra]};
    assert.ok(brWriterIntake(op,[...agendas,old],graph,now));
    assert.ok(brWriterIntake(op,[...agendas,old,{...old,start:"2026-12-04"}],graph,now));
    old.orders.push({...extra,id:"ed-other",runId:"other-run",state:"held"});
    assert.equal(brWriterIntake(op,[...agendas,old],graph,now),null);
    const jp = agendas.find(w=>w.start===op.start).orders.find(o=>o.country==="JP" && o.state==="held");
    const delivery = {orderId:jp.id,sourceHash:jp.sourceHash,contentHash:jp.draftHash,kind:"new",
      locale:"ja-JP",query:jp.keyword,planned:jp.date,url:jp.pageUrl,published:true};
    const check = (...rows)=>brWriterIntake(op,[...agendas,old],{...graph,blogReadback:{rows}},now);
    assert.ok(check(delivery));
    assert.equal(check(delivery,delivery),null);
    for(const change of [{kind:"refresh"},{locale:"en-US"},{contentHash:workflowHash("other")},{published:false}])
      assert.equal(check({...delivery,...change}),null);
    old.orders = [{...extra,runId:op.runId.toUpperCase()}];
    assert.equal(brWriterIntake(op,[...agendas,old],graph,now),null);
    const changed = structuredClone(agendas);
    const stale = changed.find(w=>w.start==="2026-12-18").orders.find(o=>o.state==="drafting");
    stale.updatedAt = now.toISOString();
    assert.equal(brWriterIntake(op,[...changed,{...old,orders:[extra]}],graph,now),null);
  });

test("legacy statuses need an independent lease check and still block a same-page claim",
  {skip:!fixture},()=>{
    const {op,agendas,graph}=source();
    const tasks=Array.from({length:13},(_,i)=>({id:"old-"+i,siteDomain:"flatkey.ai",kind:"blog",
      status:i%2?"drafting":"review_pending",dueAt:"2026-12-18T10:15:00+08:00"}));
    const inactiveLegacyIds=new Set(tasks.map(t=>t.id));
    const evaluate=ids=>brWriterIntake(op,agendas,{...graph,tasks,inactiveLegacyIds:ids},now);
    assert.equal(evaluate(undefined),null);
    assert.ok(evaluate(inactiveLegacyIds));
    assert.equal(evaluate(new Set(tasks.slice(2).map(t=>t.id))),null);
    tasks[0].draftStartedAt=now.toISOString();
    tasks[1].dueAt="2026-12-30T10:15:00+08:00";
    assert.equal(evaluate(inactiveLegacyIds),null);
    tasks[0].draftStartedAt=undefined;
    tasks[0].pageUrl=op.cms.page;
    assert.equal(evaluate(inactiveLegacyIds),null);
  });

test("the persisted JP review and hold must match both operations and both readbacks",()=>{
  const id = "ed-9c2f86a1986c65c67463aae2";
  const runId = "01a2c594-d830-78e3-993f-223f6930b256";
  const events = ["review","hold"].map((action,i)=>{
    const input = {id,runId,action,version:10+i};
    return {version:11+i,requestHash:workflowHash(input),payload:{input,saved:{version:11+i}}};
  });
  const op = {agendaHash:workflowHash(events[1].payload.saved),delta:{reviewOperation:events[0].requestHash,
    reviewedWeekHash:workflowHash(events[0].payload.saved),holdOperation:events[1].requestHash}};
  assert.equal(verifiedBrHistory(op,events),true);
  assert.equal(verifiedBrHistory(op,[events[1]]),false);
  assert.equal(verifiedBrHistory(op,[events[0],{...events[1],requestHash:events[0].requestHash}]),false);
  events[0].payload.saved.version=10;
  assert.equal(verifiedBrHistory(op,events),false);
});
