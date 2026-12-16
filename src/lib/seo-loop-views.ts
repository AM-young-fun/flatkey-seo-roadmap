export const views = { inbox:"消息中心", work:"增长跟进", hot:"热点任务", locales:"多语言交付", rankings:"排名维护", weekly:"周计划", rules:"制作与复查规则" };
export type View = keyof typeof views;
export function loopView(raw: unknown): View {
  return typeof raw === "string" && Object.hasOwn(views, raw) ? raw as View : "inbox";
}
