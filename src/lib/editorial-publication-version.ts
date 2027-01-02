import { createHash } from "node:crypto";
import type { WorkflowPublication } from "./seo-workflow";

// Verified post-publication internal links that predate the editorial ledger.
// Keep the archived publication intact. Only advance from an exact before-image.
const linkEdits = [
  {
    evidence: "c4fca9307a18396737fc2f14db2c7e6c3b359ba0ea34944f6e4f2d0a0d59a0ee",
    appliedAt: "2026-12-08T11:53:14.094270+08:00",
    publicationId: "seo-20261207-flatkey-br-remover-modelo-ollama-sem-desinstalar:translation:es",
    taskId: "seo-20261207-flatkey-br-remover-modelo-ollama-sem-desinstalar",
    version: 1,
    pageUrl: "https://flatkey.ai/es/blog/remover-modelo-ollama-sem-desinstalar",
    cmsId: "f3234a13-268d-49e7-ac84-6525014bc0f0",
    before: "bc1b68b24f742811e0718a2cea916df7da9e7754cb9e26195a077ae1485ec4b3",
    after: "45f993bd3f0f92447d035af5342416c58c39010c322f20237a8fc77889414378",
  },
] as const;

// Verified historical revisions keyed by the full original publication identity.
// Store the fingerprint only. Do not include private CMS IDs or source documents.
const verifiedRevisions = new Map([
  // Japanese CUDA version guide, verified CMS revision of 2026-12-10.
  ["1d20fc97ff865dd723cf41256bd294d751d950165d7fbecaf8f8f57d20fbdbc1",
   "9c6d0fe98b20c686fa9cb07ae56b7b411efa5e24cd53894504f5c63db62a0158"],
  // ES Claude Code pricing, exact approved January 1 release 11390194, item 8.
  // Its before-image matches the original workflow publication; current CMS,
  // public readback and the approved release agree on this after-image.
  ["466d5a81e54f255e31ac8f82646bce032b30f1347ad6ce3257251b82e95af1d9",
   "2d2fc07096ea30fcb16016de3ed17058ea4c20aaa9444af6fa05474fb62d6214"],
  // Same approved release, items 9 and 10. Each full lineage includes its
  // verified December 9 link correction before the January 1 before-image.
  ["8ac20bff552335b3d2745b3affe8cad96d86b968d64a1ba01b563b95e085aefd",
   "621c41580d5ed544860b9a386cf66d0accd58c97e09c18b3116b5a49b9d7dc7a"],
  ["3f9577132fcfbd5d1915464db6f9dd804728e8563441b319af8905f716d6b44e",
   "e3ff0dc75c85df7a5b725d03a4f48d20279537754249491f7a0188485dbfceea"],
  // Exact December reciprocal-link histories, verified against each immutable
  // publication and every intermediate before-image, CMS and public receipt.
  ["060c65ad9a4c3627f787e6bda59aa7f6c9764cfba32678e0b2b236748f47e51b",
   "6d6d78d0e14821ef864310463d565eaf234a8ab14931e5377950c2a50e2715cb"],
  ["11cf4c0099ebded5ad1b022e8c6287b57a17686f1f4b49cf43f3a26f7c98922f",
   "a62a354b57c84233a6cf00539e0e704c037666e0becad86049c25ba03d710ad6"],
]);

export function publicationBodyVersion(record: WorkflowPublication) {
  const write = record.automaticWrite;
  if (!write || !/^(?:sha256:)?[a-f0-9]{64}$/.test(write.contentVersion)) return null;
  const digest = write.contentVersion.replace(/^sha256:/, "");
  const edit = linkEdits.find(e => record.siteDomain === "flatkey.ai" && record.status === "verified" &&
    e.publicationId === record.id && e.version === record.version && e.taskId === record.taskId &&
    e.pageUrl === record.pageUrl && e.cmsId === write.sourceId && e.before === digest &&
    Date.parse(record.publishedAt) < Date.parse(e.appliedAt));
  if (edit) return edit.after;
  if (record.siteDomain !== "flatkey.ai" || record.status !== "verified") return digest;
  const key = createHash("sha256").update(JSON.stringify([
    record.id, record.taskId, record.version, record.siteDomain, record.status, record.country,
    record.language, record.pageUrl, record.publishedAt, write.sourceId, digest,
  ])).digest("hex");
  return verifiedRevisions.get(key) ?? digest;
}
