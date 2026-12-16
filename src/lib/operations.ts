import { isSeoWorkday } from "./seo-workday";
import { nextSerpPeriodDue, nextSerpPeriodKey, periodDue, serpPeriod, scheduledSerpDue } from "./serp-periods";
import automationConfig from "./data/seo-automation-config.json";
import deploymentConfig from "../../vercel.json";

export const dailyAnalyticsCollectionTime = "11:00";
import { seoScheduleOpensAt } from "./seo-schedule-window";

export const schedulerCadence = "工作日 10:15–23:55，每 5 分钟检查及续跑";

/** An authentication secret also supports authorized manual callers. It does
 * not prove that the deployed project has any hosted cron configured. */
export function deployedSeoSchedulerConfigured(secret: string | undefined, crons: readonly { path: string; schedule: string }[] = deploymentConfig.crons): boolean {
  return Boolean(secret?.trim()) && crons.some(cron => /^\/api\/cron\/daily-rankings(?:\?[^#]*)?$/u.test(cron.path) && cron.schedule.trim().length > 0);
}

export type OperationsStatus = {
  checkedAt: string;
  automationConfigurationVerifiedAt: string;
  executionEvidence?: "available" | "unavailable";
  evidenceNote?: string;
  controls: { enabled: boolean; emergencyStopped: boolean; maxRunCostMicros: number; maxMonthCostMicros: number; discoveryMaxCostMicros: number };
  scheduler: { configured: boolean; cadence: string; state: "UNCONFIRMED" | "HEALTHY" | "OVERDUE" | "ERROR"; lastStartedAt: string | null; lastCompletedAt: string | null };
  plans: { id: string; name: string; location: string; cadence: string; state: string; nextAt: string | null; note: string; dependencies?: string[]; currentExecution?: string }[];
  records: { id: string; name: string; state: string; startedAt: string; completedAt: string | null; detail: string; failedDiscoveryId?: string }[];
};

export function schedulerState(last: { startedAt: Date; completedAt: Date | null; status: string } | null, now: Date): OperationsStatus["scheduler"]["state"] {
  if (!last) return "UNCONFIRMED";
  if (last.status === "FAILED" || last.status === "NEEDS_REVIEW") return "ERROR";
  const grace = 75 * 60_000;
  const opensAt = seoScheduleOpensAt(now);
  let previousLastSlot = opensAt - (10 * 60 + 20) * 60_000;
  while (!isSeoWorkday(new Date(previousLastSlot))) previousLastSlot -= 86_400_000;
  const expectedCheckAt = !isSeoWorkday(now) || now.getTime() <= opensAt + grace ? previousLastSlot : now.getTime();
  if (last.startedAt.getTime() < expectedCheckAt - grace) return "OVERDUE";
  // A started check is not proof of a successfully completed invocation.
  return last.completedAt ? "HEALTHY" : "UNCONFIRMED";
}

export function plannedRankingTime(now: Date, stored: Date | null, startedPeriodKeys: string[] = []): string {
  if (stored) return startedPeriodKeys.includes(serpPeriod(stored).key)
    ? periodDue(nextSerpPeriodKey(serpPeriod(stored).key)).toISOString() : scheduledSerpDue(stored).toISOString();
  const current = serpPeriod(now);
  return Date.parse(current.dueAt) > now.getTime() ? current.dueAt : nextSerpPeriodDue(now).toISOString();
}

export function nextCollectorTime(now:Date,kind:"sheets"|"ahrefs"|"traffic"):string{
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(now);
  for(let offset=0;offset<32;offset++){
    const day=new Date(Date.parse(`${today}T00:00:00Z`)+offset*86400000).toISOString().slice(0,10);
    const clock = kind === "sheets" ? "10:15" : kind === "ahrefs" ? "10:30" : dailyAnalyticsCollectionTime;
    const candidate=new Date(`${day}T${clock}:00+08:00`);if(candidate>now && isSeoWorkday(candidate))return candidate.toISOString();
  }
  throw new Error("Invalid collector schedule");
}

/** Configuration evidence is distinct from a successful execution receipt. */
function automationHours(value?: string) {
  if (!value || !/^\d{1,2}(,\d{1,2})*$/.test(value)) return [];
  const hours = [...new Set(value.split(",").map(Number))].sort((a, b) => a - b);
  return hours.every(hour => hour >= 0 && hour <= 23) ? hours : [];
}

const weekdays: Record<string, string> = { SU: "日", MO: "一", TU: "二", WE: "三", TH: "四", FR: "五", SA: "六" };
const weekdayCodes = Object.keys(weekdays);
const ruleKeys = new Set(["FREQ", "BYHOUR", "BYMINUTE", "BYSECOND", "INTERVAL", "BYDAY", "BYMONTHDAY", "BYSETPOS"]);
const shanghaiDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });

/** Parse the supported Codex recurrence subset once for both display and prediction.
 * Never drop an unsupported restriction and announce a wider schedule. */
function automationRule(rule: string) {
  const fields = new Map<string, string>();
  for (const part of rule.trim().replace(/^RRULE:/, "").split(";")) {
    const [key, value, extra] = part.split("=");
    if (!value || extra !== undefined || !ruleKeys.has(key) || fields.has(key)) return null;
    fields.set(key, value);
  }
  const { FREQ, BYHOUR, BYMINUTE, BYSECOND, INTERVAL, BYDAY, BYSETPOS, BYMONTHDAY } = Object.fromEntries(fields);
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(FREQ) || (INTERVAL && INTERVAL !== "1") || (BYSECOND && !/^0{1,2}$/.test(BYSECOND))) return null;
  const hours = automationHours(BYHOUR);
  if (!hours.length || !/^\d{1,2}$/.test(BYMINUTE) || Number(BYMINUTE) > 59) return null;
  const times = hours.map(hour => String(hour).padStart(2, "0") + ":" + BYMINUTE.padStart(2, "0"));
  const days = BYDAY?.split(",");
  if (days?.some(day => !weekdayCodes.includes(day))) return null;
  let label: string;
  if (FREQ === "MONTHLY") {
    if (!BYDAY && !BYSETPOS && /^([1-9]|[12]\d|3[01])$/.test(BYMONTHDAY)) label = "每月 " + BYMONTHDAY + " 日";
    else if (BYDAY === "MO,TU,WE,TH,FR" && BYSETPOS === "1" && !BYMONTHDAY && times.length === 1) label = "月初首个工作日";
    else return null;
  } else {
    if (BYMONTHDAY || BYSETPOS || (FREQ === "WEEKLY" && !days)) return null;
    label = BYDAY === "MO,TU,WE,TH,FR" ? "工作日" : days ? "周" + days.map(day => weekdays[day]).join("、") : "每日";
  }
  return { times, days, label, monthDay: Number(BYMONTHDAY) || null, firstWeekday: BYSETPOS === "1" };
}

export function nextAutomationTime(rule: string, now: Date, status: string, workdaysOnly = false): string | null {
  if (status !== "ACTIVE" || !Number.isFinite(now.getTime())) return null;
  const parsed = automationRule(rule);
  if (!parsed) return null;
  const start = Date.parse(shanghaiDay.format(now) + "T00:00:00Z");
  for (let offset = 0; offset < 366; offset++) {
    const day = new Date(start + offset * 86400000);
    if (parsed.days && !parsed.days.includes(weekdayCodes[day.getUTCDay()])) continue;
    if (parsed.monthDay && day.getUTCDate() !== parsed.monthDay) continue;
    // A calendar month's first Mon–Fri is day 1, or the first Monday after a weekend.
    if (parsed.firstWeekday && day.getUTCDate() > 1 && (day.getUTCDay() !== 1 || day.getUTCDate() > 3)) continue;
    for (const time of parsed.times) {
      const candidate = new Date(day.toISOString().slice(0, 10) + "T" + time + ":00+08:00");
      if (candidate > now && (!workdaysOnly || isSeoWorkday(candidate))) return candidate.toISOString();
    }
  }
  return null;
}

export function automationCadence(rule: string): string {
  const parsed = automationRule(rule);
  return parsed ? parsed.label + " " + parsed.times.join("、") : "时段待核实";
}

const automationNotes: Record<string, string> = {
  "ada2a405-d9e5-410a-b7ef-d3da891ffdbf": "工作日 10:15、12:15、16:15、20:15 核对英语、西语热点，按意图复用页面并检查图像或视频模型的七个独立示例。",
  "3d06c11b-427f-4914-afd2-01ce2b64be24": "工作日 19:30 对账已交付页面、全部语种、版本、内链及到期效果。缺少证据的交付沿原单跟进。",
  "93bfe687-1f37-41b8-9530-57159dbc7c51": "周三 15:00 研究英语和西语词，识别已建页、新需求和排名变化，按竞争页证据推荐工具、页面或博客。",
  "6a3f4979-3b7d-45ac-ad77-3539a1a0f9d0": "周四 16:30 对照原计划与增量，17:30 核定英西语选题和多语交付后送内部审核。",
  "79c1a021-e235-4f47-84d1-d75e7efb6a28": "每月首个工作日 10:45 复核流量、转化、费用和规则。遇法定节假日由节后首个工作日 11:00 巡检补查。",
  "efc7ab09-9b15-4a7e-869b-a3379227e21d": "每周首个工作日反查全部英西语目标词的前十页面，其余工作日补查缺口。原单按序执行，核实免费条件后仅对本轮开始前用户已批准的具体表单逐条投稿。新增候选与付费送审，日常发现单列。",
  "dde28eb9-940c-44b7-94aa-e7c9516733f5": "每个工作日核对全部来源，回访到期投稿，初验新链接并交人工终验，复查已上线链接。当天无变化也记录复盘，按阶段汇总累计效果。",
  "seo-16-00-ga4-search-console": "工作日 11:00 独立采集 GA4／GSC、Flatkey 流量和注册，节后按原来源日补查。按来源日复查收录、404 和页面效果。热点由独立任务扫描。",
  "flatkey-5": "工作日 10:15、14:15 按英语、西语选题制作源页，上线后跟进多语言交付。独立页面可并行，按原任务逐项领取、回填、读回并结租。",
  "automation": "周四 14:20 增长复盘，比较自然着陆、搜索点击和转化，沿原任务跟进异常。季度计划只核对，保留原排期和交付日。",
  "seo": "每天 09:30 轮查 5–10 篇已上线的 Flatkey 或 ModelFit 旧文。合格项按现有优化和翻新额度登记，候选不足时保留缺口。",
  "automation-2": "工作日 10:30 核验英语和西语 Prompt 的来源许可、成品、模型和去重，生成内部待审清单。",
  "seo-09-30-2": "周四 16:30 启动等待。当日轮查、Prompt、制作、排期及采集巡检均有结果后，归档洛杉矶上周四至本周三的周报。",
  "seo-18-00": "每天 18:00 启动等待。当日适用的前序工作均有结果后归档日报。周末稿周一按各来源日分别归档。发送由用户在日报页触发。",
};
export const automationConfigurationVerifiedAt = automationConfig.verifiedAt;
const automationDependencies: Record<string, string[]> = {
  "ada2a405-d9e5-410a-b7ef-d3da891ffdbf": ["官方更新和可用性","原主题、工具和热点任务"],
  "3d06c11b-427f-4914-afd2-01ce2b64be24": ["CMS 或官网确切版本","正式地址与同语种互链"],
  "93bfe687-1f37-41b8-9530-57159dbc7c51": ["已有原词与实际排名","GSC、GA4 和前十页面"],
  "6a3f4979-3b7d-45ac-ad77-3539a1a0f9d0": ["周三选题及周四复盘","周五至周四的原任务和剩余容量"],
  "79c1a021-e235-4f47-84d1-d75e7efb6a28": ["已完结的来源窗口","业务事件及费用回执"],
  "efc7ab09-9b15-4a7e-869b-a3379227e21d": ["英西语前十页面与引用证据", "免费投稿条件与台账去重", "投稿回执与付费审核材料"],
  "dde28eb9-940c-44b7-94aa-e7c9516733f5": ["完整来源台账与到期投稿", "公开链接与验收证据", "每日复盘与阶段效果"],
  "seo-16-00-ga4-search-console": ["Google 只读授权与真实来源日", "采集与巡检生产回执"],
  "flatkey-5": ["原任务研究及正式计划资格", "业务周跨桶额度与有效租约", "准确版本审批和生产回执"],
  "automation": ["同口径的完整周数据和转化回执", "冻结季度原词与正式计划只读核对"],
  "seo": ["真实已上线原页", "原词原市场排名和 GSC 证据", "在途任务去重"],
  "automation-2": ["真实素材与许可证据", "精确模型与成品去重", "内部待审清单"],
  "seo-09-30-2": ["本轮适用的前序终态回执", "洛杉矶周四至周三来源回执", "下周正式计划或明确缺口"],
  "seo-18-00": ["本轮适用的前序终态回执", "日报确切版本生产读回"],
};

export function configurationOnlyOperationsStatus(now = new Date(), note = "执行记录暂不可读取；以下仅为已回读的自动化配置"): OperationsStatus {
  return { checkedAt: now.toISOString(), automationConfigurationVerifiedAt, executionEvidence: "unavailable", evidenceNote: note,
    controls: { enabled: false, emergencyStopped: false, maxRunCostMicros: 0, maxMonthCostMicros: 0, discoveryMaxCostMicros: 0 },
    scheduler: { configured: false, cadence: schedulerCadence, state: "UNCONFIRMED", lastStartedAt: null, lastCompletedAt: null },
    plans: configuredAutomationPlans(now), records: [] };
}

export function configuredAutomationPlans(now: Date): OperationsStatus["plans"] {
  const ordered = [...automationConfig.tasks].sort((a, b) => {
    const first = (rule: string) => automationRule(rule)?.times[0] ?? "99:99";
    return Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE") || first(a.rrule).localeCompare(first(b.rrule)) || a.id.localeCompare(b.id);
  });
  return ordered.map(task => ({ id: task.id, name: task.name, location: "Codex · 本机在线执行",
    cadence: task.workdaysOnly ? automationCadence(task.rrule).replace(/^每日 /, "工作日 ") : automationCadence(task.rrule),
    state: task.status === "ACTIVE" ? "配置已启用 · 成功待回执" : task.status === "PAUSED" ? "配置已暂停" : "配置待核实",
    nextAt: nextAutomationTime(task.rrule, now, task.status, task.workdaysOnly),
    dependencies: automationDependencies[task.id] ?? [],
    note: automationNotes[task.id] ?? "",
  }));
}

export const operationStateLabels: Record<string, string> = {
  PLANNED: "已排队", RUNNING: "执行中", PENDING: "等待响应", QUEUED: "等待结果", RECEIVED: "结果已保存", ACTIVE: "执行中",
  COMPLETED: "已完成", COMPLETE: "已完成", FINISHED: "已完成", PARTIAL: "部分完成", FAILED: "失败", UNKNOWN: "响应不明，已停止提交", NEEDS_REVIEW: "异常，已停止提交", IMPORT_FAILED: "结果已保存，导入异常",
  DISABLED: "自动付费关闭", NOT_DUE: "未到执行时间", NOT_SCHEDULED: "尚未启用计划", PAUSED: "已暂停", UNAVAILABLE: "暂不可用",
  WAITING_FOR_DISCOVERY: "等待新词发现完成", TIME_BUDGET_EXHAUSTED: "后台续跑中", PERIOD_ALREADY_CAPTURED: "本期已采集",
};
