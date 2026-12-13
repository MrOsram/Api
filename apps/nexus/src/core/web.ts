import type { ResearchSource } from "./types";
import { ApiError, fetchChecked } from "./providers/adapters";

export interface SearchResult { title: string; url: string; snippet: string; published?: string }
const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

export async function webSearch(query: string, limit: number, o: { provider: "wikipedia" | "tavily"; tavilyKey?: string; signal?: AbortSignal }): Promise<SearchResult[]> {
  if (o.provider === "tavily") {
    if (!o.tavilyKey) throw new ApiError("invalid_config", "Tavily API key missing (Settings → Search).");
    const res = await fetchChecked("https://api.tavily.com/search", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${o.tavilyKey}` }, body: JSON.stringify({ query, max_results: limit, search_depth: "basic" }) }, { timeoutMs: 30_000, signal: o.signal });
    const j = await res.json();
    return (j.results ?? []).map((r: any) => ({ title: r.title, url: r.url, snippet: r.content ?? "", published: r.published_date }));
  }
  const lang = /[\u0600-\u06ff]/.test(query) ? "fa" : "en";
  const u = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&origin=*`;
  const j = await (await fetchChecked(u, {}, { timeoutMs: 20_000, signal: o.signal })).json();
  return (j.query?.search ?? []).map((r: any) => ({ title: r.title, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(r.title).replace(/ /g, "_"))}`, snippet: stripTags(r.snippet ?? ""), published: r.timestamp }));
}

const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?$|.*\.local$|.*\.internal$)/i;
export function checkFetchable(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "Invalid URL"; }
  if (!/^https?:$/.test(u.protocol)) return "Only http(s) URLs";
  if (PRIVATE.test(u.hostname)) return "Private/local addresses are blocked for agent fetching";
  return null;
}

export interface Page { url: string; title: string; text: string; links: { text: string; href: string }[]; via: "direct" | "reader" }
export async function fetchPage(raw: string, o: { readerOptIn: boolean; signal?: AbortSignal }): Promise<Page> {
  const bad = checkFetchable(raw);
  if (bad) throw new ApiError("invalid_config", bad);
  try {
    const res = await fetchChecked(raw, { redirect: "follow", credentials: "omit" }, { timeoutMs: 20_000, signal: o.signal });
    const ct = res.headers.get("content-type") ?? "";
    const body = await res.text();
    if (!/html/i.test(ct)) return { url: raw, title: raw, text: body.slice(0, 40_000), links: [], via: "direct" };
    const doc = new DOMParser().parseFromString(body, "text/html");
    doc.querySelectorAll("script,style,noscript,svg,iframe,nav,footer,header,form").forEach((n) => n.remove());
    const links = [...doc.querySelectorAll("a[href]")].slice(0, 60).map((a) => { let href = ""; try { href = new URL(a.getAttribute("href")!, raw).href; } catch { /* skip */ } return { text: (a.textContent ?? "").trim().slice(0, 80), href }; }).filter((l) => /^https?:/.test(l.href) && l.text);
    const main = doc.querySelector("main,article") ?? doc.body;
    return { url: raw, title: doc.title || raw, text: (main?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40_000), links, via: "direct" };
  } catch (e) {
    if (!(e instanceof ApiError) || e.kind !== "network" || !o.readerOptIn) {
      if (e instanceof ApiError && e.kind === "network") throw new ApiError("network", e.message + " — Enable the optional third-party reader in Settings → Search to read CORS-blocked pages (the URL is then sent to r.jina.ai).");
      throw e;
    }
    const res = await fetchChecked("https://r.jina.ai/" + raw, { headers: { Accept: "text/plain" } }, { timeoutMs: 40_000, signal: o.signal });
    const text = await res.text();
    const t = /^Title:\s*(.+)$/m.exec(text);
    return { url: raw, title: t?.[1] ?? raw, text: text.slice(0, 40_000), links: [], via: "reader" };
  }
}

/** Heuristic source credibility; deliberately conservative and explainable. */
export function assessSource(url: string, published?: string): Pick<ResearchSource, "credibility" | "note" | "year"> {
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
  const year = published ? new Date(published).getFullYear() : undefined;
  const old = year && year < new Date().getFullYear() - 4;
  let credibility: ResearchSource["credibility"] = "medium", note = "General web source";
  if (/\.(gov|edu)(\.|$)|\.ac\.|who\.int|nature\.com|science\.org|arxiv\.org|ieee\.org|acm\.org|nih\.gov/.test(host)) { credibility = "high"; note = "Institutional / academic domain"; }
  else if (/wikipedia\.org$/.test(host)) { credibility = "medium"; note = "Encyclopedic, community-edited — verify against primary sources"; }
  else if (/blogspot|medium\.com|wordpress|substack|reddit|quora|pinterest|facebook|tiktok/.test(host)) { credibility = "low"; note = "User-generated / blog platform"; }
  if (old) note += ` · possibly outdated (${year})`;
  return { credibility, note, year };
}
