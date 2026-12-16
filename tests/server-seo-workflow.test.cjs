const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const yaml = require("js-yaml");
const workflow = yaml.load(fs.readFileSync(path.join(__dirname, "../.github/workflows/seo-daily.yml"), "utf8"));
function enabled(job, { event = "workflow_dispatch", result = "success", unified = "false", inputs = {} } = {}) {
 const defaults = Object.fromEntries(Object.entries(workflow.on.workflow_dispatch.inputs).map(([name, config]) => [name, config.default]));
 return Boolean(vm.runInNewContext(workflow.jobs[job].if, { always: () => true, github: {ref:"refs/heads/main",event_name:event}, vars:{SEO_SERVER_COLLECTION_ENABLED:"true",SEO_UNIFIED_REPORTING_ENABLED:unified}, needs:{collect:{result}}, inputs:event === "workflow_dispatch" ? {...defaults,...inputs} : {} }));
}
test("local collection keeps the approved Beijing execution slot and lets metadata determine closed source days", () => {
 const config = require("../src/lib/data/seo-automation-config.json");
 const local = config.tasks.find(task => task.id === "seo-16-00-ga4-search-console");
 assert.equal(workflow.on.schedule, undefined);
 // Collection uses the workweek. Source day boundaries still follow Los Angeles.
 assert.equal(local.rrule, "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=11;BYMINUTE=0;BYSECOND=0");
 const hours=local.rrule.match(/BYHOUR=([^;]+)/)[1].split(",").map(Number);
 assert.deepEqual(hours, [11]);
 assert.ok(!hours.includes(15));
 assert.equal(new Set(hours).size,hours.length);
 assert.equal(config.verificationScope.includes(local.id), true);
 for (const date of ["2026-11-17", "2026-07-17"]) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23", day: "2-digit" });
  const slots = [7, 8].map(hour => Object.fromEntries(format.formatToParts(new Date(`${date}T0${hour}:00:00Z`)).map(part => [part.type, part.value])));
  assert.equal(slots.filter(parts => parts.day === date.slice(-2) && Number(parts.hour) === 0).length, 1);
 }
});
test("manual notification opt-out uses a boolean defaulting to legacy delivery", () => {
 assert.equal(workflow.on.workflow_dispatch.inputs.send_notifications.type,"boolean");
 assert.equal(workflow.on.workflow_dispatch.inputs.send_notifications.default,true);
 assert.equal(enabled("collect"),true);assert.equal(enabled("notify"),true);assert.equal(enabled("verify-dingtalk"),false);
});
test("manual and scheduled collection use fourteen days unless ninety-day backfill is explicit", () => {
 const input=workflow.on.workflow_dispatch.inputs.lookback_days;
 assert.equal(input.type,"choice");assert.equal(input.default,"14");assert.deepEqual(input.options,["14","90"]);
 const expression=workflow.jobs.collect.steps.find(step=>step.id==="analytics").env.SEO_COLLECTION_LOOKBACK_DAYS.slice(3,-3).trim();
 const evaluate=(event,days)=>vm.runInNewContext(expression,{github:{event_name:event},inputs:{lookback_days:days}});
 assert.equal(evaluate("schedule",undefined),"14");assert.equal(evaluate("workflow_dispatch",undefined),"14");
 assert.equal(evaluate("workflow_dispatch","14"),"14");assert.equal(evaluate("workflow_dispatch","90"),"90");
});
test("collection-only manual runs retain collection and suppress every workflow group send on success or failure", () => {
 for(const result of ["success","failure","cancelled"]){
  const options={result,inputs:{send_notifications:false,verify_dingtalk:false}};
  assert.equal(enabled("collect",options),true);assert.equal(enabled("notify",options),false);assert.equal(enabled("verify-dingtalk",options),false);
 }
});
test("notification opt-out also suppresses explicit verification and cannot send a test by accident", () => {
 const options={inputs:{send_notifications:false,verify_dingtalk:true}};
 for(const job of ["collect","notify","verify-dingtalk"])assert.equal(enabled(job,job==="notify"?{...options,result:"skipped"}:options),false);
 assert.equal(enabled("verify-dingtalk",{inputs:{verify_dingtalk:true,send_notifications:true}}),true);
});
test("there is no scheduled GitHub collection and unified reporting still disables old notifications", () => {
 assert.equal(enabled("collect",{event:"schedule"}),false);
 assert.equal(enabled("notify",{event:"schedule",result:"skipped"}),false);
 assert.equal(enabled("verify-dingtalk",{event:"schedule"}),false);
 assert.equal(enabled("notify",{unified:"true"}),false);
 assert.equal(enabled("notify",{result:"skipped"}),false);
});
test("report-only dispatch never collects or invokes legacy notices, including conflicting inputs", () => {
 for (const verify_dingtalk of [false,true]) {
  const options={inputs:{report_only:true,verify_dingtalk,send_notifications:true,send_report:false}};
  assert.equal(enabled("report-send",options),true);
  for(const job of ["collect","notify","verify-dingtalk"]) assert.equal(enabled(job,options),false);
 }
 assert.equal(enabled("report-send",{event:"schedule"}),false);
 assert.equal(enabled("report-send"),false);
 assert.equal(workflow.on.workflow_dispatch.inputs.send_report.default,false);
 const step=workflow.jobs["report-send"].steps.find(s=>s.env?.SEO_REPORT_SEND);
 assert.equal(step.env.SEO_DINGTALK_CONFIG,"${{ secrets.SEO_DINGTALK_CONFIG }}");
 assert.match(step.run,/if \[ "\$SEO_REPORT_SEND" = true \]/);
 assert.match(step.run,/args\+=\(--send\)/);
 assert.match(step.run,/args\+=\(--report-id="\$SEO_REPORT_ID"\)/);
 assert.match(step.run,/node scripts\/server-seo-digest-send\.cjs "\$\{args\[@\]\}"/);
 assert.match(workflow.concurrency.group,/inputs\.report_only/);
 assert.match(workflow.concurrency.group,/seo-report-\{0\}-\{1\}/);
});

test("period-only repair skips unrelated collection and all message transports",()=>{
 const options={inputs:{periods_only:true,send_notifications:true,verify_dingtalk:true}};
 assert.equal(enabled("notify",options),false);assert.equal(enabled("verify-dingtalk",options),false);assert.equal(enabled("report-send",options),false);
 assert.equal(Object.keys(workflow.on.workflow_dispatch.inputs).length,10);
 const steps=workflow.jobs.collect.steps;
 for(const id of ["inventory","analytics","business"])assert.match(steps.find(s=>s.id===id).if,/!inputs\.periods_only/);
 assert.match(steps.find(s=>s.name==='Enforce collection health').run,/if \[ "\$PERIODS_ONLY" = true \]/);
});

test("collection health exits nonzero for every required failed stage, including inventory before successful later stages",()=>{
 const {spawnSync}=require("node:child_process");
 const script=workflow.jobs.collect.steps.find(step=>step.name==="Enforce collection health").run;
 const run=(overrides={})=>spawnSync("bash",["-e","-c",script],{env:{PATH:process.env.PATH,PERIODS_ONLY:"false",BUSINESS_ONLY:"false",INVENTORY_OUTCOME:"success",ANALYTICS_OUTCOME:"success",PERIODS_OUTCOME:"success",BUSINESS_OUTCOME:"success",...overrides}}).status;
 assert.equal(run(),0);
 for(const key of ["INVENTORY_OUTCOME","ANALYTICS_OUTCOME","PERIODS_OUTCOME","BUSINESS_OUTCOME"]) assert.notEqual(run({[key]:"failure"}),0,key);
 assert.equal(run({PERIODS_ONLY:"true",INVENTORY_OUTCOME:"skipped",ANALYTICS_OUTCOME:"skipped",BUSINESS_OUTCOME:"skipped"}),0);
 assert.notEqual(run({PERIODS_ONLY:"true",PERIODS_OUTCOME:"failure"}),0);
 assert.equal(run({BUSINESS_ONLY:"true",INVENTORY_OUTCOME:"skipped",ANALYTICS_OUTCOME:"skipped"}),0);
 assert.notEqual(run({BUSINESS_ONLY:"true",BUSINESS_OUTCOME:"failure"}),0);
});


test("GA4 omitted registration steps require explicit total abandonment evidence before recording zero", () => {
 const { readFunnelCounts } = require("../scripts/server-seo-daily-acquisition.cjs");
 const row = (step, ...values) => ({ dimensionValues: [{ value: step }], metricValues: values.map(value => ({ value })) });
 const table = {
  dimensionHeaders: [{ name: "funnelStepName" }],
  metricHeaders: ["activeUsers", "funnelStepCompletionRate", "funnelStepAbandonments"].map(name => ({ name })),
  rows: [row("1. Viewed group", "4", "0", "4")],
 };
 assert.deepEqual(readFunnelCounts(table), { entrants: 4, registrations: 0 });
 assert.throws(() => readFunnelCounts({ ...table, rows: [row("1. Viewed group", "4", "0.25", "3")] }), /ga4_funnel_step_unavailable/);
 assert.deepEqual(readFunnelCounts({ ...table, rows: [row("1. Viewed group", "4", "0.25", "3"), row("2. Registered", "1")] }),
   { entrants: 4, registrations: 1 });
 assert.throws(() => readFunnelCounts({ ...table, metadata: { samplingMetadatas: [{}] } }), /quality_unverified/);
});
