"use client";

import Link from "@/components/AppLink";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { LoopBell } from "./LoopBell";
import { CircleCheck, Menu, X, LayoutDashboard, Workflow, Link2, LogOut, Library, Boxes, Archive, BookOpen, FolderSearch } from "lucide-react";
import { usePreviewMode } from "./PreviewMode";
import { dashboardStore } from "@/lib/dashboard-client";
import { clientReadCache } from "@/lib/client-read-cache";
import styles from "./PageHeader.module.css";

const workspaceLinks = [
  ["overview", "/", "总览", LayoutDashboard],
  ["portfolio", "/portfolio", "项目地图", Boxes],
  ["automations", "/automations", "自循环", Workflow],
  ["opportunities", "/library", "总词库", Library],
  ["backlinks", "/backlinks", "外链库", Link2],
  ["cold-library", "/cold-library", "冷启动库", FolderSearch],
  ["model-details", "/model-details", "模型详情", Boxes],
  ["retirements", "/retirements", "废弃页面", Archive],
  ["knowledge", "/knowledge", "SEO 研究与运营", BookOpen],
] as const;
export function PageHeader({ active, planWeek }: {
  planWeek?: string;
  active: "portfolio" | "loading" | "overview" | "keywords" | "manage" | "traffic" | "pages" | "records" | "clusters" | "daily-seo-work-items" | "work" | "approvals" | "opportunities" | "rankings" | "deliveries" | "optimizations" | "issues" | "runs" | "credentials" | "automations" | "optimization-effects" | "backlinks" | "cold-library" | "competitors" | "model-details" | "retirements" | "knowledge" | "results" | "retrospectives";
}) {
  const preview = usePreviewMode();
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [pointerMenu, setPointerMenu] = useState(false);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [menuOpen]);
  const activeWork = ["work", "optimization-effects", "traffic", "records", "deliveries", "runs", "manage", "pages", "optimizations", "issues", "approvals"].includes(active) ? "opportunities"
    : ["keywords", "rankings"].includes(active) ? "opportunities"
    : active==="clusters" ? "overview" : active==="competitors" || active==="daily-seo-work-items" ? "knowledge" : active;
  useEffect(() => {
    const read = () => {
      setQuery(location.search);
    };
    read(); addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, [active]);

  const week = planWeek ?? new URLSearchParams(query).get("planWeek");
  const context = week && /^(?:past|\d{4}-\d{2}-\d{2})$/.test(week) ? "?planWeek=" + week : "";
  return <header data-seo-workspace className={styles.header} ref={header} onKeyDown={event => {
    if (event.key === "Escape" && menuOpen) {
      setPointerMenu(false);
      setMenuOpen(false);
      menuButton.current?.focus();
    }
  }}>
    <div className={styles.frame}>
      <Link href={"/" + context} className={styles.brand} aria-label="Flatkey SEO 总览" onClick={() => setMenuOpen(false)}>
        <Image src="/flatkey-mark.svg" alt="" width={30} height={30} unoptimized priority />
        <span className={styles.wordmark}>flatkey</span>
        <span className={styles.product}>SEO</span>
      </Link>
      <button className={styles.menuButton} type="button" ref={menuButton}
        aria-controls="workspace-navigation" aria-expanded={menuOpen}
        aria-label={menuOpen ? "关闭主导航" : "打开主导航"} onClick={event => {
          setPointerMenu(event.detail > 0);
          setMenuOpen(open => !open);
        }}
        onKeyDown={event => {
          if (event.key === "Tab" && !event.shiftKey && menuOpen) {
            event.preventDefault();
            header.current?.querySelector<HTMLAnchorElement>("nav a")?.focus();
          }
        }}>
        {menuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
      </button>
      <nav id="workspace-navigation" className={styles.nav} data-open={menuOpen} data-motion={pointerMenu} aria-label="主导航">
        {workspaceLinks.map(([key, path, label, Icon]) => <Link key={key} href={["overview", "opportunities", "backlinks"].includes(key) ? path + context : path}
          className={styles.navLink} data-section={key} aria-current={activeWork === key ? "page" : undefined}
          onClick={() => setMenuOpen(false)}>
          <Icon size={18} aria-hidden="true" /><span>{label}</span>
        </Link>)}
      </nav>
      <div className={styles.utilities}>
        <LoopBell active={active === "results"} onOpen={() => setMenuOpen(false)} />
        {preview ? <span className={styles.preview}><CircleCheck size={13} aria-hidden="true" />本地预览</span>
          : <form className={styles.logout} action="/api/auth/logout" method="post"
            onSubmit={() => { dashboardStore.clear(); clientReadCache.clear(); }}>
            <button type="submit" title="退出登录"><LogOut size={18} aria-hidden="true" /><span>退出登录</span></button>
          </form>}
      </div>
    </div>
  </header>;
}
