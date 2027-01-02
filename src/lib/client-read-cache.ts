import { logReadTiming } from "./read-timing-client";
// Memory only, scoped to this tab. Never cache POSTs, credentials, failures or
// use a public/CDN cache for authenticated business data.
export class ClientReadError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export function createClientReadCache(fetcher: typeof fetch = fetch, now = Date.now) {
  const entries = new Map<string, { value: unknown; expires: number }>();
  const pending = new Map<string, Promise<unknown>>();
  const invalidationListeners = new Set<() => void>();
  let generation = 0;
  function freshEntry(url: string, touch = false) {
    const saved = entries.get(url);
    if (!saved || saved.expires <= now() || pending.has(url)) return null;
    // Only committed reads update recency. Rendering a snapshot must be pure.
    if (touch) {
      entries.delete(url);
      entries.set(url, saved);
    }
    return saved;
  }
  return {
    clear() {
      generation++; entries.clear(); pending.clear();
      invalidationListeners.forEach(listener => listener());
    },
    revision: () => generation,
    subscribe(listener: () => void) {
      invalidationListeners.add(listener);
      return () => { invalidationListeners.delete(listener); };
    },
    peek<T>(url: string): T | null { return entries.get(url)?.value as T ?? null; },
    peekFresh<T>(url: string): T | null {
      return freshEntry(url)?.value as T ?? null;
    },
    readFresh<T>(url: string): T | null {
      return freshEntry(url, true)?.value as T ?? null;
    },
    read<T>(url: string, force = false, ttl = 60_000, timeoutMs?: number): Promise<T> {
      if (pending.has(url)) return pending.get(url) as Promise<T>;
      const saved = force ? null : freshEntry(url, true);
      if (saved) return Promise.resolve(saved.value as T);
      const started = generation;
      const request = (async () => {
        const signal = timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs);
        try {
          const readStarted = performance.now();
          const response = await fetcher(url, { cache: "no-store", ...(signal ? { signal } : {}) });
          const data = await response.json().catch(error => {
            if (response.ok || signal?.aborted) throw error;
            return null;
          });
          logReadTiming(url,response,readStarted,data);
          if (!response.ok) throw new ClientReadError(data?.message ?? "数据读取失败，请重试", response.status);
          if (started === generation) {
            const time = now();
            entries.delete(url);
            entries.set(url, { value: data, expires: time + (data?.displaySnapshot?.pending ? Math.min(ttl,4000) : ttl) });
            if (entries.size > 32) {
              const expired = [...entries].find(([, entry]) => entry.expires <= time);
              entries.delete(expired?.[0] ?? entries.keys().next().value!);
            }
          }
          return data as T;
        } catch (error) {
          // A failed refresh must not make a previous success look current on
          // the next navigation. An old session cannot invalidate a new one.
          if (started === generation) entries.delete(url);
          if (signal?.aborted) throw new ClientReadError("数据读取超时，请重试", 408);
          throw error;
        }
      })();
      pending.set(url, request);
      void request.finally(() => { if (pending.get(url) === request) pending.delete(url); }).catch(() => {});
      return request;
    },
  };
}
export const clientReadCache = createClientReadCache();
if (typeof window !== "undefined") {
  window.addEventListener("seo-rankings-updated", () => clientReadCache.clear());
  window.addEventListener("dataforseo-connection-updated", () => clientReadCache.clear());
}
