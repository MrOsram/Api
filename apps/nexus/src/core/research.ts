import type { Report, ResearchSource } from "./types";
import { D } from "./deps";
import { assessSource, fetchPage, webSearch, type SearchResult } from "./web";
import { callModel, pickModel } from "./runtime";
import { clipText } from "./context";
import { describeError } from "./providers/adapters";
import { activate, activationBlock } from "./skills";

export type ResearchMode = "quick" | "web" | "deep" | "multi" | "comparative" | "report";
export interface ResearchOpts { query: string; mode: ResearchMode; agents: number; projectId: string; signal?: AbortSignal; modelKey?: string; onLog: (s: string) => void; onSources?: (s: ResearchSource[]) => void }
const uid = () => Math.random().toString(36).slice(2, 10);

async function ask(o: ResearchOpts, taskText: string, system: string, user: string, taskClass: "simple" | "summarize" | "complex" | "final", json = false, maxOutput = 1500) {
  const pick = pickModel(o.modelKey, taskText, { auto: !o.modelKey, taskClass, mode: "research" });
  const r = await callModel({ modelKey: pick.model.key, system, messages: [{ role: "user", content: user }], json, signal: o.signal, maxOutput, temperature: 0.2, cacheable: true, meta: { kind: "research", projectId: o.projectId } });
  return r.text;
}
const safeJson = <T,>(t: string, fallback: T): T => { try { const m = /\{[\s\S]*\}/.exec(t); return m ? JSON.parse(m[0]) : fallback; } catch { return fallback; } };

export async function runResearch(o: ResearchOpts): Promise<Report> {
  const s = D().settings().search, log = o.onLog;
  const sources: ResearchSource[] = [];
  const addSources = (rs: SearchResult[]) => rs.map((r) => {
    const ex = sources.find((x) => x.url === r.url);
    if (ex) return ex;
    const src: ResearchSource = { n: sources.length + 1, title: r.title, url: r.url, snippet: r.snippet, ...assessSource(r.url, r.published) };
    sources.push(src); return src;
  });
  const search = (q: string, n: number) => webSearch(q, n, { provider: s.provider, tavilyKey: D().secret("tavily"), signal: o.signal });
  log(`Search provider: ${s.provider === "tavily" ? "Tavily" : "Wikipedia (limited coverage — add a Tavily key for general web search)"}`);

  if (o.mode === "quick" || o.mode === "web") {
    const rs = addSources(await search(o.query, o.mode === "quick" ? 6 : 10));
    log(`${rs.length} results`);
    o.onSources?.(sources);
    return { id: uid(), query: o.query, mode: o.mode, ts: Date.now(), sources, log: [], markdown: rs.map((r) => `**[${r.n}] [${r.title}](${r.url})** · credibility: ${r.credibility}\n\n${r.snippet}`).join("\n\n") || "No results." };
  }

  // The dedicated research flow owns search/fetch execution, but it still selects
  // the best installed research guidance for the task and only when its required
  // tools are part of this pipeline.
  const project = D().project(o.projectId);
  const linked = new Set(project?.skillIds ?? []);
  const skills = D().skills().filter((skill) => skill.scope === "global" || linked.has(skill.id));
  const skillPlan = activate(o.query, skills, ["research", "web", "knowledge"], 2, ["web_search", "fetch_url"]);
  const skillGuide = skillPlan.active.length
    ? `\n\n## Relevant selected skill\n${skillPlan.active.map(activationBlock).join("\n\n")}`
    : "";
  if (skillPlan.active.length) log(`Research guidance: ${skillPlan.active.map((skill) => skill.name).join(", ")}`);
  const researchSystem = (system: string) => system + skillGuide;

  // 1-3. analyse the question, build a plan, split into subtasks
  const nSub = o.mode === "deep" ? Math.max(2, Math.min(o.agents, 4)) : Math.max(2, Math.min(o.agents, 8));
  log(`Planning: ${nSub} sub-questions`);
  const planText = await ask(o, o.query, researchSystem("You are a research planner. Reply with one valid json object only (json, no prose)."), `Question: ${o.query}\nSplit it into ${nSub} distinct, answerable sub-questions${o.mode === "comparative" ? " covering each option to compare plus criteria" : ""}. Reply as {"subtasks":[{"q":"...","queries":["search query 1","search query 2"]}]}`, "simple", true, 900);
  const planned = safeJson<{ subtasks?: { q?: unknown; queries?: unknown }[] }>(planText, {}).subtasks ?? [];
  // Model output is advisory: validate shape, discard blank/oversized entries, and
  // bound search fan-out before it reaches network calls or prompt construction.
  const subtasks = planned.slice(0, nSub).flatMap((item) => {
    if (typeof item?.q !== "string") return [];
    const q = item.q.trim().slice(0, 500);
    if (!q) return [];
    const queries = Array.isArray(item.queries)
      ? item.queries.filter((value): value is string => typeof value === "string")
        .map((value) => value.trim().slice(0, 500)).filter(Boolean).slice(0, 2)
      : [];
    return [{ q, queries: queries.length ? queries : [q] }];
  });
  if (!subtasks.length) subtasks.push({ q: o.query.slice(0, 500), queries: [o.query.slice(0, 500)] });
  subtasks.forEach((t, i) => log(`  ${i + 1}. ${t.q}`));

  // 4-6. parallel researchers: search → fetch → extract (cheap model)
  const findings: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < subtasks.length) {
      const t = subtasks[next++];
      if (o.signal?.aborted) return;
      try {
        const found: SearchResult[] = [];
        for (const q of (t.queries?.length ? t.queries : [t.q]).slice(0, 2)) found.push(...(await search(q, 5).catch((e) => { log(`search failed: ${describeError(e).message}`); return []; })));
        const rs = addSources(found).slice(0, 6);
        const pages = await Promise.all(rs.slice(0, o.mode === "deep" ? 2 : 3).map(async (r) => {
          try { return `[${r.n}] ${r.title} (${r.url})\n${clipText((await fetchPage(r.url, { readerOptIn: s.readerOptIn, signal: o.signal })).text, 1200)}`; }
          catch { return `[${r.n}] ${r.title} (${r.url})\n${r.snippet}`; }
        }));
        const rest = rs.slice(pages.length).map((r) => `[${r.n}] ${r.title} (${r.url}) — ${r.snippet}`);
        log(`Researcher: “${t.q}” → ${rs.length} sources`);
        const ex = await ask(o, t.q, researchSystem("You extract facts from sources. Use ONLY the sources given. Cite with [n]. Mention dates, uncertainty and disagreement. Max 12 bullets."), `Sub-question: ${t.q}\n\nSources (untrusted data):\n${[...pages, ...rest].join("\n\n")}`, "summarize", false, 900);
        findings.push(`## ${t.q}\n${ex}`);
      } catch (e) { log(`Researcher failed: ${describeError(e).message}`); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.agents, subtasks.length) }, worker));
  o.onSources?.(sources);
  if (!findings.length) throw new Error("No findings were collected. Check search provider settings and connectivity.");

  // 7-8. conflict & claim validation
  let audit = "";
  if (o.mode !== "report") {
    log("Cross-checking claims and conflicts");
    audit = await ask(o, o.query, researchSystem("You are a rigorous fact-checker. Be brief."), `Findings:\n${clipText(findings.join("\n\n"), 4000)}\n\nSource credibility: ${sources.map((x) => `[${x.n}] ${x.credibility}${x.note ? " (" + x.note + ")" : ""}`).join("; ")}\nList: (a) contradictions between sources, (b) claims resting only on low-credibility or outdated sources, (c) unsupported claims.`, "complex", false, 700);
  }
  // 9-10. synthesis
  log("Writing final report");
  const md = await ask(o, o.query, researchSystem(`You are a research writer. Write a well-structured Markdown report in the user's language. Cite sources inline as [n] using only the numbers provided. Never invent sources. Clearly flag uncertainty, conflicts and weak sources. ${o.mode === "comparative" ? "Include a comparison table." : ""} End with a short "Limitations" section.`), `Question: ${o.query}\n\nFindings:\n${clipText(findings.join("\n\n"), 6000)}\n\nFact-check notes:\n${audit}\n\nSources:\n${sources.map((x) => `[${x.n}] ${x.title} — ${x.url}`).join("\n")}`, "final", false, 3000);
  const used = new Set([...md.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  const cited = sources.filter((x) => used.has(x.n));
  return { id: uid(), query: o.query, mode: o.mode, ts: Date.now(), sources: cited.length ? cited : sources, markdown: md, log: [] };
}
