import { useState } from "react";
import type { Report } from "../core/types";
import { remove, toast, useStore } from "../state/store";
import { runResearch, type ResearchMode } from "../core/research";
import { fetchPage, type Page as WebPage } from "../core/web";
import { describeError } from "../core/providers/adapters";
import { Markdown } from "../ui/Markdown";
import { ModelPicker } from "../ui/ModelPicker";
import { Badge, Btn, Card, Empty, Field, Input, Page, Select, Spinner, Tabs, Textarea, useT, useLocale } from "../ui/kit";
import { update } from "../state/store";

const MODES: [ResearchMode, string, string][] = [["quick", "Quick search", "Top results, no model"], ["web", "Web search", "More results with credibility"], ["deep", "Deep research", "Plan → search → verify → report"], ["multi", "Multi-source", "More sub-questions & sources"], ["comparative", "Comparative", "Compare options with a table"], ["report", "Research report", "Structured long-form report"]];

function ReportView({ r }: { r: Report }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 flex-1 truncate font-semibold">{r.query}</h3><Badge>{r.mode}</Badge><Btn s="sm" icon="copy" onClick={() => void navigator.clipboard?.writeText(r.markdown)}>{t("Copy")}</Btn><Btn s="sm" icon="download" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([r.markdown + "\n\n## Sources\n" + r.sources.map((s) => `[${s.n}] ${s.title} — ${s.url}`).join("\n")], { type: "text/markdown" })); a.download = "report.md"; a.click(); }}>.md</Btn></div>
      <Card><Markdown text={r.markdown} citations={r.sources.map((s) => ({ n: s.n, title: s.title, url: s.url }))} /></Card>
      <Card className="space-y-2"><div className="text-sm font-semibold">Sources ({r.sources.length})</div>
        {r.sources.map((s) => <div key={s.n} className="flex flex-wrap items-start gap-2 text-xs"><span className="grid size-5 place-items-center rounded bg-accent/15 text-accent">{s.n}</span><div className="min-w-0 flex-1"><a className="font-medium text-accent underline" href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.title}</a><div className="truncate text-muted" dir="ltr">{s.url}</div>{s.note && <div className="text-muted">{s.note}</div>}</div><Badge tone={s.credibility === "high" ? "ok" : s.credibility === "low" ? "err" : "warn"}>{s.credibility}</Badge></div>)}</Card>
    </div>
  );
}

function Browser() {
  const t = useT();
  const reader = useStore((s) => s.settings.search.readerOptIn);
  const [url, setUrl] = useState("https://en.wikipedia.org/wiki/Local-first_software"), [page, setPage] = useState<WebPage | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [find, setFind] = useState("");
  const load = async (u: string) => { setBusy(true); setErr(""); try { setPage(await fetchPage(u, { readerOptIn: reader })); setUrl(u); } catch (e) { setErr(describeError(e).message); } finally { setBusy(false); } };
  const hits = page && find ? page.text.split(/(?<=[.!?])\s+/).filter((s) => s.toLowerCase().includes(find.toLowerCase())).slice(0, 20) : [];
  return (
    <div className="space-y-3">
      <Card className="space-y-2 text-xs text-muted"><div className="flex flex-wrap gap-1.5"><Badge tone="ok">{t("Open URL")}</Badge><Badge tone="ok">{t("Read page content")}</Badge><Badge tone="ok">{t("Extract links")}</Badge><Badge tone="ok">{t("Find text")}</Badge><Badge tone={reader ? "ok" : "warn"}>Reader fallback {reader ? "on" : "off"}</Badge><Badge tone="err">{t("Screenshots — unavailable")}</Badge><Badge tone="err">{t("Tabs / clicks / forms (CDP) — unavailable")}</Badge></div>
        <p>{t("A static web app cannot drive Chromium. Reading uses")} <code>{t("fetch")}</code>{t("and therefore only works for sites that allow CORS (or through the opt-in reader in Settings). For real automation, a future optional extension or a browser-automation provider API would be required.")}</p></Card>
      <form className="flex min-w-0 flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void load(url); }}><Input className="min-w-0 flex-1" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="URL" /><Btn v="primary" type="submit" disabled={busy}>{busy ? <Spinner /> : null}Open</Btn></form>
      {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{err}</div>}
      {page && (
        <div className="grid gap-3 lg:grid-cols-[1fr_16rem]"><Card className="space-y-2"><div className="flex items-center gap-2"><h3 className="min-w-0 flex-1 truncate font-semibold">{page.title}</h3><Badge>{page.via}</Badge></div><Input placeholder={t("Find in page…")} value={find} onChange={(e) => setFind(e.target.value)} aria-label={t("Find in page")} className="h-8 text-xs" />
          {find ? <ul className="list-disc space-y-1 ps-5 text-sm">{hits.map((h, i) => <li key={i}>{h}</li>)}{!hits.length && <li className="list-none text-muted">{t("No match")}</li>}</ul> : <p className="max-h-[32rem] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed" dir="auto">{page.text.slice(0, 12000)}</p>}</Card>
          <Card className="max-h-[36rem] space-y-1 overflow-y-auto p-3"><div className="text-xs font-semibold uppercase text-muted">Links ({page.links.length})</div>{page.links.map((l, i) => <button key={i} onClick={() => void load(l.href)} className="block w-full truncate rounded px-1.5 py-1 text-start text-xs hover:bg-panel2" title={l.href}>{l.text}</button>)}</Card></div>
      )}
    </div>
  );
}

export function ResearchView() {
  const loc = useLocale();
  const t = useT();
  const pid = useStore((s) => s.settings.activeProjectId), reports = useStore((s) => s.reports), search = useStore((s) => s.settings.search);
  const [tab, setTab] = useState<"research" | "browser" | "saved">("research");
  const [mode, setMode] = useState<ResearchMode>("deep"), [q, setQ] = useState(""), [agents, setAgents] = useState(3), [model, setModel] = useState<string | undefined>(), [auto, setAuto] = useState(true);
  const [log, setLog] = useState<string[]>([]), [busy, setBusy] = useState(false), [rep, setRep] = useState<Report | null>(null), [err, setErr] = useState("");
  const [ctl, setCtl] = useState<AbortController | null>(null);
  const go = async () => {
    const ac = new AbortController(); setCtl(ac); setBusy(true); setErr(""); setLog([]); setRep(null);
    try {
      const r = await runResearch({ query: q.trim(), mode, agents, projectId: pid, signal: ac.signal, modelKey: auto ? undefined : model, onLog: (l) => setLog((p) => [...p, l]) });
      setRep(r); update("reports", r.id, r);
    } catch (e) { const d = describeError(e); setErr(d.kind === "aborted" ? "Cancelled" : d.message); } finally { setBusy(false); setCtl(null); }
  };
  const list = Object.values(reports).sort((a, b) => b.ts - a.ts);
  return (
    <Page title={t("Research")} sub={`${t("Search provider:")} ${search.provider === "tavily" ? "Tavily" : t("Wikipedia (limited)")}`} actions={<Tabs value={tab} onChange={setTab} items={[{ id: "research", label: t("Research"), icon: "search" }, { id: "browser", label: t("Browser"), icon: "globe" }, { id: "saved", label: `${t("Reports")} (${list.length})`, icon: "file" }]} />}>
      <div className="mx-auto max-w-4xl space-y-4 page-gutter">
        {tab === "research" && (
          <>
            <div className="grid gap-2 sm:grid-cols-3">{MODES.map(([id, l, d]) => <button key={id} onClick={() => setMode(id)} className={"rounded-xl border p-3 text-start transition hover:bg-panel2 " + (mode === id ? "border-accent bg-accent/10" : "border-line")}><div className="text-sm font-medium">{l}</div><div className="text-xs text-muted">{d}</div></button>)}</div>
            <Card className="space-y-3"><Textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} dir="auto" placeholder={t("What do you want to find out?")} aria-label={t("Research question")} />
              <div className="flex flex-wrap items-end gap-3">
                {mode !== "quick" && mode !== "web" && <><Field label={t("Research agents (parallel)")}><Select value={agents} onChange={(e) => setAgents(Number(e.target.value))} className="w-28">{[1, 2, 3, 4, 6, 8].map((n) => <option key={n}>{n}</option>)}</Select></Field>
                  <Field label={t("Model")}><div className="flex items-center gap-2"><ModelPicker value={model} auto={auto} onChange={(k, a) => { setModel(k); setAuto(a); }} /></div></Field></>}
                <div className="ms-auto flex flex-wrap gap-2">{busy ? <Btn v="danger" icon="stop" onClick={() => ctl?.abort()}>{t("Cancel")}</Btn> : <Btn v="primary" icon="search" disabled={!q.trim()} onClick={() => void go()}>{t("Run")}</Btn>}</div></div>
              {search.provider === "wikipedia" && <p className="text-[11px] text-muted">{t("Only Wikipedia is searched until you add a Tavily key in Settings → Search. Results from a single source cannot be cross-verified.")}</p>}</Card>
            {(busy || log.length > 0) && <Card className="space-y-1 font-mono text-xs text-muted">{log.map((l, i) => <div key={i}>› {l}</div>)}{busy && <div className="flex items-center gap-2 text-accent"><Spinner />{t("working…")}</div>}</Card>}
            {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{err}</div>}
            {rep && <ReportView r={rep} />}
          </>
        )}
        {tab === "browser" && <Browser />}
        {tab === "saved" && (list.length === 0 ? <Empty icon="file" title={t("No saved reports")} hint={t("Reports are saved automatically after each run.")} /> : <div className="space-y-4">{list.map((r) => <details key={r.id} className="rounded-xl border border-line bg-panel"><summary className="flex flex-wrap cursor-pointer items-center gap-2 px-4 py-3 text-sm"><Badge>{r.mode}</Badge><span className="min-w-0 flex-1 truncate font-medium">{r.query}</span><span className="max-w-full break-words text-xs text-muted">{new Date(r.ts).toLocaleString(loc)}</span><button aria-label={t("Delete report")} className="text-muted hover:text-red-400" onClick={(e) => { e.preventDefault(); remove("reports", r.id); toast("Deleted"); }}>✕</button></summary><div className="border-t border-line p-4"><ReportView r={r} /></div></details>)}</div>)}
      </div>
    </Page>
  );
}
