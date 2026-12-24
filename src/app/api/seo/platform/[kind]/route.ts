import { NextResponse } from "next/server";
import { authorizeWorkflow, workflowHeaders, workflowErrorResponse } from "@/lib/seo-workflow-http";
import { loopLabels } from "@/lib/loop-labels";
import { isPlatformKind, type PlatformKind } from "@/lib/platform-snapshot";
import { loadPanel } from "@/lib/services/platform-panels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const absent = (kind: PlatformKind) => ({
  kind, version: "platform-v3", status: "absent",
  issues: [kind === "competitors" ? loopLabels.sourceNote : kind === "retirements" ? loopLabels.scanNote : loopLabels.rulesNote],
  releaseAllowed: false,
});

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!isPlatformKind(kind)) return NextResponse.json({ error: "invalid_kind" }, { status: 400, headers: workflowHeaders });
  try {
    const { actor, localPreview } = await authorizeWorkflow(request);
    if (actor !== "human") return NextResponse.json({ error: "human_required" }, { status: 403, headers: workflowHeaders });
    try {
      const panel = await loadPanel(kind, localPreview);
      if (kind === "knowledge" && panel && new URL(request.url).searchParams.get("view") === "brand") {
        // Enrich only the display response, leaving the verified snapshot and its hash intact.
        const spanish = await import("@/lib/services/backlinks")
          .then(service => service.readSpanishKeywordBindings(localPreview)).catch(() => null);
        return NextResponse.json({ ...panel, spanish }, { headers: workflowHeaders });
      }
      return NextResponse.json(panel ?? absent(kind), { headers: workflowHeaders });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return NextResponse.json(absent(kind), { headers: workflowHeaders });
      }
      return NextResponse.json({ ...absent(kind), status: "failed", issues: [loopLabels.failed] },
        { status: 503, headers: workflowHeaders });
    }
  } catch (error) {
    return workflowErrorResponse(error);
  }
}
