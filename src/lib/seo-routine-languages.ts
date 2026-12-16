import { isSeoKeywordWork, planningKeyword, seoKeywordLanguageMessage } from "./seo-keyword-scope";
import { isSeoExtraCapacity } from "./seo-extra-capacity";
import type { WorkflowPublication, WorkflowTask } from "./seo-workflow";

export const ROUTINE_LANGUAGE_START = "2026-11-27";
export const ROUTINE_LANGUAGE_GROUPS = ["zh-CN", "ja", "en", "es-ES", "other"] as const;
export type RoutineLanguageGroup = typeof ROUTINE_LANGUAGE_GROUPS[number];
const authorizedOther = new Set(["pt-BR", "fr", "de", "vi", "id"]);
const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });

export function routineLanguageGroup(language: string | null | undefined): RoutineLanguageGroup | null {
  if (language === "zh-CN" || language === "ja" || language === "en" || language === "es-ES") return language;
  return language && authorizedOther.has(language) ? "other" : null;
}

/** Reproduce the archived five-language baseline, never a quota for new keywords. */
export function routineLanguageBudget(total: number, offset = 0): Record<RoutineLanguageGroup, number> {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(offset) || total < 0 || offset < 0) throw new RangeError("Invalid routine language capacity");
  const groups = ROUTINE_LANGUAGE_GROUPS.length, equal = Math.floor(total / groups), extra = total % groups;
  return Object.fromEntries(ROUTINE_LANGUAGE_GROUPS.map((language, index) => [language, equal + Number((index - offset % groups + groups) % groups < extra)])) as Record<RoutineLanguageGroup, number>;
}

export function routineDailyLanguageBudgets(days: readonly { date: string; slots: number }[], offset = 0) {
  return [...days].sort((a, b) => a.date.localeCompare(b.date)).map(({ date, slots }) => {
    const counts = routineLanguageBudget(slots, offset);
    offset = (offset + slots % ROUTINE_LANGUAGE_GROUPS.length) % ROUTINE_LANGUAGE_GROUPS.length;
    return { date, counts };
  });
}

export const isRoutineKeywordTask = (task: WorkflowTask) => !task.deletedAt && !isSeoExtraCapacity(task.capacityClass)
  && Boolean(task.keyword?.trim()) && ["blog", "landing", "optimization", "research", "cluster"].includes(task.kind);

type LanguageProblem = { code: string; message: string };

/** New EN/ES work shares the existing total. Committed work retains its original slots. */
export function routineLanguageProblems(options: {
  tasks: readonly WorkflowTask[];
  publications?: readonly WorkflowPublication[];
  committedIds: ReadonlySet<string>;
  capacity: number;
  offset?: number;
  dailySlots?: ReadonlyMap<string, number>;
}): LanguageProblem[] {
  const { committedIds, capacity, dailySlots } = options;
  const tasks = options.tasks.filter(isRoutineKeywordTask);
  const additions = tasks.filter(task => !committedIds.has(task.id));
  if (!additions.length) return [];
  if (additions.some(task => isSeoKeywordWork(task, options.publications) && !planningKeyword(task))) {
    return [{ code: "routine_keyword_language_scope", message: seoKeywordLanguageMessage }];
  }
  if (tasks.length > capacity) return [{ code: "routine_weekly_language_capacity", message: "本周关键词任务总名额已满，保留已排任务" }];
  for (const [date, slots] of dailySlots ?? []) {
    const dayTasks = tasks.filter(task => localDate.format(new Date(task.dueAt)) === date);
    if (dayTasks.length > slots && dayTasks.some(task => !committedIds.has(task.id))) {
      return [{ code: "routine_daily_language_capacity", message: `${date} 的关键词任务超出当日名额` }];
    }
  }
  return [];
}
