import { useRef, useState } from "react";
import { deleteAllKeys, disableVault, enableVault, flushNow, lockVault, patchSettings, saveSecret, toast, useStore } from "../state/store";
import { exportData, importData, updateProject, wipeEverything } from "../state/actions";
import { Badge, Btn, Card, Field, Input, Page, Row, Select, Textarea, Toggle, useT } from "../ui/kit";
import { cn } from "../utils/cn";
import { maskKey } from "../core/crypto";
import { PersonalAccountCard } from "../ui/PersonalAccountCard";

const ACCENTS = ["#8b5cf6", "#6366f1", "#38bdf8", "#14b8a6", "#22c55e", "#f59e0b", "#f97316", "#f43f5e", "#ec4899"];
const download = (name: string, data: unknown) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };

export function SettingsView() {
  const t = useT();
  const st = useStore((s) => s.settings), vault = useStore((s) => s.vault), secrets = useStore((s) => s.secrets);
  const storageMode = useStore((s) => s.storageMode), persistenceError = useStore((s) => s.persistenceError);
  const vaultOpen = st.persistSecrets && vault.exists && !vault.locked;
  const pid = st.activeProjectId, project = useStore((s) => s.projects[pid]), skills = useStore((s) => s.skills), providers = useStore((s) => s.providers);
  const conns = useStore((s) => s.connections), githubConn = conns[`github:${pid}`];
  const [pass, setPass] = useState(""), [pass2, setPass2] = useState(""), [tav, setTav] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <Page title={t("Settings")} sub={t("Workspace data syncs across devices when signed in; browser files and tools remain local to keep them private.")}>
      <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-7">
        <PersonalAccountCard />
        <Card>
          <h2 className="mb-1 font-semibold">{t("Appearance")}</h2>
          <Row label={t("Theme")}><Select value={st.theme} onChange={(e) => patchSettings({ theme: e.target.value as "dark" | "light" })} className="w-36"><option value="dark">{t("Dark")}</option><option value="light">{t("Light")}</option></Select></Row>
          <Row label={t("Language")} hint={t("Switches layout direction (RTL/LTR) too")}><Select value={st.lang} onChange={(e) => patchSettings({ lang: e.target.value as "en" | "fa" })} className="w-36"><option value="en">{t("English")}</option><option value="fa">فارسی</option></Select></Row>
          <Row label={t("Accent")}><div className="flex max-w-full flex-wrap gap-1">
            {ACCENTS.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={st.accent.toLowerCase() === c} onClick={() => patchSettings({ accent: c })} className="grid size-8 shrink-0 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"><span className={cn("size-6 rounded-full border-2", st.accent.toLowerCase() === c ? "border-fg" : "border-transparent")} style={{ background: c }} /></button>)}
            <input aria-label={t("Custom accent")} type="color" value={st.accent} onChange={(e) => patchSettings({ accent: e.target.value })} className="size-8 shrink-0 cursor-pointer rounded bg-transparent" />
          </div></Row>
          <Row label={t("Density")}><Select value={st.density} onChange={(e) => patchSettings({ density: e.target.value as "compact" | "comfortable" })} className="w-36"><option value="comfortable">{t("Comfortable")}</option><option value="compact">{t("Compact")}</option></Select></Row>
          <Row label={`${t("Font size")}: ${st.fontSize}px`}><input type="range" min={13} max={19} value={st.fontSize} onChange={(e) => patchSettings({ fontSize: Number(e.target.value) })} aria-label={t("Font size")} className="w-36 accent-[var(--accent)]" /></Row>
          <Row label={t("Reduce motion")}><Toggle on={st.reducedMotion} label={t("Reduce motion")} onChange={(v) => patchSettings({ reducedMotion: v })} /></Row>
        </Card>

        <Card>
          <h2 className="mb-1 font-semibold">{t("Token optimisation")}</h2>
          <Row label={t("Smart model routing")} hint={t("Choose the cheapest capable model per task when a message/agent has no fixed model")}><Toggle on={st.router.enabled} label={t("Smart routing")} onChange={(v) => patchSettings({ router: { ...st.router, enabled: v } })} /></Row>
          <Row label={t("Prefer cheaper tier")} hint={t("Routes simple work one tier lower")}><Toggle on={st.router.preferCheap} label={t("Prefer cheap")} onChange={(v) => patchSettings({ router: { ...st.router, preferCheap: v } })} /></Row>
          <Row label={t("Reuse identical results")} hint="15-minute cache for identical non-streaming calls (zero cost on hit)"><Toggle on={st.cacheResults} label={t("Cache")} onChange={(v) => patchSettings({ cacheResults: v })} /></Row>
          <Row label={t("LLM-refined summaries")} hint={t("Spends a few tokens on a cheap model to improve condensed history (off = free local summaries)")}><Toggle on={st.llmSummaries} label={t("LLM summaries")} onChange={(v) => patchSettings({ llmSummaries: v })} /></Row>
          <Row label={t("Max parallel agents (default)")}><Input type="number" min={1} max={20} value={st.maxParallelAgents} onChange={(e) => patchSettings({ maxParallelAgents: Math.max(1, Number(e.target.value)) })} className="w-20" /></Row>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold">Project: {project?.name}</h2>
          <Field label={t("Project name")}><Input value={project?.name ?? ""} onChange={(e) => updateProject(pid, { name: e.target.value })} /></Field>
          <Field label={t("Project instructions (sent to every agent and chat in this project)")}><Textarea rows={3} value={project?.instructions ?? ""} onChange={(e) => updateProject(pid, { instructions: e.target.value })} dir="auto" /></Field>
          <Field label={t("Project memory (one fact per line)")}><Textarea rows={3} value={project?.memory.join("\n") ?? ""} onChange={(e) => updateProject(pid, { memory: e.target.value.split("\n").filter(Boolean) })} dir="auto" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Project token budget (total)")}><Input type="number" value={project?.tokenBudget ?? ""} placeholder={t("No limit")} onChange={(e) => updateProject(pid, { tokenBudget: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            <Field label={t("Preferred providers (for auto-routing)")}><div className="flex flex-wrap gap-1.5">{Object.values(providers).map((p) => <button key={p.id} onClick={() => updateProject(pid, { preferredProviders: project?.preferredProviders.includes(p.id) ? project.preferredProviders.filter((x) => x !== p.id) : [...(project?.preferredProviders ?? []), p.id] })} className={cn("rounded-lg border px-2 py-1 text-xs", project?.preferredProviders.includes(p.id) ? "border-accent bg-accent/10 text-accent" : "border-line text-muted")}>{p.name}</button>)}{!Object.keys(providers).length && <span className="text-xs text-muted">{t("No providers")}</span>}</div></Field>
          </div>
          <div className="text-xs text-muted">{Object.keys(skills).length} skills available · attach them in Skills & Tools.</div>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold">{t("Custom mode")}</h2>
          <div className="grid gap-3 sm:grid-cols-2"><Field label={t("Name")}><Input value={st.customMode.name} onChange={(e) => patchSettings({ customMode: { ...st.customMode, name: e.target.value } })} /></Field><Field label={`Temperature ${st.customMode.temperature}`}><input type="range" min={0} max={1.5} step={0.05} className="w-full accent-[var(--accent)]" value={st.customMode.temperature} onChange={(e) => patchSettings({ customMode: { ...st.customMode, temperature: Number(e.target.value) } })} aria-label={t("Temperature")} /></Field></div>
          <Field label={t("System prompt for the Custom mode")}><Textarea rows={3} value={st.customMode.prompt} onChange={(e) => patchSettings({ customMode: { ...st.customMode, prompt: e.target.value } })} dir="auto" /></Field>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold">{t("Search, browser & GitHub")}</h2>
          <Row label={t("Web search provider")} hint={st.search.provider === "wikipedia" ? "Wikipedia only — keyless, CORS-friendly, limited coverage" : "Tavily — general web search (your key)"}><Select value={st.search.provider} onChange={(e) => patchSettings({ search: { ...st.search, provider: e.target.value as "wikipedia" | "tavily" } })} className="w-36"><option value="wikipedia">{t("Wikipedia")}</option><option value="tavily">{t("Tavily")}</option></Select></Row>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]"><Input type="password" dir="ltr" value={tav} onChange={(e) => setTav(e.target.value)} placeholder={secrets.tavily ? `Tavily key saved: ${maskKey(secrets.tavily)}` : "Tavily API key (tvly-…)"} aria-label={t("Tavily key")} /><Btn disabled={!tav} onClick={async () => { try { await saveSecret("tavily", tav.trim()); setTav(""); toast(vaultOpen ? "Saved to encrypted vault" : "Saved for this session", "ok"); } catch (e) { toast((e as Error).message, "error"); } }}>{t("Save")}</Btn></div>
          <Row label={t("Third-party page reader (r.jina.ai)")} hint={t("Opt-in. Lets agents read pages blocked by CORS — the URL is sent to Jina.")}><Toggle on={st.search.readerOptIn} label={t("Reader")} onChange={(v) => patchSettings({ search: { ...st.search, readerOptIn: v } })} /></Row>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-bg/50 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm">{t("GitHub")} {githubConn ? <Badge tone="ok">{t("connected")} @{githubConn.account}</Badge> : secrets.github || secrets[`provider:github:${pid}`] ? <Badge tone="warn">{t("stored — not verified")}</Badge> : <Badge>{t("not connected")}</Badge>}</div>
              <p className="text-[11px] text-muted">{t("Accounts are per project and verified against GitHub before they are stored. One click grants the exact permissions.")}</p>
            </div>
            <Btn v="primary" icon="link" onClick={() => patchSettings({ view: "connections" })}>{githubConn ? t("Manage") : t("Connect GitHub")}</Btn>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">{t("Privacy")} <Badge tone={vault.exists ? "ok" : "neutral"}>{vault.exists ? t("Encrypted vault") : t("Session only")}</Badge></h2>
          <p className="text-xs text-muted">{t("Browser storage")}: <b>{t(storageMode === "indexeddb" ? "IndexedDB" : storageMode === "localStorage" ? "localStorage fallback" : storageMode === "memory" ? "memory only (browser storage unavailable)" : "checking…")}</b></p>
          {storageMode === "memory" && <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">{t("This browser blocks persistent storage. Workspace data and encrypted keys will be lost when the page closes.")}</p>}
          {persistenceError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300"><span>{t("Could not save locally")}: {persistenceError}</span><Btn s="sm" v="ghost" onClick={() => void flushNow()}>{t("Retry save")}</Btn></div>}
          <Row label={t("Keep secrets after reload")} hint={t("On: encrypted with your passphrase and stored in browser storage. Off: memory only — closing the tab deletes every key.")}><Toggle on={!!st.persistSecrets || !vault.exists} label={t("Keep secrets after reload")} onChange={async (v) => { if (!v) { if (vault.exists) { try { await disableVault(); } catch (e) { toast((e as Error).message, "error"); } } else patchSettings({ persistSecrets: false }); } else patchSettings({ persistSecrets: true }); }} /></Row>
          <p className="text-xs text-muted">{t("Keeping secrets after reload is enabled by default as a preference. To actually save keys persistently, create a passphrase below; until then, keys stay in memory and disappear on reload. Your passphrase is never stored. Local encryption cannot protect against malicious scripts running in this page — keep the site origin clean.")}</p>
          {!vault.exists ? (
            <div className="grid gap-2 md:grid-cols-3"><Input type="password" placeholder={t("Passphrase")} value={pass} onChange={(e) => setPass(e.target.value)} aria-label={t("New passphrase")} /><Input type="password" placeholder={t("Repeat")} value={pass2} onChange={(e) => setPass2(e.target.value)} aria-label={t("Repeat passphrase")} /><Btn v="primary" icon="lock" disabled={pass.length < 8 || pass !== pass2} onClick={async () => { try { await enableVault(pass); setPass(""); setPass2(""); toast("Vault enabled — keys are now saved encrypted", "ok"); } catch (e) { toast((e as Error).message, "error"); } }}>{t("Enable vault (min 8 chars)")}</Btn></div>
          ) : <div className="flex flex-wrap gap-2"><Btn icon="lock" onClick={lockVault}>{t("Lock")}</Btn><Btn v="danger" onClick={() => { if (confirm("Remove the vault? Keys stay in memory until you close the tab.")) void disableVault().catch((e) => toast((e as Error).message, "error")); }}>{t("Disable vault")}</Btn></div>}
          <Btn v="danger" icon="trash" onClick={() => { if (confirm("Delete ALL API keys and tokens (memory and vault)?")) void deleteAllKeys().then(() => toast("All keys deleted", "ok")).catch((e) => toast((e as Error).message, "error")); }}>{t("Delete all keys")}</Btn>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold">{t("Data")}</h2>
          <p className="text-xs text-muted">{t("Exports never contain API keys, GitHub or search tokens. Sign in above to sync workspace collections and settings across devices; provider keys sync only when you explicitly use the encrypted account vault.")}</p>
          <div className="flex flex-wrap gap-2">
            <Btn icon="download" onClick={() => download(`aroman-workspace-${new Date().toISOString().slice(0, 10)}.json`, exportData())}>{t("Export workspace")}</Btn>
            <Btn icon="download" onClick={() => download(`aroman-project-${project?.name}.json`, exportData(pid))}>{t("Export this project")}</Btn>
            <Btn icon="upload" onClick={() => file.current?.click()}>{t("Import")}</Btn>
            <input ref={file} type="file" accept="application/json" className="sr-only" aria-label={t("Import file")} onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const n = importData(JSON.parse(await f.text())); toast(`Imported ${n} items`, "ok"); } catch (er) { toast((er as Error).message, "error"); } e.target.value = ""; }} />
            <Btn v="danger" icon="trash" onClick={() => confirm("Erase ALL local data (chats, agents, providers…)?") && void wipeEverything()}>{t("Erase everything")}</Btn>
          </div>
        </Card>

        <Card className="space-y-2 text-sm">
          <h2 className="font-semibold">{t("Honest limits of the browser runtime")}</h2>
          <ul className="list-disc space-y-1 ps-5 text-xs text-muted">
            <li><b>{t("CORS:")}</b>{t("Provider calls currently go directly to provider endpoints and require CORS. The backend gateway handles accounts and workspace services; server-side provider proxying is a separate deployment capability.")}</li>
            <li><b>{t("Browser automation (Chromium/CDP, screenshots, form filling):")}</b> <Badge tone="warn">{t("Unavailable")}</Badge>{t("— a web page cannot control tabs. Page reading works via fetch (CORS-limited) or the optional reader.")}</li>
            <li><b>{t("Sync:")}</b> {t("Workspace data syncs across devices when signed in; browser files and tools remain local to keep them private.")}</li>
            <li>{t("Token counts without provider usage data are estimates and are labelled as such.")}</li>
          </ul>
        </Card>
      </div>
    </Page>
  );
}
