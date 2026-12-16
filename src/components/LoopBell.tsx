"use client";

import { Bell } from "lucide-react";
import Link from "@/components/AppLink";
import { useEffect, useState } from "react";
import styles from "./LoopBell.module.css";

export function LoopBell({ active = false }: { active?: boolean }) {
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
      request = new AbortController();
      try {
        const response = await fetch("/api/seo/loop?count=1", { cache: "no-store", signal: request.signal });
        if (response.ok) {
          const { unread } = await response.json();
          if (Number.isSafeInteger(unread)) setUnread(unread);
        } else setUnread(null);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setUnread(null);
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
    aria-label={unread === null ? "消息中心" : "消息中心，" + unread + " 条未读"} title="消息中心">
    <Bell size={18} strokeWidth={1.8} aria-hidden />
    {!!unread && <span aria-hidden>{unread > 99 ? "99+" : unread}</span>}
  </Link>;
}
