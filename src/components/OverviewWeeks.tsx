"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { shiftDay } from "@/lib/seo-date-range";
import type { OverviewPeriod } from "@/lib/library-overview";
import { DirectorySelect } from "./DirectorySelect";
import s from "./LibraryOverview.module.css";

const shortDate = (date:string) => date.slice(5).replace("-", ".");

export function Weeks({ period, path = "/", site, tab }: { period: OverviewPeriod; path?: string; site?: string; tab?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (week: string) => start(() => router.push(path + "?" + new URLSearchParams({planWeek:week,...(site?{site}:{}),...(tab?{tab}:{})})));
  const next = shiftDay(period.current, 7);
  const options = Array.from({ length: 54 }, (_, i) => shiftDay(next, -7 * i));
  if (!options.includes(period.start)) options.push(period.start);
  return <div className={s.week} aria-busy={pending}>
    <button type="button" disabled={pending || period.start < "2000-01-08"} onClick={() => go(shiftDay(period.start, -7))} aria-label="上一周">
      <ChevronLeft size={17} aria-hidden="true" />
    </button>
    <DirectorySelect label="选择周次" value={period.start} disabled={pending} onChange={go}
      className={s.weekPicker} icon={<CalendarDays size={16} aria-hidden="true" />}
      options={options.sort().reverse().map(week => ({
        value: week,
        label: (week === period.current ? "当前周 · " : week === next ? "下周 · " : "") + week.slice(0, 4) + "." + shortDate(week) + " – " + shortDate(shiftDay(week, 6)),
      }))} />
    <button type="button" disabled={pending || period.start >= next} onClick={() => go(shiftDay(period.start, 7))} aria-label="下一周">
      <ChevronRight size={17} aria-hidden="true" />
    </button>
    {period.start !== period.current && <button type="button" className={s.back} disabled={pending} onClick={() => go(period.current)}>返回当前周</button>}
  </div>;
}
