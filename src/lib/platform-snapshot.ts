import { ctrSchema, type CtrReport } from "./ctr-report";
import { blogReadbackSchema, type BlogReadback } from "./blog-readback";
import { performanceSchema, type PerformanceReport } from "./performance-review";
import { verifiedToolLanguages, type ToolLanguages, verifiedSiteSpeed, type SiteSpeed } from "./site-speed";
import { sourceCoverageSchema, type SourceCoverage } from "./source-coverage";
import { validMarketPages, type MarketSearchReport } from "../../scripts/lib/gsc-market-pages.cjs";
import { validRange } from "./seo-date-range";
import { validMergeDetails } from "./merge-observations";
import { verifiedColdStart, type ClusterColdStart } from "./cluster-cold-start";
import { validRegistrations } from "../../scripts/lib/ga4-browser-registrations.cjs";

export type PlatformKind = "competitors" | "retirements" | "knowledge";
export type PlatformStatus = "complete" | "partial" | "absent" | "failed";
export type PlatformPanel = {
  kind: PlatformKind;
  version?: string;
  status?: PlatformStatus | string;
  checkedAt?: string | null;
  sourceDay?: string | null;
  issues?: string[];
  sourceCoverage?: SourceCoverage;
  performance?: PerformanceReport;
  siteSpeed?: SiteSpeed;
  toolLanguages?: ToolLanguages;
  ctr?: CtrReport;
  blogReadback?: BlogReadback;
  browserGscPages?: MarketSearchReport;
  clusterColdStart?: ClusterColdStart;
  mergeObservations?: unknown;
  [key: string]: unknown;
};
const allowed = new Set<PlatformKind>(["competitors", "retirements", "knowledge"]);
export function isPlatformKind(value: string): value is PlatformKind {
  return allowed.has(value as PlatformKind);
}
export function parsePlatformPanel(value: unknown, kind: PlatformKind, asOf = Date.now()): PlatformPanel | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const panel = value as Record<string, unknown>;
  if (panel.kind !== kind || typeof panel.status !== "string" || !["complete", "partial", "absent", "failed"].includes(panel.status) || panel.releaseAllowed !== false) return null;
  if (!safeFields(panel,kind) || (panel.origin!==undefined &&
      !["mounted","local","preview-only"].includes(String(panel.origin)))) return null;
  if (kind==="retirements" && panel.mergeObservations &&
      !validMergeDetails(panel.mergeObservations,panel.rows,Math.min(asOf,Date.parse(String(panel.checkedAt))))) return null;
  if (kind==="retirements" && panel.externalCoverage!==undefined) {
    const report=panel.externalCoverage as Record<string, unknown>;
    if (!report || report.source!=="browser-reports" || report.scope!=="detected-links-only" ||
        typeof report.day!=="string" || report.day!==panel.sourceDay || !validRange({start:report.day,end:report.day}) ||
        !["ahrefsRows","ahrefsLinks","gscRows","gscLinks"].every(key=>{
          const n=report[key];return typeof n==="number" && Number.isSafeInteger(n) && n>0;
        })) return null;
  }
  if (kind==="knowledge" && panel.clusterColdStart!==undefined) {
    const report=panel.clusterColdStart as {day?:unknown};
    const retained=panel.status==="partial" && typeof report?.day==="string" && typeof panel.sourceDay==="string" &&
      validRange({start:report.day,end:panel.sourceDay});
    if (!["complete","partial"].includes(panel.status) ||
        !verifiedColdStart(report,retained?report.day:panel.sourceDay,asOf)) return null;
  }
  if (kind === "knowledge" && panel.browserGa4 !== undefined &&
      (!validRegistrations(panel.browserGa4, asOf) || typeof panel.cutoff !== "string" ||
       !validRange({start:panel.browserGa4.end, end:panel.cutoff}))) return null;
  if (kind === "knowledge" && panel.browserGscPages !== undefined &&
      (!validMarketPages(panel.browserGscPages, asOf) || typeof panel.final !== "string" ||
       !validRange({start:panel.browserGscPages.end, end:panel.final}))) return null;
  if (kind==="knowledge" && panel.sourceCoverage!==undefined) {
    const result=sourceCoverageSchema.safeParse(panel.sourceCoverage);
    if (!result.success || result.data.end!==panel.cutoff || typeof panel.final!=="string" ||
        result.data.end>panel.final || Date.parse(result.data.observedAt)>asOf+60000) return null;
  }
  if (kind==="knowledge" && panel.blogReadback!==undefined) {
    const result=blogReadbackSchema.safeParse(panel.blogReadback);
    if (!result.success || !["complete","partial"].includes(panel.status) ||
        typeof panel.checkedAt!=="string" || !Number.isFinite(Date.parse(panel.checkedAt)) ||
        Date.parse(result.data.checkedAt)>Math.min(Date.parse(panel.checkedAt),asOf)+60000) return null;
  }
  if (kind==="knowledge" && panel.ctr!==undefined) {
    const result=ctrSchema.safeParse(panel.ctr);
    // Partial panels retain independently dated observations. A newer module
    // must not require relabeling, deleting or recollecting an older module.
    const retained=(value:string,bound:unknown)=>typeof bound==="string" &&
      (value===bound || panel.status==="partial" && validRange({start:value,end:bound}));
    if (!result.success || !retained(result.data.day,panel.sourceDay) || !retained(result.data.end,panel.cutoff) ||
        typeof panel.final!=="string" || result.data.end>panel.final) return null;
    if(result.data.reviews && (typeof panel.checkedAt!=="string" || !Number.isFinite(Date.parse(panel.checkedAt)) ||
        result.data.reviews.some(r=>Date.parse(r.checkedAt)>Math.min(Date.parse(String(panel.checkedAt)),asOf)+60000))) return null;
  }
  if (kind==="knowledge" && panel.toolLanguages!==undefined && !verifiedToolLanguages(panel.toolLanguages,panel.sourceDay,asOf))return null;
  if (kind==="knowledge" && panel.siteSpeed!==undefined && !verifiedSiteSpeed(panel.siteSpeed,panel.sourceDay,asOf))return null;
  if (kind==="knowledge" && panel.performance!==undefined) {
    const result=performanceSchema.safeParse(panel.performance);
    if (!result.success || typeof panel.sourceDay!=="string" ||
        !(result.data.day===panel.sourceDay || panel.status==="partial" && validRange({start:result.data.day,end:panel.sourceDay})) ||
        Date.parse(result.data.checkedAt)>asOf+60000) return null;
  }
  const issues = panel.issues;
  if (issues !== undefined && (!Array.isArray(issues) || issues.some(item => typeof item !== "string"))) return null;
  return panel as PlatformPanel;
}
export function panelFile(kind: PlatformKind, directory: string): string {
  if (!isPlatformKind(kind) || !directory || directory.includes("\0")) throw new Error("invalid_panel");
  return directory + "/" + kind + ".json";
}

// Versioned wire keys only. Unknown nested records, raw source artifacts and extra columns
// must be reviewed before either a mounted file or a database snapshot can reach a browser.
const fieldsV3: Record<string,string> = {
  "competitors": "checkedAt issues kind opportunities origin releaseAllowed research sourceDay sourceHash sources stats status version",
  "competitors.opportunities[]": "examples topic",
  "competitors.research[]": "competitors coverage gaps items network siteDomain",
  "competitors.research[].competitors[]": "name sampleCount samples",
  "competitors.research[].competitors[].samples[]": "angle checkedAt engine format gap id observation observationDate query rank title type url",
  "competitors.research[].coverage": "analysis5 businessValue byMarket comparable difficulty excluded filtered gsc gscEnd gscRows gscStart language observation5 opened5 opportunity organic10 originalTasks recorded10 recorded5 records related researchQueries review shared3 signalKeys sitemapUrls strategic volume worklist",
  "competitors.research[].coverage.byMarket": "BR ES US",
  "competitors.research[].coverage.byMarket.BR": "analysis5 businessValue comparable difficulty excluded gsc language observation5 opened5 opportunity organic10 recorded10 recorded5 records related review shared3 strategic volume",
  "competitors.research[].coverage.byMarket.ES": "analysis5 businessValue comparable difficulty excluded gsc language observation5 opened5 opportunity organic10 recorded10 recorded5 records related review shared3 strategic volume",
  "competitors.research[].coverage.byMarket.US": "analysis5 businessValue comparable difficulty excluded gsc language observation5 opened5 opportunity organic10 recorded10 recorded5 records related review shared3 strategic volume",
  "competitors.research[].items[]": "analysis5 conflictCount country difficulty gaps id inSitemap metricDate organic10 overlap pageType pageUrl priority query queryLanguage relatedPages reviewedAt topicId volume",
  "competitors.research[].items[].organic10[]": "rank url",
  "competitors.research[].network": "asOf cases conflicts inspected observedLinks peers suggestions topics",
  "competitors.research[].network.cases[]": "ids kind",
  "competitors.research[].network.conflicts": "keyword-targets same-intent distinct-constraints likely-duplicate-intent multiple-gsc-pages repeat-record serp-overlap shared-target",
  "competitors.research[].network.peers[].weekly": "from to compared added noLongerListed changed digestOnly",
  "competitors.research[].network.peers[]": "checkedAt host issues samples scopePartial weekly",
  "competitors.research[].network.suggestions[]": "from ids kind to",
  "competitors.sources[]": "counts delta home issues name sampleCount samples sitemapUrls",
  "competitors.sources[].counts": "api blog comparison docs gpu models other pricing tools",
  "competitors.sources[].samples[]": "checkedAt digest headings title type url",
  "competitors.stats": "byType sampleCount sitemapUrls sites",
  "competitors.stats.byType": "api blog comparison docs gpu models other pricing tools",
  "knowledge.browserGsc": "schema source generatedAt finalizedThrough observations",
  "knowledge.browserGsc.observations[]": "kind date observedAt source complete property clicks impressions position",
  "knowledge.browserGa4": "schema source property timeZone start end observedAt channel host event reportedEvent availablePercent events users markets days",
  "knowledge.browserGa4.markets[]": "market events users",
  "knowledge.browserGa4.days[]": "market date events users",
  "knowledge.browserGscPages": "schema property source type start end verifiedAt days",
  "knowledge.browserGscPages.days[]": "market date observedAt visibleRows site pageView officialByPage",
  "knowledge.sourceCoverage": "start end observedAt registrations paths pages totals revisions",
  "knowledge.sourceCoverage.totals[]": "market users events",
  "knowledge.sourceCoverage.revisions[]": "market date archived current",
  "knowledge.sourceCoverage.registrations[]": "market date users events scalar",
  "knowledge.sourceCoverage.paths[]": "market date users events path",
  "knowledge.sourceCoverage.pages[]": "site market date clicks impressions visibleClicks visibleImpressions visibleRows",
  "knowledge.toolLanguages":"day week at source items",
  "knowledge.toolLanguages.items[]":"path version rows",
  "knowledge.toolLanguages.items[].rows[]":"locale status reason",
  "knowledge.siteSpeed.missing[]":"path locale mobile desktop",
  "knowledge.siteSpeed":"pending missing day at source status reconciled roots total sections locales groups retests reopened observing verified",
  "knowledge.siteSpeed.total":"pages mobile desktop paired unresolved failed alerts field origin",
  "knowledge.siteSpeed.sections[]":"name pages mobile desktop paired unresolved failed alerts field origin",
  "knowledge.siteSpeed.locales[]":"name pages mobile desktop paired unresolved failed alerts field origin",
  "knowledge.performance":"day checkedAt rows",
  "knowledge.performance.rows[]":"site device lab field actions recurring delta",
  "knowledge.performance.rows[].lab":"source version score lcp fcp cls tbt",
  "knowledge.performance.rows[].field":"scope lcp inp cls fcp ttfb",
  "knowledge.ctr":"day mode start end pages queries eligible delivered target rows reviews releaseAllowed",
  "knowledge.ctr.reviews[]":"id url country language queryLanguage query leadingQuery impressions clicks position days decision relatedId mode checkedAt searchedAt device domains finding next",
  "knowledge.ctr.rows[]":"id url country language queryLanguage query impressions clicks position days state score otherPages tasks",
  "knowledge.blogReadback":"source checkedAt receipt releaseAllowed rows",
  "knowledge.blogReadback.rows[]":"orderId sourceHash contentHash locale query url kind planned firstPublished version score desktop mobile http selfCanonical sitemap published",
  "knowledge": "blogReadback ctr performance siteSpeed toolLanguages sourceCoverage clusterColdStart browserGscPages browserGa4 browserGsc brand brands checkedAt cutoff final issues kind markets origin reform releaseAllowed rules sourceDay stats status version workflow",
  "knowledge.clusterColdStart": "schema day checkedAt mode status sites releaseAllowed sendAllowed paidRequests",
  "knowledge.clusterColdStart.sites[]": "siteDomain total ready pending excluded completed groups",
  "knowledge.clusterColdStart.sites[].groups[]": "state reason count lastObserved undated",
  "knowledge.brand": "facts pmf",
  "knowledge.brand.facts[]": "id label source value verifiedAt",
  "knowledge.brand.pmf": "doWhat how where who why",
  "knowledge.brands[]": "gaps pages pmf siteDomain sources",
  "knowledge.brands[].pmf": "doWhat how source where who why",
  "knowledge.brands[].sources[]": "date name sha256",
  "knowledge.markets[]": "asOf comparisons country live locale priorities stale verifiedFamilies",
  "knowledge.markets[].comparisons": "competitor model upgrade",
  "knowledge.markets[].priorities[]": "inventoryFamilyHint plannedNew type",
  "knowledge.reform": "day intake releaseAllowed sites state strategy tracks version window",
  "knowledge.reform.intake": "backups fences fixed gaps gscEnd gscStart pageQueries readyForAgendaRecheck refresh regular reviewOnly slots sourceBound unresolved validatedInputs",
  "knowledge.reform.intake.gaps": "batch-overlap source-mismatch target-query-proof factual-review fixed-source-and-local-demand independent-intent-and-overlap local-market-proof query-language review-overlap target-page verbatim-query",
  "knowledge.reform.sites[]": "attribution baseline safetyReview siteDomain weeks",
  "knowledge.reform.sites[].attribution": "conversionRate customClicks firstFullDay gaps joinedRegistrations links outboundClicks phase readbackDay referralSessions registrationUsers taggedLinks taggedSessions",
  "knowledge.reform.sites[].baseline": "clicks impressions indexPass indexSample organicSessions pageViews position rankedTargets sessions top10",
  "knowledge.reform.sites[].weeks[]": "closed conditional conflicts days end locked lockedExcess lockedWithinTarget matched originals start target unknownLanguage vacant version waitlist",
  "knowledge.reform.sites[].weeks[].days[]": "closed conditional date locked vacant",
  "knowledge.reform.strategy": "gaps handoff handoffClosed meeting monthly monthlyPeriods proposalCount researchCount reviewEnd weekly weeklyPeriods",
  "knowledge.reform.strategy.monthly": "organicRegistrations organicSessions totalRegistrations totalSessions",
  "knowledge.reform.strategy.monthlyPeriods[]": "end start",
  "knowledge.reform.strategy.weekly": "organicRegistrations organicSessions totalRegistrations totalSessions",
  "knowledge.reform.strategy.weeklyPeriods[]": "end start",
  "knowledge.reform.tracks": "attribution intake migration strategy",
  "knowledge.reform.tracks.attribution": "checkedAt day hash issues state",
  "knowledge.reform.tracks.intake": "checkedAt day hash issues state",
  "knowledge.reform.tracks.migration": "checkedAt day hash issues state",
  "knowledge.reform.tracks.strategy": "checkedAt day hash issues state",
  "knowledge.reform.window": "asOf cutoff end start",
  "knowledge.rules": "jobs limits rules",
  "knowledge.rules.jobs[]": "frequency id label status",
  "knowledge.rules.limits": "hold links observations rapid score slots tools",
  "knowledge.rules.limits.rapid": "burstIndex eventsPerDay eventsPerWeek maxAgeHours",
  "knowledge.rules.limits.slots": "extra new refresh",
  "knowledge.rules.rules[]": "actual expected fields gaps id job label lastVerified repair source status",
  "knowledge.rules.rules[].gaps[]": "dates scope status",
  "knowledge.stats": "fields jobs pending verified verifiedJobs",
  "knowledge.workflow": "day issues meeting pending planStatus queue status weeks",
  "knowledge.workflow.meeting": "cutoff final lock planId preparationDate preparationSlots refreshDate refreshSlots version",
  "knowledge.workflow.pending": "backlinks library retirements",
  "knowledge.workflow.pending.backlinks": "counts followups opportunities",
  "knowledge.workflow.pending.backlinks.counts": "auto human limit total used verified week",
  "knowledge.workflow.pending.library": "gaps research status through",
  "knowledge.workflow.pending.retirements": "eligible issues pending status",
  "knowledge.workflow.queue": "checkedAt count day groups rows status",
  "knowledge.workflow.queue.groups": "delivery growth hotfix models",
  "knowledge.workflow.queue.rows[]": "dueAt group module pageUrl signalIds sourceTaskIds status taskId",
  "knowledge.workflow.weeks[]": "end planId sites start version",
  "knowledge.workflow.weeks[].sites[]": "assigned days excess mode remaining reserved siteDomain target tasks",
  "knowledge.workflow.weeks[].sites[].days[]": "assigned date reserved target",
  "knowledge.workflow.weeks[].sites[].tasks[]": "action counted date id kind",
  "retirements.productionChecks[]": "path http checkedAt",
  "retirements": "productionChecks batchPlan batchPlans candidates checkedAt checks issues kind mergeObservations modelPhases observationDays origin protected releaseAllowed rows sourceDay sourceHash stats status version window externalCoverage",
  "retirements.externalCoverage": "source scope day ahrefsRows ahrefsLinks gscRows gscLinks",
  "retirements.batchPlan": "batchSizes batches cohortId excludedCount mode plannedCount releaseAllowed requestedCount reviewedCount scanCandidateCount sourceDay sourceHash totalPlanned version",
  "retirements.batchPlan.batches[]": "action batchId day due evidenceGapCount initialPendingCount initialProtectedCount items overdue pendingCount plannedCount protectedCount releaseAllowed reviewedCount reviewedProtectedCount scheduledDate status",
  "retirements.batchPlan.batches[].items[]": "decision evidence evidenceCurrent initialReason initialStatus kind locale path reason reviewedAt status url",
  "retirements.batchPlan.batches[].items[].evidence": "bodyHash captureHash internalSources checkedAt evidenceHash flags gaps http incomingSample path recommendation",
  "retirements.batchPlan.batches[].items[].evidence.flags": "alternatesInSitemap alternatesMatch http200 inSitemap language observedIncomingLink productAction reciprocalPair robotsIndex robotsAllowIndex selfCanonical uniqueH1",
  "retirements.batchPlans[]": "batchSizes batches cohortId excludedCount mode plannedCount releaseAllowed requestedCount reviewedCount scanCandidateCount sourceDay sourceHash totalPlanned version",
  "retirements.batchPlans[].batches[]": "action batchId day due evidenceGapCount initialPendingCount initialProtectedCount items overdue pendingCount plannedCount protectedCount releaseAllowed reviewedCount reviewedProtectedCount scheduledDate status",
  "retirements.batchPlans[].batches[].items[]": "decision evidence evidenceCurrent initialReason initialStatus kind locale path reason reviewedAt status url",
  "retirements.batchPlans[].batches[].items[].evidence": "bodyHash captureHash internalSources checkedAt evidenceHash flags gaps http incomingSample path recommendation",
  "retirements.batchPlans[].batches[].items[].evidence.flags": "alternatesInSitemap alternatesMatch http200 inSitemap language observedIncomingLink productAction reciprocalPair robotsIndex robotsAllowIndex selfCanonical uniqueH1",
  "retirements.candidates[]": "ageDays conversions decision externalLinks firstPublished gaViews gscClicks gscImpressions internalLinks kind locale path reason status url",
  "retirements.checks": "externalLinks gaResidualZero gscMissingRows",
  "retirements.mergeObservations": "issue checkedAt counts expected indexHash releaseAllowed rollbackAllowed status details",
  "retirements.mergeObservations.details[]": "old target language version days start end beforeStart beforeEnd observedAt oldIndex targetIndex sourceInspectedAt targetInspectedAt receipt links clickDelta flags routeIssue metrics",
  "retirements.mergeObservations.details[].links[]": "id version side signalId reportId",
  "retirements.mergeObservations.details[].metrics[]": "country query oldBefore oldAfter targetBefore targetAfter",
  "retirements.mergeObservations.counts": "checkTraffic notDue pending read",
  "retirements.modelPhases": "monitor verify_coverage visibility",
  "retirements.protected[]": "count kind reason",
  "retirements.rows[]": "age clicks conversions first impressions inbound inboundVerified internal kind language locked path phase reason recommendation status target views redirectTarget",
  "retirements.stats": "batchCandidates batchInitialPending batchInitialProtected batchPending batchProtected batchReviewed batchReviewedProtected blog blogPending blogTools bodyChecks candidates eligible linked optimize pending protected protectedModels redirect sitemap sitemapUrls tool toolPending zero",
  "retirements.window": "end start",
};
const keysV3 = new Map(Object.entries(fieldsV3).map(([k,v])=>[k,new Set(v.split(" "))]));
function safeFields(value:unknown,path:string,depth=0):boolean {
  if(depth>36) return false;
  if(path==="retirements.rows[]" && value && typeof value==="object" && "inboundVerified" in value &&
    (value.inboundVerified!==true || !("inbound" in value) || value.inbound!==0)) return false;
  if(path.endsWith(".evidence.internalSources")) return Array.isArray(value) &&
    value.every(v=>typeof v==="string" && /^\/(?:[a-z]{2}\/)?(?:tools|blog)\/[a-z0-9/_-]+$/i.test(v) && !v.includes("//"));
  if(path.endsWith(".evidence.bodyHash") || path.endsWith(".evidence.captureHash"))
    return typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
  if(Array.isArray(value))return value.every(v=>safeFields(v,path+"[]",depth+1));
  if(!value||typeof value!=="object")return true;
  const allowed=keysV3.get(path);
  if(!allowed)return false;
  return Object.entries(value).every(([k,v])=>allowed.has(k)&&safeFields(v,path+"."+k,depth+1));
}
