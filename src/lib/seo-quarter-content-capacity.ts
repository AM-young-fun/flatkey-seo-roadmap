import { JP_FROM, editorialSlots } from "../../scripts/lib/flatkey-task-scope.cjs";
import { isSeoKeywordWork, keywordScopePublications, planningKeyword, seoKeywordLanguageMessage } from "./seo-keyword-scope";
import { seoToday, shiftDay } from "./seo-date-range";
import { isRoutineKeywordTask, routineLanguageProblems } from "./seo-routine-languages";
import { CLOSEOUT_START, CLOSEOUT_END, CLOSEOUT_MARKET_POLICY, closeoutBusinessWeeks } from "./seo-quarter-targets";
import { isSeoWorkday } from "./seo-workday";
import { isSeoExtraCapacity } from "./seo-extra-capacity";
import { isExecutableWorkflowPlan, type WorkflowPlan, type WorkflowTask } from "./seo-workflow";
import { WorkflowError, workflowHash, type WorkflowStoredRow } from "./seo-workflow-state";
import { satelliteQuarterBound } from "./satellite-quarter";
import type { GrowthStrategy } from "./growth-strategy";

const workday = (date: string) => isSeoWorkday(new Date(date + "T00:00:00+08:00"));
const dueDay = (task: WorkflowTask) => seoToday(new Date(task.dueAt));
const flatkeyBlog = (task: WorkflowTask) => task.siteDomain === "flatkey.ai" && task.kind === "blog";
const modelFitBlog = (task: WorkflowTask) => task.siteDomain === "modelfit.cc" && task.kind === "blog" && task.country === "US" && task.language === "en";
const flatkeyRefresh = (task: WorkflowTask) => task.siteDomain === "flatkey.ai" && task.workClass === "content_refresh";
const flatkeyLanding = (task: WorkflowTask) => task.siteDomain === "flatkey.ai" && task.kind === "landing";
const satelliteLanding = (task: WorkflowTask) => ["modelfit.cc", "rackrate.org"].includes(task.siteDomain) && task.kind === "landing";
const inQuarter = (day: string, policy: NonNullable<WorkflowPlan["quarterlyContent"]>) => day >= policy.quarterStart && day <= policy.quarterEnd;
const committed = (plan: WorkflowPlan) => isExecutableWorkflowPlan(plan.status) ? plan.taskIds : plan.committedTaskIds ?? [];

function catchUpCategory(task: WorkflowTask) {
  if (flatkeyRefresh(task)) return "contentRefreshPages";
  if (modelFitBlog(task)) return "modelFitBlogs";
  if (flatkeyBlog(task) && task.business === "GPU") return "gpuBlogs";
  if (flatkeyBlog(task) && task.business === "API") return "apiBlogs";
}

// Do not turn an unrelated save of the original three-market week into a
// capacity migration. No new or changed budget, gap or assignment can use it.
export function retainedDecemberBudget(plan: WorkflowPlan, previous: WorkflowPlan | undefined) {
  if(!previous || !isExecutableWorkflowPlan(previous.status) || !("executionRange" in plan.targets) ||
      plan.targets.executionRange.start!==JP_FROM || plan.targets.blogLanguages.ja!==0)return false;
  const scope=(p:WorkflowPlan)=>[p.id,p.weekStart,p.status,p.targets,p.taskIds,p.committedTaskIds,
    p.gaps,p.quarterlyContent,p.catchUpDeliveries,p.strategyAllocation];
  return workflowHash(scope(plan))===workflowHash(scope(previous));
}

export function quarterContentDailyMix(quarterStart: string, dates: readonly string[], modern=false, retained=false) {
  const first = dates[0];
  let number = 0;
  for (let day = quarterStart; first && day < first; day = shiftDay(day, 1)) if (workday(day)) number++;
  return new Map(dates.map(day => {
    // Hardware is a weekly ceiling, never a quota that has to be filled.
    if (modern && !retained && day >= JP_FROM) return [day, {api:4, gpu:0}];
    const api = (modern?1:2)+number++%2;
    return [day, { api, gpu: (modern?3:5) - api }];
  }));
}

export function assertQuarterContentCapacity(plan: WorkflowPlan, previous: WorkflowPlan | undefined, all: WorkflowStoredRow[], dates: string[], now: Date, modern=false,expanded=false) {
  const policy = plan.quarterlyContent, targets = plan.targets;
  if (!policy || !("cadence" in targets) || targets.cadence !== "growth") return;
  function fail(code: string, message: string): never { throw new WorkflowError(code, message); }
  if (policy.marketPolicy === CLOSEOUT_MARKET_POLICY && (policy.quarterStart !== CLOSEOUT_START || policy.quarterEnd !== CLOSEOUT_END)) {
    fail("quarter_content_window", "新市场配额须沿用户已确认的季度执行窗口");
  }
  if (policy.quarterStart > targets.executionRange.start || targets.executionRange.end > policy.quarterEnd
    || policy.quarterEnd > shiftDay(policy.quarterStart, 120)) fail("quarter_content_window", "业务周须完整归属所绑定的季度");
  if (previous?.quarterlyContent && (policy.quarterStart !== previous.quarterlyContent.quarterStart
    || policy.quarterEnd !== previous.quarterlyContent.quarterEnd || policy.historicalBefore !== previous.quarterlyContent.historicalBefore
    || policy.marketPolicy !== previous.quarterlyContent.marketPolicy)) {
    fail("quarter_content_identity", "同一季度排期保留原执行窗口和历史文章截点");
  }
  if (previous?.strategyAllocation && workflowHash(previous.strategyAllocation) !== workflowHash(plan.strategyAllocation)
    || !previous?.strategyAllocation && plan.strategyAllocation) {
    fail("quarter_content_legacy_allocation", "旧投入回执沿原计划保存，新的源文及重写使用独立配额");
  }
  const retained=retainedDecemberBudget(plan,previous);
  const fourMarkets=modern&&!retained&&targets.executionRange.start>=JP_FROM;
  const daily=fourMarkets?4:modern?3:5,refreshDaily=fourMarkets||expanded?6:daily;
  const mix = quarterContentDailyMix(policy.quarterStart, dates,modern,retained);
  const api = [...mix.values()].reduce((total, row) => total + row.api, 0);
  const positions=fourMarkets?editorialSlots(targets.executionRange.start):[];
  const validMix=fourMarkets
    ? targets.apiBlogs+targets.gpuBlogs===positions.filter(s=>s.lane==="regular").length&&
      dates.length===mix.size&&positions.every(s=>mix.has(s.date))&&positions.length===dates.length*(daily+6+refreshDaily)
    : targets.apiBlogs===api&&targets.gpuBlogs===dates.length*daily-api;
  if (!validMix || targets.optimizedPages !== 0
    || targets.contentRefreshPages !== dates.length * refreshDaily) fail("quarter_content_targets", "请按工作日核对 API 和 GPU 新稿分配、旧文重写名额和优化额度。");
  if (!isExecutableWorkflowPlan(plan.status)) return;
  if (plan.gaps.some(gap => ["apiBlogs", "gpuBlogs", "modelFitBlogs", "contentRefreshPages"].includes(gap.category)
    && (!gap.date || !mix.has(gap.date) || gap.siteDomain !== (gap.category === "modelFitBlogs" ? "modelfit.cc" : "flatkey.ai")))) {
    fail("quarter_content_daily_gaps", "源文和翻新缺口必须标明实际工作日及站点");
  }

  const plans = all.filter(row => row.kind === "plan").map(row => row.record as WorkflowPlan).filter(saved => committed(saved).length || isExecutableWorkflowPlan(saved.status));
  if (plans.some(saved => saved.id !== plan.id && "executionRange" in saved.targets
    && saved.targets.executionRange.start === targets.executionRange.start)) fail("quarter_content_duplicate_week", "同业务周须修订现有正式计划");
  const store = new Map(all.filter(row => row.kind === "task").map(row => [row.record.id, row.record as WorkflowTask]));
  const existingIds = new Set(plans.flatMap(committed));
  const own = plan.taskIds.flatMap(id => store.get(id) ?? []);
  const routine = own.filter(task => !isSeoExtraCapacity(task.capacityClass) || modern && !expanded && !fourMarkets && flatkeyBlog(task));
  const additions = routine.filter(task => !existingIds.has(task.id));
  const publications = keywordScopePublications(all);
  const catchUps = new Map((plan.catchUpDeliveries ?? []).map(row => [row.taskId, row]));
  const originalCatchUps = new Map((previous?.catchUpDeliveries ?? []).map(row => [row.taskId, row]));
  if (catchUps.size !== (plan.catchUpDeliveries?.length ?? 0) || [...originalCatchUps].some(([id, row]) =>
    !catchUps.has(id) || workflowHash(row) !== workflowHash(catchUps.get(id)))) {
    fail("quarter_catch_up_identity", "已登记的补做任务与原名额归属必须保留，每个任务只登记一次");
  }
  const countGaps = (saved: WorkflowPlan | undefined, date: string, category: string, siteDomain: string) => (saved?.gaps ?? []).reduce((count, gap) =>
    count + (gap.date === date && gap.category === category && gap.siteDomain === siteDomain ? gap.count : 0), 0);
  const today = seoToday(now);
  const gapCharges = new Map<string, { date: string; category: string; siteDomain: string; count: number }>();
  for (const row of catchUps.values()) {
    if (originalCatchUps.has(row.taskId)) continue;
    const task = additions.find(task => task.id === row.taskId);
    const category = task && catchUpCategory(task);
    const authorizationAt = Date.parse(row.authorization.observedAt ?? "");
    if (!previous || !isExecutableWorkflowPlan(previous.status) || !task || !category || !mix.has(row.originalDate)
      || fourMarkets && task.siteDomain === "flatkey.ai"
      || row.originalDate >= today || dueDay(task) !== today || !workday(today)
      || !Number.isFinite(authorizationAt) || authorizationAt > now.getTime() || !(row.authorization.artifact || row.authorization.url)) {
      fail("quarter_catch_up_scope", "补做须使用原周已过去的真实缺口、当天新任务和可追溯的授权");
    }
    const key = JSON.stringify([row.originalDate, category, task.siteDomain]);
    const current = gapCharges.get(key);
    if (current) current.count++;
    else gapCharges.set(key, { date: row.originalDate, category, siteDomain: task.siteDomain, count: 1 });
  }
  for (const { date, category, siteDomain, count } of gapCharges.values()) {
    if (countGaps(previous, date, category, siteDomain) - countGaps(plan, date, category, siteDomain) !== count) {
      fail("quarter_catch_up_gap", "补做只核销原计划同日、同站、同类的已登记空位");
    }
  }
  const capacityDay = (task: WorkflowTask) => catchUps.get(task.id)?.originalDate ?? dueDay(task);
  const content = [...routine, ...[...existingIds].filter(id => !plan.taskIds.includes(id)).flatMap(id => store.get(id) ?? [])
    .filter(task => !task.deletedAt && !isSeoExtraCapacity(task.capacityClass) && mix.has(capacityDay(task)))];
  for (const task of additions) {
    if (isSeoKeywordWork(task, publications) && !planningKeyword(task)) fail("keyword_language_scope", seoKeywordLanguageMessage);
    if (Date.parse(task.dueAt) <= now.getTime()) fail("quarter_content_past_slot", "新增季度交付须安排尚未过去的制作时点");
    if (!(flatkeyBlog(task) || modelFitBlog(task) || flatkeyRefresh(task) || flatkeyLanding(task) || satelliteLanding(task))) {
      fail("quarter_content_scope", "季度常规制作只接纳博客、落地页和Flatkey旧文重写");
    }
    if (flatkeyBlog(task) && !["GPU", "API"].includes(task.business)) fail("quarter_content_blog_mix", "Flatkey源文须明确归为GPU或API");
    if (flatkeyRefresh(task) && (!task.maintenance?.refresh || Date.parse(task.maintenance.refresh.originalPublishedAt) >= Date.parse(policy.historicalBefore))) {
      fail("quarter_content_refresh_history", "季度重写须关联历史截点前的实际首发和原始版本");
    }
  }
  if (!modern && policy.marketPolicy === CLOSEOUT_MARKET_POLICY) {
    const isFlatkeyNew = (task: WorkflowTask) => !task.deletedAt && !isSeoExtraCapacity(task.capacityClass)
      && inQuarter(dueDay(task), policy) && (flatkeyBlog(task) || flatkeyLanding(task));
    const current = [...new Set([...existingIds, ...plan.taskIds])].flatMap(id => store.get(id) ?? []).filter(isFlatkeyNew);
    const before = current.filter(task => existingIds.has(task.id));
    const capacity = closeoutBusinessWeeks(policy.quarterStart, policy.quarterEnd).reduce((sum, week) => sum + week.flatkeyBlogs + week.flatkeyLandings, 0);
    if (current.length > Math.max(capacity, before.length)) {
      fail("quarter_content_market_capacity", "本季度新增内容名额已满，保留原承诺任务。");
    }
  } else {
    const research = routineLanguageProblems({ tasks: content.filter(task => flatkeyBlog(task) && isRoutineKeywordTask(task)),
      committedIds: existingIds, publications, capacity: dates.length * daily, dailySlots: new Map(dates.map(date => [date, daily])) });
    if (research.length) fail(research[0].code, research[0].message);
  }
  const pageKey = (task: WorkflowTask) => task.pageUrl?.replace(/^https:\/\/www\./iu, "https://").replace(/\/$/u, "");
  const priorRefreshes = [...existingIds].flatMap(id => store.get(id) ?? []).filter(task => !task.deletedAt && flatkeyRefresh(task) && inQuarter(dueDay(task), policy));
  for (const task of additions.filter(flatkeyRefresh)) {
    if (priorRefreshes.some(other => other.id !== task.id && pageKey(other) === pageKey(task))
      || routine.some(other => other.id !== task.id && other.kind === "optimization" && pageKey(other) === pageKey(task))) {
      fail("quarter_content_duplicate_refresh", "同一规范URL在本季度只占一篇旧文重写");
    }
  }
  let plannedGpu=0;
  for (const [date, allowed] of mix) {
    const today = content.filter(task => capacityDay(task) === date);
    const blogs = today.filter(flatkeyBlog), apiBlogs = blogs.filter(task => task.business === "API").length;
    const gpuBlogs = blogs.filter(task => task.business === "GPU").length;
    const originalApi = blogs.filter(task => existingIds.has(task.id) && task.business === "API").length;
    const originalGpu = blogs.filter(task => existingIds.has(task.id) && task.business === "GPU").length;
    if (blogs.length > Math.max(daily, originalApi + originalGpu) ||
      (!fourMarkets && (apiBlogs > Math.max(allowed.api, originalApi) || gpuBlogs > Math.max(allowed.gpu, originalGpu)))) {
      fail("quarter_content_daily_blog_mix", `${date} Flatkey博客超出日额度或API/GPU分配，原承诺照原排期`);
    }
    const gaps = (category: WorkflowPlan["gaps"][number]["category"], site: string) => plan.gaps
      .filter(gap => gap.category === category && gap.date === date && gap.siteDomain === site).reduce((n, gap) => n + gap.count, 0);
    const open = Math.max(0, daily - blogs.length);
    const apiGap = fourMarkets?open-gaps("gpuBlogs","flatkey.ai"):Math.min(open, Math.max(0, allowed.api - apiBlogs));
    plannedGpu+=gpuBlogs+gaps("gpuBlogs","flatkey.ai");
    const modelFitExpected = Math.max(5, today.filter(task => existingIds.has(task.id) && modelFitBlog(task)).length);
    const refreshExpected = Math.max(refreshDaily, today.filter(task => existingIds.has(task.id) && flatkeyRefresh(task)).length);
    if (gaps("apiBlogs", "flatkey.ai") !== apiGap || gaps("gpuBlogs", "flatkey.ai") !== open - apiGap
      || today.filter(modelFitBlog).length + gaps("modelFitBlogs", "modelfit.cc") !== modelFitExpected
      || today.filter(flatkeyRefresh).length + gaps("contentRefreshPages", "flatkey.ai") !== refreshExpected) {
      fail("quarter_content_daily_gaps", `${date}正式任务与逐日真实缺口未对平`);
    }
  }
  if(fourMarkets&&plannedGpu!==targets.gpuBlogs)fail("quarter_content_daily_gaps","请按工作日核对 API 和 GPU 新稿分配、旧文重写名额和优化额度。");
  for (const [category, count, quota] of [
    ["landing", content.filter(flatkeyLanding).length, targets.landing],
    ["clusterLanding", content.filter(satelliteLanding).length, targets.clusterLanding],
  ] as const) {
    if (count + plan.gaps.filter(gap => gap.category === category).reduce((n, gap) => n + gap.count, 0) !== quota) {
      fail("quarter_content_landing_capacity", "落地页实际排期和共享缺口须按原业务周对平");
    }
  }
}

export function quarterContentBindingProblem(plan: WorkflowPlan, strategy: GrowthStrategy, now: Date) {
  const policy = plan.quarterlyContent;
  if (!policy) return null;
  const quarter = [strategy.quarterPlanning, ...(strategy.quarterPlanningHistory ?? [])]
    .find(row => row?.hash === strategy.baseline?.planHash && row?.approval?.hash === row?.hash);
  const satellite = satelliteQuarterBound(strategy);
  if (!quarter || quarter.hash !== policy.quarterPlanHash || quarter.approval?.hash !== quarter.hash
    || strategy.baseline?.planHash !== quarter.hash || policy.quarterStart !== quarter.plan.executionStart
    || policy.quarterEnd !== quarter.plan.executionEnd || satellite?.selectionHash !== policy.satelliteQuarterHash
    || satellite.baselinePlanHash !== quarter.hash || Date.parse(policy.historicalBefore) > now.getTime()) {
    return "季度计划须绑定当前已审批冻结的Flatkey原词、两站词批次及已真实发生的旧文时间截点";
  }
  return null;
}
