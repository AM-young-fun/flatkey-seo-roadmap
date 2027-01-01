import { ChevronDown, Target, Users, Search } from "lucide-react";
import type { GoalProgress } from "@/lib/growth-goals";
import { shiftDay } from "@/lib/seo-date-range";
import s from "./GrowthGoals.module.css";

const number = (n: number) => n.toLocaleString("zh-CN");
const md = (d: string) => Number(d.slice(5,7)) + " 月 " + Number(d.slice(8)) + " 日";
const stamp = (d: string) => d.slice(5).replace("-", ".");
const periodStamp = (start: string, end: string, plan: string) =>
  (start.slice(0,4) === plan.slice(0,4) ? "" : start.slice(0,4) + ".") + stamp(start) + " – " +
  (start.slice(0,4) === end.slice(0,4) ? "" : end.slice(0,4) + ".") + stamp(end);
const percent = (n: number, target: number) => {
  const value = n * 100 / target;
  if (n && value < 0.01) return "<0.01%";
  if (n < target && value > 99.99) return ">99.99%";
  return value.toLocaleString("zh-CN",{maximumFractionDigits:2}) + "%";
};

function Goal({ data: d, weekly }: { data: GoalProgress; weekly: boolean }) {
  const point = weekly ? d.traffic : d.acquired;
  const name = weekly ? "自然搜索周会话" : "全渠道累计新用户";
  const unit = weekly ? "次" : "人";
  const key = weekly ? "organicSessions" : "newUsers";
  const target = d.target[key];
  const baseline = point && point.end < d.start;
  const stale = point && point.end < d.cutoff;
  const provisional = point?.quality === "intraday";
  const final = point && point.end === d.deadline && !provisional;
  const gap = point ? target - point.value : null;
  const delta = weekly && point && d.priorTraffic ? point.value - d.priorTraffic.value : null;
  const pace = !weekly && point && d.planned != null ? point.value - d.planned : null;
  const term = weekly ? stamp(shiftDay(d.deadline,-6)) + " – " + stamp(d.deadline) : stamp(d.start) + " – " + stamp(d.deadline);
  return <article className={s.goal} data-kind={key}>
    <div className={s.row}>
      <h3>{weekly ? <Search size={16} aria-hidden/> : <Users size={17} aria-hidden/>}{name}</h3>
      {point ? <span className={s.date}>{periodStamp(point.start, point.end, d.start)}
        {baseline && " · 期初参考"}{provisional && " · 初步"}</span> :
        <span className={s.date}>{term}</span>}
    </div>
    <div className={s.numbers}>
      <div><strong data-missing={!point}>{point ? number(point.value) : d.cutoff < d.start ? "待首日结算" : "待核验"}</strong>
        <span> / {number(target)} {unit}</span></div>
      {point && <b>{percent(point.value,target)}</b>}
    </div>
    <div className={s.track} data-missing={!point}>
      {point && <div role="progressbar" aria-label={name} aria-valuemin={0}
        aria-valuenow={Math.min(target, point.value)} aria-valuemax={target}
        aria-valuetext={number(point.value) + " / " + number(target) + " " + unit + " · " + percent(point.value,target)}
        style={{width:Math.min(100,100*point.value/target)+"%"}}/>}
      <i title={md(d.month.end)+"参考目标 "+number(d.month[key])} style={{left:100*d.month[key]/target+"%"}}/>
    </div>
    <div className={s.row}>
      <span>{gap == null ? "全期日均目标 " + number(Math.ceil(target/(weekly ? 7 : d.days))) + " " + unit :
        gap > 0 ? (final ? "未达标，差 " : "还差 ") + number(gap) + " " + unit :
        baseline || stale ? "参考值达到目标线" : final ? "已达成目标" : "已到目标线，待验收"}</span>
      <span className={s.marker}>{Number(d.month.end.slice(5,7))} 月末参考 {number(d.month[key])}</span>
    </div>
    <div className={s.context}>
      {stale && <span>数据截至 {stamp(point.end)}，待更新</span>}
      {!stale && delta != null && d.priorTraffic && <span>对比前 7 日 <b data-dir={Math.sign(delta)}>
        {delta===0 ? "持平" : (delta>0?"+":"")+number(delta)+" 次"}
        {delta!==0 && d.priorTraffic.value>0 && "（"+(delta>0?"+":"−")+percent(Math.abs(delta), d.priorTraffic.value)+"）"}</b></span>}
      {!stale && pace != null && !final && <span>较月度进度 <b data-dir={Math.sign(pace)}>{pace===0 ? "持平" :
        (pace > 0 ? "领先 " : "落后 ") + number(Math.abs(pace)) + " 人"}</b></span>}
      {!weekly && d.needed != null && d.needed>0 && <span>剩余日均需 {number(d.needed)} 人</span>}
      {!point && <span>{d.cutoff < d.start ? "等待洛杉矶首个完整统计日" : "等待 GA4 整段数据"}</span>}
      {weekly && point && !stale && delta==null && <span>最近 7 个完整日</span>}
      {final && !weekly && <span>全期已核验</span>}
    </div>
  </article>;
}

export function GrowthGoals({report:d}:{report:GoalProgress}) {
  return <section id="growth-goals" className={s.wrap} aria-label="Flatkey 增长目标">
    <header className={s.head}>
      <h2><Target size={19} aria-hidden/>增长目标 <span>Flatkey · {d.deadline.slice(0,4)}</span></h2>
      <div>{md(d.deadline)} 截止 <b>{d.remaining ? "还剩 " + d.remaining + " 天" : "已截止"}</b></div>
    </header>
    <div className={s.pair}><Goal data={d} weekly/><Goal data={d} weekly={false}/></div>
    <details className={s.details}>
      <summary>月度里程碑与指标定义 <ChevronDown size={15} aria-hidden/><span>GA4 · 洛杉矶时间</span></summary>
      <div className={s.months}>
        {d.milestones.map(m => <div key={m.end} data-active={m.end===d.month.end}>
          <strong>{md(m.end)}</strong>
          <span>周会话 <b>{number(m.organicSessions)}</b></span>
          <span>新用户 <b>{number(m.newUsers)}</b></span>
          {m.end <= d.cutoff && <small>实际 {m.sessionsAtEnd ? number(m.sessionsAtEnd.value) + (m.sessionsAtEnd.quality==="intraday"?"（初步）":"") : "待核"} 次 · {m.usersAtEnd ? number(m.usersAtEnd.value) + (m.usersAtEnd.quality==="intraday"?"（初步）":"") : "待核"} 人</small>}
        </div>)}
      </div>
      <p>周会话取官网与控制台最近 7 个完整日的自然搜索会话，最终核对 {md(shiftDay(d.deadline,-6))}至 {md(d.deadline)}。期初参考和初步数据不作为验收结果。</p>
      <p>新用户按 GA4 全渠道从 {md(d.start)}起整段统计，不累加每日人数。月内参考进度按相邻月末目标均匀分配，首月从零起算。</p>
    </details>
  </section>;
}
