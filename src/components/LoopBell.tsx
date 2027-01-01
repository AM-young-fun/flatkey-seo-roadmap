"use client";

import { Bell } from "lucide-react";
import Link from "@/components/AppLink";
import { useEffect, useState } from "react";
import styles from "./LoopBell.module.css";

export function LoopBell({ active = false, onOpen }: { active?: boolean; onOpen?: () => void }) {
  const [unread, setUnread] = useState<number | null>(null);
  useEffect(() => {
    let request: AbortController | undefined;
    function update(e: Event) {
      request?.abort();
      const next = (e as CustomEvent<number>).detail;
      if (Number.isSafeInteger(next)) setUnread(next);
    }
    async function load() {
      if (document.hidden) return;
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch("/api/seo/loop?count=1", { cache: "no-store", signal: current.signal });
        if (response.ok) {
          const { unread } = await response.json();
          if (!current.signal.aborted && Number.isSafeInteger(unread)) setUnread(unread);
        } else if (!current.signal.aborted) setUnread(null);
      } catch (err) {
        if (!current.signal.aborted && (err as Error).name !== "AbortError") setUnread(null);
      }
    }
    void load();
    const timer = window.setInterval(load, 120000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("seo-loop-unread", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("seo-loop-unread", update);
      request?.abort();
    };
  }, []);
  return <Link href="/results" prefetch={false} className={styles.bell} aria-current={active ? "page" : undefined}
    onClick={event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      onOpen?.();
      if (active && !location.search && location.pathname === "/results") {
        event.preventDefault();
        window.scrollTo(0, 0);
        window.dispatchEvent(new Event("seo-loop-refresh"));
      }
    }}
    aria-label={unread === null ? "消息中心" : "消息中心，" + unread + " 条未读"} title="消息中心">
    <Bell size={18} strokeWidth={1.8} aria-hidden />
    <span className={styles.name}>消息中心</span>
    {!!unread && <span className={unread > 9 ? styles.badge + " " + styles.wide : styles.badge} data-unread-count={unread} aria-hidden>{unread > 99 ? "99+" : unread}</span>}
  </Link>;
}
