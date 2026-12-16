export function seoScheduleOpensAt(now: Date): number {
  const shanghaiDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
  return Date.parse(`${shanghaiDay}T10:15:00+08:00`);
}
