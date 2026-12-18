import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { flatkeyBlogSourceUrl, weeklyGrowthDeliveryWeek, weeklyGrowthTaskProblem, type WeeklyGrowthEvidence, type WeeklyGrowthReport } from "../growth-weekly-admission";
import { hotspotPlanMutation, preservedHotspotPlan, rawWorkflowRecord } from "../growth-hotspot-admission";
import { growthWebsitePageUrl } from "../growth-live-page";
import { growthWordKey } from "../growth-workspace";
import type { GrowthDirection } from "../growth-strategy";
import { WEEKLY_GROWTH_EXTRA } from "../seo-extra-capacity";
import { isExecutableWorkflowPlan, workflowRunSchema, type WorkflowHistoricalImport, type WorkflowPlan, type WorkflowPublication, type WorkflowTask } from "../seo-workflow";
import { workflowHash, WorkflowError, type WorkflowActor, type WorkflowStoredRow } from "../seo-workflow-state";
import { readGrowthStrategy } from "./growth-strategy";
import { saveWorkflowMutation } from "./seo-workflow";
import { assertPublishedMaintenanceTasks } from "./seo-published-maintenance";
import type { WeeklyGrowthReview } from "../weekly-growth-review";
import { isSeoKeywordWork, planningKeyword, seoKeywordLanguageMessage } from "../seo-keyword-scope";
import { isGrowthTopicPlaceholder } from "../seo-growth-markets";

type EvidenceReader = Pick<Prisma.TransactionClient, "seoReportVersion" | "seoWorkflowEvent" | "seoWorkflowLease">;
async function readWeeklyGrowthEvidence(db: EvidenceReader, reference: GrowthDirection["weeklyGrowth"]): Promise<WeeklyGrowthEvidence | null> {
  if (!reference) return null;
  if ("reportId" in reference) {
    const row = await db.seoReportVersion.findUnique({ where: { id: reference.reportId }, select: { kind: true, payload: true, siteDomain: true } });
    return row?.kind === "SEO_DIGEST" && row.siteDomain === "flatkey.ai" ? row.payload as unknown as WeeklyGrowthReport : null;
  }
  const [event, lease] = await Promise.all([
    db.seoWorkflowEvent.findUnique({ where: { recordKey_version: { recordKey: `run:${reference.reviewRunId}`, version: reference.reviewVersion } }, select: { payload: true, kind: true } }),
    db.seoWorkflowLease.findUnique({ where: { runId: reference.reviewRunId }, select: { stage: true, scheduledFor: true, status: true } }),
  ]);
  if (event?.kind !== "run" || !event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)
    || !lease || !["completed", "partial"].includes(lease.status)) return null;
  const { version, recordedAt, updatedAt, ...record } = event.payload;
  const parsed = workflowRunSchema.safeParse(record);
  if (!parsed.success || !parsed.data.weeklyGrowthReview || version !== reference.reviewVersion
    || parsed.data.stage !== lease.stage || Date.parse(parsed.data.scheduledFor) !== lease.scheduledFor.getTime()
    || typeof recordedAt !== "string" || typeof updatedAt !== "string") return null;
  return { kind: "review", run: { ...parsed.data, version, recordedAt, updatedAt } };
}

function plansForWeek(plans: WorkflowPlan[], evidence: WeeklyGrowthEvidence) {
  const range = weeklyGrowthDeliveryWeek(evidence);
  return plans.filter(plan => isExecutableWorkflowPlan(plan.status) && "executionRange" in plan.targets
    && plan.targets.executionRange.start === range.start && plan.targets.executionRange.end === range.end);
}

/** A reviewed new blog can introduce an original word outside the frozen
 * quarter. This runs inside the task CAS transaction; later gates can abort
 * the entire write, including the keyword and its site membership. */
export async function confirmWeeklyGrowthBlogKeyword(db: Prisma.TransactionClient, task: WorkflowTask, now: Date) {
  if (!planningKeyword({ siteDomain: task.siteDomain, country: task.country, language: task.language, keyword: task.keyword ?? undefined })) throw new WorkflowError("keyword_language_scope", seoKeywordLanguageMessage, 422);
  const word = task.keyword;
  if (!word || !task.topicId) throw new WorkflowError("weekly_growth_blog_identity", "新增加推须有原词和既有话题", 422);
  const state = await readGrowthStrategy(db), direction = state.directions.find(row => row.id === task.directionId);
  const evidence = await readWeeklyGrowthEvidence(db, direction?.weeklyGrowth);
  const problem = weeklyGrowthTaskProblem(state, task, evidence, now, evidence?.kind === "weekly" ? await publishedArticleAnchors(db, task, direction) : []);
  if (problem) throw new WorkflowError("weekly_growth_evidence_required", problem, 422);
  return confirmIndependentBlogKeyword(db, task, "WEEKLY_GROWTH_CONFIRMED",
    `已确认上涨加推 ${task.directionId} v${task.weeklyGrowthRevision}，原任务 ${task.id}`);
}

export async function confirmIndependentBlogKeyword(db: Prisma.TransactionClient, task: WorkflowTask, reviewStatus: string, auditReason: string) {
  const { keyword: word, topicId } = task;
  if (!word || !topicId || !planningKeyword({ siteDomain: task.siteDomain, country: task.country, language: task.language, keyword: word })) {
    throw new WorkflowError("growth_blog_identity", "加推博客须保留原市场关键词和既有话题", 422);
  }
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`seo-import:${task.siteDomain}`}))`;
  const matches = await db.keyword.findMany({ where: { text: { equals: word, mode: "insensitive" } },
    select: { id: true, text: true, active: true }, take: 2 });
  const existing = matches[0];
  if (matches.length > 1 || existing && (!existing.active || existing.text !== word)) throw new WorkflowError("weekly_growth_keyword_conflict", "原词已有其他有效身份或已停用，请先沿原词核对", 409);
  if (task.keywordId && existing?.id !== task.keywordId) throw new WorkflowError("weekly_growth_keyword_conflict", "任务原词 ID 与库中现有身份不一致", 409);
  const keyword = existing ?? await db.keyword.create({ data: { text: word, type: "LONG_TAIL", topicId, active: true }, select: { id: true } });
  const identity = { siteDomain: task.siteDomain, keywordId: keyword.id }, where = { siteDomain_keywordId: identity };
  const member = await db.siteKeyword.findUnique({ where });
  if (member && (!member.active || member.topicId !== topicId || !["RESEARCH", "FORMAL"].includes(member.pool)
    || member.targetUrls.length || member.pool === "RESEARCH" && member.protected)) {
    throw new WorkflowError("weekly_growth_keyword_conflict", "本站原词已有已发页面、其他话题或原筛检记录，请沿原记录核对", 409);
  }
  const confirmed = { pool: "FORMAL", reviewStatus, auditReason };
  if (!member) {
    await db.siteKeyword.create({ data: { ...identity, topicId, origin: "RESEARCH", ...confirmed } });
  } else if (member.pool === "RESEARCH") {
    await db.siteKeyword.update({ where, data: confirmed });
  }
  const edge = { ...identity, topicId };
  await db.siteKeywordTopic.upsert({ where: { siteDomain_keywordId_topicId: edge }, create: edge, update: {} });
  return keyword.id;
}

function pageVariants(url: string) {
  const www = new URL(url);
  www.hostname = "www." + www.hostname;
  return [url, url + "/", www.href, www.href + "/"];
}

export async function assertWeeklyGrowthReviewPages(db: Pick<Prisma.TransactionClient, "siteKeyword" | "topic">, review: WeeklyGrowthReview) {
  if (!review.pages.length) return;
  const topicIds = [...new Set(review.pages.map(page => page.topicId))];
  const pages = [...new Set(review.pages.flatMap(page => pageVariants(page.url)))];
  const [topics, members] = await Promise.all([
    db.topic.findMany({
      where: { id: { in: topicIds }, active: true, type: "MAIN", sites: { some: { siteDomain: review.siteDomain } } },
      select: { id: true, text: true },
    }),
    db.siteKeyword.findMany({
      where: { siteDomain: review.siteDomain, active: true, pool: "FORMAL", keyword: { active: true }, targetUrls: { hasSome: pages } },
      select: { topicId: true, topicAssignments: { select: { topicId: true } }, targetUrls: true },
    }),
  ]);
  const activeTopics = new Set(topics.filter(topic => !isGrowthTopicPlaceholder(topic.text)).map(topic => topic.id));
  const identity = (topicId: string | null, url: string | null) => JSON.stringify([topicId, url]);
  const registered = new Set(members.flatMap(member => [member.topicId, ...member.topicAssignments.map(row => row.topicId)]
    .flatMap(topicId => member.targetUrls.map(url => identity(topicId, growthWebsitePageUrl(url, review.siteDomain))))));
  if (review.pages.some(page => !activeTopics.has(page.topicId) || !registered.has(identity(page.topicId, page.url)))) {
    throw new WorkflowError("weekly_growth_review_page_unbound", "增长复盘贡献页须关联已登记规范页和本站原主话题", 422);
  }
}

async function publishedArticleAnchors(db: Pick<Prisma.TransactionClient, "siteKeyword">, task: WorkflowTask, direction?: GrowthDirection) {
  if (task.kind !== "blog" || task.siteDomain !== "flatkey.ai" || !task.topicId || !direction) return [];
  const candidates = direction.drivers.flatMap(driver => {
    if (driver.country !== "ALL" || driver.topicId !== task.topicId) return [];
    const source = flatkeyBlogSourceUrl(driver.url), page = growthWebsitePageUrl(driver.url, task.siteDomain);
    return source && page ? [...pageVariants(source), ...pageVariants(page)] : [];
  });
  if (!candidates.length) return [];
  const members = await db.siteKeyword.findMany({
    where: { siteDomain: task.siteDomain, active: true, pool: "FORMAL", keyword: { active: true },
      OR: [{ topicId: task.topicId }, { topicAssignments: { some: { topicId: task.topicId } } }],
      targetUrls: { hasSome: [...new Set(candidates)] } },
    select: { targetUrls: true },
  });
  return members.flatMap(member => member.targetUrls.filter(url => candidates.includes(url))
    .map(pageUrl => ({ siteDomain: task.siteDomain, topicId: task.topicId, pageUrl })));
}

export async function assertUniqueGrowthBlog(db: Prisma.TransactionClient, task: WorkflowTask, rows: WorkflowStoredRow[]) {
  const page = growthWebsitePageUrl(task.pageUrl, task.siteDomain);
  if (!page || !task.keywordId || !task.keyword) throw new WorkflowError("weekly_growth_blog_identity", "新增加推博客须保存拟发规范地址和正式原词", 422);
  const samePage = (url: string | null) => growthWebsitePageUrl(url, task.siteDomain) === page;
  const sameIntent = (row: WorkflowTask) => row.country === task.country && row.language === task.language && row.keyword
    && growthWordKey(row.keyword) === growthWordKey(task.keyword!);
  const duplicate = rows.some(row => {
    if (row.kind === "task") {
      const other = row.record as WorkflowTask;
      return other.id !== task.id && !other.deletedAt && other.siteDomain === task.siteDomain
        && ["blog", "optimization", "landing", "cluster"].includes(other.kind) && (samePage(other.pageUrl) || sameIntent(other));
    }
    if (row.kind === "publication") {
      const publication = row.record as WorkflowPublication;
      return publication.siteDomain === task.siteDomain && ["published", "verified"].includes(publication.status) && samePage(publication.pageUrl);
    }
    return row.kind === "historical_import" && (row.record as WorkflowHistoricalImport).publications
      .some(publication => publication.verificationState === "live_verified" && samePage(publication.pageUrl));
  });
  if (duplicate) throw new WorkflowError("weekly_growth_blog_duplicate", "拟发博客或同市场原词已有交付任务，请先核对复用", 422);
  const known = await db.seoPageInventory.findFirst({ where: { url: { in: pageVariants(page) } }, select: { url: true } });
  if (known) throw new WorkflowError("weekly_growth_blog_duplicate", "拟发博客规范地址已在线上页面库登记，请沿原页处理", 422);
}

export async function assertWeeklyGrowthAdmission(db: Prisma.TransactionClient, tasks: WorkflowTask[], rows: WorkflowStoredRow[], plan: WorkflowPlan | undefined, now: Date) {
  if (!tasks.length) return;
  await assertPublishedMaintenanceTasks(db, tasks.filter(task => task.kind === "optimization"), rows, now);
  const state = await readGrowthStrategy(db);
  const plans = rows.filter(row => row.kind === "plan").map(row => row.record as WorkflowPlan);
  for (const task of tasks) {
    const direction = state.directions.find(row => row.id === task.directionId);
    const evidence = await readWeeklyGrowthEvidence(db, direction?.weeklyGrowth);
    const anchors = evidence?.kind === "weekly" ? await publishedArticleAnchors(db, task, direction) : [];
    const problem = weeklyGrowthTaskProblem(state, task, evidence, now, anchors);
    if (problem) throw new WorkflowError("weekly_growth_evidence_required", problem, 422);
    if (task.kind === "blog") await assertUniqueGrowthBlog(db, task, rows);
    if (plan && evidence) {
      const candidates = plansForWeek(plans, evidence);
      if (candidates.length !== 1 || candidates[0].id !== plan.id || !preservedHotspotPlan(candidates[0], plan, task.id)) {
        throw new WorkflowError("weekly_growth_original_plan_required", "上涨加推须追加到该周唯一正式原计划并保留原目标、任务及已承诺交付", 422);
      }
    }
  }
}

export async function admitApprovedWeeklyGrowthDirection(directionId: string, revision: number, actor: WorkflowActor, localPreview = false) {
  if (actor !== "human") throw new WorkflowError("weekly_growth_human_required", "上涨加推须经原人审方向入口确认", 403);
  if (localPreview) return { status: "pending", reason: "此预览缺少生产增长证据与原计划" };
  const state = await readGrowthStrategy(), direction = state.directions.find(row => row.id === directionId && row.revision === revision);
  if (!direction?.weeklyGrowth || direction.decision?.actor !== "human" || direction.decision.decision !== "approve" || direction.decision.revision !== revision)
    return { status: "not_applicable", reason: "原方向或该版本的明确加推决定不可用" };
  const evidence = await readWeeklyGrowthEvidence(prisma, direction.weeklyGrowth);
  if (!evidence) return { status: "pending", reason: "缺少方向指向的确切归档增长证据" };
  const taskIds = direction.taskIds;
  const results: { taskId: string; status: "scheduled" | "reused" | "pending"; reason?: string; planId?: string }[] = [];
  const readPlans = async () => (await prisma.seoWorkflowRecord.findMany({
    where: { kind: "plan", status: { in: ["scheduled", "reviewed"] } }, select: { payload: true },
  })).map(row => row.payload as unknown as WorkflowPlan);
  const readTask = async (taskId: string) => {
    const row = await prisma.seoWorkflowRecord.findUnique({ where: { key: `task:${taskId}` }, select: { payload: true } });
    return row ? row.payload as unknown as WorkflowTask : null;
  };
  for (const taskId of taskIds) {
    const pending = (reason: string) => results.push({ taskId, status: "pending", reason });
    try {
      const [task, originalPlans] = await Promise.all([readTask(taskId), readPlans()]);
      if (!task || task.deletedAt || !["optimization", "blog"].includes(task.kind) || task.directionId !== directionId) {
        pending("缺少绑定此方向的原页优化或新增博客任务"); continue;
      }
      const existing = originalPlans.find(plan => plan.taskIds.includes(taskId));
      if (existing) { results.push({ taskId, status: "reused", planId: existing.id }); continue; }
      if (isSeoKeywordWork(task) && !planningKeyword(task)) {
        pending(seoKeywordLanguageMessage); continue;
      }
      const candidates = plansForWeek(originalPlans, evidence);
      if (candidates.length !== 1) { pending("增长证据对应业务周缺少唯一可追加的正式原计划"); continue; }
      if (task.status !== "ready" && !(task.kind === "blog" && ["planned", "researching"].includes(task.status))) {
        pending("原任务尚未完成研究并进入可执行状态"); continue;
      }
      const extra = { ...task, status: "ready", capacityClass: WEEKLY_GROWTH_EXTRA, weeklyGrowthRevision: revision } as const;
      const problem = weeklyGrowthTaskProblem(state, extra, evidence, new Date(), evidence.kind === "weekly" ? await publishedArticleAnchors(prisma, extra, direction) : []);
      if (problem) { pending(problem); continue; }
      const record = rawWorkflowRecord(extra);
      if (task.capacityClass !== WEEKLY_GROWTH_EXTRA) {
        let writeError: unknown;
        try {
          await saveWorkflowMutation({ action: "save_task", expectedVersion: task.version,
            requestId: `weekly-growth-task:${workflowHash([task.version, record])}`, record }, actor);
        } catch (error) { writeError = error; }
        const saved = await readTask(taskId);
        if (!saved || !saved.keywordId || workflowHash(rawWorkflowRecord(saved)) !== workflowHash({ ...record, keywordId: record.keywordId ?? saved.keywordId })) {
          pending(writeError instanceof WorkflowError ? writeError.message : "原任务登记后读回未对平"); continue;
        }
      }
      const plan = candidates[0];
      const change = hotspotPlanMutation(plan, taskId, { directionId, revision, taskIds: [taskId] });
      let writeError: unknown;
      try { await saveWorkflowMutation({ ...change, requestId: `weekly-growth-plan:${workflowHash([plan.version, change.record, revision])}` }, actor); }
      catch (error) { writeError = error; }
      const savedPlan = (await readPlans()).find(row => row.id === plan.id);
      if (!savedPlan || !preservedHotspotPlan(plan, savedPlan, taskId)) { pending(writeError instanceof WorkflowError ? writeError.message : "原计划追加后读回未对平"); continue; }
      results.push({ taskId, status: "scheduled", planId: savedPlan.id });
    } catch {
      pending("生产读回或原任务保存暂未完成，可沿原方向版本重试");
    }
  }
  const source = evidence.kind === "review" ? { reviewRunId: evidence.run.id, reviewVersion: evidence.run.version } : { reportId: evidence.id };
  return { status: results.some(row => row.status === "pending") || !results.length ? "pending" : "registered", ...source, revision, results };
}
