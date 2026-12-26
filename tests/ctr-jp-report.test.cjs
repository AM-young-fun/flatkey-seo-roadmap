"use strict";
require("./register-ui-modules.cjs");
const test=require("node:test"),assert=require("node:assert/strict");
const {ctrSchema}=require("../src/lib/ctr-report.ts");
const {signalSchema}=require("../src/lib/seo-signals.ts");
const {ctrReport,ctrActionId}=require("../src/lib/ctr-work.ts");
const day="2026-12-25",start="2026-11-26",end="2026-12-23";
const base={day,mode:"daily",start,end,pages:1,queries:1,eligible:1,delivered:0,target:15,releaseAllowed:false};
const common={id:"ctr-"+"a".repeat(28),url:"https://flatkey.ai/ja/blog/api-price",country:"JP",language:"ja",
  queryLanguage:"ja-JP",query:"API の料金をチェック",impressions:100,clicks:0,position:8,days:7};
const row={...common,state:"optimize_original",score:null,otherPages:0,tasks:[]};
const review={...common,leadingQuery:row.query,decision:"optimize_original",relatedId:null,mode:"daily",
  checkedAt:"2026-12-25T03:00:00.000Z",searchedAt:"2026-12-24T03:00:00.000Z",device:"desktop",
  domains:Array.from({length:10},(_,i)=>"example"+i+".org")};
test("JP CTR reviews stay tied to the exact article, original query, market and shared daily 15",()=>{
  const check=(rowChange={},reviewChange={},report={})=>ctrSchema.safeParse({...base,
    rows:[{...row,...rowChange}],reviews:[{...review,...reviewChange}],...report}).success;
  assert(check());
  assert(check({queryLanguage:"ja"},{queryLanguage:"ja"}));
  for(const patch of [{language:"en"},{country:"BR"},{url:"https://flatkey.ai/blog/api-price"},
      {url:row.url+"/other"},{url:"https://flatkey.ai/ja/blog"},{queryLanguage:"unknown"},
      {queryLanguage:"en"},{queryLanguage:"ja-US"}])assert(!check(patch,patch));
  assert(!check({state:"passed",score:89}));
  assert(!check({}, {domains:review.domains.slice(1)}));
  assert(!check({}, {}, {target:16}));
  assert(!check({}, {}, {releaseAllowed:true}));
  const linked=relatedId=>check({}, {decision:"linked_different_intent",relatedId},{rows:[],eligible:0});
  assert(linked("seo-20261225-flatkey-jp-original"));
  assert(!linked("seo-20261225-flatkey-br-original"));
});
test("the signed JP signal and the growth task preserve the same literal keyword and URL",()=>{
  const pair={path:"/ja/blog/api-price",query:row.query,country:"JP",queryLanguage:"ja-JP",
    impressions:100,clicks:0,position:8,visits:null,pairVerified:true,finalityConfirmed:false,
    validThrough:null,comparison:{intent:"a",titleSnippet:"b",structure:"c",internalLinks:"d",technical:"e"},
    hypotheses:[],gaps:[],results:[]};
  const validate=patch=>signalSchema.safeParse({day,observedAt:review.checkedAt,source:"b".repeat(64),
    channel:"ctr",site:"flatkey.ai",releaseAllowed:false,start,end,items:[{...pair,...patch}]});
  const saved=validate({});
  assert(saved.success);
  const [action]=ctrReport(saved.data).actions;
  assert.equal(action.id,ctrActionId(pair));
  assert.equal(action.url,row.url);
  assert.equal(action.title,row.query+" · JP");
  assert(validate({queryLanguage:"ja"}).success);
  for(const patch of [{country:"US"},{path:"/blog/api-price"},{queryLanguage:"unknown"},
      {queryLanguage:"en"},{path:"/ja/blog/api-price/extra"}])assert(!validate(patch).success);
});
