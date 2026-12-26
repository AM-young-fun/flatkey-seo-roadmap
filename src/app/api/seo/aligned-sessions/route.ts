import { authenticateImportToken } from "@/lib/services/import-tokens";
import { readAlignedNativeSessions, recordAlignedNativeSessions } from "@/lib/services/aligned-native-sessions";
import { z } from "zod";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const scope = z.strictObject({ site: z.enum(["rackrate.org", "modelfit.cc"]), start: z.iso.date(), end: z.iso.date() })
  .refine(r => r.start <= r.end && (Date.parse(r.end) - Date.parse(r.start)) <= 89 * 86400000);
export async function GET(request: Request) {
  if (!await authenticateImportToken(request) || request.headers.get("origin")) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const parsed = scope.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return Response.json({ error: "invalid_scope" }, { status: 400, headers });
  const { site, start, end } = parsed.data;
  return Response.json({ rows: await readAlignedNativeSessions(site, start, end) }, { headers });
}
export async function POST(request: Request) {
  if (!await authenticateImportToken(request) || request.headers.get("origin")) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const reader = request.body?.getReader(); if (!reader) return Response.json({ error: "empty_body" }, { status: 400, headers });
  let size = 0; const chunks: Uint8Array[] = [];
  try {
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength;
      if (size > 1_000_000) { await reader.cancel(); return Response.json({ error: "body_too_large" }, { status: 413, headers }); } chunks.push(value); }
    return Response.json(await recordAlignedNativeSessions(JSON.parse(Buffer.concat(chunks).toString("utf8"))), { headers });
  } catch (error) {
    const conflict = error instanceof Error && (error.message === "aligned_session_conflict" || "code" in error && ["P2002", "P2034"].includes(String(error.code)));
    const invalid = error instanceof SyntaxError || error instanceof z.ZodError || error instanceof Error && error.message === "invalid_aligned_native_date";
    return Response.json({ error: conflict ? "aligned_session_conflict" : invalid ? "invalid_observation" : "archive_unavailable" }, { status: conflict ? 409 : invalid ? 400 : 503, headers });
  }
}
