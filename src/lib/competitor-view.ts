import { libraryDirectory, librarySite, librarySites } from "./keyword-library-sites";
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
export function competitorDirectory(data: PlatformPanel, site="") {
  const all = rows(data.research);
  const markets = all.filter(m=>!site || m.siteDomain===site);
  const owned = new Set([...Object.keys(librarySites), ...all.map(m => hostname(m.siteDomain, true)).filter(Boolean)]);
  const peers = new Map<string, Peer>();
  function register(host: string, name: string) {
    if (!host || [...owned].some(domain => belongs(host, domain))) return;
    const peer = peers.get(host) ?? { host, name: name || host, samples: new Map<string, Row>(), queries: [] };
    peers.set(host, peer);
    return peer;
  }

  const main=!site || site==="flatkey.ai"?rows(data.sources):[];
  for (const source of [...main, ...markets.flatMap(m => rows(m.competitors))]) {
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
    const query = typeof item.query==="string"?item.query:"", country = text(item.country);
    if (!query.trim()) continue;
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

type Scope={site:string;country:string;q:string;planWeek?:string;record?:string};
const validWeek=(week:string)=>/^\d{4}-\d\d-\d\d$/.test(week) && new Date(week).getUTCDay()===5 &&
  new Date(week).toISOString().slice(0,10)===week;
export function competitorQuery(input:Scope) {
  const p=new URLSearchParams(),site=librarySite(input.site);
  if(site)p.set("site",site);
  if(/^[A-Z]{2}$/.test(input.country))p.set("country",input.country);
  if(input.q.trim()&&input.q.length<=500)p.set("q",input.q);
  if(input.planWeek && validWeek(input.planWeek))p.set("planWeek",input.planWeek);
  if(site==="flatkey.ai" && p.has("planWeek") && input.record && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(input.record))
    p.set("record",input.record);
  return p;
}

// Only a verbatim, bound query can open an exact lookup. A free-text
// competitor search may instead be a domain, column or page title.
export function competitorLinks(input:Scope,exact=true):Partial<Record<"library"|"topics"|"plan"|"backlinks",string>> {
  const p=competitorQuery(input),site=librarySite(input.site);
  if(!site || !libraryDirectory(null).includes(site))return {};
  const library=new URLSearchParams({site}),topics=new URLSearchParams({site,group:"topic",scope:"all"});
  const weekly=new URLSearchParams({view:"plan",stage:"all"}),links=new URLSearchParams();
  const week=p.get("planWeek"),country=p.get("country"),q=p.get("q");
  if(week)for(const item of [library,topics,weekly,links])item.set("planWeek",week);
  if(country){
    library.set("country",country);topics.set("country",country);links.set("dir0",country);
  }
  if(q&&exact){
    library.set("mode","research");library.set("q",q);library.set("exact","1");
    // Topic membership is independent of a recent search observation.
    topics.set("mode","research");topics.set("q",q);topics.set("exact","1");
    links.set("term",q);
  } else if(q) {
    library.set("q",q);topics.set("q",q);links.set("search",q);
  }
  if(p.has("record"))weekly.set("record",p.get("record")!);
  else if(q)weekly.set("search",q);
  if(country&&!p.has("record"))weekly.set("dir0",country);
  return {library:"/library?"+library,topics:"/library?"+topics,
    ...(site==="flatkey.ai"?{backlinks:"/backlinks?"+links,plan:"/library?"+weekly}:
      {plan:"/clusters?"+new URLSearchParams({site,tab:"plan",...(week?{planWeek:week}:{})})})};
}

export function competitorResearch(data:PlatformPanel,scope:Scope) {
  const site=librarySite(scope.site);
  if(!site || !libraryDirectory(null).includes(site) || data.kind!=="competitors" ||
     data.releaseAllowed!==false || !["complete","partial"].includes(String(data.status)))return [];
  const markets=rows(data.research).filter(m=>m.siteDomain===site);
  if(markets.length!==1)return [];
  const term=scope.q.trim().toLowerCase();
  return rows(markets[0].items).flatMap(item=>{
    const {query,country,id,pageUrl}=item;
    if(typeof query!=="string" || !query.trim() || query.length>500 ||
        typeof country!=="string" || !/^[A-Z]{2}$/.test(country) ||
        typeof id!=="string" || !id.trim() || scope.country && country!==scope.country ||
        term && !query.toLowerCase().includes(term))return [];
    const url=typeof pageUrl==="string" && !/[\s\\?#]/.test(pageUrl) ? URL.parse(pageUrl) : null;
    if(pageUrl && (!url || url.protocol!=="https:" || url.username || url.password || url.port ||
      ![site,"www."+site].includes(url.hostname)))return [];
    const task=/^seo-[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,154}$/.test(id)?id:"";
    return [{query,country,page:url?.href||"",task,language:text(item.queryLanguage)}];
  });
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
