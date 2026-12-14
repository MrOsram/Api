import { cloneElement, isValidElement, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes, type ReactNode } from "react";
import { cn } from "../utils/cn";
import { useStore } from "../state/store";
import { localeOf, tp, translate } from "../core/i18n";

export function useT() {
  const lang = useStore((s) => s.settings.lang);
  return (k: string) => translate(lang, k);
}

/** Template-aware twin of `useT`, for strings that carry `{count}`-style slots. */
export function useTP() {
  const lang = useStore((s) => s.settings.lang);
  return (k: string, values: Record<string, string | number>) => tp(lang, k, values);
}

/** BCP-47 locale for Persian/Latin digits in dates, times and numbers. */
export function useLocale() {
  return localeOf(useStore((s) => s.settings.lang));
}

const P: Record<string, string> = {
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  bot: "M12 8V4H8 M4 8h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M2 14h2 M20 14h2 M15 13v2 M9 13v2",
  graph: "M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M9 6h5a4 4 0 0 1 4 4v5",
  plug: "M12 22v-5 M9 8V2 M15 8V2 M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z",
  search: "M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.3-4.3",
  git: "M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9",
  image: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21",
  spark: "M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z M19 3v4 M21 5h-4",
  chart: "M3 3v18h18 M7 14l4-4 3 3 5-6",
  settings: "M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6",
  plus: "M12 5v14 M5 12h14", minus: "M5 12h14", send: "M22 2L11 13 M22 2l-7 20-4-9-9-4z", stop: "M6 6h12v12H6z",
  clip: "M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
  x: "M18 6L6 18 M6 6l12 12", check: "M20 6L9 17l-5-5", trash: "M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1", edit: "M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z", refresh: "M21 12a9 9 0 1 1-3-6.7L21 8 M21 3v5h-5",
  down: "M6 9l6 6 6-6", right: "M9 6l6 6-6 6", up: "M6 15l6-6 6 6", panelL: "M3 4h18v16H3z M9 4v16", panelR: "M3 4h18v16H3z M15 4v16",
  folder: "M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", lock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4", unlock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 7.5-2",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z", globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18",
  play: "M6 4l14 8-14 8z", download: "M12 3v12 M7 10l5 5 5-5 M4 21h16", upload: "M12 15V3 M7 8l5-5 5 5 M4 21h16", zap: "M13 2L3 14h8l-1 8 10-12h-8z",
  brain: "M9 3a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3V3z M15 3a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3V3z",
  alert: "M12 3L2 21h20z M12 10v4 M12 17h.01", info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v5 M12 8h.01",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", file: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6",
  code: "M16 18l6-6-6-6 M8 6l-6 6 6 6", link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1 M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  menu: "M3 6h18 M3 12h18 M3 18h18", layers: "M12 2l10 5-10 5L2 7z M2 12l10 5 10-5 M2 17l10 5 10-5", video: "M3 6h12v12H3z M15 10l6-3v10l-6-3", cloud: "M20 16.2A4.3 4.3 0 0 0 19 7.7a6 6 0 0 0-11.6-1.5A4.5 4.5 0 0 0 7 15h2 M12 12v9 M8.5 17.5 12 21l3.5-3.5",
  key: "M15.5 7.5l3 3L22 7l-3-3 M11 11a5 5 0 1 0-7.07 7.07A5 5 0 0 0 11 11z M15.5 7.5L11 12", shield: "M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z",
  undo: "M3 7v6h6 M3 13a9 9 0 1 0 3-7", redo: "M21 7v6h-6 M21 13a9 9 0 1 1-3-7", group: "M3 3h8v8H3z M13 13h8v8h-8z", tool: "M14.7 6.3a4 4 0 0 0 5 5L11 20a2 2 0 0 1-3-3l8.7-8.7 M14.7 6.3L17 4",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z", route: "M6 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M9 16h4a3 3 0 0 0 3-3V9",
  mic: "M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z M19 10v1a7 7 0 0 1-14 0v-1 M12 18v4", branch: "M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9c0 6-12 3-12 6",
};
export function Icon({ n, className = "size-4", sw = 1.8 }: { n: string; className?: string; sw?: number }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" className={cn("shrink-0", className)} aria-hidden="true"><path d={P[n] ?? P.info} /></svg>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { v?: "primary" | "ghost" | "soft" | "danger" | "outline"; s?: "sm" | "md" | "lg"; icon?: string };
export function Btn({ v = "soft", s = "md", icon, className, children, ...p }: BtnProps) {
  const base = "inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-all duration-150 active:scale-[.985] disabled:translate-y-0 disabled:opacity-45 disabled:active:scale-100 select-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";
  const sizes = { sm: "h-8 px-3 text-xs", md: "h-9 px-4 text-sm", lg: "h-11 px-5 text-sm" }[s];
  const vs = {
    primary: "bg-accent text-white shadow-md shadow-accent/20 ring-1 ring-white/10 hover:-translate-y-px hover:brightness-110 hover:shadow-lg hover:shadow-accent/25",
    ghost: "text-muted hover:bg-panel2 hover:text-fg focus-visible:ring-accent/40",
    soft: "border border-line/90 bg-panel2 text-fg shadow-sm shadow-black/5 hover:-translate-y-px hover:border-accent/25 hover:bg-panel hover:shadow-md",
    danger: "border border-red-500/25 bg-red-500/10 text-red-400 hover:-translate-y-px hover:bg-red-500/15",
    outline: "border border-line bg-transparent text-fg hover:-translate-y-px hover:border-accent/30 hover:bg-panel2 hover:shadow-sm",
  }[v];
  return <button type="button" className={cn(base, sizes, "max-sm:min-h-9", vs, className)} {...p}>{icon && <Icon n={icon} className="size-3.5" />}{children}</button>;
}
export function IconBtn({ n, label, className, active, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { n: string; label: string; active?: boolean }) {
  return <button type="button" aria-label={label} title={label} className={cn("grid size-8 place-items-center rounded-lg text-muted transition hover:bg-panel2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40 max-sm:size-10", active && "bg-panel2 text-fg", className)} {...p}><Icon n={n} /></button>;
}

const field = "w-full min-w-0 max-w-full rounded-xl border border-line bg-panel/70 px-3 text-sm text-fg shadow-sm shadow-black/[0.02] placeholder:text-muted/65 outline-none transition-all duration-150 hover:border-line/80 focus:border-accent focus:bg-panel focus:ring-4 focus:ring-accent/10";
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cn(field, "h-9", className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cn(field, "py-2 leading-relaxed", className)} {...p} />;
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cn(field, "h-9 pe-8", className)} {...p}>{children}</select>;

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  // Most fields pass one control directly. Give it a real programmatic label;
  // keep complex button groups named as a group instead of wrapping buttons in <label>.
  const control = isValidElement(children)
    ? cloneElement(children as React.ReactElement<{ id?: string; "aria-describedby"?: string }>, {
      id,
      ...(hint ? { "aria-describedby": `${id}-hint` } : {}),
    })
    : children;
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <label htmlFor={id} id={`${id}-label`} className="block break-words text-[12px] font-semibold text-fg/80">{label}</label>
      <div role="group" aria-labelledby={`${id}-label`} className="min-w-0">{control}</div>
      {hint && <p id={`${id}-hint`} className="text-[11px] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
      <span className={cn("relative block h-5 w-9 rounded-full border transition", on ? "border-accent/40 bg-accent shadow-sm shadow-accent/30" : "border-line bg-panel2")}>
        <span className={cn("absolute top-0.5 size-3.5 rounded-full bg-white shadow-md transition-all", on ? "start-[1.125rem]" : "start-0.5")} />
      </span>
    </button>
  );
}
export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"><div className="min-w-0 flex-1"><div className="text-sm">{label}</div>{hint && <div className="text-xs text-muted">{hint}</div>}</div><div className="shrink-0">{children}</div></div>;
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "ok" | "warn" | "err" | "accent" | "info"; className?: string }) {
  const t = { neutral: "bg-panel2 text-muted border-line", ok: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25", warn: "bg-amber-500/10 text-amber-400 border-amber-500/25", err: "bg-red-500/10 text-red-400 border-red-500/25", accent: "bg-accent/10 text-accent border-accent/25", info: "bg-sky-500/10 text-sky-400 border-sky-500/25" }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-none", t, className)}>{children}</span>;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const node = ref.current;
    node?.querySelector<HTMLElement>("input,textarea,select,button")?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      // Tab must cycle inside the dialog: the page behind it is inert to the eye
      // but still reachable by keyboard without this.
      if (e.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !node.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !node.contains(active))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:grid sm:place-items-center sm:p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cn("dialog-in flex max-h-[92dvh] w-full min-w-0 flex-col border border-line bg-panel shadow-[0_24px_64px_-16px_rgba(0,0,0,.55)] max-sm:rounded-t-2xl max-sm:pb-[env(safe-area-inset-bottom)] sm:rounded-2xl", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5 sm:py-3.5">
          <h2 id={titleId} className="min-w-0 flex-1 break-words text-[15px] font-semibold">{title}</h2>
          <IconBtn n="x" label={t("Close")} onClick={onClose} className="max-sm:size-9" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-4 py-3 sm:px-5">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; icon?: string }[] }) {
  return (
    <div role="tablist" className="flex min-w-0 flex-wrap gap-1 rounded-xl border border-line bg-panel p-1">
      {items.map((i) => (
        <button key={i.id} role="tab" aria-selected={value === i.id} onClick={() => onChange(i.id)} className={cn("inline-flex min-w-0 min-h-8 max-sm:min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-center text-xs font-medium transition sm:flex-none sm:whitespace-nowrap sm:px-3", value === i.id ? "bg-accent text-white shadow-sm shadow-accent/30 ring-1 ring-white/10" : "text-muted hover:text-fg hover:bg-panel2")}>
          {i.icon && <Icon n={i.icon} className="size-3.5" />}{i.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, hint, action }: { icon: string; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="grid place-items-center px-6 py-16 text-center">
      <div className="max-w-sm space-y-3">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/15 to-sky-500/10 text-accent shadow-lg shadow-accent/10"><Icon n={icon} className="size-6" /></div>
        <h3 className="text-base font-semibold">{title}</h3>
        {hint && <p className="text-sm text-muted">{hint}</p>}
        {action}
      </div>
    </div>
  );
}
export const Page = ({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) => (
  <div className="flex h-full min-h-0 flex-col">
    <header className="relative z-[1] flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line/80 bg-panel/70 px-4 py-3.5 shadow-sm shadow-black/[0.03] backdrop-blur-xl sm:px-7">
      <div className="min-w-0"><h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>{sub && <p className="mt-0.5 text-xs leading-snug text-muted sm:truncate sm:whitespace-nowrap">{sub}</p>}</div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
  </div>
);
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => <div data-spider-surface="" className={cn("min-w-0 rounded-2xl border border-line/90 bg-panel/90 p-5 shadow-[var(--surface-shadow)] backdrop-blur-sm", className)}>{children}</div>;
export const Spinner = ({ className }: { className?: string }) => <span className={cn("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent", className)} />;
export function Dots() { return <span className="inline-flex gap-1 align-middle"><i className="dot size-1.5 rounded-full bg-accent" /><i className="dot size-1.5 rounded-full bg-accent" /><i className="dot size-1.5 rounded-full bg-accent" /></span>; }

export function Meter({ value, max, tone }: { value: number; max: number; tone?: string }) {
  const p = Math.min(100, max ? (value / max) * 100 : 0);
  return <div className="h-1.5 overflow-hidden rounded-full bg-panel2"><div className={cn("h-full rounded-full transition-all", tone ?? (p > 90 ? "bg-red-500" : p > 70 ? "bg-amber-500" : "bg-accent"))} style={{ width: p + "%" }} /></div>;
}
