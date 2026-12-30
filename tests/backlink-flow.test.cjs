require("./register-ui-modules.cjs");
const {test}=require("node:test");
const a=require("node:assert/strict");
const {backlinkFlow,flowTabs,flowFailures}=require("../src/lib/backlink-flow.ts");
const {backlinkDirectory}=require("../src/lib/work-directory.ts");
const {directoryView}=require("../src/lib/directory-view.ts");
const {changeBacklinkBook,collectionInput}=require("../src/lib/backlinks.ts");
const now=new Date("2026-12-25T06:00:00Z"),at="2026-12-24T00:00:00Z";
const row=(changes={})=>({id:"one",name:"A",category:"gateway",market:"US",channel:"editorial",keyword:"API",
  sourceUrl:"https://review.example/post",targetUrl:"https://flatkey.ai/blog/api",stage:"contacted",history:[],expenses:[],...changes});
const reply=(quote="USD 40",proof="a".repeat(64))=>({at,label:"已回复",note:"SECRET",
  receipt:{kind:"human",receivedAt:at,quote,excerpt:"Fee "+quote,proof}});
const priced=row({stage:"replied",history:[reply()]});
const live=row({stage:"live",publication:{url:row().sourceUrl,anchor:"API",rel:"editorial",date:"2026-12-22"}});
test("the six queues count each publisher record once within every filter, without quote proofs",()=>{
  a.deepEqual(Object.values(flowTabs),["全部","待联系","待回复","待审核金额","已退回","已上线"]);
  const items=[row({stage:"candidate"}),row(),row({history:[{label:"跟进",at,outcome:"auto",note:""}]}),
   row({history:[{label:"跟进",at,outcome:"uncertain",note:""}]}),priced,live,row({stage:"closed"}),
   row({history:[{label:"退订",at,note:"SECRET"}]})].map((r,i)=>({...r,id:String(i),relatedKeywords:["API","other"]}));
  const data=backlinkDirectory(items,"all",now);
  const select=(stage,params={})=>directoryView(data,new URLSearchParams({stage,term:"API",...params}));
  const all=select("all");
  a.equal(all.rows.length,8);
  for (const [stage,n] of Object.entries({all:8,contact:1,waiting:3,quote:1,returned:1,live:1})) {
    a.equal(select(stage).rows.length,n,stage);a.equal(all.counts[stage],n);
    a.equal(select(stage,{dir0:"BR"}).rows.length,0);
  }
  a.equal(select("quote").rows[0].replyDetails.quote,"USD 40");
  a.doesNotMatch(JSON.stringify(data),/SECRET|aaaaaaaa/);
  a.equal(select("auto").rows.length,1);
});
test("publisher dates use recorded attempts and the next original workday without activating a held quote",()=>{
 const item={...priced,flow:{lastContact:"2026-12-24T01:00:00Z"},nextDate:"2026-12-28"};
 const data=backlinkDirectory([item],"all",now,{[item.targetUrl]:{checkedAt:at,status:301}});
 a.equal(data.rows[0].lastAttempt,"2026-12-24");
 a.equal(data.rows[0].nextCheck,"2026-12-28");
 a.equal(data.rows[0].nextDate,undefined);
 a.equal(data.rows[0].flow.bucket,"quote");
 a.equal(data.rows[0].flow.failure,"invalidTarget");
 a.equal(data.rows[0].replyDetails.quote,"USD 40");
 const closed=backlinkDirectory([{...item,stage:"closed"}],"all",now).rows[0];
 a.equal(closed.nextCheck,undefined);
 a.equal(closed.lastAttempt,"2026-12-24");
});
test("unconfirmed legacy form attempts stay visible and never become an approved new contact",()=>{
 const note="Codex · 2026-12-16。已获用户明确授权，在 example.org/submit 使用原稿。提交及复核原字段、补同页证据后的重试均显示 “Submission failed. Check the required fields and URLs, then try again.” 未取得受理回执，未计入已投稿。";
 const item=row({stage:"approved",channel:"free",history:[
    {label:"跟进",at:"2026-12-17T09:00:00Z",note:"Internal review"},
    {label:"跟进",at:"2026-12-16T12:35:00Z",note},
    {label:"待联系",at:"2026-12-16T12:32:00Z",note:"Approved"}]});
 const displayed=backlinkDirectory([item],"all",now).rows[0];
 a.equal(displayed.statusCode,"unconfirmed");
 a.equal(displayed.flow.bucket,"waiting");
 a.equal(displayed.lastAttempt,"2026-12-16");
 a.equal(displayed.nextCheck,"2026-12-28");
 a.doesNotMatch(JSON.stringify(displayed),/Submission failed/);
 for(const changed of ["Quoted reference "+note,note.replace("未取得受理回执","已取得受理回执"),"Submission failed."]){
   const other={...item,history:[{label:"跟进",at,note:changed}]};
   a.equal(backlinkFlow(other,undefined,now).bucket,"contact");
 }
});
test("only documented publisher stops return a record and operational holds preserve the quote",()=>{
  for(const failure of Object.keys(flowFailures)) {
    for(const item of [row(),priced,live]) {
      const state=backlinkFlow({...item,flow:{failure}},undefined,now);
      a.equal(state.bucket,item===priced?"quote":"waiting",failure);a.ok(state.next&&state.reason&&state.step);
    }
  }
  for (const label of ["拒绝联系","退订","拒收","退信","地址无效","投递失败","提交失败","验收失败","已拒绝","对方拒绝"]) {
    const bad=backlinkFlow({...priced,history:[{at,label,note:"SECRET"},...priced.history]},undefined,now);
    a.equal(bad.bucket,["拒绝联系","退订","拒收","已拒绝","对方拒绝"].includes(label)?"returned":"quote",label);
    a.doesNotMatch(JSON.stringify(bad),/SECRET/);
  }
  for(const result of ["found","unknown","waiting","rejected"]) {
    const state=backlinkFlow(row({watch:{submittedAt:"2026-12-22",checks:[{date:"2026-12-23",result,note:"Publisher result"}]}}),undefined,now);
    a.equal(state.bucket,result==="rejected"?"returned":"waiting");
  }
  a.equal(backlinkFlow(row({stage:"approved",history:[{label:"跟进",outcome:"unconfirmed",at,note:""}]})).bucket,"waiting");
  a.equal(backlinkFlow(row({stage:"contacted",history:[{label:"跟进",outcome:"cleared",at,note:""},{label:"退信",at}]})).bucket,"waiting");
  a.equal(backlinkFlow(row({stage:"candidate",history:[{label:"待准备",at},{label:"跟进",outcome:"bounced",at}]})).bucket,"contact");
  a.equal(backlinkFlow(row({stage:"live"})).bucket,"waiting");
  a.equal(backlinkFlow({...live,publication:{...live.publication,url:"https://other.example/post"}}).bucket,"waiting");
  a.equal(backlinkFlow({...live,stage:"closed"}).bucket,null);
});
test("target failures block follow-up while the original offer stays available for assessment",()=>{
  const target={status:200,canonical:true,indexable:true,language:true,inSitemap:true,checkedAt:at};
  for (const change of [{status:410},{status:301},{canonical:false},{language:false},{indexable:false},{inSitemap:false}]) {
    const state=backlinkFlow(row(),{...target,...change},now);a.equal(state.bucket,"waiting");a.equal(state.step,"目标页核验");
    const offer=backlinkFlow(priced,{...target,...change},now);
    a.equal(offer.bucket,"quote");a.equal(offer.price,"USD 40");a.equal(offer.failure,"invalidTarget");
  }
  a.equal(backlinkFlow(row(),{...target,status:503},now).bucket,"waiting");
  a.equal(backlinkFlow(row(),target,now).bucket,"waiting");
  a.equal(backlinkFlow(row({stage:"closed"}),{...target,status:410},now).bucket,null);
});
test("only a human can review the exact quote. No automatic pay, approval reuse, or reply on rejection",()=>{
  const decide=(decision,src=priced,extra={})=>changeBacklinkBook({items:[src]},{action:"reviewPrice",id:"one",
    receivedAt:at,quote:"USD 40",decision,...extra},now).items[0];
  a.equal(backlinkFlow(priced,undefined,now).bucket,"quote");
  a.equal(collectionInput.safeParse({version:1,change:{action:"reviewPrice",id:"one",receivedAt:at,quote:"USD 40",decision:"approve"}}).success,false);
  const ok=decide("approve");a.equal(ok.stage,"replied");a.equal(ok.expenses.length,0);
  a.deepEqual(backlinkDirectory([ok],"all",now).rows[0].reviewedPrice,{choice:"approve",quote:"USD 40",receivedAt:at});
  a.equal(backlinkFlow(ok,undefined,now).bucket,"waiting");
  a.equal(backlinkFlow(decide("decline"),undefined,now).bucket,"waiting");
  a.throws(()=>decide("approve",ok));a.throws(()=>decide("approve",priced,{quote:"USD 35"}));
  a.equal(backlinkFlow({...ok,history:[reply("EUR 5","b".repeat(64)),...ok.history]},undefined,now).bucket,"quote");
  const ambiguous={...priced,history:[reply("$50")]};
  a.throws(()=>decide("approve",ambiguous,{quote:"$50"}));
  a.equal(backlinkFlow(decide("clarify",ambiguous,{quote:"$50"}),undefined,now).bucket,"waiting");
  a.equal(backlinkFlow({...priced,history:[{...reply(),receipt:undefined}]},undefined,now).bucket,"waiting");
  a.equal(backlinkFlow({...priced,history:[{...reply(),at:"2030-01-01T00:00:00Z"}]},undefined,now).bucket,"waiting");
});
test("open offers survive later acknowledgements, stop on opt-out, and expire at an actual new contact cycle",()=>{
  const auto={label:"跟进",outcome:"auto",at,note:"PRIVATE"};
  const offer={...priced,history:[auto,reply()]};
  const decide=(src)=>changeBacklinkBook({items:[src]},{action:"reviewPrice",id:"one",
    receivedAt:at,quote:"USD 40",decision:"approve"},now).items[0];
  const displayed=backlinkDirectory([offer],"all",now).rows[0];
  a.equal(displayed.flow.bucket,"quote");a.equal(displayed.replyDetails.quote,"USD 40");
  a.doesNotMatch(JSON.stringify(displayed),/SECRET|PRIVATE|aaaaaaa/);
  const ok=decide(offer);
  a.equal(backlinkFlow(ok,undefined,now).step,"询价回复");
  const newer={...ok,history:[reply("USD 40","b".repeat(64)),...ok.history]};
  a.equal(backlinkFlow(newer,undefined,now).bucket,"quote");
  a.equal(decide(newer).flow.review.proof,"b".repeat(64));
  const renewed={...offer,history:[{label:"已联系",at},...offer.history]};
  a.throws(()=>decide(renewed));
  for(const history of [[reply(),{label:"退订",at,note:"opted out"}], [...renewed.history,{label:"拒收",at,note:"refused"}]]){
    const blocked={...offer,history};
    a.equal(backlinkFlow(blocked,undefined,now).failure,"optOut");a.throws(()=>decide(blocked));
  }
});
test("unstructured quoted amounts always stop automatic work and conflicting amounts require clarification",()=>{
  for(const [excerpt,quote] of [["Fee: 50",undefined],["R$ 300 por link",undefined],["EUR 40","USD 40"],
      ["USD 40 or USD 80","USD 40"],["Price USD 40 and EUR 40","USD 40"],["50 €",undefined],["报价 80 元",undefined]]){
    const h=reply();h.receipt={...h.receipt,quote,excerpt};
    const result=backlinkFlow({...priced,history:[h]},undefined,now);
    a.equal(result.bucket,"quote",excerpt);a.equal(result.ambiguous,true,excerpt);
    a.throws(()=>changeBacklinkBook({items:[{...priced,history:[h]}]},{id:"one",action:"reviewPrice",receivedAt:at,quote:result.price,decision:"approve"},now));
  }
});
