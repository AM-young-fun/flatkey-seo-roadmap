const test=require('node:test'), assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const {period,day,menuWeeks,searchRows,linkRows,summary,safeHref}=require('../src/lib/weekly-board.ts');
const now=new Date('2026-12-18T12:30:00Z'), current=period(null,now), past=period('past',now), next=period('2026-12-25',now);
const base={siteDomain:'flatkey.ai',country:'BR',language:'pt-BR',keyword:'api gemini preço',pageUrl:'https://flatkey.ai/pt/blog/gemini-api-pricing'};
const task={...base,id:'article',kind:'blog',status:'drafting',title:'Preços',dueAt:'2026-12-18T02:00:00Z',updatedAt:'2026-12-18T02:00:00Z'};
const pub={...base,taskId:task.id,id:'initial',publishedAt:'2026-12-18T02:00:00Z',verifiedAt:'2026-12-18T02:05:00Z',status:'verified',title:task.title,contentVersion:'v1',kind:'source_blog'};
const search=(snapshot,p=current)=>searchRows({tasks:[],publications:[],historicalImports:[],optimizations:[],issues:[],...snapshot},p);
test('the archive boundary stays fixed and Friday turns over in Beijing even at year end',()=>{
 assert.equal(day("2026-12-17T16:00:00Z"),"2026-12-18");
 assert.equal(day("2026-02-30"),"");
 assert.equal(current.start,'2026-12-18');assert.equal(current.end,'2026-12-24');assert.equal(past.end,'2026-12-17');
 assert.equal(period(null,new Date("2026-12-31T15:59:59Z")).current,'2026-12-25');
 const jan=period('2026-12-18',new Date("2026-12-31T16:00:00Z"));
 assert.equal(jan.current,'2027-01-01');assert.equal(jan.start,'2026-12-18');
 assert.deepEqual(menuWeeks(jan.current,'2027-06-21',jan.start).slice(0,4),['past','2026-12-18','2026-12-25','2027-01-01']);
 assert.equal(menuWeeks(jan.current,'2027-06-21',jan.start).at(-1),'2027-06-18');
 for(const input of ['2027-02-31','2026-12-22','2026-01-02','2026-12-25T00:00Z','2099-01-02'])assert.equal(period(input,now).start,current.start);
});
test('carried tasks keep one identity, original date and raw query without inferring query language',()=>{
 const tasks=[task,{...task,id:'old',dueAt:'2026-12-17T15:59:59Z'},{...task,id:'completed',status:'verified'}, {...task,id:'next',dueAt:'2026-12-25T04:30:00Z'}];
 const before=JSON.stringify(tasks);
 assert.deepEqual(search({tasks},past).keywords.map(r=>r.id),['old']);
 assert.deepEqual(summary(search({tasks}).keywords),{total:2,added:2,done:1,open:1,carry:0});
 const rows=search({tasks},next).keywords;
 assert.deepEqual(rows.map(r=>r.id),['article','next']);
 assert.equal(rows[0].original,current.start);assert.equal(rows[0].date,next.start);assert.equal(rows[0].carried,true);
 assert.equal(rows[0].keyword,'api gemini preço');assert.equal(rows[0].queryLanguage,undefined);
 assert.equal(rows[0].href,'/work/article?planWeek=2026-12-25');
 assert.equal(search({tasks},period('2027-01-01',now)).keywords.length,0);
 assert.equal(JSON.stringify(tasks),before);
});
test('market mismatch needs attention, other blog locales are archived, and multilingual tools are retained',()=>{
 const legacy={...task,id:'legacy',language:'ja',country:'JP',pageUrl:'https://flatkey.ai/ja/blog/gemini'};
 const rows=search({tasks:[legacy,{...task,id:'missing',country:null},{...legacy,id:'tool',kind:'landing',pageType:'tool',pageUrl:'https://flatkey.ai/ja/tools/request'}, {...task,siteDomain:'example.org'}]}).keywords;
 assert.deepEqual(rows.map(r=>r.level),['archived','blocked','active']);
 assert.equal(summary(rows).total,2);
 assert.equal(rows.at(-1).action,'工具页');
 assert.equal(search({tasks:[legacy]},next).keywords.length,0);
});
test('actual receipts are separated from translations, duplicate writes, old optimization and other sites',()=>{
 const spanish={...pub,id:'translation',language:'es',pageUrl:'https://flatkey.ai/es/blog/gemini-api-pricing',keyword:null,country:null,kind:'translation'};
 const snapshot={publications:[pub,pub,spanish,{...pub,id:'later',kind:'optimization',contentVersion:'v2'},{...pub,status:'draft',contentVersion:'v3'},{...pub,siteDomain:'other.ai',pageUrl:'https://other.ai/blog/page'}],historicalImports:[{siteDomain:'flatkey.ai',publications:[{...pub,sourceTaskId:task.id,verificationState:'live_verified'}]}]};
 const {assets,published}=search(snapshot);
 assert.deepEqual(published,{blogs:1,refresh:1,languages:1,landings:0});
 assert.equal(assets.length,3);assert.equal(assets.find(r=>r.locale==='PT').detail.filter(e=>e.label===current.start).length,2);
 assert.equal(search(snapshot,past).assets.length,0);
 for(const raw of ['javascript:alert(1)','data:text/html,abc','https://secret@example.org','not a url','http://flatkey.ai'])assert.equal(safeHref(raw),undefined);
});
test('effects start after full LA days, must match a real release and never treat missing results as zero',()=>{
 const release={...pub,kind:'optimization',publishedAt:'2026-12-10T17:25:00Z'};
 const o={...base,id:'fx',taskId:task.id,baseline:{source:'GSC',timezone:'America/Los_Angeles',periodStart:'2026-12-03',periodEnd:'2026-12-09',clicks:0},changes:[{id:'c1',publicationId:pub.id,changedAt:release.publishedAt,contentVersion:pub.contentVersion}],observations:[]};
 const query=p=>search({publications:[release],optimizations:[o]},p).keywords;
 assert.equal(query(past).length,0);assert.equal(query(current)[0].action,'7 天复查');assert.match(query(current)[0].detail[1].value,/v1/);
 assert.equal(query(current)[0].level,'open');
 assert.equal(query(next)[0].carried,true);
 o.observations.push({checkedAt:'2026-12-18T10:00:00Z',windowDays:'7',note:'缺行',comparison:{changeId:'c1',status:'insufficient',reason:'查询缺行'}});
 assert.equal(query(current)[0].level,'open');
 const compare={periodStart:'2026-12-11',periodEnd:'2026-12-17',metrics:{clicks:0,ctr:0}};
 o.observations.push({checkedAt:'2026-12-18T11:00:00Z',windowDays:'7',comparison:{source:'GSC',changeId:'c1',status:'comparable',before:compare,after:compare}});
 assert.equal(query(current)[0].level,'done');assert.equal(query(next).length,0);
 assert.equal(query(period('2026-12-25',new Date('2026-12-25T12:30:00Z')))[0].action,'14 天复查');
 assert.equal(query(period('2027-01-08',new Date('2027-01-08T12:30:00Z'))).at(-1).action,'28 天复查');
 release.contentVersion='v2';assert.equal(query(current).length,0);
});
const link={id:'a',market:'BR',name:'source',targetUrl:base.pageUrl,sourceUrl:'https://editor.example/article',keyword:base.keyword,stage:'contacted',nextDate:'2026-12-25',history:[{at:'2026-12-18T05:00:00Z',label:'已联系',note:''}]};
test('an undated source remains unplanned and no sent row becomes another dispatch',()=>{
 const unplanned={...link,id:'b',history:[],stage:'candidate',nextDate:null};
 assert.equal(linkRows([unplanned],current).length,0);
 assert.equal(linkRows([unplanned],current,true)[0].action,'核对排期');
 assert.equal(linkRows([link],current)[0].action,'等待回复');
 const forecast=linkRows([link],next)[0];assert.equal(forecast.action,'回访验收');assert.equal(forecast.status,'未到期');
 assert.equal(linkRows([link],period(null,new Date('2026-12-25T01:00:00Z')))[0].status,'待复查');
 assert.equal(linkRows([{...link,nextDate:null}],next).length,0);
 const bounced={...link,history:[...link.history,{at:'2026-12-18T06:00:00Z',label:'退信',note:''}]};
 assert.equal(linkRows([bounced],current)[0].action,'停止联系');assert.equal(linkRows([bounced],next).length,0);
 const accepted={...link,stage:'live',publication:{date:'2026-12-19',anchor:'guide',url:link.sourceUrl,rel:'editorial'},metrics:{visits:2,signups:1,payers:0,date:'2026-12-28'}};
 assert.equal(linkRows([accepted],current)[0].level,'done');
 assert.equal(linkRows([accepted],next)[0].action,'复查效果');
 assert.doesNotMatch(JSON.stringify(linkRows([accepted],current)),/访问 2/);
 assert.match(JSON.stringify(linkRows([accepted],next)),/访问 2/);
});

test("an asset retains prior keywords and version events outside the selected publication week",()=>{
 const first={...pub,publishedAt:"2026-12-10T10:00:00Z"};
 const later={...pub,id:"second",kind:"optimization",keyword:"quanto custa a api do gemini",contentVersion:"v2"};
 const input={publications:[later,first,first,{...later,kind:"prompt",pageUrl:"https://flatkey.ai/pt/prompts/box",keyword:null}]};
 const result=search(input);
 assert.equal(result.inventory.length,2);
 assert.equal(result.assets.length,2);
 assert.equal(result.published.blogs,0);
 assert.equal(result.published.refresh,1);
 assert.equal(result.published.landings,0);
 const current=result.inventory.find(x=>x.url===base.pageUrl);
 assert.deepEqual(current.tags,[later.keyword,base.keyword]);
 assert.equal(current.original,"2026-12-10");
 assert.equal(current.keyword,later.keyword);
 assert.equal(search(input,past).inventory[0].keyword,base.keyword);
 const [r]=search({tasks:[{...task,pageUrl:null}],publications:[first]}).keywords;
 assert.ok(r.detail.some(x=>x.url===base.pageUrl));
});

test('weekly status uses the original ledger outcomes and ignores free text that mentions a bounce',()=>{
 const check=(note,outcome)=>({...link,history:[{at:"2026-12-18T05:00:00Z",label:"跟进",note,outcome},...link.history]});
 const uncertain=check('response missing','uncertain');
 assert.equal(linkRows([uncertain],current)[0].level,'blocked');
 assert.equal(linkRows([uncertain],next).length,0);
 assert.equal(linkRows([check("没有退信。参考 mail-0102/bounce-8")],next)[0].action,'回访验收');
 assert.equal(linkRows([check("mail-0102/bounce-8 · 邮箱无效")],next).length,0);
 assert.equal(linkRows([check("cleared","cleared")],next)[0].status,"未到期");
});

test("a Japanese backlink keeps its country, language label and existing follow-up date",()=>{
 const jp={...link,market:"JP",targetUrl:"https://flatkey.ai/ja/blog/gemini-api-pricing",keyword:"gemini api モデル 一覧 料金"};
 const [r]=linkRows([jp],next);
 assert.equal(r.country,"JP");assert.equal(r.locale,"JA");assert.equal(r.keyword,jp.keyword);
 assert.equal(r.action,"回访验收");assert.equal(r.date,jp.nextDate);
});
