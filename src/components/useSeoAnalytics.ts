"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clientReadCache } from "@/lib/client-read-cache";
import { actionFailed, actionSucceeded, interactionFeedback } from "../lib/interaction-feedback";
import type { DateRange } from "@/lib/seo-date-range";
import type { SeoCountry } from "@/lib/seo";

export type AnalyticsSource = {
  status: "ready" | "partial" | "missing" | "error";
  sessionsStatus?: "ready" | "partial" | "missing";
  registrationsStatus?: "ready" | "partial" | "missing";
  through: string | null;
  observedAt: string | null;
  reason: string | null;
};

export type SessionDay = { date: string; sessions: number | null; registrations: number | null };

export type PagePerformance = {
  url: string;
  sourceUrls?: string[];
  ga4: { sessions: number | null; registrations: number | null; days: number } | null;
  gsc: { clicks: number | null; impressions: number | null; ctr: number | null; position: number | null; days: number } | null;
};

export type SeoAnalytics = DateRange & {
  scope: "session-organic-search";
  registrationMetric?: "sign_up_success" | "sign_up_or_legacy_distinct_users";
  ga4: AnalyticsSource;
  gsc: AnalyticsSource;
  daily: SessionDay[];
  pages: PagePerformance[];
};

type ReadResult<T> = {
  url: string; revision: number; attempt: number;
  data: T | null; error: string | null; pending: boolean;
};

function sameReadScope(previous: string, next: string) {
  const before = new URL(previous, "https://workspace.invalid");
  const after = new URL(next, "https://workspace.invalid");
  return before.origin === after.origin && before.pathname === after.pathname
    && ["site", "siteDomain", "country", "region", "market", "pool"].every(key =>
      before.searchParams.get(key) === after.searchParams.get(key));
}

export function useSeoRead<T>(url: string | null, { showFeedback = true, timeoutMs = 60_000, keepPreviousData = false, ttlMs = 60_000, waitForInitialRead = false }: { showFeedback?: boolean; timeoutMs?: number; keepPreviousData?: boolean; ttlMs?: number; waitForInitialRead?: boolean } = {}) {
  // A preloaded result must not change the server's first render. Once
  // hydrated, React reads the actual cache generation before passive effects.
  const revision = useSyncExternalStore(clientReadCache.subscribe, clientReadCache.revision, () => waitForInitialRead ? -1 : 0);
  const cached = url && revision === clientReadCache.revision() ? clientReadCache.peekFresh<T>(url) : null;
  const [result, setResult] = useState<ReadResult<T> | null>(() => url && cached !== null
    ? { url, revision, attempt: 0, data: cached, error: null, pending: false } : null);
  const current = result?.url === url && result.revision === revision ? result : null;
  const [refresh, setRefresh] = useState({ url, id: 0 });
  const consumedRefresh = useRef(0);
  const busy = useRef<string | null>(null);
  useEffect(() => {
    const force = refresh.url === url && refresh.id > consumedRefresh.current;
    consumedRefresh.current = refresh.id;
    if (!url || revision < 0) {
      if (result) setResult(null);
      return;
    }
    let active = true, pending = false;
    let finishRead: (() => void) | undefined;
    // This effect owns the current URL until cleanup. Switching back to a
    // visible tab with the same fresh object needs no React state update.
    let snapshot = current;
    function publish(next: ReadResult<T>) {
      snapshot = next;
      setResult(next);
    }
    async function read(force = false) {
      if (!url || pending || revision !== clientReadCache.revision()) return;
      const fresh = force ? null : clientReadCache.readFresh<T>(url);
      if (fresh !== null) {
        if (!snapshot || snapshot.data !== fresh || snapshot.pending || snapshot.attempt !== refresh.id) {
          publish({ url, revision, attempt: refresh.id, data: fresh, error: null, pending: false });
        }
        return;
      }
      pending = true;
      busy.current = url;
      if (snapshot) publish({ ...snapshot, pending: true });
      const finish = showFeedback && !force ? interactionFeedback.begin("read", "正在加载页面数据…") : () => {};
      finishRead = finish;
      try {
        const data = await clientReadCache.read<T>(url, force, ttlMs, timeoutMs);
        if (active && revision === clientReadCache.revision()) {
          publish({ url, revision, attempt: refresh.id, data, error: null, pending: false });
          if (force && showFeedback) actionSucceeded("数据已刷新。");
        }
      } catch (error) {
        if (active && revision === clientReadCache.revision()) {
          const message = error instanceof Error ? error.message : "数据读取失败";
          publish({ url, revision, attempt: refresh.id, data: null, error: message, pending: false });
          if (force && showFeedback) actionFailed(message);
        }
      } finally {
        finish(); if (finishRead === finish) finishRead = undefined; pending = false;
        if (active) busy.current = null;
      }
    }
    void read(force);
    const readWhenVisible = () => { if (!document.hidden) void read(); };
    document.addEventListener("visibilitychange", readWhenVisible);
    return () => {
      active = false;
      finishRead?.();
      if (busy.current === url) busy.current = null;
      document.removeEventListener("visibilitychange", readWhenVisible);
    };
  }, [url, refresh, revision, showFeedback, timeoutMs, ttlMs]);
  // Only this URL and this session's fresh cache can fill the first render.
  // Failed reads keep their error rather than falling back to a success.
  const error = current?.error ?? null;
  const data = error ? null : cached ?? current?.data ?? null;
  const retrying = Boolean(url && refresh.url === url && refresh.id > (current?.attempt ?? 0) && (current || !cached));
  const pending = Boolean(url && (current?.pending || !data && !error || retrying));
  const previousData = keepPreviousData && url && pending && !data && result?.revision === revision && result.data
    && sameReadScope(result.url, url) && clientReadCache.peekFresh(result.url) === result.data ? result.data : null;
  return { data, previousData, previousUrl: previousData ? result?.url ?? null : null, hasSettled: Boolean(result?.revision === revision || data || error), error, pending, retrying, loading: pending && !data, refreshing: pending && Boolean(data), retry: () => {
    if (!url || busy.current === url) return;
    busy.current = url;
    setRefresh(value => ({ url, id: value.id + 1 }));
  } };
}

export type SeoReadState<T> = ReturnType<typeof useSeoRead<T>>;

export function useOverviewRead<T>(url: string | null, timeoutMs = 45_000) {
  return useSeoRead<T>(url, { showFeedback: false, timeoutMs, ttlMs: 120_000 });
}

export function analyticsUrl(range: DateRange, urls: string[] = [], country: SeoCountry = "all", site?: string): string {
  const query = new URLSearchParams(range);
  if (country !== "all") query.set("country", country);
  if (site) query.set("site", site);
  urls.forEach(url => query.append("url", url));
  return `/api/seo/analytics?${query}`;
}

export const numberText = (value: number | null | undefined) => value == null ? "—" : value.toLocaleString("zh-CN");
