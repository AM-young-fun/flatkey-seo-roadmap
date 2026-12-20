"use client";

import Link from "@/components/AppLink";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { LoopBell } from "./LoopBell";
import { CircleCheck, Menu, X, KeyRound, LayoutDashboard, Link2, LogOut, Search } from "lucide-react";
import { usePreviewMode } from "./PreviewMode";
import { dashboardStore } from "@/lib/dashboard-client";
import { clientReadCache } from "@/lib/client-read-cache";
import styles from "./PageHeader.module.css";

const workspaceLinks = [
  ["overview", "/", "总览", LayoutDashboard],
  ["opportunities", "/opportunities", "关键词建设", Search],
  ["backlinks", "/backlinks", "外链建设", Link2],
] as const;
export function PageHeader({ active, planWeek }: {
  planWeek?: string;
  active: "loading" | "overview" | "keywords" | "manage" | "traffic" | "pages" | "records" | "clusters" | "work" | "approvals" | "opportunities" | "rankings" | "deliveries" | "optimizations" | "issues" | "runs" | "credentials" | "automations" | "optimization-effects" | "backlinks" | "results";
}) {
  const preview = usePreviewMode();
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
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
  const activeWork = ["work", "optimization-effects", "traffic", "records", "deliveries", "runs", "manage", "pages", "clusters", "optimizations", "issues", "approvals"].includes(active) ? "opportunities"
    : ["keywords", "rankings"].includes(active) ? "opportunities"
    : active;
  useEffect(() => {
    const read = () => {
      const current = new URLSearchParams(location.search), next = new URLSearchParams();
      for (const key of ["start", "end", "compareStart", "compareEnd", "compare", "site", "business", "language", "week", "module", "planWeek"]) {
        const value = current.get(key); if (value) next.set(key, value);
      }
      setQuery(next.has("planWeek") ? "?planWeek=" + encodeURIComponent(next.get("planWeek")!) : next.size ? "?" + next.toString() : "");
    };
    read(); addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, [active]);

  return <header data-seo-workspace className={styles.header} ref={header} onKeyDown={event => {
    if (event.key === "Escape" && menuOpen) { setMenuOpen(false); menuButton.current?.focus(); }
  }}>
    <div className={styles.frame}>
      <Link href={"/" + (planWeek ? "?planWeek="+encodeURIComponent(planWeek) : query)} className={styles.brand} aria-label="Flatkey SEO 总览" onClick={() => setMenuOpen(false)}>
        <Image src="/flatkey-mark.svg" alt="" width={30} height={30} unoptimized priority />
        <span className={styles.wordmark}>flatkey</span>
        <span className={styles.product}>SEO</span>
      </Link>
      <button className={styles.menuButton} type="button" ref={menuButton}
        aria-controls="workspace-navigation" aria-expanded={menuOpen}
        aria-label={menuOpen ? "关闭主导航" : "打开主导航"} onClick={() => setMenuOpen(open => !open)}>
        {menuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
      </button>
      <nav id="workspace-navigation" className={styles.nav} data-open={menuOpen} aria-label="主导航">
        {workspaceLinks.map(([key, path, label, Icon]) => <Link key={key} href={path + (planWeek ? "?planWeek="+encodeURIComponent(planWeek) : query)}
          className={styles.navLink} aria-current={activeWork === key ? "page" : undefined}
          onClick={() => setMenuOpen(false)}>
          <Icon size={17} aria-hidden="true" /><span>{label}</span>
        </Link>)}
      </nav>
      <div className={styles.utilities}>
        <div className={styles.tools} role="group" aria-label="工具与设置">
          <Link href="/credentials" className={styles.navLink} aria-current={active === "credentials" ? "page" : undefined}
            title="接入凭证" onClick={() => setMenuOpen(false)}>
            <KeyRound size={18} aria-hidden="true" /><span>接入凭证</span>
          </Link>
        </div>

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
