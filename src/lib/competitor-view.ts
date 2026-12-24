import { librarySites } from "./keyword-library-sites";
import type { PlatformPanel } from "./platform-snapshot";

type Row = Record<string, unknown>;
const rows = (input: unknown): Row[] => Array.isArray(input)
  ? input.filter(item => item && typeof item === "object" && !Array.isArray(item)) : [];
const text = (input: unknown) => typeof input === "string" ? input.trim() : "";

function hostname(input: unknown, allowBare = false) {
  const raw = text(input);
  if (!raw || /[\s@\\]/.test(raw)) return "";
  const url = URL.parse(allowBare && !raw.includes("/") ? "https://" + raw : raw);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return "";
  const host = url.hostname.replace(/\.+$/, "").replace(/^www\./, "");
  return host.includes(".") ? host : "";
}
const belongs = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

type Peer = {
  host: string;
  name: string;
  samples: Map<string, Row>;
  weekly?: Row;
  queries: { query: string; country: string }[];
};

// Membership comes only from declared competitors and weekly peers. A SERP hit
// can connect an existing competitor to a query, never admit a new site.
export function competitorDirectory(data: PlatformPanel) {
  const markets = rows(data.research);
  const owned = new Set([...Object.keys(librarySites), ...markets.map(m => hostname(m.siteDomain, true)).filter(Boolean)]);
  const peers = new Map<string, Peer>();
  function register(host: string, name: string) {
    if (!host || [...owned].some(domain => belongs(host, domain))) return;
    const peer = peers.get(host) ?? { host, name: name || host, samples: new Map<string, Row>(), queries: [] };
    peers.set(host, peer);
    return peer;
  }

  for (const source of [...rows(data.sources), ...markets.flatMap(m => rows(m.competitors))]) {
    const name = text(source.name);
    const host = source.home ? hostname(source.home) : hostname(name, true);
    const namedHost = hostname(name, true);
    if (namedHost && namedHost !== host) continue;
    const peer = register(host, name);
    if (!peer) continue;
    for (const page of rows(source.samples)) {
      const url = text(page.url);
      if (belongs(hostname(url), host) && !peer.samples.has(url)) peer.samples.set(url, page);
    }
  }
  for (const market of markets) {
    const network = market.network as Row | undefined;
    for (const item of rows(network?.peers)) {
      const peer = register(hostname(item.host, true), "");
      if (peer && (!peer.weekly || text(item.checkedAt) > text(peer.weekly.checkedAt))) peer.weekly = item;
    }
  }

  const registered = [...peers.values()];
  const countries = new Set<string>();
  for (const item of markets.flatMap(m => rows(m.items))) {
    const query = text(item.query), country = text(item.country);
    if (!query) continue;
    const matches = new Set<Peer>();
    for (const page of rows(item.organic10)) {
      const host = hostname(page.url);
      const peer = peers.get(host) ?? registered.find(p => belongs(host, p.host));
      if (peer) matches.add(peer);
    }
    if (matches.size && country) countries.add(country);
    for (const peer of matches) peer.queries.push({ query, country });
  }
  return { peers: registered, countries: [...countries].sort() };
}

export function matchingCompetitors(peers: Peer[], search: string, country: string) {
  const term = search.trim().toLowerCase();
  const matches = (item: unknown) => text(item).toLowerCase().includes(term);
  return peers.filter(peer => {
    const queries = country ? peer.queries.filter(item => item.country === country) : peer.queries;
    if (country && !queries.length) return false;
    return !term || matches(peer.name) || matches(peer.host) || queries.some(item => matches(item.query))
      || [...peer.samples.values()].some(p => [p.url, p.title, p.type, p.query, p.angle].some(matches));
  });
}
