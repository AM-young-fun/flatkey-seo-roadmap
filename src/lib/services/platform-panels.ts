import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { panelFile, parsePlatformPanel, type PlatformKind } from "../platform-snapshot";
import { seoToday, validRange } from "../seo-date-range";

async function readPrivateFile(file: string) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 24 * 1024 * 1024) throw Error("invalid_file");
  return JSON.parse(await readFile(file, "utf8"));
}

// Deployments may mount the read-only output of platform-snapshots.cjs. A development
// override must never become a fallback for an authenticated remote request.
async function databasePanels() {
  const [{ displayPanels }, { prisma }] = await Promise.all([import("./platform-store"), import("../prisma")]);
  return displayPanels(prisma);
}

export async function keywordPanels() {
  const [{keywordDisplayPanels},{prisma}]=await Promise.all([import("./platform-store"),import("../prisma")]);
  return keywordDisplayPanels(prisma);
}

// Share one verified display bundle only within this request.
export function overviewPanels(localPreview:boolean) {
  let bundle: ReturnType<typeof databasePanels> | undefined;
  const read = () => bundle ??= databasePanels();
  return [loadPanel("knowledge",localPreview,read),loadPanel("retirements",localPreview,read)] as const;
}

export async function loadPanel(kind: PlatformKind, localPreview: boolean, read = databasePanels) {
  const directory = localPreview ? process.env.SEO_PLATFORM_PREVIEW_DIR : process.env.SEO_PLATFORM_SNAPSHOT_DIR;
  const override = localPreview && ({
    knowledge: process.env.SEO_KNOWLEDGE_SNAPSHOT,
    competitors: process.env.SEO_COMPETITOR_SNAPSHOT,
    retirements: process.env.SEO_RETIREMENT_SNAPSHOT,
  })[kind];
  if (override && isAbsolute(override)) {
    const panel = parsePlatformPanel(await readPrivateFile(override), kind);
    if (!panel || panel.releaseAllowed !== false) throw Error("invalid_preview");
    return panel;
  }
  if (!localPreview && !directory && process.env.DATABASE_URL) {
    const current = await read();
    if (!current) return null;
    const panel = current.panels[kind];
    if ("observationUnavailable" in current || (panel.sourceDay && panel.sourceDay < seoToday())) {
      return { ...panel, status:"partial", issues:[...new Set([...(panel.issues || []),"stale"])] };
    }
    return panel;
  }
  if (!directory || !isAbsolute(directory)) return null;
  const manifest = await readPrivateFile(join(directory, "manifest.json"));
  const expected = manifest.panels?.[kind];
  if (manifest.version !== "platform-v3" || manifest.releaseAllowed !== false ||
      !validRange({start:manifest.day, end:seoToday()}) || !expected?.hash) throw Error("invalid_manifest");
  const panel = parsePlatformPanel(await readPrivateFile(panelFile(kind, directory)), kind,
    Math.min(Date.now(), Date.parse(manifest.generatedAt)));
  if (!panel || panel.releaseAllowed !== false || typeof panel.version !== "string" ||
      !panel.version.trim() || panel.version !== expected.version ||
      (panel.status !== "absent" && (typeof panel.checkedAt !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T/.test(panel.checkedAt) || !Number.isFinite(Date.parse(panel.checkedAt)))) ||
      panel.sourceDay !== expected.sourceDay || panel.checkedAt !== expected.checkedAt ||
      panel.status !== expected.status || !panel.sourceDay ||
      !validRange({start:panel.sourceDay, end:manifest.day}) ||
      createHash("sha256").update(JSON.stringify(panel)).digest("hex") !== expected.hash) {
    throw Error("snapshot_mismatch");
  }
  if (panel.sourceDay < seoToday() && panel.status === "complete") {
    return { ...panel, status:"partial", issues:[...new Set([...(panel.issues || []),"stale"])] };
  }
  return panel;
}
