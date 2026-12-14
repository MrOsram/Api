import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { ModelInfo, ModelKind } from "../core/types";
import { useStore } from "./../state/store";
import { addCustomModel } from "../state/actions";
import { Badge, Icon, Input, Select, Btn, useT } from "./kit";
import { fmtNum } from "../core/tokens";
import { cn } from "../utils/cn";

export function CapBadges({ m }: { m: ModelInfo }) {
  const t = useT();
  const c = m.caps;
  return (
    <>
      {c.reasoning && <Badge tone="accent">{t("reasoning")}</Badge>}
      {c.imageInput && <Badge tone="info">{t("vision")}</Badge>}
      {(c.audioIn || c.videoIn) && <Badge tone="info">{[c.audioIn && "audio", c.videoIn && "video"].filter(Boolean).join("+")} {t("in")}</Badge>}
      {c.tools && <Badge>{t("tools")}</Badge>}
      {c.structured && <Badge>{t("json")}</Badge>}
    </>
  );
}

interface Props { value?: string; auto?: boolean; onChange: (key: string | undefined, auto: boolean) => void; kind?: ModelKind; allowAuto?: boolean; up?: boolean; className?: string; compact?: boolean; placeholder?: string }
export function ModelPicker({ value, auto, onChange, kind = "chat", allowAuto = true, up, className, compact, placeholder }: Props) {
  const t = useT();
  const models = useStore((s) => s.models), providers = useStore((s) => s.providers), secrets = useStore((s) => s.secrets);
  const [open, setOpen] = useState(false), [alignEnd, setAlignEnd] = useState(false), [openUp, setOpenUp] = useState(Boolean(up)), [q, setQ] = useState(""), [custom, setCustom] = useState(""), [cp, setCp] = useState(""), [providerFilter, setProviderFilter] = useState("all");
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Compute the fixed-position rectangle for the popover so it can never be
  // clipped by an `overflow` ancestor (scroll containers clip absolutely
  // positioned descendants). Rendered in a portal to <body> and clamped to the
  // viewport, with a vertical auto-flip when there isn't room below.
  const place = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const dir = node ? getComputedStyle(node).direction : (document.documentElement.dir || "ltr");
    const menuWidth = Math.min(window.innerWidth * 0.92, 432);
    let width = Math.min(menuWidth, Math.max(220, window.innerWidth - 16));
    // The popover aligns its inline-start edge to the trigger by default.
    // In RTL that edge is on the right, so available space is to the left.
    const roomAtStart = dir === "rtl" ? rect.right : window.innerWidth - rect.left;
    const alignEnd = roomAtStart < width;
    const startAligned = dir === "ltr" ? !alignEnd : alignEnd;
    let left = startAligned ? rect.left : rect.right - width;
    let right = left + width;
    const pad = 8;
    if (left < pad) { const d = pad - left; left += d; right += d; }
    if (right > window.innerWidth - pad) { const d = right - (window.innerWidth - pad); left -= d; right -= d; }
    if (right - left > window.innerWidth - 2 * pad) { left = pad; width = window.innerWidth - 2 * pad; }
    const marginTop = 8;
    const below = window.innerHeight - rect.bottom;
    const above = rect.top;
    const est = Math.min(window.innerHeight * 0.6, 520);
    const upDir = up !== undefined ? up : (below < est && above > below);
    const avail = (upDir ? above : below) - marginTop - 8;
    const maxHeight = Math.min(160, avail);
    const vert: CSSProperties = upDir
      ? { bottom: window.innerHeight - rect.top + marginTop, maxHeight }
      : { top: rect.bottom + marginTop, maxHeight };
    setAlignEnd(alignEnd);
    setOpenUp(upDir);
    setPos({ position: "fixed", left, width, zIndex: 60, ...vert });
  }, [up]);

  useEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => place();
    const onResize = () => place();
    // capture: catch scrolls on any ancestor scroll container too
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);

  const enabledProviders = useMemo(() => Object.values(providers).filter((p) => p.enabled), [providers]);
  const groups = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return enabledProviders.map((p) => ({
      p, items: Object.values(models).filter((m) => m.providerId === p.id && m.kind === kind && (!ql || p.name.toLowerCase().includes(ql) || m.id.toLowerCase().includes(ql) || m.name.toLowerCase().includes(ql))).sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0) || a.name.localeCompare(b.name)),
    })).filter((g) => (g.items.length || !ql) && (providerFilter === "all" || providerFilter === g.p.id));
  }, [models, enabledProviders, q, kind, providerFilter]);
  const cur = value ? models[value] : undefined;
  const label = auto ? t("Auto (smart routing)") : cur ? cur.name : placeholder ?? t("Select model");
  const firstProv = enabledProviders[0]?.id ?? "";
  const matchCount = groups.reduce((count, group) => count + group.items.length, 0);
  const noEnabledProviders = enabledProviders.length === 0;
  const noMatches = !noEnabledProviders && matchCount === 0;
  const toggleOpen = () => {
    if (open) { setOpen(false); return; }
    place();
    setOpen(true);
  };
  return (
    <div ref={ref} className={cn("relative min-w-0", className)}>
      <button type="button" aria-label={t("Select model")} aria-haspopup="dialog" aria-expanded={open} title={label} onClick={toggleOpen} className={cn("flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-line bg-panel2 text-start text-xs font-medium transition hover:border-accent/40 hover:bg-line", compact ? "h-8 px-2" : "h-10 w-full px-3 text-sm")}>
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-accent/10 text-accent"><Icon n={auto ? "zap" : "brain"} className="size-3.5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{label}</span>
          {!compact && <span className="block truncate text-[10px] font-normal text-muted">{auto ? t("Cheapest capable model per task") : cur ? providers[cur.providerId]?.name : t("Choose a model for this task")}</span>}
        </span>
        <Icon n="down" className={cn("size-3.5 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && createPortal(
        <div ref={menuRef} role="dialog" aria-label={t("Select model")} data-align={alignEnd ? "end" : "start"} data-dir={openUp ? "up" : "down"} style={pos ?? undefined} className="fade-up fixed z-[60] flex max-h-[calc(100dvh-1rem)] w-[min(92vw,27rem)] max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-line bg-panel p-2 shadow-2xl">
          <div className="relative shrink-0">
            <Icon n="search" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input autoFocus placeholder={t("Search models…")} aria-label={t("Search models…")} value={q} onChange={(e) => setQ(e.target.value)} className="h-10 ps-9 pe-9" />
            {q && <button type="button" aria-label={t("Clear")} onClick={() => setQ("")} className="absolute end-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-panel2 hover:text-fg"><Icon n="x" className="size-3.5" /></button>}
          </div>
          {enabledProviders.length > 1 && (
            <div aria-label={t("Filter by provider")} className="scrollbar-none -mx-0.5 mt-2 flex shrink-0 gap-1 overflow-x-auto pb-1">
              <button type="button" aria-pressed={providerFilter === "all"} onClick={() => setProviderFilter("all")} className={cn("shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition", providerFilter === "all" ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted hover:bg-panel2")}>{t("All")}</button>
              {enabledProviders.map((p) => <button key={p.id} type="button" aria-pressed={providerFilter === p.id} onClick={() => setProviderFilter(p.id)} className={cn("max-w-36 shrink-0 truncate rounded-full border px-2.5 py-1 text-[11px] transition", providerFilter === p.id ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted hover:bg-panel2")}>{p.name}</button>)}
            </div>
          )}
          <div className="mt-2 flex shrink-0 items-center justify-between px-1 text-[10px] text-muted"><span>{t("Models")}</span><span>{matchCount}</span></div>
          <div role="listbox" aria-label={t("Models")} className="mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {allowAuto && !q && providerFilter === "all" && (
              <button type="button" role="option" aria-selected={!!auto} onClick={() => { onChange(undefined, true); setOpen(false); }} className={cn("mb-1 flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-start transition hover:bg-panel2", auto && "border-accent/25 bg-accent/10")}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent"><Icon n="zap" /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{t("Auto (smart routing)")}</span><span className="block text-[11px] text-muted">{t("Cheapest capable model per task")}</span></span>
                {auto && <Icon n="check" className="size-4 text-accent" />}
              </button>
            )}
            {groups.map(({ p, items }) => (
              <div key={p.id} role="group" aria-label={p.name} className="mb-1.5">
                <div className="flex items-center gap-2 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                  <span className="min-w-0 truncate">{p.name}</span>
                  <span className="shrink-0">{items.length}</span>
                  {!secrets["provider:" + p.id] && p.auth !== "none" && <Badge tone="warn">{t("no key")}</Badge>}
                </div>
                {items.map((m) => {
                  const selected = value === m.key && !auto;
                  return (
                    <button key={m.key} type="button" role="option" aria-selected={selected} onClick={() => { onChange(m.key, false); setOpen(false); }} className={cn("mb-0.5 flex w-full flex-col gap-1.5 rounded-lg border border-transparent px-2.5 py-2 text-start transition hover:border-line hover:bg-panel2", selected && "border-accent/30 bg-accent/10 hover:bg-accent/10")}>
                      <span className="flex w-full min-w-0 items-start justify-between gap-2">
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{m.name}</span><code className="block truncate text-[10px] text-muted" dir="ltr">{m.id}</code></span>
                        {selected ? <Icon n="check" className="mt-0.5 size-4 shrink-0 text-accent" /> : <span className="shrink-0 text-end text-[10px] text-muted">{m.contextWindow ? <>{fmtNum(m.contextWindow)} {t("ctx")}</> : t("ctx unknown")}</span>}
                      </span>
                      <span className="flex w-full min-w-0 flex-wrap items-center gap-1"><CapBadges m={m} />{m.priceIn !== undefined && <span className="ms-auto text-[10px] text-muted">${m.priceIn} / ${m.priceOut ?? "?"}</span>}</span>
                    </button>
                  );
                })}
              </div>
            ))}
            {noEnabledProviders && <div className="p-5 text-center"><span className="mx-auto mb-2 grid size-9 place-items-center rounded-full bg-panel2 text-muted"><Icon n="plug" /></span><div className="text-sm font-medium">{t("No providers yet. Add one in Providers.")}</div></div>}
            {noMatches && <div className="p-5 text-center"><div className="text-sm font-medium">{t("No match")}</div><div className="mt-1 text-xs text-muted">{q ? t("Search models…") : t("No models for this provider")}</div></div>}
          </div>
          <div className="mt-2 shrink-0 space-y-2 border-t border-line pt-2">
            <div className="text-[11px] font-medium text-muted">{t("Use a model ID not listed (e.g. gpt-6.3-astra)")}</div>
            <Select value={cp || firstProv} onChange={(e) => setCp(e.target.value)} aria-label={t("Provider")} className="h-8 w-full text-xs" disabled={!enabledProviders.length}>{enabledProviders.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
            <div className="flex min-w-0 gap-1.5">
              <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t("model-id")} aria-label={t("model-id")} className="h-8 flex-1 text-xs" dir="ltr" />
              <Btn s="sm" v="primary" disabled={!custom.trim() || !(cp || firstProv)} onClick={() => { const k = addCustomModel(cp || firstProv, custom, {}, { kind }); onChange(k, false); setCustom(""); setOpen(false); }}>{t("Use")}</Btn>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
