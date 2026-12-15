import { useEffect, useRef, useState, type ReactNode } from "react";
import { bindEngine, boot, patchSettings, useStore } from "./state/store";
import { dirOf } from "./core/i18n";
import { Sidebar } from "./ui/Sidebar";
import { RightPanel } from "./ui/RightPanel";
import { ApprovalHost, Toast, VaultGate } from "./ui/Overlays";
import { Icon, IconBtn, useT } from "./ui/kit";
import { ChatView } from "./views/ChatView";
import { ProvidersView } from "./views/ProvidersView";
import { AgentsView } from "./views/AgentsView";
import { GraphView } from "./views/GraphView";
import { SkillsToolsView } from "./views/SkillsToolsView";
import { SkillsView } from "./views/SkillsView";
import { CatalogView } from "./views/CatalogView";
import { RoutingView } from "./views/RoutingView";
import { EvalView } from "./views/EvalView";
import { RepoView } from "./views/RepoView";
import { ConnectionsView } from "./views/ConnectionsView";
import { ResearchView } from "./views/ResearchView";
import { MediaView } from "./views/MediaView";
import { UsageView } from "./views/UsageView";
import { SettingsView } from "./views/SettingsView";
import { createConversation, undoLast } from "./state/actions";
import { CommandPalette, usePaletteHotkey, onPaletteRequest } from "./ui/CommandPalette";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { InstrumentStrip } from "./ui/InstrumentStrip";
import { ActivitySpider } from "./ui/ActivitySpider";
import { CommanderView } from "./views/CommanderView";
import { AnonymousWorkspaceSync, accountSessionEventName, backendUrlEventName } from "./state/AnonymousWorkspaceSync";
import { resumeBackgroundRuns } from "./state/backgroundExecution";

bindEngine();

function Resizer({ side, value, min, max, onDrag }: { side: "left" | "right"; value: number; min: number; max: number; onDrag: (dx: number) => void }) {
  const rtl = document.documentElement.dir === "rtl";
  const direction = (side === "left" ? 1 : -1) * (rtl ? -1 : 1);
  return (
    <div role="separator" aria-orientation="vertical" aria-label={`Resize ${side} panel`} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} tabIndex={0}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") onDrag(-16 * direction); if (e.key === "ArrowRight") onDrag(16 * direction); }}
      onPointerDown={(e) => {
        e.preventDefault();
        let x = e.clientX;
        const mv = (ev: PointerEvent) => { onDrag((ev.clientX - x) * direction); x = ev.clientX; };
        const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
        window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
      }}
      className="group relative z-10 hidden w-px shrink-0 cursor-col-resize bg-line lg:block"><span className="absolute inset-y-0 -inset-x-1 transition group-hover:bg-accent/40" /></div>
  );
}

function View({ id }: { id: string }): ReactNode {
  switch (id) {
    case "providers": return <ProvidersView />;
    case "agents": return <AgentsView />;
    case "graph": return <GraphView />;
    case "skills": return <SkillsView />;
    case "tools": return <SkillsToolsView />;
    case "catalog": return <CatalogView />;
    case "routing": return <RoutingView />;
    case "eval": return <EvalView />;
    case "repo": return <RepoView />;
    case "connections": return <ConnectionsView />;
    case "research": return <ResearchView />;
    case "media": return <MediaView />;
    case "usage": return <UsageView />;
    case "commander": return <CommanderView />;
    case "settings": return <SettingsView />;
    default: return <ChatView />;
  }
}

/** Shown when IndexedDB itself fails: the splash would otherwise hang forever. */
function BootFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="grid h-full place-items-center overflow-y-auto bg-bg p-5 text-fg">
      <div className="w-full max-w-lg space-y-4 rounded-2xl border border-line bg-panel p-6">
        <div className="text-lg font-semibold">{t("The workspace could not be opened")}</div>
        <p className="text-sm text-muted">{t("This browser refused access to local storage. Private windows and blocked site data both cause this; your existing data is not deleted.")}</p>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg/60 p-3 text-[11px] text-red-400" dir="ltr">{message}</pre>
        <button className="w-full rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white" onClick={onRetry}>{t("Try again")}</button>
      </div>
    </div>
  );
}

function Workspace() {
  const t = useT();
  const ready = useStore((s) => s.ready);
  const bootError = useStore((s) => s.bootError);
  const st = useStore((s) => s.settings);
  const [drawer, setDrawer] = useState<null | "left" | "right">(null);
  const [palette, setPalette] = useState(false);
  usePaletteHotkey(() => setPalette(true));
  useEffect(() => onPaletteRequest(() => setPalette(true)), []);
  useEffect(() => {
    if (!drawer) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = document.querySelector<HTMLElement>("[data-mobile-drawer]");
    const focusable = () => [...(panel?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex=\"-1\"])') ?? [])].filter((el) => !el.hidden && el.getAttribute("aria-hidden") !== "true");
    focusable()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setDrawer(null); return; }
      if (e.key !== "Tab") return;
      const items = focusable();
      if (!items.length) { e.preventDefault(); panel?.focus(); return; }
      if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0].focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [drawer]);
  const [vw, setVw] = useState(typeof window !== "undefined" ? window.innerWidth : 1280);
  const wide = vw >= 1280;
  const started = useRef(false);

  useEffect(() => { if (!started.current) { started.current = true; void boot(); } }, []);
  useEffect(() => {
    if (!ready) return;
    const reconnect = () => resumeBackgroundRuns();
    reconnect();
    window.addEventListener(accountSessionEventName, reconnect);
    window.addEventListener(backendUrlEventName, reconnect);
    return () => {
      window.removeEventListener(accountSessionEventName, reconnect);
      window.removeEventListener(backendUrlEventName, reconnect);
    };
  }, [ready]);
  useEffect(() => {
    const r = document.documentElement;
    r.dataset.theme = st.theme; r.lang = st.lang; r.dir = dirOf(st.lang); r.dataset.density = st.density; r.dataset.reduced = st.reducedMotion ? "1" : "0";
    r.style.setProperty("--accent", st.accent); r.style.fontSize = st.fontSize + "px";
    // Mirror the language so the inline head script can apply it before the
    // first paint on the next visit — no LTR/English flash for Persian users.
    try { localStorage.setItem("aroman.lang", st.lang); } catch { /* private mode: best effort */ }
  }, [st.theme, st.lang, st.density, st.accent, st.fontSize, st.reducedMotion]);
  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    window.addEventListener("resize", on);
    const key = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" || Boolean(el?.isContentEditable);
      if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); patchSettings({ leftOpen: !st.leftOpen }); }
      if (mod && e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); createConversation(); }
      // graph edits have their own history; this only covers whole-item deletes
      if (mod && !e.shiftKey && e.key.toLowerCase() === "z" && !typing && st.view !== "graph") { e.preventDefault(); undoLast(); }
      if (mod && e.key.toLowerCase() === "e") { e.preventDefault(); patchSettings({ rightOpen: !st.rightOpen }); }
      if (e.key === "?" && !typing && !mod) { e.preventDefault(); patchSettings({ view: "settings" }); }
    };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("keydown", key); };
  }, [st.leftOpen, st.rightOpen, st.view]);

  if (bootError) return <BootFailure message={bootError} onRetry={() => { window.location.reload(); }} />;
  if (!ready) return <div className="grid h-full place-items-center text-muted"><Icon n="spark" className="size-8 animate-pulse text-accent" /></div>;
  const desktop = vw >= 1024;
  const viewTitle = t(({ chat: "Chat", agents: "Agents", graph: "Agent Graph", skills: "Skills library", tools: "Tools", catalog: "Tool catalog", routing: "Routing", eval: "Evaluation", repo: "Repository", connections: "Connections", research: "Research", media: "Media", usage: "Usage", commander: "COMMANDER", providers: "Providers", settings: "Settings" } as Record<string, string>)[st.view] ?? "Chat");
  const showRight = st.view === "chat" && st.rightOpen && wide;

  return (
    <div className="relative isolate flex h-full overflow-hidden bg-bg text-fg">
      <div className="ambient" aria-hidden="true" />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[80] focus:m-2 focus:rounded focus:bg-accent focus:px-3 focus:py-1 focus:text-white">{t("Skip to content")}</a>
      {desktop && st.leftOpen && <aside style={{ width: st.leftW }} className="hidden shrink-0 lg:block"><Sidebar /></aside>}
      {desktop && st.leftOpen && <Resizer side="left" value={st.leftW} min={220} max={420} onDrag={(dx) => patchSettings({ leftW: Math.max(220, Math.min(420, st.leftW + dx)) })} />}
      {drawer === "left" && (
        <div className="fixed inset-0 z-40 lg:hidden"><button type="button" aria-label={t("Close")} className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-[2px]" onClick={() => setDrawer(null)} /><aside data-mobile-drawer tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Main")} className="fade-up absolute inset-y-0 start-0 w-[84vw] max-w-xs border-e border-line shadow-2xl"><Sidebar onNavigate={() => setDrawer(null)} /></aside></div>
      )}
      <main id="main" className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line/80 bg-panel/85 px-2 pt-[env(safe-area-inset-top)] shadow-sm shadow-black/[0.03] backdrop-blur-xl lg:hidden" style={{ height: "calc(3rem + env(safe-area-inset-top))" }}>
          <IconBtn n="menu" label={t("Open menu")} onClick={() => setDrawer("left")} />
          <div data-testid="app-header-title" className="min-w-0 flex-1 truncate px-1 text-center text-sm font-semibold tracking-tight">{viewTitle}</div>
          <IconBtn n="search" label={t("Search (Ctrl+K)")} onClick={() => setPalette(true)} />
          {st.view === "chat" && <IconBtn n="layers" label={t("Context panel")} onClick={() => setDrawer("right")} />}
        </header>
        <header className="hidden h-14 shrink-0 items-center gap-2 border-b border-line/80 bg-panel/85 px-4 shadow-sm shadow-black/[0.03] backdrop-blur-xl lg:flex">
          <IconBtn n="panelL" label={t("Toggle sidebar (Ctrl+B)")} active={st.leftOpen} onClick={() => patchSettings({ leftOpen: !st.leftOpen })} />
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <h2 data-testid="app-header-title" className="min-w-0 truncate text-sm font-semibold tracking-tight">{viewTitle}</h2>
            <div className="ms-auto flex min-w-0 flex-1 justify-end">
              <button onClick={() => setPalette(true)}
                className="group flex h-8 w-full max-w-md items-center gap-2 rounded-lg border border-line bg-bg/70 px-2.5 text-xs text-muted shadow-sm shadow-black/5 transition hover:border-accent/40 hover:bg-panel2 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40">
                <Icon n="search" className="size-3.5" />
                <span className="flex-1 truncate text-start">{t("Search or jump to…")}</span>
                <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] font-medium text-muted">Ctrl K</kbd>
              </button>
            </div>
          </div>
          {st.view === "chat" && <IconBtn n="panelR" label={t("Toggle context panel")} active={st.rightOpen} onClick={() => patchSettings({ rightOpen: !st.rightOpen })} />}
        </header>
        <div className="min-h-0 flex-1"><View id={st.view} /></div>
        <InstrumentStrip />
      </main>
      {showRight && <Resizer side="right" value={st.rightW} min={260} max={520} onDrag={(dx) => patchSettings({ rightW: Math.max(260, Math.min(520, st.rightW + dx)) })} />}
      {showRight && <aside style={{ width: st.rightW }} className="hidden shrink-0 lg:block"><RightPanel /></aside>}
      {drawer === "right" && (
        <div className="fixed inset-0 z-40"><button type="button" aria-label={t("Close")} className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-[2px]" onClick={() => setDrawer(null)} /><aside data-mobile-drawer tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Context panel")} className="fade-up absolute inset-y-0 end-0 w-[88vw] max-w-sm border-s border-line shadow-2xl"><RightPanel /></aside></div>
      )}
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      {st.view === "graph" && <ActivitySpider />}
      <AnonymousWorkspaceSync />
      <ApprovalHost /><VaultGate /><Toast />
    </div>
  );
}

/** Root: a render error anywhere in the workspace must not leave a blank page. */
export default function App() {
  const t = useT();
  return (
    <ErrorBoundary labels={{
      title: t("Something broke in this view"),
      body: t("Your workspace and keys are untouched — nothing was lost. Reload to continue."),
      reload: t("Reload"),
      details: t("Error details"),
    }}>
      <Workspace />
    </ErrorBoundary>
  );
}
