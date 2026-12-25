"use client";
import { observationDay } from "@/lib/reporting-clock";
import { useMemo, useRef, useState } from "react";
import { growthWordKey } from "@/lib/growth-workspace";
import type { GrowthTarget, GrowthWorkspace } from "@/lib/growth-types";
import { growthLink, growthMarketLabel, growthRankKind, growthRankText, type GrowthScope } from "./growth-topic-view";
import { keywordCircleLayout, type KeywordPoint, type TopicCircle } from "./growth-network-layout";
import styles from "./GrowthKeywordNetwork.module.css";
import { SeoAnchor } from "@/components/SeoAnchor";

const initialView = { clusterId: null as string | null, zoom: 1, x: 0, y: 0 };
const focusZoom = (radius: number) => Math.max(1.1, Math.min(24, 220 / radius));
const clusterName = (cluster: TopicCircle) => cluster.topic?.name ?? "话题待关联";

export function GrowthKeywordNetwork({ data, scope, targets }: { data: GrowthWorkspace; scope: GrowthScope; targets: GrowthTarget[] }) {
  const layout = useMemo(() => keywordCircleLayout(targets, data.topics), [targets, data.topics]);
  const [view, setView] = useState(initialView), [hoverId, setHoverId] = useState<string | null>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; moved: boolean; origin: typeof initialView } | null>(null);
  const suppressPointerClick = useRef(false);
  const resetButton = useRef<HTMLButtonElement>(null);
  const visiblePoints = useMemo(() => {
    const ranks = new Map<string, GrowthTarget>();
    for (const target of targets) {
      if (!target.rankEligible || target.rank === null) continue;
      const key = growthWordKey(target.keyword), previous = ranks.get(key);
      if (!previous || target.rank < previous.rank!) ranks.set(key, target);
    }
    return layout.points.map(point => {
      const ranked = ranks.get(growthWordKey(point.target.keyword));
      return ranked ? { ...point, target: ranked } : point;
    });
  }, [layout, targets]);
  const pointsByCluster = new Map<string, KeywordPoint[]>();
  for (const point of visiblePoints) {
    const clusterPoints = pointsByCluster.get(point.clusterId) ?? [];
    clusterPoints.push(point);
    pointsByCluster.set(point.clusterId, clusterPoints);
  }
  const focused = layout.clusters.find(cluster => cluster.id === view.clusterId && pointsByCluster.has(cluster.id));
  const { zoom, x, y } = view.clusterId && !focused ? initialView : view;
  const points = focused ? pointsByCluster.get(focused.id) ?? [] : visiblePoints;
  const clusters = focused ? [focused] : layout.clusters.filter(cluster => pointsByCluster.has(cluster.id));
  const hover = points.find(point => point.target.id === hoverId);
  const reset = () => { setView(initialView); setHoverId(null); };
  const focus = (cluster: TopicCircle) => {
    const zoom = focusZoom(cluster.radius);
    setHoverId(null);
    setView({ clusterId: cluster.id, zoom, x: (300 - cluster.x) * zoom, y: (300 - cluster.y) * zoom });
    resetButton.current?.focus({ preventScroll: true });
  };
  const scale = (factor: number) => {
    const next = Math.max(.7, Math.min(focused ? Math.max(6, focusZoom(focused.radius) * 2) : 6, zoom * factor));
    setView({ clusterId: focused?.id ?? null, zoom: next, x: x * next / zoom, y: y * next / zoom });
  };
  const pointHref = (point: KeywordPoint) => {
    if (data.quarter?.targetIds.includes(point.target.id)) {
      const topic = data.topics.find(item => item.site === point.target.site && item.topicId === point.target.topicId);
      return growthLink(scope, topic, point.target.id);
    }
    const keyword = new URLSearchParams({ tab: point.target.pageState === "published" ? "published" : "keywords", q: point.target.keyword });
    return `/opportunities?${keyword}`;
  };
  const pointTitle = (point: KeywordPoint) => `${point.target.keyword} · ${point.topic?.name ?? "话题待关联"} · ${growthMarketLabel(data, point.target.country, point.target.language)} · ${growthRankText(point.target)}`;
  const pointDot = (point: KeywordPoint) => <circle key={point.target.id} className={styles.point} cx={point.x} cy={point.y} r={focused ? 5 / zoom : point.radius}
    data-kind={growthRankKind(point.target)} data-keyword-id={point.target.id} vectorEffect="non-scaling-stroke"
    onMouseEnter={() => setHoverId(point.target.id)} onMouseLeave={() => setHoverId(null)}><title>{pointTitle(point)}</title></circle>;
  return <section aria-label="按话题分簇的关键词关系图" className={styles.root}
    onKeyDown={event => { if (focused && event.key === "Escape") { event.preventDefault(); reset(); resetButton.current?.focus(); } }}>
    <header>
      <div><h2>业务词库关系图</h2><p aria-live="polite">{focused ? `${clusterName(focused)} · ` : ""}{points.length.toLocaleString()} 个关键词{focused ? "" : ` · ${clusters.length.toLocaleString()} 个话题簇 · 每词一个点`}</p></div>
      <div className={styles.controls}>
        <button type="button" aria-label="缩小关系图" onClick={() => scale(1 / 1.3)}>−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="放大关系图" onClick={() => scale(1.3)}>＋</button>
        <button ref={resetButton} type="button" onClick={reset}>{focused ? "返回全图" : "复位"}</button>
      </div>
    </header>
    <div className={styles.legend}>{[["top10", "1–10"], ["top30", "11–30"], ["top50", "31–50"], ["top100", "51–100"], ["unknown", "暂无有效前100证据"]].map(([kind, label]) => <span key={kind}><i data-kind={kind} />{label}</span>)}</div>
    <div className={styles.workspace} data-focused={Boolean(focused)}>
    <div className={styles.canvas}>
      <svg viewBox="0 0 600 600" role="group" aria-label={focused ? `${clusterName(focused)}的${points.length}个关键词` : `${points.length}个关键词的圆形话题图，点击话题簇放大`}
        onPointerDown={event => {
          if (event.button !== 0 || event.isPrimary === false) return;
          suppressPointerClick.current = false;
          drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, origin: { clusterId: focused?.id ?? null, zoom, x, y }, moved: false };
        }}
        onPointerMove={event => {
          const gesture = drag.current;
          if (!gesture || gesture.pointerId !== event.pointerId) return;
          const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
          if (!gesture.moved && Math.hypot(dx, dy) <= 5) return;
          if (!gesture.moved) { event.currentTarget.setPointerCapture(event.pointerId); gesture.moved = true; suppressPointerClick.current = true; setHoverId(null); }
          const { width, height } = event.currentTarget.getBoundingClientRect();
          const factor = 600 / (Math.min(width, height) || 600);
          setView({ ...gesture.origin, x: gesture.origin.x + dx * factor, y: gesture.origin.y + dy * factor });
        }}
        onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { if (!drag.current?.moved) drag.current = null; }}
        onPointerCancel={() => { drag.current = null; suppressPointerClick.current = false; }}
        onClickCapture={event => { if (event.detail > 0 && suppressPointerClick.current) { event.preventDefault(); event.stopPropagation(); suppressPointerClick.current = false; } }}
        onWheel={event => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); scale(event.deltaY < 0 ? 1.15 : 1 / 1.15); } }}>
        {focused ? null : <circle cx="300" cy="300" r="285" fill="#fafcff" stroke="#edf1f7" />}
        <g transform={`translate(${x} ${y}) translate(300 300) scale(${zoom}) translate(-300 -300)`}>
          {clusters.map(cluster => <g key={cluster.id} className={focused ? undefined : styles.clusterTrigger}
            role={focused ? undefined : "button"} tabIndex={focused ? undefined : 0} aria-label={focused ? undefined : `放大话题 ${clusterName(cluster)}`}
            onClick={focused ? undefined : () => focus(cluster)} onKeyDown={focused ? undefined : event => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); focus(cluster); }
            }}><circle className={styles.cluster} cx={cluster.x} cy={cluster.y} r={cluster.radius} vectorEffect="non-scaling-stroke" />
            {focused ? null : <>
              <text className={styles.clusterLabel} x={cluster.x} y={cluster.y - cluster.radius - 3} textAnchor="middle" pointerEvents="none">{clusterName(cluster)}</text>
              {pointsByCluster.get(cluster.id)?.map(pointDot)}
            </>}
          </g>)}
          {focused ? points.map(point => <SeoAnchor key={point.target.id} href={pointHref(point)} aria-label={point.target.keyword} tabIndex={-1}>
            {pointDot(point)}
          </SeoAnchor>) : null}
        </g>
      </svg>
      {hover ? <aside className={styles.tooltip} role="status"><strong>{hover.target.keyword}</strong><span>{hover.topic?.name ?? "话题待关联"} · {hover.target.site}</span><span>{growthMarketLabel(data, hover.target.country, hover.target.language)} · {growthRankText(hover.target)}</span><span>{hover.target.pageState === "published" ? "已建页面" : hover.target.pageState === "planned" ? "已规划页面" : "页面待关联"} · {hover.target.checkedAt ? `实测 ${observationDay(hover.target.checkedAt)}` : "采样待齐"}</span><span>{hover.target.rankUrl ?? hover.target.publishedUrls[0] ?? "页面地址待关联"}</span><small>{focused ? "点击查看原关键词、页面和任务" : "点击放大所在话题"}</small></aside> : null}
      {!points.length ? <p className={styles.empty}>当前筛选没有可展示的关键词。</p> : null}
    </div>
      {focused ? <aside className={styles.keywordList} aria-label={`${clusterName(focused)}的关键词列表`}>
        <h3>{clusterName(focused)}</h3>
        {focused.topic ? <SeoAnchor href={growthLink(scope, focused.topic)}>打开话题详情 →</SeoAnchor> : null}
        <ul>{points.map(point => <li key={point.target.id}>
          <SeoAnchor href={pointHref(point)}>{point.target.keyword}</SeoAnchor>
          <span>{growthMarketLabel(data, point.target.country, point.target.language)} · {growthRankText(point.target)}</span>
        </li>)}</ul>
      </aside> : null}
    </div>
    <p className={styles.note}>{focused ? "点关键词查看页面与任务，按 Esc 返回全图。" : "点击话题簇放大并查看关键词。关联话题在详情中浏览。"} 支持拖动平移、按钮缩放和 Ctrl / ⌘＋滚轮缩放。</p>
  </section>;
}
