import { useMemo, useState } from "react";
import { patchSettings, useStore } from "../state/store";
import { createConversation, createProject, deleteConversation, undoLast } from "../state/actions";
import { toast } from "../state/store";
import { Icon, IconBtn, Input, useT } from "./kit";
import { openPalette } from "./CommandPalette";
import { cn } from "../utils/cn";
import { seededName } from "../core/i18n";

/** Grouped navigation: scannable sections instead of one flat list of 15. */
const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [["chat", "chat", "Chat"], ["agents", "bot", "Agents"], ["graph", "graph", "Agent Graph"]] as const,
  },
  {
    label: "Studio",
    items: [
      ["skills", "spark", "Skills library"], ["tools", "tool", "Tools"], ["catalog", "grid", "Tool catalog"],
      ["routing", "route", "Routing"], ["eval", "chart", "Evaluation"],
    ] as const,
  },
  {
    label: "Data",
    items: [["repo", "git", "Repository"], ["research", "search", "Research"], ["media", "image", "Media"]] as const,
  },
  {
    label: "System",
    items: [
      ["commander", "spark", "COMMANDER"], ["providers", "plug", "Providers"], ["connections", "link", "Connections"],
      ["usage", "chart", "Usage"], ["settings", "settings", "Settings"],
    ] as const,
  },
] as const;

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT();
  const st = useStore((s) => s.settings);
  const view = useStore((s) => s.settings.view), pid = useStore((s) => s.settings.activeProjectId), cid = useStore((s) => s.settings.activeConversationId);
  const projects = useStore((s) => s.projects), conversations = useStore((s) => s.conversations), agents = useStore((s) => s.agents), busy = useStore((s) => s.busy);
  const [q, setQ] = useState(""), [pOpen, setPOpen] = useState(false), [adding, setAdding] = useState("");
  const convs = useMemo(() => Object.values(conversations).filter((c) => c.projectId === pid && (!q || c.title.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt).slice(0, 80), [conversations, pid, q]);
  const agentCount = useMemo(() => Object.values(agents).filter((a) => a.projectId === pid).length, [agents, pid]);
  const proj = projects[pid];
  const go = (v: string) => { patchSettings({ view: v }); onNavigate?.(); };
  return (
    <div className="sidebar-surface flex h-full min-h-0 flex-col">
      <div className="shrink-0 p-3.5">
        <div className="mb-3.5 flex items-center gap-2.5 px-1">
          <div className="grid size-9 place-items-center rounded-2xl bg-gradient-to-br from-accent via-accent to-sky-500 text-white shadow-lg shadow-accent/25 ring-1 ring-white/15"><Icon n="spark" className="size-[17px]" /></div>
          <div className="text-base font-semibold tracking-tight">Aroman</div>
          <span className="ms-auto rounded-full border border-line bg-panel2 px-2 py-0.5 text-[10px] font-medium text-muted">{t("local-first")}</span>
        </div>
        {/* the language switch belongs where every session sees it, not three
            clicks deep in settings — and it is the first thing a Persian user
            looks for on a fresh install */}
        <button onClick={() => patchSettings({ lang: st.lang === "fa" ? "en" : "fa" })} title={t("Switch language")}
          aria-label={t("Switch language")}
          className="mb-2 flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel2 text-[11px] font-medium text-muted transition hover:border-accent/40 hover:text-fg">
          <Icon n="globe" className="size-3.5" />{st.lang === "fa" ? "English" : "فارسی"}
        </button>
        <button onClick={() => setPOpen(!pOpen)} aria-expanded={pOpen} className="flex w-full items-center gap-2 rounded-xl border border-line bg-panel2 px-2.5 py-2 text-start text-sm transition hover:bg-line">
          <span className="size-2.5 rounded-full" style={{ background: proj?.color }} /><span className="min-w-0 flex-1 truncate font-medium">{proj ? seededName(st.lang, proj.name) : undefined}</span><Icon n="down" className={cn("size-3.5 text-muted transition", pOpen && "rotate-180")} />
        </button>
        {pOpen && (
          <div className="fade-up mt-1.5 space-y-0.5 rounded-xl border border-line bg-bg/60 p-1.5">
            {Object.values(projects).sort((a, b) => a.createdAt - b.createdAt).map((p) => (
              <button key={p.id} onClick={() => { patchSettings({ activeProjectId: p.id, activeConversationId: undefined }); setPOpen(false); }} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-panel2", p.id === pid && "bg-accent/10")}>
                <span className="size-2 rounded-full" style={{ background: p.color }} />{seededName(st.lang, p.name)}
              </button>
            ))}
            <form className="flex gap-1 pt-1" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) { createProject(adding.trim()); setAdding(""); setPOpen(false); } }}>
              <Input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={t("New project")} className="h-8 min-w-0 flex-1 text-xs" />
              <IconBtn n="plus" label={t("New project")} type="submit" />
            </form>
          </div>
        )}
        <button onClick={() => { createConversation(); onNavigate?.(); }} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-medium text-white shadow-sm transition hover:brightness-110 active:scale-[.99]"><Icon n="plus" />{t("New chat")}</button>
      </div>
      <div className="shrink-0 px-2">
        <button onClick={openPalette}
          className="flex h-8 w-full items-center gap-2 rounded-lg border border-line bg-panel2 px-2.5 text-start text-xs text-muted transition hover:border-accent/40 hover:text-fg hover:shadow-sm hover:shadow-black/10">
          <Icon n="search" className="size-3.5" /><span className="flex-1 truncate">{t("Search or jump to…")}</span>
          <kbd className="hidden rounded border border-line bg-bg px-1 py-0.5 text-[10px] font-medium sm:block">Ctrl K</kbd>
        </button>
      </div>
      {/* one scroll area for nav + recent chats: short screens scroll instead of squeezing */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <nav aria-label={t("Main")} className="space-y-0.5 pt-1">
          {NAV_GROUPS.map((g, gi) => (
            <div key={g.label} className="mb-0.5">
              <div className={cn("px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted/70", gi === 0 ? "pt-1" : "pt-3.5")}>{t(g.label)}</div>
              {g.items.map(([id, icon, label]) => {
                const on = view === id;
                return (
                  <button key={id} onClick={() => go(id)} aria-current={on ? "page" : undefined}
                    className={cn("dens relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition", on ? "bg-accent/10 font-medium text-accent" : "text-muted hover:bg-panel2 hover:text-fg")}>
                    {on && <span aria-hidden className="absolute inset-y-1.5 start-0 w-[3px] rounded-full bg-accent shadow-sm shadow-accent/60" />}
                    <Icon n={icon} className="size-[15px]" />{t(label)}
                    {id === "agents" && agentCount > 0 && <span className="ms-auto rounded-full bg-panel2 px-1.5 text-[10px] text-muted">{agentCount}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="mt-3 border-t border-line/60 px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-widest text-muted/70">{t("Recent chats")}</div>
        <div className="px-0.5 pt-1.5"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search")} className="h-8 text-xs" aria-label={t("Search chats")} /></div>
        <div className="mt-1.5 space-y-0.5">
        {convs.length === 0 && <div className="px-3 py-4 text-center text-xs text-muted">{t("No conversations yet")}</div>}
        {convs.map((c) => (
          <div key={c.id} className={cn("group relative flex items-center rounded-lg transition", cid === c.id && view === "chat" ? "bg-panel2" : "hover:bg-panel2/70")}>
            {cid === c.id && view === "chat" && <span aria-hidden className="absolute inset-y-1.5 start-0 w-[3px] rounded-full bg-accent" />}
            <button onClick={() => { patchSettings({ activeConversationId: c.id, view: "chat" }); onNavigate?.(); }} className="dens flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-start text-[13px]">
              {busy[c.id] ? <span className="size-2 shrink-0 animate-pulse rounded-full bg-accent" /> : <Icon n="chat" className="size-3.5 shrink-0 text-muted" />}
              <span className="truncate">{c.title}</span>
            </button>
            <button aria-label={t("Delete conversation")} onClick={() => deleteConversation(c.id)} className="me-1 hidden size-6 place-items-center rounded text-muted hover:bg-line hover:text-red-400 group-hover:grid"><Icon n="trash" className="size-3.5" /></button>
          </div>
        ))}
        </div>
      </div>
      <div className="shrink-0 border-t border-line/70 px-1 py-1">
        <button onClick={() => { if (!undoLast()) toast(t("Nothing to undo"), "info"); }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] text-muted transition hover:bg-panel2 hover:text-fg">
          <Icon n="undo" className="size-3.5" />{t("Undo last delete")}<kbd className="ms-auto rounded border border-line px-1 py-0.5 text-[10px] font-medium">Ctrl Z</kbd>
        </button>
      </div>
    </div>
  );
}
