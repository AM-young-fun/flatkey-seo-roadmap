"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import styles from "./OverviewCharts.module.css";
import { SeoAnchor } from "@/components/SeoAnchor";


export const chartNumber = (value: number | null | undefined) => value == null ? "—" : value.toLocaleString("zh-CN", { maximumFractionDigits: 1 });
export function ChartPanel({ id, title, note, children, className = "" }: { id?: string; title: string; note?: string; children: ReactNode; className?: string }) {
  return <section id={id} className={`${styles.panel} ${className}`}><header><h2>{title}</h2>{note ? <p>{note}</p> : null}</header>{children}</section>;
}
export function OverviewRetry({ read, label = "重新加载" }: {
  read: { error: string | null; pending: boolean; retry: () => void }; label?: string;
}) {
  return <div className="loadError" role="alert"><span>{read.error}</span>
    <button type="button" disabled={read.pending} aria-busy={read.pending || undefined}
      onClick={read.retry}>{read.pending ? "正在读取…" : label}</button>
  </div>;
}
export function EmptyPlot({ reason }: { reason: string }) {
  return <div className={styles.empty} role="img" aria-label={`暂无可绘制数据：${reason}`}><svg viewBox="0 0 300 85" aria-hidden="true"><path d="M15 8V70H290 M15 28H290 M15 49H290" /></svg><span>{reason}</span></div>;
}
export function GoalPlot({ label, value, goal, unit, denominator, note, empty = "暂缺有效数值" }: { label: string; value: number | null; goal: number; unit: string; denominator?: string; note?: string; empty?: string }) {
  const maximum = Math.max(goal * 1.15, value ?? 0, unit === "%" ? 100 : 1);
  return <figure className={styles.goal}><figcaption><h3>{label}</h3><strong>{chartNumber(value)}{value !== null && <small>{unit}</small>}</strong></figcaption>
    <svg viewBox="0 0 360 62" role="img" aria-label={`${label}：${value === null ? empty : `${chartNumber(value)}${unit}`}，目标${goal}${unit}${denominator ? `；${denominator}` : ""}`}>
      <rect x="4" y="18" width="352" height="16" rx="5" fill="#f0ecf8" />
      {value !== null ? <rect x="4" y="18" width={Math.max(0, value / maximum * 352)} height="16" rx="5" fill="#7024f4" /> : <text x="180" y="30" textAnchor="middle" fill="#656570" fontSize="10">{empty}</text>}
      <path d={`M${4 + goal / maximum * 352} 12v28`} stroke="#182b48" strokeWidth="2" />
      <text x="356" y="56" textAnchor="end" fill="#554f61" fontSize="11">目标 {goal.toLocaleString()} {unit}</text>
    </svg>{denominator ? <p>{denominator}</p> : null}{note ? <small>{note}</small> : null}</figure>;
}
export type BarDatum = { id?: string; label: string; value: number | null; prior?: number | null; color?: string; href?: string; suffix?: string; context?: string; details?: ReactNode; tooltip?: ReactNode };
export function BarPlot({ rows, unit, denominator, empty = "暂无可核实数据", signed = false, showAxis = true }: { rows: BarDatum[]; unit: string; denominator?: string; empty?: string; signed?: boolean; showAxis?: boolean }) {
  const tooltipPrefix = useId();
  const known = rows.filter(row => row.value !== null || typeof row.prior === "number");
  const maximum = unit === "%" ? 100 : Math.max(1, ...known.flatMap(row => [Math.abs(row.value ?? 0), Math.abs(row.prior ?? 0)]));
  return <figure className={styles.bars}>{showAxis ? <div className={styles.axis}>单位：{unit} · {known.length ? `刻度0—${chartNumber(maximum)}` : "暂无有效数值"}{denominator ? ` · ${denominator}` : null}{rows.some(row => row.prior !== undefined) ? <span>浅色：上期 深色：本期</span> : null}</div> : null}
    {!known.length ? <EmptyPlot reason={empty} /> : null}
    {rows.map((row, index) => <div className={styles.barRow} key={row.id ?? `${row.label}:${index}`}><span title={row.label} className={row.context ? styles.barCaption : undefined}>{row.href ? <SeoAnchor href={row.href}>{row.label}</SeoAnchor> : row.label}{row.context ? <small>{row.context}</small> : null}</span><div className={styles.barTrack} data-signed={signed || undefined}
      tabIndex={row.tooltip ? 0 : undefined} aria-label={row.tooltip ? row.label : undefined}
      aria-describedby={row.tooltip ? `${tooltipPrefix}-${index}` : undefined}>
      {signed ? <i className={styles.zero} /> : null}
      {row.prior != null ? <i className={styles.prior} style={{ width: `${Math.abs(row.prior) / maximum * 100}%` }} /> : null}
      {row.value !== null ? <i className={styles.bar} style={{ width: `${Math.abs(row.value) / maximum * (signed ? 50 : 100)}%`, ...(signed ? { left: row.value < 0 ? `${50 - Math.abs(row.value) / maximum * 50}%` : "50%" } : {}), background: row.color ?? (row.value < 0 ? "#d16e6b" : "#7024f4") }} /> : null}
    </div><strong>{row.value === null ? "—" : `${signed && row.value > 0 ? "+" : ""}${chartNumber(row.value)}`}{row.suffix ? <small>{row.suffix}</small> : null}</strong>{row.tooltip ? <div role="tooltip" id={`${tooltipPrefix}-${index}`} className={styles.barTooltip}>{row.tooltip}</div> : null}{row.details ? <div className={styles.barDetails}>{row.details}</div> : null}</div>)}
  </figure>;
}
export type LineDatum = { label: string; detailLabel?: string; value: number | null; prior?: number | null; right?: number | null };
type LineSeriesKey = "value" | "prior" | "right";
/** Gaps remain gaps. Previous observations align by ordinal day and retain their own dates in labels. */
export function LinePlot({ rows, unit, priorLabel, series, detailUnit = unit, interval = "日", rightAxis }: {
  rows: LineDatum[]; unit: string; priorLabel?: string; series?: readonly [string] | readonly [string, string]; detailUnit?: string; interval?: "日" | "周";
  rightAxis?: { label: string; unit: string };
}) {
  const [selected, select] = useState<number | null>(null);
  const values = rows.flatMap(row => [row.value, row.prior]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const rateValues = rightAxis ? rows.flatMap(row => row.right == null ? [] : [row.right]) : [];
  if (!values.length && !rateValues.length) return <EmptyPlot reason="所选周期暂无已归档的有效数据，缺口未记为0" />;
  const secondary = series ? "#087e76" : "#baabd2";
  const lines: { key: LineSeriesKey; label: string; unit: string; color: string; dash?: string }[] = [];
  if (series) {
    lines.push({ key: "value", label: series[0], unit: detailUnit, color: "#7024f4" });
    if (rightAxis) lines.push({ key: "right", ...rightAxis, color: "#b25a12", dash: "2 4" });
    if (series[1]) lines.push({ key: "prior", label: series[1], unit: detailUnit, color: secondary, dash: "5 4" });
  }
  const labels = lines.map(line => line.label);
  const rightMax = Math.max(10, Math.ceil(Math.max(0, ...rateValues) * 1.1 / 10) * 10);
  const left = 42, right = rightAxis ? 531 : 558;
  const peak = Math.max(1, ...values);
  const max = interval === "周" ? Math.ceil(peak * 1.05 / 100) * 100 : peak * 1.12;
  const x = (index: number) => rows.length === 1 ? (left + right) / 2 : left + index / (rows.length - 1) * (right - left);
  const y = (value: number, key?: LineSeriesKey) => 182 - value / (key === "right" ? rightMax : max) * 150;
  const active = selected === null ? undefined : rows[selected];
  const activeX = active && selected !== null ? x(selected) : null;
  const onNavigate = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case "ArrowRight":
      case "ArrowLeft":
        select(index => Math.max(0, Math.min(rows.length - 1, (index ?? 0) + (event.key === "ArrowRight" ? 1 : -1))));
        break;
      case "Home": select(0); break;
      case "End": select(rows.length - 1); break;
      case "Escape": select(null); break;
      default: return;
    }
    event.preventDefault();
  };
  const path = (key: LineSeriesKey) => rows.map((row, i) => row[key] == null ? "" : `${i && rows[i - 1][key] != null ? "L" : "M"}${x(i)},${y(row[key]!, key)}`).join(" ");
  return <figure className={styles.line} data-right-axis={Boolean(rightAxis) || undefined}>
    <div className={styles.axis}>
      {series ? <span className={styles.lineLegend}>{lines.map(line =>
        <span key={line.key}><i style={{ borderColor: line.color, borderTopStyle: line.dash ? "dashed" : "solid" }} />{line.label}</span>)}
        <span>{rightAxis ? "左轴 " + unit + " · 右轴 " + rightAxis.unit : "单位：" + unit}</span></span>
        : <>单位：{unit} · 深色：本期{priorLabel ? ` 浅色虚线：${priorLabel}` : ""}</>}
    </div>
    <div className={styles.lineCanvas} role={series ? "group" : undefined} tabIndex={series ? 0 : undefined}
      aria-label={series ? `${labels.join("与")}每${interval}明细，使用左右方向键切换日期` : undefined}
      onFocus={series ? () => select(index => index ?? 0) : undefined}
      onBlur={series ? () => select(null) : undefined} onKeyDown={series ? onNavigate : undefined}>
      <svg viewBox="0 0 580 222" role="img" aria-label={`${series ? labels.join("、") + " · " : ""}${unit}逐${interval}趋势，缺失日期保留断点`}>
        {[0, .5, 1].map(ratio => <g key={ratio}>
          <path d={`M${left} ${y(max * ratio)}H${right}`} stroke="#e5e3e9" strokeDasharray="3 4" />
          <text x="35" y={y(max * ratio) + 4} textAnchor="end" fill="#656570" fontSize="11">{chartNumber(max * ratio)}</text>
          {rightAxis ? <text x={right + 8} y={y(max * ratio) + 4} fill="#b25a12" fontSize="11">{chartNumber(rightMax * ratio)}{rightAxis.unit}</text> : null}
        </g>)}
        {series && activeX !== null ? <line x1={activeX} x2={activeX} y1="24" y2="182" stroke="#bdb7c9" strokeDasharray="3 3" /> : null}
        <path d={path("prior")} fill="none" stroke={secondary} strokeWidth="2" strokeDasharray="5 4" />
        <path d={path("value")} fill="none" stroke="#7024f4" strokeWidth="2.5" />
        {rightAxis ? <path d={path("right")} fill="none" stroke="#b25a12" strokeWidth="2" strokeDasharray="2 4" /> : null}
        {rightAxis ? rows.map((row, i) => row.right == null ? null : <circle key={row.label} cx={x(i)} cy={y(row.right, "right")} r="3" fill="#b25a12">
          <title>{row.label + "：" + rightAxis.label + " " + chartNumber(row.right) + rightAxis.unit}</title>
        </circle>) : null}
        {rows.map((row, i) => row.value == null ? null : <circle key={row.label} cx={x(i)} cy={y(row.value)} r="3" fill="#7024f4">
          <title>{`${row.detailLabel ?? row.label}：${series ? series[0] + " " : ""}${chartNumber(row.value)} ${unit}${!series && row.prior != null ? `；对比日 ${chartNumber(row.prior)} ${unit}` : ""}`}</title>
        </circle>)}
        {series?.[1] ? rows.map((row, i) => row.prior == null ? null : <circle key={row.label} cx={x(i)} cy={y(row.prior)} r="3" fill={secondary}>
          <title>{`${row.label}：${series[1]} ${chartNumber(row.prior)} ${unit}`}</title>
        </circle>) : null}
        {rows.map((row, i) => i === 0 || i === rows.length - 1 || i === Math.floor(rows.length / 2)
          ? <text key={row.label} x={x(i)} y="210" textAnchor={rows.length === 1 ? "middle" : i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle"}
            fill="#656570" fontSize="11">{row.label}</text> : null)}
        {series ? <g aria-hidden="true" onPointerLeave={event => { if (event.pointerType !== "touch") select(null); }}>
          {rows.map((row, index) => {
            const start = index === 0 ? 35 : (x(index - 1) + x(index)) / 2;
            const end = index === rows.length - 1 ? right + 7 : (x(index) + x(index + 1)) / 2;
            return <rect key={row.label} data-chart-date={row.label} x={start} y="24" width={end - start} height="174" fill="transparent"
              onPointerEnter={() => select(index)} onPointerDown={() => select(index)} />;
          })}
        </g> : null}
      </svg>
      {series ? <div role="status" className={styles.lineStatus}>
        {active && activeX !== null ? <div className={styles.lineTooltip}
          style={{ left: `clamp(6px, calc(${activeX / 580 * 100}% - 96px), calc(100% - 206px))` }}>
          <strong>{active.detailLabel ?? active.label}</strong>
          <dl>{lines.map(line => {
            const value = active[line.key];
            return <div className={styles.lineTooltipMetric} key={line.key}>
              <dt><i aria-hidden="true" style={{ background: line.color }} />{line.label}</dt>
              <dd>{value == null ? "暂无数据" : chartNumber(value) + (line.unit === "%" ? "%" : " " + line.unit)}</dd>
            </div>;
          })}</dl>
        </div> : null}
      </div> : null}
    </div>
  </figure>;
}
