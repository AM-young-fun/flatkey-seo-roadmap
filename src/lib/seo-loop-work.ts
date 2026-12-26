import type { SeoLoopAction, SeoLoopStored } from "./seo-loop";
import { workflowWeek, type LoopWork, type WorkflowTask } from "./seo-workflow";
import { prepareWorkflowMutation, workflowHash, WorkflowError } from "./seo-workflow-state";
import { nextSeoWorkdayDate } from "./seo-workday";
import { isSeoKeywordText, japaneseKeywordText } from "./seo-keyword-scope";

type Group = LoopWork["group"];
type Signal = LoopWork["signals"][number];
type Scope = { group: Group; key: string; actions: SeoLoopAction[] };
const listedModel = "官网验收 · 模型详情";
const traffic = new Set(["冲击前十","点击率","搜索发现","技术检查","点击下滑","增长加推","展示增长","展示下滑","排名提升","排名下降","流量增长","流量下滑","点击增长","增长跟进","下滑改进"]);
const targetSuffix=/\s*·\s*(US|ES|BR|JP)$/u;
const targetLocale={US:"en",ES:"es-ES",BR:"pt-BR",JP:"ja"} as const;
function reviewMarket(title:string, pageUrl:string|null) {
  const market=targetSuffix.exec(title)?.[1];
  if (market==="US" || market==="ES" || market==="BR" || market==="JP") return market;
  const lang=pageUrl ? new URL(pageUrl).pathname.split("/")[1] : "";
  return lang==="pt" ? "BR" : lang==="es" ? "ES" : lang==="ja" ? "JP" : "US";
}
const names = { growth:"增长与下跌", delivery:"多语交付", models:"模型验收", hotfix:"热点验收" };
const checks = {
  growth: "对照原词、语种、市场和规范页，核实完整定稿窗口，检查同页在途变更及真实搜索意图。缺行只记待核，不据此改页。",
  delivery: "核对原发布编号、源稿版本及全部目标语言的版本回执。发现确实缺少的译文时沿原单补齐，避免重复发稿。",
  models: "核实正式目录、控制台支持状态和原详情地址。核对首个示例与六个不同场景的真实素材、授权和双端展示。",
  hotfix: "核对现有制作单、测试与正式环境、原发布版本和真实交互。正式部署回执缺失时保留待验收状态。",
};
const criteria = {
  growth:"留下原因、改动前证据、处理方案和复查负责人。修改上线后从首个完整统计日复查第 7、14、28 天的点击、展示、排名和转化。",
  delivery:"对十种语言逐一记录同一源版本、实际发布、规范地址、语言、内链和双端验收。缺证的语言单列。",
  models:"保留原详情路由与桌面、手机验收证据。对图片和视频核实七个素材。控制台确认不可用时才提示。",
  hotfix:"核实对应版本已上正式页、内容和交互通过、语言覆盖完整，并记录原单及后续观察日期。",
};

function groupOf(reportId:string, item:SeoLoopAction):Group | undefined {
  const suffix=reportId.slice(17);
  if (/^-(?:backlink|outreach|weekly|promotion|paid|payment|cost)/.test(suffix)) return;
  if (traffic.has(item.kind) && item.url) {
    const path=new URL(item.url).pathname;
    const explicit=targetSuffix.test(item.title);
    const languageMismatch = item.kind==="技术检查" && explicit && item.reason.includes("实际命中其他语言页");
    if (!languageMismatch && /^\/(?:ru|zh|fr|de|vi|id|ko|it|ar)(?:\/|$)/i.test(path)) return;
    const word=item.title.replace(targetSuffix,"");
    const japanese=/^\/ja\/blog\/[a-z0-9-]+$/.test(path) && targetSuffix.exec(item.title)?.[1]==="JP" && new URL(item.url).origin==="https://flatkey.ai";
    if (!languageMismatch && /^\/ja(?:\/|$)/.test(path) && !japanese) return;
    if (explicit && !(japanese?japaneseKeywordText(word):word.trim()&&isSeoKeywordText(word))) return;
    return "growth";
  }
  if (/^-locales(?:-\d+)?$/.test(suffix) && (item.kind.endsWith("多语交付") || item.kind==="博客原版核验") && item.url) return "delivery";
  if (/^-models(?:-(?:part-)?\d+)?$/.test(suffix) && /^(?:模型示例|官网验收)/.test(item.kind)) return "models";
  if (suffix.startsWith("-hotspot") && /^(?:热点 · )?(?:工具验收|发布对账)$/.test(item.kind) && item.url) return "hotfix";
}

// Group work by actual landing page; preserve every contributing query and
// original production task. A model's identity survives later URL discovery.
export function workScopes(payload:SeoLoopStored) {
  const scopes=new Map<string, Scope>();
  for (const item of payload.report.actions) {
    const group=groupOf(payload.report.id,item);
    if (!group) continue;
    if (group==="models" && item.kind===listedModel &&
      (!/^[A-Za-z0-9][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)*$/.test(item.title) ||
       item.url!=="https://flatkey.ai/models/"+item.title.replaceAll("/","~2F"))) {
      throw new WorkflowError("model_detail_identity","请核对上架型号与模型详情页。",422);
    }
    const identity = group==="models" ? item.id : item.url;
    const key="seo-improve-"+group+"-"+workflowHash(["flatkey.ai",identity]).slice(0,28);
    const scope=scopes.get(key) ?? { group,key,actions:[] };
    scope.actions.push(item);
    scopes.set(key,scope);
  }
  return [...scopes.values()];
}

function signalFor(payload:SeoLoopStored, action:SeoLoopAction):Signal {
  const {report,decisions}=payload;
  return {id:action.id, kind:action.kind,title:action.title,reason:action.reason,next:action.next,
    taskId:action.taskId,reportId:report.id,day:report.day,window:report.window,
    ...(decisions[action.id] ?? {decision:"pending" as const,note:""})};
}

// A review is a work order for diagnosis and verification. It cannot authorize
// a public edit, allocate production slots, or add paid keyword targets.
export function prepareLoopWork(scope:Scope,payload:SeoLoopStored,prior:WorkflowTask|undefined,now:Date,decisionId?:string) {
  const {group,key,actions}=scope;
  if (prior && (!prior.loopWork || prior.loopWork.group!==group || prior.problemKey!==key ||
    prior.kind!=="review" || prior.source!=="automation" || prior.siteDomain!=="flatkey.ai")) {
    throw new WorkflowError("loop_task_conflict","请核对原复查任务的身份。",409);
  }
  if (prior?.deletedAt) return {id:null};
  const incoming=actions.filter(a=>!decisionId || a.id===decisionId).map(item=>signalFor(payload,item));
  const old=prior?.loopWork?.signals ?? [];
  if (!incoming.length && (!prior || prior.loopWork?.withdrawn || !old.some(s=>s.reportId===payload.report.id))) return {id:null};
  const stale=incoming.some(a=>old.some(o=>a.id===o.id && (o.day>a.day || decisionId===a.id && o.reportId!==a.reportId)));
  if (stale && decisionId) throw new WorkflowError("older_work_item","已有新一期处理记录，请从最新工作任务查看。",409);
  if (stale) return {id:prior!.id};
  const closed=prior?.status==="verified";
  if (closed && incoming.every(s=>s.decision==="done")) return {id:prior.id};
  if (closed && !decisionId && incoming.every(s=>old.some(o=>o.id===s.id && o.day>=s.day && o.reason===s.reason && o.next===s.next)))
    return {id:prior.id};
  const current=closed ? undefined : prior;
  const id=current?.id ?? (prior ? key+"-"+workflowHash([prior.id,payload.report.id,incoming]).slice(0,16) : key);
  const combined=new Map((current?.loopWork?.withdrawn ? [] : current?.loopWork?.signals ?? [])
    .filter(s=>decisionId || s.reportId!==payload.report.id)
    .map(s=>[s.id,s]));
  for (const s of incoming) {
    const existing=combined.get(s.id);
    if (decisionId && s.id!==decisionId && existing) continue;
    combined.set(s.id,s);
  }
  const withdrawn=!combined.size;
  const signals=(withdrawn ? [...old] : [...combined.values()]).sort((a,b)=>b.day.localeCompare(a.day)||a.id.localeCompare(b.id));
  const first=signals.find(s=>s.id.startsWith("ctr10-")&&s.decision!=="done") ??
    signals.find(s=>s.decision!=="done") ?? signals[0];
  const loopWork={group,signals,...(withdrawn && {withdrawn:true as const})};
  if (current && workflowHash(current.loopWork)===workflowHash(loopWork)) return {id};
  const pageUrl=actions[0]?.url ?? current?.pageUrl ?? null;
  const deliveryDate=nextSeoWorkdayDate(now);
  const catalog=group==="models"&&signals.some(s=>s.kind===listedModel);
  const dueAt=current?.dueAt ?? (catalog?now.toISOString():deliveryDate+"T14:15:00+08:00");
  const done=signals.every(s=>s.decision==="done" && !!s.note.trim());
  const keepBlock=current?.status==="blocked"&&!current.loopWork?.withdrawn&&(catalog||incoming.some(s=>s.id.startsWith("ctr10-")));
  const status=withdrawn||keepBlock ? "blocked" : done ? "verified" :
    catalog||signals.some(s=>s.decision!=="pending"||s.id.startsWith("ctr10-")) ? "researching" : "planned";
  const keyword=first.title.replace(targetSuffix,"").replace(/[「」]/g,"").slice(0,350);
  const country=group==="growth" ? reviewMarket(first.title,pageUrl) : null;
  const language=country ? targetLocale[country] : null;
  const business=/gpu|nvidia|[hb][12]00|gb200|cuda|rocm|vram|\/compute|runpod/i.test(keyword+" "+pageUrl)?"GPU":"API";
  const proof=[{label:(names[group]+" · "+first.window).slice(0,290),artifact:first.reportId+"#"+first.id,
    ...(pageUrl?{url:pageUrl}:{}),observedAt:now.toISOString()}];
  const more=signals.length>1?" 等 "+signals.length+" 项":"";
  const reason="需要核对原始数据、页面版本和实际原因。"+first.reason;
  const ctr=group==="growth" && signals.some(s=>s.kind==="点击率" && s.decision!=="done");
  const article=group==="delivery" && pageUrl && /\/blogs?\//i.test(new URL(pageUrl).pathname);
  const change=withdrawn ? "本期报告已订正，原信号已撤回，保留历史供追溯。" : article ?
    "仅核原单所选语言的版本、网址、关键词和发布回执。保留其他语言的历史记录，不得翻译或补译。" : catalog ?
    "立即用模型详情 MCP 核对正式型号、当前版本和缺失内容，补齐能力、调用示例、价格与限制。仅图片或视频生成模型另核首屏和六个场景。" : ctr ?
    "优先核查原词、命中页与市场。逐一阅读当地自然搜索前 10 个结果，区分排名、摘要、设备和搜索意图。相同需求沿原单改进，意图不同先查重再关联任务。" : checks[group];
  const verify=article ? "核对原语言稿件、事实来源、同语内链、规范网址、独立审核与双端展示。" : ctr ? "独立评分至少 90 分且关键检查全部通过，再核实原单授权与双端展示。正式读回后按网址去重，单独计入点击率优化。"+criteria[group] : criteria[group];
  const record={
    id,weekStart:workflowWeek(new Date(dueAt)),dueAt,kind:"review",siteDomain:"flatkey.ai",source:"automation",
    sourceRowId:key,problemKey:key,loopWork,status,owner:current?.owner ?? (group==="growth"?"SEO 增长":"SEO 交付"),
    business:current?.business ?? business,language,country,
    title:(first.reason.includes("不能判定")?"数据待核":first.kind)+" · 「"+keyword+"」"+more,pageUrl,keyword:null,keywordId:null,contentVersion:null,
    pageType:pageUrl?.includes("/blog/")?"blog":pageUrl?.includes("/tools/")?"tool":"other",
    dependencies:[],evidence:proof,nextAction:change,acceptanceCriteria:[verify,"保留原单及审批，完成复查不代表已发布页面。"],
    brief:{reason:reason.slice(0,2400),problem:"工作台仍需核实信号对应的具体原因和处理结果。",plan:change,
      actions:[{target:pageUrl ?? first.title,change,verify}],evidence:proof},
    ...(withdrawn && {failureReason:change}),
    ...(keepBlock && {failureReason:current?.failureReason}),
    ...(current?.progress && {progress:current.progress})
  };
  const input={action:"save_task",record,expectedVersion:current?.version ?? 0,
    requestId:"loop-work:"+workflowHash([id,current?.version??0,loopWork])};
  const work=prepareWorkflowMutation(input,current?[{kind:"task",record:current}]:[],"collector",now,undefined,true);
  return {id,work};
}
