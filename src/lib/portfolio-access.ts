import { createHash } from "node:crypto";
import { z } from "zod";
import { ensure, grants, legacy, type Grant } from "./portfolio";

const acl = z.strictObject({
  browser: z.strictObject({ domains: z.array(z.string()), manage: z.boolean() }),
  collectors: z.array(z.strictObject({
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    domains: z.array(z.string()),
  })),
  grants,
});

export type Access = {
  domains: string[];
  manage: boolean;
  ingest: boolean;
  grants: Grant[];
  pendingOnly?: boolean;
};

// Callers authenticate the browser session separately. A collector must always
// match its own project scope, even if it also has a workflow import token.
export function portfolioScope(request: Request): Access {
  const configured = process.env.SEO_PORTFOLIO_ACCESS;
  const { browser, collectors, grants } = configured ? acl.parse(JSON.parse(configured)) :
    { browser: { domains: legacy().map(site => site.domain), manage: true }, collectors: [], grants: [] };
  const origin = request.headers.get("origin");
  const token = request.headers.get("authorization");
  if (token) {
    ensure(!origin && token.startsWith("Bearer ") && token.length >= 39, "scope", 403);
    const digest = createHash("sha256").update(token.slice(7)).digest("hex");
    const collector = collectors.find(entry => entry.digest === digest);
    ensure(collector, "scope", 403);
    return { domains: collector.domains, manage: false, ingest: true, grants };
  }
  ensure(process.env.LOGIN_PWD && browser.domains.length > 0 &&
    (origin ? origin === new URL(request.url).origin : request.method === "GET"), "scope", 403);
  return { ...browser, ingest: false, grants, pendingOnly: !configured };
}
