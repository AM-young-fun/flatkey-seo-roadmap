"use client";

import { observationDay, observationStamp } from "@/lib/reporting-clock";
import { useState, type FormEvent, type ReactNode } from "react";
import { Checkbox, Input, Tabs } from "antd";
import { Copy, ExternalLink, Pencil } from "lucide-react";
import { seoToday } from "@/lib/seo-date-range";
import { competitorHref, publisherFollowUp } from "@/lib/backlink-library";
import { loopLabels } from "@/lib/loop-labels";
import { backlinkPage, classifyBacklink, exactAdmissionTarget, landingIssue, referenceIssue, samePageTargets, type BacklinkScopeData } from "@/lib/backlink-scope";
import { screeningOptions, type Screening } from "@/lib/backlink-types";
import { allowedOutcomes, currentStatus, statusLabels } from "@/lib/backlink-status";
import { categories, channels, markets, followUpOutcomes, relLabels, submissionMethods, visitLabels, dueForVisit,
  type Backlink, type BacklinkResponse, type BacklinkWatch, type SiteProfile, type Stage } from "@/lib/backlink-types";
import { BacklinkCosts } from "./BacklinkCosts";
import { SeoAnchor } from "./SeoAnchor";
import Link from "./AppLink";
import { FeedbackButton as Button } from "./FeedbackButton";
import { UiSelect } from "./UiSelect";
import s from "./Backlinks.module.css";

type Actions = { saving: boolean; save: (change: Record<string, unknown>) => Promise<void> };
type Props = Actions & { data: BacklinkResponse; item: Backlink; month: string; focusCost: boolean };
const options = (map:Record<string,string>) => Object.entries(map).map(([value,label])=>({value,label}));
const web = /^https?:\/\//i;
const taskStates: Record<string,string> = { pending:"待审核", pending_approval:"待审批", approval_pending:"待审批", review_pending:"待审核", drafting:"制作中", approved:"已批准", blocked:"受阻", verified:"已验收", scheduled:"已排期", completed:"已完成" };
function Out({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href || !web.test(href)) return <span>{href||"未填写"}</span>;
  return <SeoAnchor href={href} target="_blank" rel="noopener noreferrer">{children || href} <ExternalLink size={12}/></SeoAnchor>;
}
function TextLinks({text}:{text:string}) {
  return <div className={s.pre}>{text.split(/(https?:\/\/[^\s<>，。]+)/gi).map((piece,i)=>web.test(piece)?<Out key={i} href={piece}/>:piece)}</div>;
}
function CopyText({ value, label }: {value:string;label:string}) {
  const [feedback,setFeedback]=useState("");
  return <Button className={s.text} onClick={async()=>{
    try {await navigator.clipboard.writeText(value);setFeedback("已复制");}
    catch {setFeedback("请手动复制");}
    setTimeout(()=>setFeedback(""),2200);
  }}><Copy size={13}/> {feedback||label}</Button>;
}

const checks = {
  origin:"发现来源",availability:"费用与交换",access:"登录要求",type:"渠道类型",industry:"所属行业",
  destination:"允许的落点",language:"接受语种",draftLanguage:"稿件语种",rel:"同类链接属性",indexing:"同类页面索引限制",
} satisfies Record<keyof typeof screeningOptions,string>;
const checkKeys = Object.keys(checks) as (keyof typeof checks)[];
type Initial = Pick<Backlink,"market"|"keyword"|"targetUrl"|"category"> & {draft?:string};
export function BacklinkEditor({item,initial,save,saving,cancel,scope}: Actions & {item?:Backlink;initial?:Initial;cancel?:()=>void;scope?:BacklinkScopeData}) {
  const [market,setMarket]=useState<string>(item?.market??initial?.market??"US");
  const [category,setCategory]=useState<string>(item?.category??initial?.category??"gateway");
  const [channel,setChannel]=useState<string>(item?.channel??(initial?.category==="gpu"?"research":initial?"free":"editorial"));
  const [profile,setProfile]=useState<SiteProfile | undefined>(item?.profile??(initial&&initial.category!=="gpu"?{method:"form",evidenceUrl:"",checkedAt:seoToday(),requirements:"",turnaround:""}:undefined));
  const screening=profile?.screening??{};
  const [keyword,setKeyword]=useState(item?.keyword??initial?.keyword??"");
  const [landing,setLanding]=useState(item?.targetUrl??initial?.targetUrl??"");
  const [related,setRelated]=useState(item?.relatedKeywords??[]);
  const [source,setSource]=useState(item?.sourceUrl??"");
  const [bound,setBound]=useState(!!item?.competitor);
  const [rival,setRival]=useState(item?.rivalUrl??"");
  const key=backlinkPage(landing)?.key;
  const primary=scope?.targets.find(t=>t.market===market && key && backlinkPage(t.url)?.key===key &&
    t.keyword.toLowerCase()===keyword.trim().toLowerCase());
  const suggested=primary?samePageTargets(scope,market,landing,keyword):[];
  const candidates=primary?.serp?.pages.flatMap(page=>page.comparison?.sources.filter(link=>!referenceIssue(link,page.url,channel==="free"))
    .map(link=>({source:link.url,rival:page.url,position:page.position}))??[])??[];
  const attach=profile ? screening.origin==="rival" : bound;
  const selected=attach && candidates.find(c=>c.source===source && c.rival===rival);
  function updateCheck(values:Screening) {
    if(profile) setProfile({...profile,screening:{...screening,...values}});
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const competitor=primary?.serp && selected ? {
      keyword:primary.keyword,position:selected.position,url:selected.rival,period:primary.serp.period,checkedAt:primary.serp.checkedAt,
    }:undefined;
    const values={...Object.fromEntries(new FormData(event.currentTarget)),market,category,channel,profile,competitor,relatedKeywords:related};
    void save(item ? {action:"edit",id:item.id,values}:{action:"create",values});
  }
  function field(name:"name"|"owner"|"contact"|"sourceUrl"|"targetUrl"|"rivalUrl"|"keyword"|"materials"|"pitch"|"draft",label:string,required=false,rows=0) {
    const props={name,required,defaultValue:item?.[name]??(name==="keyword"||name==="targetUrl"||name==="draft"?initial?.[name]:undefined),placeholder:required?"必填":"选填"};
    return <label className={name==="name"||name==="owner"?undefined:s.wide}>{label}
      {rows?<Input.TextArea {...props} rows={rows}/>:<Input {...props} type={name.endsWith("Url")?"url":"text"}/>}
    </label>;
  }
  return <form className={s.form} onSubmit={submit}>
    {field("name","发布方名称",true)}{field("owner","负责人")}
    <label>市场<UiSelect aria-label="来源市场" value={market} onChange={setMarket} options={options(markets)}/></label>
    <label>方向<UiSelect aria-label="来源方向" disabled={!!item&&(!!item.taskId||item.expenses.length>0||item.category==="gpu")} value={category} onChange={setCategory} options={options(categories)}/></label>
    <label className={s.wide}>渠道<UiSelect aria-label="来源渠道" value={channel} onChange={setChannel} options={options(channels).filter(o=>o.value!=="sponsor" || channel==="sponsor")}/></label>
    {channel==="sponsor"&&<p className={s.wide}>已停用广告赞助。另有已核实的正文或免费入口时，可改选对应渠道并重新送审。</p>}
    {channel==="editorial"&&<p className={s.wide}>记录具体相关文章，暂缺邮箱可先保存联系表单待核。联系前核查自助投稿入口，询价只问一条正文链接。发信和付款分别授权。排除投流、广告位、加急和置顶。</p>}
    <label className={s.wide}>主关键词<Input required name="keyword" value={keyword} onChange={e=>setKeyword(e.target.value)}/></label>
    <label className={s.wide}>Flatkey 落点<Input required type="url" name="targetUrl" value={landing} onChange={e=>setLanding(e.target.value)}/></label>
    <div className={s.wide}><strong>同页关联词</strong>
      <p className={s.explain}>每条任务只计一条外链。可关联同市场、同落点的其他目标词，费用和引荐只计一次。</p>
      {Array.from(new Set([...suggested.map(t=>t.keyword),...related])).map(word=><div key={word}>
        <Checkbox checked={related.includes(word)} onChange={e=>setRelated(e.target.checked?[...related,word]:related.filter(w=>w!==word))}>
          {word}{suggested.some(t=>t.keyword===word)?"":"（原词或落点已变，请取消）"}
        </Checkbox>
      </div>)}
      {!suggested.length&&!related.length&&<small>未找到可同时覆盖的其他目标词。</small>}
    </div>
    {(profile||channel==="editorial")&&<label className={s.wide}>已核实的竞品引用
      <UiSelect aria-label="已核实的竞品引用" value={selected?String(candidates.indexOf(selected)):attach?"stale":""}
        options={[...(attach&&!selected?[{value:"stale",disabled:true,label:"旧引用待核，请重选或确认日常发现"}]:[]),
          {value:"",label:candidates.length?"日常发现，或选择已核实的来源页":"暂无已核实的引用，可按日常发现登记"},
          ...candidates.map((c,i)=>({value:String(i),label:"#"+c.position+" · "+c.source}))]}
        onChange={v=>{
          setBound(!!v);
          if(!v){setRival("");updateCheck({origin:"manual"});return;}
          const c=candidates[Number(v)];setSource(c.source);setRival(c.rival);updateCheck({origin:"rival"});
        }}/>
    </label>}
    <label className={s.wide}>{channel==="editorial"?"相关文章网址":"来源文章或目录网址"}<Input name="sourceUrl" value={source} onChange={e=>setSource(e.target.value)} type="url" required/></label>
    <label className={s.wide}>原文引用的竞品网址<Input name="rivalUrl" type="url" value={rival} onChange={e=>setRival(e.target.value)}/></label>
    {field("contact",channel==="editorial"?"编辑邮箱或站方联系表单":"公开联系入口或邮箱")}{field("pitch","推荐切入点",false,2)}
    {(channel==="free"||profile)&&(profile?<fieldset className={s.rulesForm}>
      <legend>{channel==="free"?"免费投稿条件":"合作条件"}</legend>
      <label>投稿方式<UiSelect aria-label="投稿方式" value={profile.method} onChange={method=>setProfile({...profile,method:method as SiteProfile["method"]})} options={options(submissionMethods)}/></label>
      <label>规则核对日<Input required type="date" max={seoToday()} value={profile.checkedAt} onChange={e=>setProfile({...profile,checkedAt:e.target.value})}/></label>
      <label className={s.wide}>官方依据网址<Input required type="url" maxLength={2048} value={profile.evidenceUrl} onChange={e=>setProfile({...profile,evidenceUrl:e.target.value})}/></label>
      <label className={s.wide}>免费条件及所需材料<Input.TextArea required rows={3} maxLength={2000} value={profile.requirements} onChange={e=>setProfile({...profile,requirements:e.target.value})}/></label>
      <label className={s.wide}>对方审核周期<Input required maxLength={240} value={profile.turnaround} placeholder="未说明时填「未披露」" onChange={e=>setProfile({...profile,turnaround:e.target.value})}/></label>
      <label className={s.wide}>注意事项（选填）<Input.TextArea rows={2} maxLength={1500} value={profile.caution??""} onChange={e=>setProfile({...profile,caution:e.target.value||undefined})}/></label>
      <strong className={s.wide}>渠道核验</strong>
      <span className={s.wide}>按投稿规则和同类页面核实。未知项可先保存，送审前补齐。示例链接属性仅作参考。</span>
      {checkKeys.map(k=><label key={k}>{checks[k]}
        <UiSelect aria-label={checks[k]} options={[{value:"",label:"未核对"},...options(screeningOptions[k])]}
          value={screening[k]??""} onChange={v=>updateCheck({[k]:v||undefined})}/>
      </label>)}
      <label className={s.wide}>同类页面网址<Input type="url" maxLength={2048} value={screening.exampleUrl??""} onChange={e=>updateCheck({exampleUrl:e.target.value})}/></label>
      <label className={s.wide}>稿件与落点匹配依据<Input.TextArea rows={3} maxLength={1000} value={screening.fit??""} onChange={e=>updateCheck({fit:e.target.value})} placeholder="读者要解决什么问题，站方是否接受该语种、文案和指定内页"/></label>
      {!item?.profile&&<Button className={s.text} onClick={()=>setProfile(undefined)}>取消添加条件</Button>}
    </fieldset>:<Button className={s.text} onClick={()=>setProfile({method:"form",evidenceUrl:"",checkedAt:seoToday(),requirements:"",turnaround:""})}>添加免费投稿条件</Button>)}
    {field("draft","联系稿或投稿文案",false,6)}{field("materials","核验材料与依据",false,4)}
    <div className={s.actions}><Button type="submit" disabled={channel==="sponsor" || (attach&&!selected)} pending={saving} className="ui-button ui-button-primary">保存来源</Button>
    {cancel&&<Button className="ui-button" disabled={saving} onClick={cancel}>取消</Button>}</div>
  </form>;
}

function SubmissionRules({profile,channel}:{profile:SiteProfile;channel:Backlink["channel"]}) {
  const screening=profile.screening;
  return <section className={s.rules}>
    <div className={s.row}><strong>{channel==="free"?"免费投稿条件":channels[channel]+"条件"}</strong><Out href={profile.evidenceUrl}>查看官方依据</Out></div>
    <dl className={s.links}>
      <dt>{channel==="free"?"投稿方式":"联系方式"}</dt><dd>{submissionMethods[profile.method]} · {profile.checkedAt} 核对</dd>
      <dt>材料与要求</dt><dd>{profile.requirements}</dd>
      <dt>审核周期</dt><dd>{profile.turnaround}</dd>
      {profile.caution&&<><dt>注意事项</dt><dd>{profile.caution}</dd></>}
      {screening?<><dt>渠道核验</dt><dd>{checkKeys.map(k=><div key={k}>{checks[k]} · {(screeningOptions[k] as Record<string,string>)[screening[k]??""]??"未核对"}</div>)}</dd>
        <dt>同类页面</dt><dd><Out href={screening.exampleUrl}/></dd>
        <dt>匹配依据</dt><dd>{screening.fit||"待补"}</dd></>:<><dt>渠道核验</dt><dd>尚未逐项核实语言、内页链接和限制</dd></>}
    </dl>
  </section>;
}

function watchProgress(watch:BacklinkWatch) {
  const latest = watch.checks.at(-1);
  const count = watch.checks.filter(c=>c.result!=="unknown").length;
  const finished = latest?.result==="found" || latest?.result==="rejected" || count>=7;
  return {latest,count,finished};
}

function Visits({watch,archived}:{watch:BacklinkWatch;archived:boolean}) {
  const {latest,count,finished} = watchProgress(watch);
  return <section className={s.section}>
    <div className={s.row}><strong>投稿回访</strong><span>{watch.submittedAt} 提交 · 有效核查 {count} / 7 次</span></div>
    {!archived&&<p className={s.explain}>{latest?.result==="found"?"请人工验收实际发布页。":finished?"本轮回访已结束。":"从提交次日起每日查看对方是否展示链接，无法核实的回访不计次数。"}</p>}
    {watch.checks.length>0&&<details className={s.visitLog}>
      <summary>{latest?.date} · {!archived&&latest&&visitLabels[latest.result]+" · "}查看回访凭证</summary>
      {[...watch.checks].reverse().map((check,index)=><div key={index} className={s.history}>
        <strong>{check.date} · {visitLabels[check.result]}</strong> {check.url&&<Out href={check.url}>查看页面</Out>}
        <TextLinks text={check.note}/>
      </div>)}
    </details>}
  </section>;
}

function Progress({item,save,saving,eligible=true}:Actions&{item:Backlink;eligible?:boolean}) {
  const [action,setAction]=useState("");
  const [outcome,setOutcome]=useState("");
  const outcomes=allowedOutcomes(item);
  const [rel,setRel]=useState<string>("editorial");
  const [result,setResult]=useState("waiting");
  const today=seoToday();
  const choices: [string,string][]=[];
  const {stage,id}=item;
  const isFree=item.channel==="free";
  const legacy=item.channel==="sponsor";
  const latest=item.watch?.checks.at(-1);
  const foundUrl=latest?.result==="found"?latest.url:undefined;
  if(item.category!=="gpu"){
    if(!legacy&&stage==="candidate"&&eligible) choices.push(["pending","提交审核"]);
    if(!legacy&&stage==="pending"&&eligible) choices.push(["approved","审核通过"]);
    if(!legacy&&stage==="approved") choices.push(["contacted",isFree?"登记已投稿":"登记已联系"]);
    if(stage==="pending"||stage==="approved") choices.push(["candidate","退回修改"]);
    if(dueForVisit(item,today)) choices.push(["visit","记录回访"]);
    if(stage==="contacted") choices.push(["replied","登记回复"]);
    if(stage==="contacted"||stage==="replied") choices.push(["verify","验收上线"]);
    if(stage==="live") choices.push(["measure","记录复查"]);
  }
  if(stage!=="closed") choices.push(["note","记录跟进"],["closed","关闭来源"]);
  else if(!item.publication) choices.push(["candidate","恢复准备"]);
  const hints: Record<string,string>={
    pending:"请确认资料与联系稿已经核对。此操作仅提交内部审核。",
    approved:"请记录审核人和意见。通过仅代表内部同意，不会投稿或发信，实际提交须另行授权。",
    contacted:isFree?"仅登记已实际完成的投稿，请提供提交回执。次日起回访。":"仅登记已实际发生的邮件或投稿，7 天后提醒跟进。",
    visit:"记录今天在对方网站核查到的结果。发现链接后仍须人工验收，暂时无法核实不计有效次数。",
    verify:"请打开来源页，核实链接可见、落点正确及 rel 属性后再登记。品牌提及请记入跟进。",
    measure:"按同批访客去重，填写上线至今的累计数据。缺少数据时请改用跟进记录。",
    closed:"关闭后停止跟进。请先处理仍在待审或承诺中的费用。"
  };
  function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd=Object.fromEntries(new FormData(e.currentTarget));
    if(action==="visit") void save({action,id,result,url:fd.url||undefined,note:fd.note});
    else if(action==="verify") void save({action,id,...fd,rel});
    else if(action==="measure") void save({action,id,note:fd.note,visits:Number(fd.visits),signups:Number(fd.signups),payers:Number(fd.payers)});
    else if(action==="note") void save({action,id,note:fd.note,date:fd.date||undefined,outcome:outcome||undefined});
    else void save({action:"advance",id,next:action as Stage,note:fd.note,date:fd.date||undefined});
  }
  return <div className={s.section}>
    {legacy&&<p className={s.hint}>历史赞助仅供追溯，停止广告询价及审批。</p>}
    {item.category==="gpu"&&<p className={s.hint}>GPU 仅准备建联问题，暂不发信、预约或付费。</p>}
    {action?<form className={s.form} onSubmit={submit}>
      <strong className={s.wide}>{choices.find(([k])=>k===action)?.[1]}</strong>
      {hints[action]&&<span className={s.wide}>{hints[action]}</span>}
      {action==="note"&&outcomes.length>0&&<label className={s.wide}>跟进结果
        <UiSelect aria-label="跟进结果" value={outcome} onChange={setOutcome}
          options={[{value:"",label:"保持当前状态"},...outcomes.map(value=>({value,label:followUpOutcomes[value]}))]}/>
      </label>}
      {action==="visit"&&<>
        <label className={s.wide}>回访结果<UiSelect aria-label="回访结果" options={options(visitLabels)} value={result} onChange={setResult}/></label>
        <label className={s.wide}>{result==="found"?"实际发布页":"核查页面（选填）"}<Input type="url" name="url" required={result==="found"} placeholder="https://"/></label>
      </>}
      {action==="verify"&&<>
        <label className={s.wide}>实际发布页<Input required type="url" name="url" defaultValue={foundUrl??(isFree?"":item.sourceUrl)}/></label>
        <label>锚文本<Input required name="anchor"/></label>
        <label>链接属性<UiSelect aria-label="链接属性" options={options(relLabels)} value={rel} onChange={setRel}/></label>
      </>}
      {["note","contacted","verify"].includes(action)&&<label className={s.wide}>{action==="note"?"下次跟进（选填）":action==="contacted"?(isFree?"实际投稿日":"实际联系日"):"上线日"}
        <Input type="date" name="date" required={action!=="note"} max={action==="note"?undefined:today} defaultValue={action==="note"?item.nextDate:today}/></label>}
      {action==="measure"&&(["visits","signups","payers"] as const).map((key,i)=><label key={key}>{["有效访客","注册人数","首次付费人数"][i]}<Input type="number" min="0" required name={key} defaultValue={item.metrics?.[key]}/></label>)}
      <label className={s.wide}>经办人、说明及凭证<Input.TextArea required name="note" rows={3} maxLength={2000}/></label>
      <div className={s.actions}><Button className="ui-button ui-button-primary" type="submit" pending={saving}>确认记录</Button>
        <Button className="ui-button" disabled={saving} onClick={()=>{setAction("");setOutcome("");}}>取消</Button></div>
    </form>:<div className={s.actions}>{choices.map(([key,label],i)=><Button key={key} className={i===0?"ui-button ui-button-primary":"ui-button"} onClick={()=>setAction(key)}>{label}</Button>)}</div>}
  </div>;
}

function Overview({item,data,save,saving}:Props) {
  const [editing,setEditing]=useState(false);
  const task=item.taskId?data.tasks[item.taskId]:undefined;
  const pub=item.publication;
  const metrics=item.metrics;
  const match=classifyBacklink(item,data.scope);
  const target=match.target;
  const verified=!!exactAdmissionTarget(item,data.scope);
  const followUp=publisherFollowUp(item,backlinkFlow(item,data.book.landingChecks?.[item.targetUrl]),new Date());
  const href=competitorHref(item);
  if(editing) return <BacklinkEditor {...{item,save,saving}} scope={data.scope} cancel={()=>setEditing(false)}/>;
  return <>
    <div className={s.row}><span>{item.keyword} · {item.owner||"未分配负责人"}</span>
      {item.stage==="candidate"&&<Button className={s.text} onClick={()=>setEditing(true)}><Pencil size={13}/> 编辑资料</Button>}</div>
    <dl className={s.links}>
      <dt>{item.channel==="free"?"来源页面":"来源原文"}</dt><dd><Out href={item.sourceUrl}/></dd>
      <dt>主关键词</dt><dd><bdi>{item.keyword}</bdi> {href&&<Link href={href} prefetch={false}>{loopLabels.competitors}</Link>}</dd>
      {!!item.relatedKeywords?.length&&<><dt>同页关联词</dt><dd>{item.relatedKeywords.join(" · ")}</dd></>}
      <dt>发现方式</dt><dd>{item.competitor?"竞品反查 · "+item.competitor.period+" 期 · 自然第 "+item.competitor.position+" 位":"日常发现"}</dd>
      {item.rivalUrl&&<><dt>竞品引用</dt><dd><Out href={item.rivalUrl}/></dd></>}
      <dt>记录的目标页</dt><dd><Out href={item.targetUrl}/></dd>
      <dt>外链范围</dt><dd>{match.label} · {match.language}{match.target?.checkedAt?" · "+observationDay(match.target.checkedAt):""}
        <div>{!verified?(target&&landingIssue(target)||"请核实原词、市场和目标页，暂停新增外联"):match.reason||"材料与目标匹配，实际投稿和上线须另行登记"}</div></dd>
      <dt>联系入口</dt><dd><Out href={item.contact}/> {item.contact&&!web.test(item.contact)&&<CopyText label="复制" value={item.contact}/>}</dd>
      {item.taskId&&<><dt>关联原任务</dt><dd><Link href={"/work/"+encodeURIComponent(item.taskId)}>{task?.title||item.taskId}</Link> · {task?taskStates[task.status]||task.status:"状态待核"}</dd></>}
      {followUp.lastAttempt&&<><dt>联系或投稿</dt><dd>{followUp.lastAttempt}</dd></>}
      {followUp.nextCheck&&<><dt>下次跟进</dt><dd>{followUp.nextCheck}</dd></>}
      {pub&&<><dt>已验收</dt><dd><Out href={pub.url}>{pub.anchor}</Out> · {relLabels[pub.rel]} · {pub.date}</dd></>}
      {metrics&&<><dt>最近复查</dt><dd>{metrics.date} · {metrics.visits} 访客 · {metrics.signups} 注册 · {metrics.payers} 人付费</dd></>}
    </dl>
    <div className={s.hint}>{item.pitch||"请先补充推荐理由和联系稿。"}</div>
    {item.profile&&<SubmissionRules profile={item.profile} channel={item.channel}/>}
    {item.watch&&<Visits watch={item.watch} archived={!!pub||item.stage==="closed"}/>}
    {item.channel==="editorial" && item.stage!=="closed" && !item.publication &&
      <p className={s.hint}>联系前核实编辑邮箱和自助投稿入口。未收到编辑书面回价时，保留待核材料，费用留空。</p>}
    {item.channel!=="free"&&<Progress {...{item,save,saving}} eligible={verified}/>}
    {item.draft&&<div className={s.section}><div className={s.row}><strong>{item.channel==="free"?"投稿草稿":"联系稿"}</strong><CopyText value={item.draft} label="复制文案"/></div><TextLinks text={item.draft}/></div>}
    {item.materials&&<div className={s.section}><strong>核验材料</strong><TextLinks text={item.materials}/></div>}
    {item.channel==="free"&&<Progress {...{item,save,saving}} eligible={verified&&match.eligible}/>}
  </>;
}

import {PublisherReply} from "./PublisherReply";
import {FlowNote,PriceReview} from "./BacklinkFlow";
import {backlinkFlow,currentPrice} from "@/lib/backlink-flow";
import {visibleReply,currentReply} from "@/lib/backlink-receipts";

export function BacklinkDetail(props:Props) {
  const {item,focusCost}=props;
  const [tab,setTab]=useState(focusCost?"cost":"details");
  const {key,reason,evidence}=currentStatus(item);
  const flow=backlinkFlow(item,props.data.book.landingChecks?.[item.targetUrl]);
  const reply=(flow.bucket==="quote"&&currentPrice(item,new Date())?.display)||visibleReply(item);
  return <div className={s.detail}>
    <FlowNote value={flow}/>
    <div className={s.actions}><span className={s.badge} data-state={key}>{statusLabels[key]}</span>
      {reason&&<strong>{reason}</strong>}
      {markets[item.market]} · {categories[item.category]} · {channels[item.channel]}</div>
    {currentReply(item)&&tab==="details"&&<PublisherReply value={reply}/>}
    {tab==="details"&&<PriceReview key={props.data.version} id={item.id} reply={reply}
      flow={flow} busy={props.saving} save={props.save}/>}
    {evidence&&!currentReply(item)&&tab==="details"&&<div className={s.evidence} data-state={key}>
      <div className={s.row}><strong>{observationStamp(evidence.at)} 洛杉矶时间</strong>
        <Button className={s.text} onClick={()=>setTab("history")}>查看操作记录</Button></div>
      <TextLinks text={evidence.note}/>
    </div>}
    <Tabs activeKey={tab} onChange={setTab} items={[
      {key:"details",label:"资料与建联",children:<Overview key={props.data.version} {...props}/>},
      {key:"cost",label:"报价与费用",children:<BacklinkCosts {...props}/>},
      {key:"history",label:"操作记录",children:item.history.length?item.history.map((h,i)=><div className={s.history} key={i}>
        <strong>{h.label}{h.outcome&&" · "+followUpOutcomes[h.outcome]}</strong> · <small>{observationStamp(h.at)} 洛杉矶时间</small>
        {h.quality&&<p>质量 {h.quality.score}/100 · {h.quality.checkedAt} · {h.quality.proof}</p>}
        <TextLinks text={h.note}/></div>):<p>暂无操作记录</p>},
    ]}/>
  </div>;
}
