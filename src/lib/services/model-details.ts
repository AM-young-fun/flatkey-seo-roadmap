import { modelPages, modelEffects, modelSearchDates, type ModelDetails } from "../model-details";
import { regressionReports } from "./model-regression";
import { prisma } from "../prisma";
import { analyticsObservationSchema } from "../seo-analytics";
import { readAnalyticsEvidence } from "../seo-analytics-files";
import { validRange, type DateRange } from "../seo-date-range";
import { loadPanel } from "./platform-panels";
import { modelEvidenceReports, modelSearchReports, readSignal } from "./seo-signals";
import { loadWorkflowSnapshot } from "./seo-workflow";

async function searchDays(dates: string[], local: boolean) {
  if (!dates.length) return [];
  if (local) {
    const wanted = new Set(dates);
    const days = await readAnalyticsEvidence({ start: dates[0], end: dates[dates.length - 1] }, "all", undefined, ["gsc-pages"]);
    return days.filter(d => wanted.has(d.date));
  }
  const rows = await prisma.seoAnalyticsDay.findMany({
    where: { kind: "gsc-pages", date: { in: dates }, complete: true },
    select: { date: true, payload: true },
  });
  return rows.flatMap(row => {
    const record = analyticsObservationSchema.safeParse(row.payload).data;
    return record?.kind === "gsc-pages" && record.date === row.date && !record.country ? [record] : [];
  });
}

async function inventory(now: Date) {
  const where = { category: "models", lastSeen: { lte: now } };
  const current = await prisma.seoPageInventory.findFirst({ where, orderBy: { lastSeen: "desc" }, select: { lastSeen: true } });
  if (!current) return { urls: [], at: undefined };
  const pages = await prisma.seoPageInventory.findMany({ where: { ...where, lastSeen: current.lastSeen }, select: { url: true } });
  return { urls: pages.map(p => p.url), at: current.lastSeen.toISOString() };
}

export async function readModelDetails(local: boolean, now = new Date()): Promise<ModelDetails> {
  const unavailable: ModelDetails["unavailable"] = [];
  const [panel, workflow, reports, evidence, regressions] = await Promise.all([
    loadPanel("retirements", local).catch(() => null),
    loadWorkflowSnapshot({ allHistory: true }, local).catch(() => null),
    local ? [] : modelSearchReports().catch(() => { unavailable.push("noSearch"); return []; }),
    local ? [] : modelEvidenceReports().catch(() => { unavailable.push("gap"); return []; }),
    local ? { releases: [], windows: [] } : regressionReports().catch(() => {
      unavailable.push("gap");
      return { releases: [], windows: [] };
    }),
  ]);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
  const [catalog, daily] = local ? [{ urls: [], at: undefined }, null] : await Promise.all([
    inventory(now).catch(() => ({ urls: [], at: undefined })),
    readSignal(day, "model-quality", 30).catch(() => { unavailable.push("gap"); return null; }),
  ]);
  const quality = daily?.report.channel === "model-quality" && Date.parse(daily.report.observedAt) <= +now
    ? daily.report : undefined;
  const pages = modelPages(panel, catalog.urls, workflow, now, evidence, regressions.releases, quality);
  if (!pages.length || !panel) unavailable.push("noInventory");
  if (!workflow) unavailable.push("noWorkflow");
  const observations = await searchDays(modelSearchDates(pages, now, true), local).catch(() => {
    unavailable.push("noSearch");
    return [];
  });
  const window = panel?.window as DateRange | undefined;
  return {
    pages: modelEffects(pages, observations, now, reports, evidence, regressions.windows),
    qualityAt: quality?.observedAt,
    inventoryAt: catalog.at,
    snapshot: panel?.sourceDay ?? null,
    window: window && validRange(window) ? { start: window.start, end: window.end } : null,
    unavailable,
  };
}
