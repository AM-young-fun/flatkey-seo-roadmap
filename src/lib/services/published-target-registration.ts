import "server-only";
import { Prisma } from "@prisma/client";
import { growthWebsitePageUrl } from "@/lib/growth-live-page";
import { MARKET_ASSIGNMENT_SOURCE_ID } from "@/lib/keyword-market-policy";
import { normalizeKeywordText } from "@/lib/keyword-relevance";
import { prisma } from "@/lib/prisma";
import type { PublishedTargetRegistrationCommand } from "@/lib/published-target-registration";
import { isGrowthTopicPlaceholder } from "@/lib/seo-growth-markets";
import { WorkflowError, workflowHash } from "@/lib/seo-workflow-state";
import { syncWorkflowMarketAssignment, verifiedWorkflowMarketAssignment } from "./keyword-market-assignment";

const siteDomain = "flatkey.ai";
const appliedStatus = "PUBLISHED_TARGET_REGISTRATION_APPLIED";
const activeTaskStatuses = ["planned", "researching", "ready", "drafting", "review_pending", "approved", "blocked", "issue"];
const publishedMembership = { pool: "FORMAL", reviewStatus: "SOURCE_CONFIRMED", mappingStatus: "READY" };
type Command = PublishedTargetRegistrationCommand;
type Registration = Command["rows"][number];
type ChangeAction = "create_keyword" | "add_site_member" | "promote_research" | "reuse_formal";
type Target = Pick<Registration, "siteDomain" | "keyword" | "country" | "language" | "pageUrl" | "topicId" | "cmsId"> & { keywordId: string | null };
type Change = Omit<Target, "siteDomain" | "cmsId"> & { action: ChangeAction };
type Applied = {
  status: "APPLIED"; requestId: string; stateHash: string; appliedStateHash: string;
  changes: Change[]; targets: (Target & { keywordId: string })[]; readbackVerified: true;
};

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const json = (value: unknown) => plain(value) as Prisma.InputJsonValue;
const auditKey = (requestId: string) => `published-target-registration:${requestId}`;
const pageKey = (url: string | null) => growthWebsitePageUrl(url, siteDomain);
const assignmentKey = (keywordId: string) => `keyword:${keywordId}`;
const placeholderTopic = (name: string) => isGrowthTopicPlaceholder(name) || name.trim() === "协作表新增目标";

function conflict(code: string, message: string, status = 409): never {
  throw new WorkflowError(code, message, status);
}

function variants(pageUrl: string) {
  const alias = new URL(pageUrl);
  alias.hostname = `www.${siteDomain}`;
  return [pageUrl, pageUrl + "/", alias.href, alias.href + "/"];
}

// Read only identity columns globally, so a case or NFKC-equivalent original
// registered by another site is never duplicated in Keyword.
async function readState(tx: Prisma.TransactionClient, rows: Registration[]) {
  const [site, topicLinks, inventory, globalKeywords] = await Promise.all([
    tx.seoSite.findUnique({ where: { domain: siteDomain }, select: { active: true } }),
    tx.siteTopic.findMany({
      where: { siteDomain, topicId: { in: [...new Set(rows.map(row => row.topicId))] } },
      select: { topic: { select: { id: true, active: true, text: true } } },
    }),
    tx.seoPageInventory.findMany({
      where: { url: { in: rows.map(row => row.pageUrl) } },
      select: { url: true, firstSeen: true, lastSeen: true, sourceUrl: true },
    }),
    tx.keyword.findMany({ select: { id: true, text: true, active: true, topicId: true } }),
  ]);
  const wanted = new Set(rows.map(row => normalizeKeywordText(row.keyword)));
  const matches = new Map<string, typeof globalKeywords>();
  for (const item of globalKeywords) {
    const key = normalizeKeywordText(item.text);
    if (!wanted.has(key)) continue;
    const list = matches.get(key) ?? [];
    list.push(item);
    matches.set(key, list);
  }
  const ids = [...matches.values()].flatMap(list => list.map(item => item.id));
  const [members, marketAssignments, work] = await Promise.all([
    ids.length ? tx.siteKeyword.findMany({
      where: { siteDomain, keywordId: { in: ids } },
      select: {
        keywordId: true, active: true, pool: true, reviewStatus: true, mappingStatus: true, topicId: true,
        targetUrls: true, candidateUrls: true, protected: true, excludedAt: true, restoredAt: true, curationId: true,
        topic: { select: { text: true } },
        topicAssignments: { select: { topicId: true }, orderBy: { topicId: "asc" } },
      },
    }) : [],
    ids.length ? tx.keywordSourceRow.findMany({
      where: { siteDomain, sourceId: MARKET_ASSIGNMENT_SOURCE_ID, rowKey: { in: ids.map(assignmentKey) } },
      select: { rowKey: true, snapshot: true, snapshotHash: true },
    }) : [],
    tx.seoWorkflowRecord.findMany({
      where: { siteDomain, kind: "task", status: { in: activeTaskStatuses }, OR: [
        ...rows.flatMap(row => variants(row.pageUrl).map(page => ({ payload: { path: ["pageUrl"], equals: page } }))),
        ...rows.map(row => ({ payload: { path: ["keyword"], equals: row.keyword } })),
        ...ids.map(id => ({ payload: { path: ["keywordId"], equals: id } })),
      ] },
      select: { recordId: true, status: true, payload: true },
      orderBy: { recordId: "asc" },
    }),
  ]);
  const byTopic = new Map(topicLinks.map(link => [link.topic.id, link.topic]));
  const byPage = new Map(inventory.map(page => [page.url, page]));
  const byMember = new Map(members.map(member => [member.keywordId, member]));
  const byMarket = new Map(marketAssignments.map(assignment => [assignment.rowKey, assignment]));
  const workIdentities = work.flatMap(record => {
    const task = record.payload as { kind?: string; deletedAt?: string; country?: string; language?: string; keywordId?: string; keyword?: string; pageUrl?: string } | null;
    if (!task || task.deletedAt || !["blog", "optimization", "landing", "cluster"].includes(task.kind ?? "")) return [];
    return [{ id: record.recordId, status: record.status, pageUrl: pageKey(task.pageUrl ?? null), country: task.country ?? null,
      language: task.language ?? null, keywordId: task.keywordId ?? null, keyword: task.keyword ?? null }];
  });
  return plain({
    siteActive: site?.active === true,
    rows: rows.map(row => {
      const keywords = (matches.get(normalizeKeywordText(row.keyword)) ?? []).sort((a, b) => a.id.localeCompare(b.id));
      return {
        keyword: row.keyword, topic: byTopic.get(row.topicId) ?? null, inventory: byPage.get(row.pageUrl) ?? null,
        keywords: keywords.map(keyword => ({
          ...keyword, member: byMember.get(keyword.id) ?? null, market: byMarket.get(assignmentKey(keyword.id)) ?? null,
        })),
        work: workIdentities.filter(task => task.country === row.country && task.language === row.language &&
          (task.pageUrl === row.pageUrl || keywords.some(keyword => keyword.id === task.keywordId)
            || task.keyword !== null && normalizeKeywordText(task.keyword) === normalizeKeywordText(row.keyword))),
      };
    }),
  });
}

type State = Awaited<ReturnType<typeof readState>>;
type Candidate = State["rows"][number]["keywords"][number];
const previewHash = (command: Command, state: unknown) => workflowHash({ requestId: command.requestId, rows: command.rows, state });

function approvedMarket(candidate: Candidate | undefined) {
  const source = candidate?.market;
  if (!source) return null;
  const verified = verifiedWorkflowMarketAssignment(source.snapshot, source.snapshotHash);
  if (!verified) conflict("published_target_market_conflict", "现有国家分配的完整性无法核实，原记录已保留");
  return verified;
}

function alreadyAssigned(assignment: ReturnType<typeof approvedMarket>, country: Registration["country"]) {
  return assignment?.primaryCountry === country || assignment?.secondaryMarkets.some(market => market.country === country) === true;
}

function checkedChanges(rows: Registration[], state: State, now: Date): Change[] {
  if (!state.siteActive) conflict("published_target_site_unavailable", "Flatkey 生产站点未启用", 422);
  return rows.map((row, index) => {
    const entry = state.rows[index], candidate = entry.keywords[0], member = candidate?.member;
    if (!entry.topic?.active || placeholderTopic(entry.topic.text)) {
      conflict("published_target_topic_required", `原词「${row.keyword}」需要现有且启用的 Flatkey 正式话题`, 422);
    }
    if (!entry.inventory || new Date(entry.inventory.lastSeen) > now) {
      conflict("published_target_inventory_required", `生产已上线页面库未核实原页 ${row.pageUrl}`, 422);
    }
    if (entry.keywords.length > 1 || candidate && (!candidate.active || candidate.text !== row.keyword)) {
      conflict("published_target_keyword_conflict", `原词「${row.keyword}」有其他全局字面身份或已归档，请先核对原记录`);
    }
    if (member && (!member.active || !["FORMAL", "RESEARCH"].includes(member.pool)
      || member.excludedAt && (!member.restoredAt || new Date(member.restoredAt) < new Date(member.excludedAt)))) {
      conflict("published_target_member_conflict", `原词「${row.keyword}」的本站成员被排除或归档`);
    }
    if (member?.targetUrls.some(page => pageKey(page) !== row.pageUrl)) {
      conflict("published_target_canonical_conflict", `原词「${row.keyword}」已有另一个正式承接页，保留原绑定`);
    }
    if (member?.pool === "FORMAL" && (member.mappingStatus !== "READY" || member.targetUrls.length !== 1
      || member.topicId !== row.topicId && !member.topicAssignments.some(edge => edge.topicId === row.topicId))) {
      conflict("published_target_member_conflict", `原词「${row.keyword}」已有正式记录，须由原确认入口核对`);
    }
    if (member?.pool === "RESEARCH" && (member.protected || member.curationId ||
      member.topicId && member.topicId !== row.topicId && !placeholderTopic(member.topic?.text ?? "")
      || member.candidateUrls.some(page => pageKey(page) !== row.pageUrl))) {
      conflict("published_target_member_conflict", `原词「${row.keyword}」已有受保护、已审核或其他话题/页面的研究记录`);
    }
    approvedMarket(candidate);
    const duplicate = entry.work.find(task => task.pageUrl !== row.pageUrl || task.keywordId !== candidate?.id || task.keyword !== row.keyword);
    if (duplicate) conflict("published_target_task_conflict", `原词或原页已有同市场任务 ${duplicate.id}，请沿原任务复用`);
    const action = !candidate ? "create_keyword" : !member ? "add_site_member" : member.pool === "RESEARCH" ? "promote_research" : "reuse_formal";
    return { keyword: row.keyword, keywordId: candidate?.id ?? null, country: row.country, language: row.language,
      pageUrl: row.pageUrl, topicId: row.topicId, action };
  });
}

function checkScope(rows: Registration[]) {
  const seenWords = new Set<string>(), seenPages = new Set<string>(), seenCms = new Set<string>();
  for (const row of rows) {
    if (row.siteDomain !== siteDomain || pageKey(row.pageUrl) !== row.pageUrl) {
      conflict("published_target_scope_required", "只接受 Flatkey 官网的规范已上线地址", 422);
    }
    const word = normalizeKeywordText(row.keyword), page = `${row.country}:${row.language}:${row.pageUrl}`;
    if (seenWords.has(word) || seenPages.has(page) || seenCms.has(row.cmsId)) {
      conflict("published_target_batch_duplicate", "同批不得重复原词、同市场原页或 CMS 记录", 422);
    }
    seenWords.add(word);
    seenPages.add(page);
    seenCms.add(row.cmsId);
  }
}

function target(row: Registration, keywordId: string): Target & { keywordId: string };
function target(row: Registration, keywordId: string | null): Target;
function target(row: Registration, keywordId: string | null): Target {
  return { siteDomain: row.siteDomain, keyword: row.keyword, keywordId, country: row.country, language: row.language,
    pageUrl: row.pageUrl, topicId: row.topicId, cmsId: row.cmsId };
}

async function applyRow(tx: Prisma.TransactionClient, row: Registration, change: Change, entry: State["rows"][number], now: Date) {
  const existing = entry.keywords[0];
  const keywordId = existing?.id ?? (await tx.keyword.create({
    data: { text: row.keyword, type: "LONG_TAIL", topicId: row.topicId, active: true }, select: { id: true },
  })).id;
  const identity = { siteDomain, keywordId };
  const where = { siteDomain_keywordId: identity };
  const data = { ...publishedMembership, topicId: row.topicId, targetUrls: [row.pageUrl],
    sourceUrl: row.pageUrl, auditReason: "已发布原页及同市场原词经逐项核验后登记" };
  if (change.action === "create_keyword" || change.action === "add_site_member") {
    await tx.siteKeyword.create({ data: { ...identity, origin: "RESEARCH", ...data } });
  } else if (change.action === "promote_research") {
    await tx.siteKeyword.update({ where, data });
  }
  const edge = { ...identity, topicId: row.topicId };
  await tx.siteKeywordTopic.upsert({ where: { siteDomain_keywordId_topicId: edge }, create: edge, update: {} });
  if (!alreadyAssigned(approvedMarket(existing), row.country)) {
    await syncWorkflowMarketAssignment(tx, {
      ...identity, keyword: row.keyword, country: row.country, language: row.language, evidence: row.evidence, reviewedAt: now.toISOString(),
    });
  }
  return target(row, keywordId);
}

function assertReadback(targets: Applied["targets"], after: State, before?: State) {
  for (const [index, saved] of targets.entries()) {
    const state = after.rows[index];
    const entry = state.keywords[0], member = entry?.member;
    const market = approvedMarket(entry);
    if (!after.siteActive || !state.inventory || !state.topic?.active || placeholderTopic(state.topic.text)
      || state.keywords.length !== 1 || !entry?.active || entry.id !== saved.keywordId || entry.text !== saved.keyword
      || !member?.active || member.pool !== "FORMAL" || member.mappingStatus !== "READY"
      || member.targetUrls.length !== 1 || pageKey(member.targetUrls[0]) !== saved.pageUrl
      || !member.topicAssignments.some(edge => edge.topicId === saved.topicId) || !alreadyAssigned(market, saved.country)) {
      conflict("published_target_readback_failed", `原词「${saved.keyword}」的生产页面、正式资格或市场读回未对平`);
    }
    const original = before?.rows[index].keywords[0];
    const previousMarket = approvedMarket(original);
    if (previousMarket && (market?.primaryCountry !== previousMarket.primaryCountry || market.language !== previousMarket.language
      || market.evidence !== previousMarket.evidence
      || previousMarket.secondaryMarkets.some(previous => !market.secondaryMarkets.some(current => current.country === previous.country && current.reason === previous.reason)))) {
      conflict("published_target_readback_failed", `原词「${saved.keyword}」的既有国家分配未得到保留`);
    }
  }
}

type AuditRow = Prisma.KeywordCurationAuditGetPayload<object>;
function originalReceipt(audit: AuditRow, command: Command, payloadHash: string) {
  const summary = audit.summary as { receipt?: Applied; receiptHash?: string } | null;
  const receipt = summary?.receipt;
  if (audit.siteDomain !== siteDomain || audit.status !== appliedStatus || audit.restoredAt || audit.payloadHash !== payloadHash
    || !receipt || receipt.requestId !== command.requestId || receipt.status !== "APPLIED"
    || receipt.stateHash !== command.expectedStateHash || receipt.stateHash !== previewHash(command, audit.before)
    || receipt.appliedStateHash !== workflowHash(audit.after) || summary.receiptHash !== workflowHash(receipt)) {
    conflict("published_target_request_conflict", "该请求编号已用于其他内容，或原登记回执无法核对");
  }
  return receipt;
}

export async function registerPublishedTargets(command: Command) {
  checkScope(command.rows);
  if (command.action === "preview") {
    return prisma.$transaction(async tx => {
      const state = await readState(tx, command.rows);
      const changes = checkedChanges(command.rows, state, new Date());
      return { status: "PREVIEW" as const, requestId: command.requestId, stateHash: previewHash(command, state), changes,
        targets: command.rows.map((row, index) => target(row, changes[index].keywordId)), readbackVerified: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000, maxWait: 5_000 });
  }

  const id = auditKey(command.requestId);
  const payloadHash = workflowHash(command);
  try {
    return await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-v1'))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`seo-import:${siteDomain}`}))`;
      const previous = await tx.keywordCurationAudit.findUnique({ where: { id } });
      if (previous) {
        const receipt = originalReceipt(previous, command, payloadHash);
        assertReadback(receipt.targets, await readState(tx, command.rows));
        return { ...receipt, replay: true };
      }
      const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
      const before = await readState(tx, command.rows);
      const stateHash = previewHash(command, before);
      if (stateHash !== command.expectedStateHash) conflict("state_changed", "原页或关键词登记状态已变化，请重新预检");
      const changes = checkedChanges(command.rows, before, clock.now);
      const targets: Applied["targets"] = [];
      for (const [index, row] of command.rows.entries()) targets.push(await applyRow(tx, row, changes[index], before.rows[index], clock.now));
      const after = await readState(tx, command.rows);
      assertReadback(targets, after, before);
      const receipt: Applied = { status: "APPLIED", requestId: command.requestId, stateHash, appliedStateHash: workflowHash(after),
        changes: changes.map((change, index) => ({ ...change, keywordId: targets[index].keywordId })), targets, readbackVerified: true };
      await tx.keywordCurationAudit.create({ data: { id, siteDomain, status: appliedStatus, payloadHash, appliedAt: clock.now,
        before: json(before), after: json(after), summary: json({ registration: command.rows, receipt, receiptHash: workflowHash(receipt) }) } });
      const audit = await tx.keywordCurationAudit.findUnique({ where: { id } });
      if (!audit || workflowHash((audit.summary as { registration?: unknown }).registration) !== workflowHash(command.rows)) {
        conflict("published_target_readback_failed", "登记证据或审计回执读回未对平，已取消写入");
      }
      return { ...originalReceipt(audit, command, payloadHash), replay: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 45_000, maxWait: 5_000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      conflict("state_changed", "另一个请求已改变登记状态，请用原请求读回或重新预检");
    }
    throw error;
  }
}
