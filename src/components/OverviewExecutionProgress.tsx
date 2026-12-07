"use client";

import { useEffect, useRef, useState } from "react";
import { ChartPanel } from "./OverviewCharts";
import { SeoIndexing404 } from "./SeoIndexing404";
import styles from "./OverviewExecutionProgress.module.css";

export function OverviewExecutionProgress() {
  const section = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (location.hash === "#seo-indexing-404" || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const target = section.current;
    if (!target) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "420px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  return <div ref={section} className={styles.stack}>
    {visible ? <SeoIndexing404 title="GSC 404 修复进度" /> : <ChartPanel title="GSC 404 修复进度"><p className={styles.note}>正在读取巡检记录…</p></ChartPanel>}
  </div>;
}
