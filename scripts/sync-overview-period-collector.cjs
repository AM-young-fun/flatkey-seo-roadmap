// Install only the exact-period addition into the existing authorized local collector.
const fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, ".."), runtime = path.resolve(process.argv[2] ?? path.join(root, ".local/seo-local-collector-runtime"));
for (const file of ["scripts/server-seo-acquisition-periods.cjs", "src/lib/services/ga4-organic.ts", "src/lib/seo-acquisition-period.ts", "src/lib/seo-date-range.ts"])
  fs.copyFileSync(path.join(root, file), path.join(runtime, file));
const collector = path.join(runtime, "local-collector.py");
let text = fs.readFileSync(collector, "utf8");
if (!text.includes('parser.add_argument("--overview-periods-only"')) {
 text = text.replace('    options = parser.parse_args()', '    parser.add_argument("--overview-periods-only", action="store_true", help="Resume only the newly added exact-period stage")\n    options = parser.parse_args()\n    if options.overview_periods_only and not options.overview_recheck:\n        parser.error("overview-periods-only requires overview-recheck")\n    run_as_of = datetime.now(timezone.utc).isoformat()');
}
if (!text.includes('("earned-periods", "server-seo-acquisition-periods.cjs"')) {
 const anchor = '            ("earned-acquisition", "server-seo-earned-acquisition.cjs",';
 if (!text.includes(anchor)) throw Error("original_overview_stage_not_found");
 text = text.replace(anchor, `            ("earned-periods", "server-seo-acquisition-periods.cjs",\n             ["--import", f"--as-of={run_as_of}", f"--out={run / 'earned-periods.json'}"]),\n` + anchor);
}
text = text.replace('["--import", f"--out={run / \'earned-periods.json\'}"]', '["--import", f"--as-of={run_as_of}", f"--out={run / \'earned-periods.json\'}"]');
if (!text.includes('if options.overview_periods_only:\n        tasks')) text = text.replace('    node = shutil.which("node")', '    if options.overview_periods_only:\n        tasks = [task for task in tasks if task[0] == "earned-periods"]\n    node = shutil.which("node")');
fs.writeFileSync(collector, text);
// Fail installation if any local TypeScript/CJS dependency in the new source closure is absent.
const seen = new Set();
function verify(file) {
 if (seen.has(file)) return; seen.add(file);
 const source = fs.readFileSync(file, "utf8"), matches = source.matchAll(/(?:from\s+|require\(["'])(?:["'])?(\.{1,2}\/[^"']+)/g);
 for (const match of matches) {
   const base = path.resolve(path.dirname(file), match[1]);
   const dependency = [base, base + ".ts", base + ".cjs", base + ".js"].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
   if (!dependency) throw Error("missing_runtime_dependency:" + match[1]);
   if (/\.(ts|cjs|js)$/.test(dependency)) verify(dependency);
 }
}
verify(path.join(runtime, "src/lib/services/ga4-organic.ts"));
console.log(JSON.stringify({ runtime, installed: "six-site-seo-earned-rolling7-30", verifiedDependencies: seen.size, originalEntrypoint: "analytics --overview-recheck", resume: "--overview-periods-only" }));
