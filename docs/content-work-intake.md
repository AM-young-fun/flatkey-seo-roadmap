# Shared content work intake

The intake records a push of an existing work item. It does not create a workflow task, keyword membership, editorial slot, lease, approval or publication. Keep every original owner and release gate.

`content-work-intake.ts` is the shared metadata contract. Identity is the exact site plus original work ID. The same ID on another site is independent. Preserve the verbatim primary query and independently verified same-intent secondaries. Missing market, query language, primary query and target stay unknown. A page locale is not query-language evidence.

`services/content-work-intake.ts` retains metadata in the caller's original transaction. Normal workflow task saves, loop report/decision saves and editorial writes call it automatically. Origins outside those writers use `retainContentPushes` inside their own already authorized transaction. Supply actual source tags, stable references and event times; never infer a missing timestamp. Repeated pushes append provenance to the same work item. Conflicting identity or source timestamps require reconciliation. A metadata failure rolls back the original write, and the original request's existing replay contract remains authoritative.

The scheduling owner supplies the verified effective Beijing due date and actual carry reason. Original dates remain immutable. A historical reconciliation's intake time is the present time, not its original creation time, so it cannot become today's new work. A claimed flag requires the caller's verified claim/lease; a researching status is insufficient. Keep latest observed growth releases out of overdue rewriting while retaining older source signals and raw task status.

The delivery owner retains its existing claim/resume routes. The intake links to the original `/work/{id}`. For a verified order-to-task binding with the same identity, alias reconciliation preserves both records and all original source intake times and omits the alias from active counts. A later reviewed refresh retains its original editorial work ID and links to the prior production task; it does not reopen the original release.

The site adapter supplies its own registered site and verified task identity. It must not substitute Flatkey defaults, infer languages, create a sibling site or reuse another site's IDs. The Flatkey editorial adapter stays Flatkey-specific; the shared model and task adapter are site-scoped.

The authenticated `GET /api/seo/content-intake?site=DOMAIN&day=YYYY-MM-DD` returns original links, source/event/intake times, original/effective dates, missing fields and independent new/due/deferred/overdue/claimed/review buckets. A capped result is explicit. It cannot grant a claim. Local preview reads only its configured fixture; local preview cannot POST to production storage.

For historical metadata reconciliation, `POST /api/seo/content-intake` accepts `action=preview|confirm`, the exact site and at most 30 existing task/order IDs. Preview performs no write. Confirm requires the unchanged preview digest and writes metadata in one transaction. It does not modify those tasks or their schedules. On timeout read back first; do not repeat an uncertain confirm. A changed digest requires a fresh review. Keep unknown original dates and event times unknown. Check original task, metadata and editorial identities before any alias correction.

The keyword library's collapsible content-task view consumes this same ledger. Filters change the view, not the schedule. Native observations, formal keywords, research leads and executable work remain distinct. Report actual intake, admission and claim receipts separately.
