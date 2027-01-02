import registry from "./data/seo-cycle-registry.json";
import siteSchedules from "./data/site-automation-config.json";
import localSchedules from "./data/seo-automation-config.json";
import { automationCadence } from "./operations";

export type CycleEntry = {
  code: string;
  name: string;
  owner: string | null;
  consumers: string[];
  cadence: string;
  state: "paused" | "enabled" | "unknown";
  location: "Codex" | "GitHub";
  verifiedAt: string;
};

// A registry describes ownership only. A missing or ambiguous snapshot must
// never become an enabled trigger, a successful job or an implicit permission.
export function cycleEntries(local = localSchedules, sites = siteSchedules): CycleEntry[] {
  const result: CycleEntry[] = registry.jobs.map(job => {
    const matches = local.tasks.filter(t => t.id === job.id);
    const plan = matches.length === 1 ? matches[0] : undefined;
    return {
      code: job.code, name: job.work, owner: job.owner, consumers: job.consumers,
      cadence: plan ? (plan.workdaysOnly ? automationCadence(plan.rrule).replace(/^每日 /, "工作日 ") : automationCadence(plan.rrule)) : "待核实",
      state: plan?.status === "PAUSED" ? "paused" : plan?.status === "ACTIVE" ? "enabled" : "unknown",
      verifiedAt: local.verifiedAt, location: "Codex",
    };
  });
  for (const row of sites.workflows) {
    result.push({
      code: row.code, name: row.name, owner: row.cycle, consumers: [],
      cadence: row.cadence, location: "GitHub", verifiedAt: sites.verifiedAt,
      state: row.state === "paused" || row.state === "enabled" ? row.state : "unknown",
    });
  }
  return result;
}

export function cycleSummary(entries: CycleEntry[]) {
  const managed = entries.filter(e => e.owner !== null);
  const external = entries.filter(e => e.owner === null);
  const paused = managed.filter(e => e.state === "paused").length;
  const unknown = managed.filter(e => e.state === "unknown").length;
  return { total: managed.length, paused, unknown, enabled: managed.length - paused - unknown, external };
}

export function cycleDetail(id: string, entries: CycleEntry[]) {
  const cycle = registry.cycles.find(c => c.code === id);
  if (!cycle) return null;
  // Inputs can be collected by another cycle (e.g. the daily collector).
  const sources = registry.sources.filter(s => s.owner === id || s.consumers.some(c => c === id));
  const used = new Set(sources.map(s => s.job));
  const jobs = new Set(registry.jobs.filter(j => used.has(j.key)).map(j => j.code));
  return {
    ...cycle, sources,
    entries: entries.filter(e => e.owner === id || e.consumers.includes(id) || jobs.has(e.code)),
    inputs: registry.handoffs.filter(h => h.receivers.includes(id)),
    outputs: registry.handoffs.filter(h => h.senders.includes(id)),
  };
}

export function cycleForAutomation(id: string) {
  return registry.jobs.find(j => j.id === id);
}
