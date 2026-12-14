import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { getState, patchSettings, useStore } from "../state/store";
import { createConversation } from "../state/actions";
import { Icon, useT } from "./kit";
import { cn } from "../utils/cn";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon?: string;
  keywords?: string;
  run: () => void;
}

const NAV: [string, string, string][] = [
  ["chat", "chat", "Chat"], ["agents", "bot", "Agents"], ["graph", "graph", "Agent Graph"], ["skills", "spark", "Skills library"],
  ["tools", "tool", "Tools"], ["catalog", "grid", "Tool catalog"], ["routing", "route", "Routing"], ["eval", "chart", "Evaluation"],
  ["repo", "git", "Repository"], ["research", "search", "Research"], ["media", "image", "Media"], ["providers", "plug", "Providers"],
  ["connections", "link", "Connections"], ["usage", "chart", "Usage"], ["settings", "settings", "Settings"],
];

/** Every destination, recent conversation and agent, in one searchable list. */
export function useCommands(): Command[] {
  const t = useT();
  const conversations = useStore((s) => s.conversations);
  const agents = useStore((s) => s.agents);
  const settings = useStore((s) => s.settings);
  const projects = useStore((s) => s.projects);

  return useMemo(() => {
    const out: Command[] = [];

    for (const [id, icon, label] of NAV) {
      out.push({ id: `view:${id}`, label: t(label), group: t("Go to"), icon, keywords: id, run: () => patchSettings({ view: id }) });
    }

    out.push(
      { id: "act:new-chat", label: t("New chat"), group: t("Actions"), icon: "plus", hint: "⌘⇧O", run: () => createConversation() },
      { id: "act:connect-github", label: t("Connect GitHub"), group: t("Actions"), icon: "link", keywords: "github token repo account connection", run: () => patchSettings({ view: "connections" }) },
      { id: "act:theme", label: settings.theme === "dark" ? t("Switch to light theme") : t("Switch to dark theme"), group: t("Actions"), icon: "sun", run: () => patchSettings({ theme: settings.theme === "dark" ? "light" : "dark" }) },
      { id: "act:lang", label: settings.lang === "en" ? "تغییر به فارسی" : "Switch to English", group: t("Actions"), icon: "globe", run: () => patchSettings({ lang: settings.lang === "en" ? "fa" : "en" }) },
      { id: "act:sidebar", label: settings.leftOpen ? t("Hide sidebar") : t("Show sidebar"), group: t("Actions"), icon: "panelL", hint: "⌘B", run: () => patchSettings({ leftOpen: !settings.leftOpen }) },
      { id: "act:fonts", label: `${t("Font size")} ${settings.fontSize > 15 ? "−" : "+"}`, group: t("Actions"), icon: "settings", run: () => patchSettings({ fontSize: Math.min(22, Math.max(12, settings.fontSize + (settings.fontSize > 15 ? -1 : 1))) }) },
    );

    for (const c of Object.values(conversations).filter((x) => x.projectId === settings.activeProjectId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40)) {
      out.push({
        id: `conv:${c.id}`, label: c.title, hint: `${c.messages.length} msg`, group: t("Recent chats"), icon: "chat", keywords: c.title,
        run: () => patchSettings({ activeConversationId: c.id, view: "chat" }),
      });
    }
    for (const a of Object.values(agents).filter((x) => x.projectId === settings.activeProjectId).slice(0, 40)) {
      out.push({
        id: `agent:${a.id}`, label: a.name, hint: a.role, group: t("Agents"), icon: "bot", keywords: `${a.name} ${a.role}`,
        run: () => patchSettings({ view: "agents" }),
      });
    }
    for (const p of Object.values(projects)) {
      out.push({
        id: `proj:${p.id}`, label: p.name, hint: t("Project"), group: t("Projects"), icon: "folder", keywords: p.name,
        run: () => patchSettings({ activeProjectId: p.id, activeConversationId: undefined }),
      });
    }
    return out;
  }, [t, conversations, agents, projects, settings.activeProjectId, settings.theme, settings.lang, settings.leftOpen, settings.fontSize]);
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const commands = useCommands();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // Treat the palette as a real modal: take focus when opened, keep keyboard
  // navigation inside it, and return focus to the control that opened it.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    search.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [open]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) {
      // show the most useful slice before a query is typed
      const first = commands.filter((c) => c.group === t("Go to") || c.group === t("Recent chats")).slice(0, 14);
      return first;
    }
    const rank = (c: Command) => {
      const label = c.label.toLowerCase();
      const hay = `${label} ${c.group.toLowerCase()} ${(c.keywords ?? "").toLowerCase()}`;
      if (label.startsWith(needle)) return 4;
      if (label.includes(needle)) return 3;
      if (hay.includes(needle)) return 2;
      // fuzzy: all query characters appear in order
      let p = 0;
      for (const ch of needle) { p = hay.indexOf(ch, p); if (p < 0) return 0; p++; }
      return 1;
    };
    return commands
      .map((c) => ({ c, r: rank(c) }))
      .filter((x) => x.r > 0)
      .sort((a, b) => b.r - a.r)
      .slice(0, 40)
      .map((x) => x.c);
  }, [commands, q, t]);

  useEffect(() => { if (!open) { setQ(""); setI(0); } }, [open]);
  useEffect(() => { setI(0); }, [q]);

  if (!open) return null;

  const run = (c?: Command) => {
    if (!c) return;
    onClose();
    // defer so the palette closes before navigation moves focus
    setTimeout(() => c.run(), 0);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (q) setQ("");
      else onClose();
    } else if (e.key === "ArrowDown") { e.preventDefault(); setI((n) => (list.length ? Math.min(list.length - 1, n + 1) : 0)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((n) => Math.max(0, n - 1)); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "Home" && list.length) { e.preventDefault(); setI(0); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "End" && list.length) { e.preventDefault(); setI(list.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); run(list[i]); }
    else if (e.key === "Tab") {
      const focusable = [...(box.current?.querySelectorAll<HTMLElement>('input:not([disabled]),button:not([disabled]):not([tabindex="-1"])') ?? [])];
      const first = focusable[0], last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  };

  let group = "";
  return (
    <div className="fixed inset-0 z-[65] flex items-start justify-center bg-black/55 p-3 pt-[max(2.5rem,10vh)] backdrop-blur-sm sm:p-6 sm:pt-[12vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={t("Command palette")}>
      <div ref={box} onKeyDown={onKey}
        className="dialog-in flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_24px_64px_-16px_rgba(0,0,0,.55)]">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Icon n="search" className="size-4 shrink-0 text-muted" />
          <input
            ref={search} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search commands")}
            role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="true"
            aria-controls="command-palette-results" aria-activedescendant={list[i] ? `command-option-${i}` : undefined}
            placeholder={t("Search views, chats, agents, actions…")}
            className="h-12 w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-muted/70"
          />
          <kbd className="hidden shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-muted sm:block">{t("ESC")}</kbd>
        </div>
        {list.length === 0 && (
          <div role="status" className="px-3 py-8 text-center text-sm text-muted">{t("Nothing matches")} “{q}”</div>
        )}
        <div id="command-palette-results" role="listbox" aria-label={t("Search commands")} className="max-h-[min(58vh,25rem)] overflow-y-auto p-1.5">
          {list.map((c, n) => {
            const head = c.group !== group ? c.group : "";
            group = c.group;
            return (
              <Fragment key={c.id}>
                {head && <div role="presentation" className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted">{head}</div>}
                <button id={`command-option-${n}`} type="button" role="option" aria-selected={n === i} tabIndex={-1}
                  onMouseEnter={() => setI(n)} onClick={() => run(c)}
                  className={cn("relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm transition", n === i ? "bg-accent/10 font-medium text-fg" : "text-muted hover:bg-panel2")}>
                  {c.icon && <Icon n={c.icon} className={cn("size-4 shrink-0", n === i ? "text-accent" : "opacity-70")} />}
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="shrink-0 text-[11px] text-muted">{c.hint}</span>}
                </button>
              </Fragment>
            );
          })}
        </div>
        <div className="flex items-center justify-between border-t border-line px-3.5 py-2 text-[11px] text-muted">
          <span>↑↓ {t("to move")} · ↵ {t("to run")}</span>
          <span>{list.length} {t("results")}</span>
        </div>
      </div>
    </div>
  );
}

/** ⌘K / Ctrl-K anywhere, plus "/" when no field has focus. */
export function usePaletteHotkey(onOpen: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" || Boolean(el?.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); onOpen(); return; }
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); onOpen(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);
}

/** Exposed for the sidebar button so the palette can be opened with a tap. */
export const openPalette = () => window.dispatchEvent(new CustomEvent("nexus:palette"));
export const onPaletteRequest = (fn: () => void) => {
  const h = () => fn();
  window.addEventListener("nexus:palette", h);
  return () => window.removeEventListener("nexus:palette", h);
};

/** Cheap "is the store still busy writing" signal for the sidebar footer. */
export const storeSnapshot = () => getState();
