const test = require("node:test"), assert = require("node:assert/strict"), fs=require("node:fs"),ts=require("typescript");
require.extensions[".ts"] = (mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const {editorialState,validBlogMarket,officialStage,newPublicationBlock,editorialReview}=require("../src/lib/flatkey-editorial.ts");
const {automaticTaskPolicy,automaticWebsiteRelease,approvalItemNeedsHuman}=require("../src/lib/seo-workflow.ts");
const {websiteTaskAllowed}=require("../scripts/lib/seo-task-due.cjs");
const page={id:"fk",pageUrl:"https://flatkey.ai/pt/blog/valor",country:"BR",language:"pt-BR",siteDomain:"flatkey.ai",kind:"blog",pageType:"blog",keyword:"api gemini preço",contentVersion:"sha256:"+"a".repeat(64)};
const evidence={taskId:page.id,contentVersion:page.contentVersion,pageUrl:page.pageUrl,country:page.country,language:page.language,rawQuery:page.keyword,queryLanguage:"pt",querySource:"GSC final",audience:"Developers",contribution:"Measured cost",writer:"Writer",reviewer:"Reviewer",writingRun:"source-1",reviewRun:"review-2",reviewedAt:"2026-01-02T00:00:00Z",evidenceHash:"sha256:"+"b".repeat(64),reviewReceipt:"review-2.json",sourceEvidence:["https://flatkey.ai/pricing"],scores:{intent:15,audience:15,accuracy:20,originality:15,fluency:15,structure:10,product:5,technical:5},checks:{facts:true,links:true,locale:true,claims:true,intent:true,unique:true,useful:true,examples:true,images:true,arithmetic:true,queryFit:true,titlePromises:true,buyerQuestions:true,addedValue:true},blockers:[],verdict:"pass",feedback:"Test fixture"};
test("editorial status cannot grant publication authority",()=>{
 assert.equal(editorialState(page),"pending");assert.equal(editorialState({...page,editorialReview:evidence}),"held");
 for(const policy of ["auto_blog","auto_website","cluster_post_review",undefined])assert.equal(newPublicationBlock(page,page.pageUrl,policy),"blog_publication_held");
 for (const kind of ["blog","optimization","technical"])assert.equal(automaticTaskPolicy({...page,kind}),null);
 assert.equal(approvalItemNeedsHuman({taskId:page.id,pageUrl:page.pageUrl},[page]),true);
 assert.equal(automaticWebsiteRelease({...page,kind:"technical",codeSource:{repository:"solvea-plg/flatkey"}}),false);
});
test("score, negative check, receipt and raw query are enforced",()=>{
 const status=patch=>editorialState({...page,editorialReview:{...evidence,...patch}});
 assert.equal(status({verdict:"revise"}),"revise");
 assert.equal(status({scores:{...evidence.scores,accuracy:10}}),"held");
 for(const patch of [{scores:{...evidence.scores,accuracy:9}},{blockers:["Fact missing"]},{reviewRun:"source-1"},{queryLanguage:"unknown"},{checks:{...evidence.checks,images:false}},{checks:{...evidence.checks,arithmetic:false}},{checks:{...evidence.checks,links:false}}])assert.equal(status(patch),"invalid");
 for(const patch of [{contentVersion:"sha256:"+"c".repeat(64)},{taskId:"other"},{rawQuery:"api gemini preco"},{reviewedAt:"2099-01-01T00:00:00Z"}])assert.equal(status(patch),"stale");
 assert.equal(editorialReview.safeParse({...evidence,extra:true}).success,false);
});
test("only approved writing markets, other languages remain available to technical checks",()=>{
 for(const [language,country,prefix] of [["en","US",""],["es-ES","ES","/es"],["pt-BR","BR","/pt"],["ja","JP","/ja"],["zh-CN","SG","/zh"],["de","DE","/de"],["fr","FR","/fr"],["ru","RU","/ru"],["id","ID","/id"],["vi","VN","/vi"]]){
  const t={...page,language,country,pageUrl:"https://flatkey.ai"+prefix+"/blog/example"}; const expected=["en","es-ES","pt-BR"].includes(language);
  assert.equal(validBlogMarket(t),expected);assert.equal(websiteTaskAllowed(t),expected);
  assert.ok(websiteTaskAllowed({...t,kind:"technical"}));
 }
 assert.equal(validBlogMarket({...page,country:"US"}),false);
 assert.equal(validBlogMarket({...page,pageUrl:"https://flatkey.ai/blog/valor"}),false);
});
test("official stage must match origin and target path",()=>{
 assert.ok(officialStage("https://staging-website.flatkey.ai/pt/blog/valor",page.pageUrl));
 for(const url of ["https://flatkey.ai/pt/blog/valor","https://staging-website.flatkey.ai/other","https://staging-website.flatkey.ai.evil.example/pt/blog/valor"])assert.equal(officialStage(url,page.pageUrl),false);
});

test("every keyword row reflects the exact editorial version, vetoes and publication hold",()=>{
 const {searchRows,period}=require("../src/lib/weekly-board.ts");
 const t={...page,status:"drafting",editorialReview:evidence,dueAt:"2026-12-18T10:00:00Z",nextAction:"publish"};
 const read=patch=>searchRows({publications:[],issues:[],historicalImports:[],optimizations:[],tasks:[{...t,...patch}]},period(null,new Date("2026-12-18T12:00:00Z"))).keywords[0];
 const held=read({});
 assert.equal(held.queryLanguage,"pt");
 assert.equal(held.level,"review");
 assert.equal(held.status,"AI 已通过 · 待确认");
 assert.ok(held.detail.some(x=>x.value==="100 / 100"));
 assert.ok(!held.detail.some(x=>x.value==="publish"));
 const stale=read({contentVersion:"sha256:"+"f".repeat(64)});
 assert.equal(stale.level,"blocked");
 assert.ok(!stale.detail.some(x=>x.value==="100 / 100"));
 const rejected=read({editorialReview:{...evidence,blockers:["Unsupported claim"],verdict:"revise"}});
 assert.equal(rejected.status,"退回修改");
 assert.ok(rejected.detail.some(x=>x.label==="否决项"));
});

test("legacy review receipts remain readable but a missing reader check requires a new review", () => {
 for (const key of ["queryFit","titlePromises","buyerQuestions","addedValue"]) {
  const checks={...evidence.checks};
  delete checks[key];
  const legacy={...evidence,checks};
  assert.equal(editorialReview.safeParse(legacy).success,true);
  assert.equal(editorialState({...page,editorialReview:legacy}),"stale");
  assert.equal(editorialState({...page,editorialReview:{...evidence,checks:{...evidence.checks,[key]:false}}}),"invalid");
  assert.equal(editorialState({...page,editorialReview:{...legacy,verdict:"revise"}}),"revise");
 }
});
