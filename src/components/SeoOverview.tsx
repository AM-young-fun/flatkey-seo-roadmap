"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { OverviewKeywordSummary, OverviewTrafficGoal } from "@/lib/overview-summary";
import { PageHeader } from "./PageHeader";
import { useSeoRange } from "./SeoDateControl";
import { ChartPanel } from "./OverviewCharts";
import { OverviewKeywordProgress, OverviewGoalSection } from "./OverviewGrowthCharts";
import { useOverviewRead } from "./useSeoAnalytics";
import { TrafficRegistrationSummary, useTrafficSummaryTrend } from "./TrafficRegistrationSummary";
import { OverviewWeeklyDelivery } from "./OverviewWeeklyDelivery";
import { OverviewExecutionProgress } from "./OverviewExecutionProgress";
import workspace from "./SeoWorkspace.module.css";
import styles from "./SeoOverview.module.css";

const keywordSummaryUrl = "/api/seo/growth?view=overview-summary";
const GrowthTopicNetwork = dynamic(() => import("./GrowthTopicWorkspace").then(module => module.GrowthTopicNetwork), {
  ssr: false,
  loading: () => <ChartPanel title="话题关系图"><p role="status">正在打开关系图…</p></ChartPanel>,
});

function OverviewTopicNetwork() {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (visible || !container.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: "120px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [visible]);
  return <div ref={container} className={styles.network}>
    {visible ? <GrowthTopicNetwork /> : <ChartPanel title="话题关系图"><button type="button" onClick={() => setVisible(true)}>加载关系图</button></ChartPanel>}
  </div>;
}

export function SeoOverview() {
  const context = useSeoRange("America/Los_Angeles");
  const goal = useOverviewRead<OverviewTrafficGoal>("/api/seo/growth/strategy?view=overview-goal");
  const growth = useOverviewRead<OverviewKeywordSummary>(keywordSummaryUrl);
  const traffic = useTrafficSummaryTrend(context);
  return <main className={workspace.shell}>
    <PageHeader active="overview" />
    <div className={styles.content}>
      <h1 className={styles.title}>流量与 SEO 总览</h1>
      <OverviewGoalSection traffic={goal} />
      <OverviewWeeklyDelivery />
      <TrafficRegistrationSummary dates={context} read={traffic} />
      <OverviewKeywordProgress growth={growth} />
      <OverviewTopicNetwork />
      <OverviewExecutionProgress />
    </div>
  </main>;
}
