const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const {keywordGoalTask,matchingKeywordGoal,keywordGoalTaskHref}=require('../src/lib/keyword-goals.ts');
const input={keyword:'gpu rental',country:'US',language:'en',siteDomain:'flatkey.ai',business:'GPU',pageUrl:'',owner:'负责人',dueDate:'2026-11-13',goal:'明确租用价格与操作步骤'};
test('one target saves one existing workflow task; URL chooses optimization without inventing research or approval',()=>{
 const landing=keywordGoalTask(input,'goal-1');assert.equal(landing.kind,'landing');assert.equal(landing.pageUrl,null);assert.equal(landing.weekStart,'2026-11-09');
 assert.equal(landing.status,'planned');assert.equal(landing.approval,null);assert.equal(landing.research,null);assert.deepEqual(landing.evidence,[]);
 const optimization=keywordGoalTask({...input,pageUrl:'https://flatkey.ai/gpu'},'goal-2');assert.equal(optimization.kind,'optimization');assert.equal(optimization.pageUrl,'https://flatkey.ai/gpu');
 const blog=keywordGoalTask({...input,pageUrl:'https://flatkey.ai/es/blog/gpu',country:'ES',language:'es-ES',keyword:'alquiler gpu'},'goal-3');assert.equal(blog.pageType,'blog');assert.equal(blog.language,'es-ES');
 assert.match(keywordGoalTaskHref(optimization),/taskType=optimization/);assert.match(keywordGoalTaskHref(landing),/taskType=landing/);
});
test('country is explicit, local keywords and owned HTTPS URLs are required',()=>{
 assert.throws(()=>keywordGoalTask({...input,country:'BR',language:'pt-BR',keyword:'aluguel gpu'},'goal-br'),/西班牙语/);
 assert.throws(()=>keywordGoalTask({...input,country:'JP',language:'ja',keyword:'GPU レンタル'},'goal-jp'),/西班牙语/);
 assert.throws(()=>keywordGoalTask({...input,language:undefined},'goal-unknown'),/西班牙语/);
 for(const pageUrl of ['https://evil.example/gpu','https://flatkey.ai:444/gpu','https://u:p@flatkey.ai/gpu','https://flatkey.ai/gpu#hash','http://flatkey.ai/gpu'])assert.throws(()=>keywordGoalTask({...input,pageUrl},'goal-bad'));
 assert.throws(()=>keywordGoalTask({...input,keyword:'中文关键词'},'goal-cn'));
});
test('reuses in-progress goal across weeks and preserves independent countries and completed work',()=>{
 const task={...keywordGoalTask(input,'old-task'),weekStart:'2026-11-02'},candidate=keywordGoalTask({...input,keyword:' GPU  rental '},'new-task');
 assert.equal(matchingKeywordGoal([task],candidate).id,'old-task');
 assert.equal(matchingKeywordGoal([{...task,country:'BR'}],candidate),undefined);
 assert.equal(matchingKeywordGoal([{...task,status:'verified'}],candidate),undefined);
});
test('navigation includes backlink management and legacy analysis deep links remain',()=>{
 const source=fs.readFileSync(require.resolve('../src/components/PageHeader.tsx'),'utf8');const nav=source.slice(source.indexOf('const workspaceLinks'),source.indexOf('] as const;'));
 const links=[...nav.matchAll(/\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*(\w+)\s*\]/g)].map(match=>match.slice(1));
 assert.deepEqual(links,[
  ['overview','/','总览','LayoutDashboard'],
  ['opportunities','/library','总词库','Library'],
  ['backlinks','/backlinks','外链库','Link2'],
  ['cold-library','/cold-library','冷启动库','FolderSearch'],
  ['clusters','/clusters','集群站点','Network'],
  ['model-details','/model-details','模型详情','Boxes'],
  ['retirements','/retirements','废弃页面','Archive'],
  ['knowledge','/knowledge','SEO 研究与运营','BookOpen'],
  ['retrospectives','/retrospectives','复盘报告','BookOpenCheck'],
 ]);
 assert.doesNotMatch(nav,/日周效果|href="\/reports/);
 for(const label of ['关键词建设','外链建设','优化效果','定时任务','页面优化','页面审批','问题处理'])assert.ok(!nav.includes(label));
 const route=fs.readFileSync(require.resolve('../src/app/opportunities/page.tsx'),'utf8');assert.match(route,/params\.details/);assert.match(route,/params\.view === "new".*KeywordGoals/);assert.match(route,/return <KeywordDetails/);
});

test("cluster content follows verified site languages independently of the reporting country",()=>{
 const english=keywordGoalTask({...input,siteDomain:"rackrate.org",country:"ES",keyword:"gpu rental"}, "rackrate-es-en");
 assert.equal(english.language,"en"); assert.equal(english.country,"ES");
 assert.throws(()=>keywordGoalTask({...input,siteDomain:"mochichatbot.com",language:"ja",country:"JP",keyword:"AI チャット"}, "mochi-ja"),/西班牙语/);
 assert.throws(()=>keywordGoalTask({...input,siteDomain:"mochichatbot.com",language:"zh-CN",keyword:"人工智能聊天"}, "mochi-zh"),/西班牙语/);
 const {workflowTaskSchema}=require("../src/lib/seo-workflow.ts");
 assert.throws(()=>workflowTaskSchema.parse({...english,language:"es-ES"}));
 assert.throws(()=>workflowTaskSchema.parse({...english,siteDomain:"flatkey.ai",language:"en"}));
});
