const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, file);

const { BacklinkError, readBacklinkBook, changeBacklinkBook } = require("../src/lib/backlinks.ts");
const { budgetFor, estimate, reviewDate } = require("../src/lib/backlink-types.ts");
const { currentStatus } = require("../src/lib/backlink-status.ts");
const now = new Date("2026-11-30T16:30:00Z"); // Already December 1 in Beijing.
const budget = { referenceCents: 70_000, ceilingCents: 90_000 };
const source = {
  name: "Sample publisher", category: "gateway", channel: "editorial", market: "US",
  keyword: "sample gateway", sourceUrl: "https://publisher.example/article",
  targetUrl: "https://flatkey.ai/gateway", contact: "editor@publisher.example",
  pitch: "Routing example", draft: "Could you review this example?",
};
const quote = {
  editorial: { email: source.contact, noSelfSubmission: true, placement: "single_in_body" },
  month: "2026-12", amountCents: 74_000, extraCents: 1_000, visits: 2500,
  rateBps: 200, cacCents: 2000, evidence: "Comparable click records, one placement",
};
const verification = {
  action: "verify", url: "https://publisher.example/updated", date: "2026-12-01",
  anchor: "Flatkey", rel: "nofollow", note: "Checked destination and attribution",
};
const measurement = { action: "measure", visits: 34, signups: 5, payers: 2, note: "Same cohort" };
const create = (values = {}, book = { items: [], budget }) =>
  changeBacklinkBook(book, { action: "create", values: { ...source, ...values } }, now);
const apply = (book, change, at = now) => changeBacklinkBook(book, { id: book.items[0].id, ...change }, at);
const advance = (book, ...steps) => steps.reduce((state, next) => apply(state, { action: "advance", next, note: "Recorded " + next }), book);
const replied = (values, book) => advance(create(values, book), "pending", "approved", "contacted", "replied");
const offer = (book, overrides = {}) => apply(book, { action: "offer", quote: { ...quote, ...overrides } });
const decide = (book, next) => apply(book, { action: "decide", quoteId: book.items[0].expenses[0].id, next, note: "Recorded " + next });
const rejected = fn => assert.throws(fn, error => error instanceof BacklinkError && error.status === 400);

const free = { ...source, id: "free-sample", channel: "free", profile: {
  checkedAt: "2026-12-01", evidenceUrl: source.sourceUrl, method: "form", requirements: "Free tier", turnaround: "Unknown",
} };
const propose = (overrides = {}) => changeBacklinkBook({items:[],budget},
  {action:"import",review:true,items:[{...free,...overrides}]},now);
const observation = { action:"visit", result:"waiting", note:"Checked the public product page" };
const later = days => new Date(now.getTime()+days*86400000);

test("delivery events are scoped to the current attempt and separate from approval, cost and follow-up dates", () => {
  const status = book => currentStatus(book.items[0]);
  const note = (book, text, outcome) => apply(book, {action:"note",note:text,outcome});
  const approved = advance(create(), "pending", "approved");
  const hold = note(approved, "2026-01-02 11:43:21 北京时间 · Test · mail-0102/hold-8 · Too many submissions today.");
  assert.equal(status(hold).key,"limited");
  assert.equal(status(note(approved,"mail-0102/hold-9 · error")).key,"unconfirmed");
  const sent = advance(hold, "contacted");
  assert.equal(status(sent).key,"contacted");
  const bounce = note(sent,"2026-01-02 11:43 北京时间 · Test · mail-0102/bounce-8 · Gmail 退信「找不到地址」。");
  assert.equal(status(note(sent,"投递失败，暂停原地址。Gmail 返回“找不到地址”。未送达。")).key,"bounced");
  assert.equal(status(note(sent,"请检查是否投递失败，暂停原地址。找不到地址。未送达。")).key,"contacted");
  const follow = note(bounce,"Review alternative address");
  assert.equal(status(follow).key,"bounced");
  assert.equal(status(follow).reason,"收件地址不可用");
  assert.equal(status(follow).evidence.note,bounce.items[0].history[0].note);
  assert.equal(status(note(sent,"mail-0102/bounce-5 · 对方邮件服务器配置错误")).reason,"对方邮件服务器配置错误");
  assert.equal(status(note(sent,"mail-0102/question-5 · 转发异常")).key,"uncertain");
  assert.equal(status(note(sent,"mail-0102/auto-5 · 退信处理指南")).key,"auto");
  assert.equal(status(note(sent,"没有退信。参考 mail-0102/bounce-8")).key,"contacted");
  assert.equal(status(note(sent,"mail-0102/bounce-8-draft")).key,"contacted");
  assert.equal(status(advance(follow,"replied")).key,"replied");
  assert.equal(status(advance(follow,"closed")).key,"closed");
  assert.equal(status(advance(follow,"closed","candidate","pending","approved","contacted")).key,"contacted");
  const recorded = note(sent,"Recipient server failure","bounced");
  assert.equal(status(recorded).key,"bounced");
  assert.equal(recorded.items[0].history[0].outcome,"bounced");
  assert.equal(recorded.items[0].stage,"contacted");
  assert.equal(recorded.items[0].nextDate,sent.items[0].nextDate);
  assert.deepEqual(recorded.items[0].expenses,sent.items[0].expenses);
  assert.equal(status(note(recorded,"Correction","cleared")).key,"contacted");
  assert.equal(status(note(recorded,"Checking","uncertain")).key,"uncertain");
  assert.equal(status(note(approved,"Form failed","unconfirmed")).key,"unconfirmed");
  rejected(()=>note(approved,"Invalid","bounced"));
  rejected(()=>note(sent,"Invalid","limited"));
  rejected(()=>note(replied(),"Invalid","bounced"));
  rejected(()=>note(sent,"Invalid","live"));
  assert.equal(currentStatus({category:"gpu",stage:"candidate"}).key,"materials");
});

test("free proposals enter internal review with evidence and never assume consent", () => {
  const pending = propose();
  assert.equal(pending.items[0].stage, "pending");
  assert.equal(pending.items[0].watch, undefined);
  assert.deepEqual(pending.budget, budget);
  for (const overrides of [{ channel:"editorial" },{ priceCents:1 },{ category:"gpu" },{ draft:"" },
    { profile:undefined },{ profile:{...free.profile,checkedAt:"2026-12-02"} },
    { profile:{...free.profile,evidenceUrl:"javascript:alert(1)"} }])
    rejected(()=>propose(overrides));
  rejected(()=>apply(pending,observation,later(3)));
  rejected(()=>advance(pending,"contacted"));
});

test("free follow-up starts next Beijing day, requires actual listing and never auto-verifies", () => {
  const sent = advance(propose(),"approved","contacted","replied");
  assert.equal(currentStatus(advance(propose(),"approved","contacted").items[0]).key,"submitted");
  assert.equal(sent.items[0].nextDate,"2026-12-02");
  rejected(()=>apply(sent,observation));
  const uncertain = apply(sent,{...observation,result:"unknown"},later(1));
  rejected(()=>apply(uncertain,observation,later(1)));
  const found = {...observation,result:"found"};
  rejected(()=>apply(uncertain,found,later(2)));
  rejected(()=>apply(uncertain,{...found,url:"https://fake.example/"},later(2)));
  const discovered = apply(uncertain,{...found,url:verification.url},later(2));
  assert.equal(currentStatus(discovered.items[0]).key,"found");
  assert.equal(discovered.items[0].stage,"replied");
  assert.equal(discovered.items[0].publication,undefined);
  assert.equal(discovered.items[0].nextDate,undefined);
  rejected(()=>apply(discovered,observation,later(3)));
  assert.equal(apply(discovered,verification,later(3)).items[0].stage,"live");
  assert.equal(currentStatus(apply(discovered,verification,later(3)).items[0]).key,"live");
});

test("failed readings do not consume seven checks and rejection stops without changing approvals", () => {
  const sent = advance(propose(),"approved","contacted");
  const declined = apply(sent,{...observation,result:"rejected"},later(1));
  assert.equal(currentStatus(declined.items[0]).key,"rejected");
  assert.equal(declined.items[0].stage,"contacted");
  rejected(()=>apply(declined,observation,later(2)));
  let book = apply(sent,{...observation,result:"unknown"},later(1));
  for(let i=2;i<=8;i++) book = apply(book,observation,later(i));
  assert.equal(book.items[0].watch.checks.length,8);
  assert.equal(book.items[0].nextDate,undefined);
  rejected(()=>apply(book,observation,later(9)));
});

test("private candidate imports preserve prior work, cannot inject commitments or override the configured budget", () => {
  const empty = readBacklinkBook(null);
  rejected(() => offer(replied({}, empty)));
  const seed = { ...source, id: "example", taskId: "seo-example-backlink-review" };
  const ingest = (book, items, policy = budget) => changeBacklinkBook(book, { action: "import", items, budget: policy }, now);
  rejected(() => ingest(empty, [seed], { referenceCents: 200, ceilingCents: 100 }));
  rejected(() => ingest(empty, [{ ...seed, stage: "approved", expenses: [] }]));
  for (const ad of [{priceCents: 5400}, {channel: "sponsor"}]) rejected(() => ingest(empty, [{...seed, ...ad}]));
  const book = ingest(empty, [seed, { ...seed, id: "duplicate", sourceUrl: "https://www.publisher.example/other" }]);
  assert.equal(book.items.length, 1);
  assert.equal(book.items[0].stage, "candidate");
  assert.equal(book.items[0].taskId, seed.taskId);
  assert.deepEqual(book.items[0].expenses, []);
  assert.deepEqual(book.budget, budget);
  const reviewed = advance(book, "pending");
  const another = { ...seed, id: "another", sourceUrl: "https://another.example/" };
  rejected(() => ingest(reviewed, [another], { ...budget, ceilingCents: budget.ceilingCents + 1 }));
  rejected(() => ingest(reviewed, [{ ...another, id: seed.id }]));
  const updated = ingest(reviewed, [{ ...seed, draft: "Unsaved replacement" }, another]);
  assert.equal(updated.items.length, 2);
  assert.deepEqual(updated.items.find(row => row.id === seed.id), reviewed.items[0]);
});

test("sources require legitimate URLs and may not inject approvals, task ids or spend", () => {
  assert.deepEqual(readBacklinkBook(null).items, []);
  for (const invalid of [
    { sourceUrl: "javascript:alert(1)" }, { sourceUrl: "https://user:pass@publisher.example" },
    { targetUrl: "https://flatkey.ai.example/" }, { targetUrl: "https://notflatkey.ai/" },
    { stage: "approved" }, { taskId: "invented" }, { expenses: [] },
  ]) rejected(() => create(invalid));
  assert.throws(() => apply(create(), { action: "note", note: "Test", id: "absent" }), { status: 404 });
});

test("one record per publisher even after closing, with a separate identity per GitHub repo", () => {
  const book = advance(create(), "closed");
  rejected(() => create({ sourceUrl: "https://www.PUBLISHER.example./other?ref=2", market: "BR" }, book));
  const github = create({ sourceUrl: "https://github.com/org/list#about" }, book);
  rejected(() => create({ sourceUrl: "https://github.com/Org/List/blob/main/README.md" }, github));
  const other = create({ sourceUrl: "https://github.com/org/another" }, github);
  assert.equal(other.items.length, 3);
  rejected(() => apply(other, { action: "edit", values: source }));
});

test("review locks submitted material, a return unlocks editing and requires a new approval", () => {
  for (const field of ["draft", "pitch", "contact"]) rejected(() => advance(create({ [field]: " " }), "pending"));
  const candidate = create();
  rejected(() => advance(candidate, "approved"));
  const pending = advance(candidate, "pending");
  rejected(() => advance(pending, "contacted"));
  const approved = advance(pending, "approved");
  const change = { action: "edit", values: { ...source, draft: "Revised" } };
  for (const locked of [pending, approved]) {
    rejected(() => apply(locked, change));
    const revised = apply(advance(locked, "candidate"), change);
    assert.equal(revised.items[0].draft, "Revised");
    assert.equal(locked.items[0].draft, source.draft);
    rejected(() => advance(revised, "contacted"));
  }
});

test("GPU is preparation-only; task-linked sources cannot switch target or publisher", () => {
  const gpu = create({ category: "gpu", channel: "research" });
  assert.equal(apply(gpu, { action: "note", note: "Prepare questions" }).items[0].history[0].note, "Prepare questions");
  rejected(() => advance(gpu, "pending"));
  rejected(() => offer(gpu));
  rejected(() => apply(gpu, { action: "edit", values: source }));
  const linked = create();
  linked.items[0].taskId = "example-review";
  for (const values of [{ targetUrl: "https://flatkey.ai/" }, { sourceUrl: "https://another.example/" }])
    rejected(() => apply(linked, { action: "edit", values: { ...source, ...values } }));
});

test("contact and publication require actual evidence and a matching source, with Beijing follow-ups", () => {
  const approved = advance(create(), "pending", "approved");
  rejected(() => apply(approved, verification));
  rejected(() => apply(approved, { action: "advance", next: "contacted", note: "  " }));
  rejected(() => apply(approved, { action: "advance", next: "contacted", note: "Receipt", date: "2026-12-02" }));
  const contacted = advance(approved, "contacted");
  assert.equal(contacted.items[0].nextDate, "2026-12-08");
  const reply = advance(contacted, "replied");
  rejected(() => apply(reply, measurement));
  for (const invalid of [{ url: "https://other.example/" }, { note: "" }, { date: "2026-12-02" }, { anchor: "" }])
    rejected(() => apply(reply, { ...verification, ...invalid }));
  const live = apply(reply, verification);
  assert.equal(live.items[0].publication.url, verification.url);
  assert.equal(live.items[0].nextDate, "2026-12-08");
  const closed = advance(live, "closed");
  rejected(() => advance(closed, "candidate"));
  rejected(() => apply(closed, { action: "note", note: "Follow up" }));
});

test("live reviews validate the funnel and schedule days 7, 14, 28, 30 and 90", () => {
  const live = apply(advance(create(), "pending", "approved", "contacted"), verification);
  rejected(() => apply(live, { ...measurement, signups: 35 }));
  rejected(() => apply(live, { ...measurement, payers: 6 }));
  const reviewed = apply(live, measurement, new Date("2026-12-07T16:00:00Z"));
  assert.deepEqual(reviewed.items[0].metrics, { visits: 34, signups: 5, payers: 2, date: "2026-12-08" });
  assert.equal(reviewed.items[0].nextDate, "2026-12-15");
  const dates = ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-29", "2026-12-31", "2027-03-01"];
  dates.forEach((day, index) => assert.equal(reviewDate(dates[0], day), dates[index + 1]));
});

test("channel deduplication compares actual forms and mailboxes, not the shared form host or unrelated drafts", () => {
  const contact="https://forms.example/submit?id=42";
  const submitted=advance(create({channel:"free",contact}),"pending","approved","contacted");
  const next = address => create({channel:"free",sourceUrl:"https://other.example/article", contact:address},submitted);
  rejected(() => advance(next("http://www.forms.example/submit/?utm_campaign=x&id=42#form"),"pending"));
  assert.equal(advance(next("https://forms.example/submit?id=43"),"pending").items[0].stage,"pending");
  const editor=replied({contact:"editor@publisher.example"});
  const second=create({sourceUrl:"https://second.example/post",contact:"mailto:EDITOR@publisher.example"},editor);
  assert.equal(second.items[0].stage,"candidate");
  rejected(() => advance(second,"pending"));
  assert.equal(advance(create({contact:"https://publisher.example/contact"}),"pending").items[0].stage,"pending");
});

test("sponsored or funded placements need sponsored attribution, including later offers", () => {
  const contacted = advance(create(), "pending", "approved", "contacted");
  const sponsor = structuredClone(contacted);
  sponsor.items[0].channel = "sponsor"; // Existing paid placements must retain attribution checks.
  const funded = decide(offer(advance(contacted, "replied")), "reserved");
  rejected(() => apply(funded, { ...verification, rel: "sponsored" })); // Correct domain but wrong article.
  for (const placement of [sponsor, funded]) {
    const check = { ...verification, url: source.sourceUrl + "#routing" };
    rejected(() => apply(placement, check));
    for (const rel of ["sponsored", "both"]) assert.equal(apply(placement, { ...check, rel }).items[0].stage, "live");
  }
  rejected(() => decide(offer(apply(contacted, verification)), "reserved"));
});

test("only confirmed editor email replies about one in-body link qualify for pricing", () => {
  rejected(() => create({ channel: "sponsor" }));
  rejected(() => offer(create()));
  rejected(() => offer(advance(create(), "pending", "approved", "contacted")));
  for (const values of [{ channel: "free" }, { channel: "research" }, { market: "GLOBAL" }, { sourceUrl: "https://publisher.example/" }])
    rejected(() => offer(replied(values)));
  for (const data of [{ email: "" }, { email: "https://publisher.example" }, { noSelfSubmission: false }, { placement: "banner" }])
    rejected(() => offer(replied(), { editorial: { ...quote.editorial, ...data } }));
  rejected(() => offer(replied(), { editorial: undefined }));
  assert.deepEqual(offer(replied()).items[0].expenses[0].editorial, quote.editorial);
});

test("legacy ads cannot progress or inflate pending quotes, actual spending remains on the ledger", () => {
  const legacy = offer(replied());
  delete legacy.items[0].expenses[0].editorial;
  rejected(() => decide(legacy, "reserved"));
  assert.equal(budgetFor(legacy, quote.month).pending, 0);
  assert.equal(decide(legacy, "cancelled").items[0].expenses[0].state, "cancelled");
  legacy.items[0].channel = "sponsor";
  rejected(() => offer(legacy, { month: "2027-01" }));
  legacy.items[0].expenses[0].state = "reserved";
  assert.equal(budgetFor(legacy, quote.month).reserved, 75000);
  assert.equal(budgetFor(decide(legacy, "paid"), quote.month).paid, 75000);
  const ad = create();
  ad.items[0].channel = "sponsor";
  ad.items[0].priceCents = 59900;
  rejected(() => advance(ad, "pending"));
  assert.equal(advance(ad, "closed").items[0].priceCents, 59900);
});

test("quote inputs require whole cents, valid months and attributable conversion evidence before approval", () => {
  for (const invalid of [{ amountCents: 1.5 }, { amountCents: 0 }, { extraCents: -1 }, { rateBps: 10001 }, { month: "2026-13" }, { evidence: "" }])
    rejected(() => offer(replied(), invalid));
  for (const field of ["visits", "cacCents", "rateBps"]) rejected(() => decide(offer(replied(), { [field]: 0 }), "reserved"));
  const pending = offer(replied());
  rejected(() => decide(pending, "paid"));
  rejected(() => offer(pending));
  rejected(() => advance(pending, "closed"));
});

test("reference is flexible, reservation and payment occupy one amount, committed costs cannot be silently removed", () => {
  const pending = offer(replied());
  assert.deepEqual(budgetFor(pending, quote.month), { paid: 0, reserved: 0, pending: 75000, used: 0, left: 90000 });
  const reserved = decide(pending, "reserved");
  assert.ok(budgetFor(reserved, quote.month).used > budget.referenceCents);
  assert.equal(budgetFor(reserved, quote.month).left, 15000);
  rejected(() => advance(reserved, "closed"));
  rejected(() => decide(reserved, "reserved"));
  const paid = decide(reserved, "paid");
  assert.deepEqual(budgetFor(paid, quote.month), { paid: 75000, reserved: 0, pending: 0, used: 75000, left: 15000 });
  assert.equal(paid.items[0].expenses[0].receipt, "Recorded paid");
  rejected(() => decide(paid, "paid"));
  rejected(() => decide(paid, "cancelled"));
});

test("cap includes fees across publishers; cancellation frees funds, subsequent months stay independent", () => {
  const first = decide(decide(offer(replied()), "reserved"), "paid");
  const second = replied({ sourceUrl: "https://second.example/article", contact: "editor@second.example" }, first);
  const tooMuch = offer(second, { amountCents: 14001 });
  rejected(() => decide(tooMuch, "reserved"));
  const pending = offer(decide(tooMuch, "cancelled"), { amountCents: 14000 });
  const exact = decide(pending, "reserved");
  assert.equal(budgetFor(exact, quote.month).left, 0);
  assert.equal(budgetFor(decide(exact, "cancelled"), quote.month).left, 15000);
  const renewal = decide(offer(exact, { month: "2027-01" }), "reserved");
  assert.equal(budgetFor(renewal, "2027-01").left, 15000);
  assert.equal(budgetFor(renewal, quote.month).left, 0);
});

test("quote estimate respects acquisition value, outstanding budget and additional fees", () => {
  const estimateWith = (fields, left = 90000) => estimate({ ...quote, ...fields }, left, budget.ceilingCents);
  assert.equal(estimateWith({ visits: 300 }).maximum, 11000);
  assert.equal(estimateWith({ visits: 0 }).maximum, 0);
  const adjusted = estimateWith({ amountCents: 14000 }, 15000);
  assert.equal(adjusted.maximum, 14000);
  assert.equal(adjusted.newTotal, budget.ceilingCents);
  assert.equal(adjusted.exceeds, false);
  assert.equal(estimateWith({ amountCents: 14001 }, 15000).exceeds, true);
});

test("a second publisher alias cannot commit the same target and billing month or reuse an unconfirmed price",()=>{
  const first=offer(replied());
  const alias={...first.items[0],id:"alias",sourceUrl:"https://news.publisher.example/article",
    targetUrl:first.items[0].targetUrl+"?utm_source=other",expenses:[]};
  const duplicate={...first,items:[alias,...first.items]};
  rejected(()=>offer(duplicate));
  const historical=structuredClone(duplicate);
  historical.items[0].expenses=[{...first.items[0].expenses[0],id:"second"}];
  rejected(()=>decide(historical,"reserved"));
  assert.equal(decide(historical,"cancelled").items[0].expenses[0].state,"cancelled");
  assert.equal(offer(duplicate,{month:"2027-01"}).items[0].expenses[0].state,"pending");
  const priced=replied();
  const event=priced.items[0].history[0];
  const receipt={kind:"human",receivedAt:event.at,excerpt:"Fee USD 740",quote:"USD 740",proof:"a".repeat(64)};
  event.receipt=receipt;
  const pending=offer(priced);
  assert.equal(pending.items[0].expenses[0].priceProof,receipt.proof);
  assert.equal(decide(pending,"reserved").items[0].expenses[0].state,"reserved");
  rejected(()=>decide(offer(priced,{amountCents:100}),"reserved"));
  const changed=structuredClone(pending);
  changed.items[0].history.unshift({...event,receipt:{...receipt,proof:"b".repeat(64)}});
  rejected(()=>decide(changed,"reserved"));
  const declined=apply(pending,{action:"reviewPrice",decision:"decline",quote:receipt.quote,receivedAt:event.at});
  rejected(()=>decide(declined,"reserved"));
  assert.equal(decide(declined,"cancelled").items[0].expenses[0].state,"cancelled");
});
