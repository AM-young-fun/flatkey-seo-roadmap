require("./register-ui-modules.cjs");
const test=require("node:test"), assert=require("node:assert/strict");
const {changeBacklinkBook}=require("../src/lib/backlinks.ts");
const {exactAdmissionTarget}=require("../src/lib/backlink-scope.ts");
const {activityWeeks,competitorHref,libraryMatch,replyView}=require("../src/lib/backlink-library.ts");
const {countOpportunities,guardOpportunities}=require("../src/lib/backlink-receipts.ts");
const now=new Date("2026-12-21T10:35:00+08:00"), fri=new Date("2026-12-25T10:35:00+08:00");
const row=(id,patch={})=>({id,name:id,category:"other",channel:"editorial",market:"BR",keyword:"Preço + API & IA",
  targetUrl:"https://flatkey.ai/pt/blog/preco",sourceUrl:"https://"+id+".example/post",
  contact:id+"@example.test",pitch:"example",draft:"example",stage:"candidate",expenses:[],history:[],...patch});
const advance=(book,id,next="pending",date=now)=>changeBacklinkBook(book,{action:"advance",id,next,note:"checked"},date);

test("one first admission per publisher across all markets, no refunds or transferred history",()=>{
  const start={items:[row("one"),row("two",{market:"US",targetUrl:"https://flatkey.ai/blog/api"}),row("three"),
    row("alias",{sourceUrl:"https://docs.one.example/post"}),row("shared",{contact:"one@example.test"})]};
  const first=advance(start,"one");
  const closed=advance(first,"one","closed");
  assert.equal(countOpportunities(closed,now),1);
  for (const id of ["alias","shared"]) assert.throws(()=>advance(closed,id,"pending",fri));
  const again=advance(closed,"one","candidate",fri);
  const {id,stage:_stage,expenses:_expenses,history:_history,...values}=row("one");
  for(const change of [{sourceUrl:"https://different.example"},{targetUrl:"https://flatkey.ai/pt/other"},
    {keyword:"other"},{market:"ES"}]) assert.throws(()=>changeBacklinkBook(again,{action:"edit",id,values:{...values,...change}},fri));
  assert.equal(countOpportunities(advance(again,"one","pending",fri),fri),0);
  const two=advance(closed,"two");
  assert.throws(()=>advance(two,"three"));
  assert.equal(countOpportunities(advance(two,"three","pending",fri),fri),1);
  assert.equal(countOpportunities(start,now),0);
  const old=row("old",{history:[{label:"已联系",at:"2026-12-10T00:00:00Z",note:"private"}]});
  assert.equal(countOpportunities(advance({items:[old]},"old"),now),0);
});

test("owned sites cannot supply a new publisher or target, old interactions remain intact",()=>{
  for(const host of ["rackrate.org","modelfit.cc","rougecue.org","mochichatbot.com","jev-llm.com"]){
    for(const patch of [{sourceUrl:"https://blog."+host+"/x"},{targetUrl:"https://"+host+"/x"}]){
      const item=row("one",patch), book={items:[item]};
      assert.throws(()=>advance(book,item.id));
      assert(!guardOpportunities(book,{items:[{...item,stage:"pending"}]},now));
      assert.equal(advance({items:[{...item,stage:"contacted"}]},item.id,"replied").items[0].stage,"replied");
    }
  }
  const old=row("a",{opportunityWeeks:["2026-12-18","2026-12-25"]});
  const alias=row("b",{sourceUrl:"https://blog.a.example/post",opportunityWeeks:["2026-12-18"]});
  assert.equal(countOpportunities({items:[old,alias]},now),1);
  assert.equal(countOpportunities({items:[old]},fri),0);
});

test("exact country, query and target are mandatory for fresh admission",()=>{
  const item=row("one");
  const landing={checkedAt:new Date().toISOString(),status:200,language:true,indexable:true,canonical:true};
  const target={keyword:item.keyword,market:item.market,language:"pt-BR",url:item.targetUrl,core:true,landing};
  const scope={targets:[target]};
  assert.equal(exactAdmissionTarget(item,scope),target);
  for(const patch of [{market:"ES"},{keyword:item.keyword+" "},{targetUrl:item.targetUrl+"?id=1"},
    {keyword:item.keyword.toLowerCase()},{relatedKeywords:["unbound"]}])assert(!exactAdmissionTarget({...item,...patch},scope));
  for(const targets of [[target,target],[{...target,landing:{...landing,checkedAt:"2026-01-01T00:00:00Z"}}],
    [{...target,landing:{...landing,indexable:false}}],[{...target,landing:{...landing,status:301}}]])
    assert(!exactAdmissionTarget(item,{targets}));
  assert(!exactAdmissionTarget(item,{...scope,rankingReadFailed:true}));
});

test("Beijing week, receipt kind, exact term and target combine without leaking private notes",()=>{
  const receipt={kind:"human",excerpt:"Review only. $35",terms:"One article",quote:"$35",currencyUnspecified:true,
    proof:"c".repeat(64),receivedAt:"2026-12-17T15:59:59Z"};
  const event={label:"已回复",at:"2026-12-17T16:01:00Z",note:"private",receipt};
  const item=row("one",{stage:"replied",history:[event]});
  const weeks=activityWeeks(item);
  assert.deepEqual([...weeks].sort(),["2026-12-11","2026-12-18"]);
  const exact={term:item.keyword,country:item.market,target:item.targetUrl,planWeek:"2026-12-11",reply:"human"};
  const matches=patch=>libraryMatch(item,new URLSearchParams({...exact,...patch}),weeks);
  assert(matches({}));
  for(const patch of [{term:exact.term+" "},{country:"US"},{target:exact.target+"/"},{planWeek:"2026-12-25"},{reply:"auto"}])
    assert(!matches(patch));
  const view=replyView(item);
  assert.equal(view.date,"2026-12-17");
  assert.equal(view.terms,receipt.terms);
  assert.equal(view.next,"待人工复核");
  assert.doesNotMatch(JSON.stringify(view),/private|cccccccc/);
  assert.equal(replyView({...item,history:[{...event,receipt:{...receipt,excerpt:"secret@example.test"}}]}).next,"需重新核对");
  assert.equal(replyView({...item,history:[{label:"已联系"},event]}),undefined);
  const url=new URL(competitorHref(item),"https://app.example");
  assert.equal(url.pathname,"/competitors");
  assert.deepEqual(Object.fromEntries(url.searchParams),{q:item.keyword,country:"BR",site:"flatkey.ai"});
  assert(!competitorHref({...item,market:"GLOBAL"}));
});
