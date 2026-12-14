import { useEffect, useMemo, useRef, useState } from "react";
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
      {(c.audioIn || c.videoIn) && <Badge tone="info">{[c.audioIn && "audio", c.videoIn && "video"].filter(Boolean).join("+")} in</Badge>}
      {c.tools && <Badge>{t("tools")}</Badge>}
      {c.structured && <Badge>{t("json")}</Badge>}
    </>
  );
}

interface Props { value?: string; auto?: boolean; onChange: (key: string | undefined, auto: boolean) => void; kind?: ModelKind; allowAuto?: boolean; up?: boolean; className?: string; compact?: boolean; placeholder?: string }
export function ModelPicker({ value, auto, onChange, kind = "chat", allowAuto = true, up, className, compact, placeholder }: Props) {
  const t = useT();
  const models = useStore((s) => s.models), providers = useStore((s) => s.providers), secrets = useStore((s) => s.secrets);
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [custom, setCustom] = useState(""), [cp, setCp] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  const groups = useMemo(() => {
    const ql = q.toLowerCase();
    return Object.values(providers).filter((p) => p.enabled).map((p) => ({
      p, items: Object.values(models).filter((m) => m.providerId === p.id && m.kind === kind && (!ql || m.id.toLowerCase().includes(ql) || m.name.toLowerCase().includes(ql))).sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0) || a.name.localeCompare(b.name)),
    })).filter((g) => g.items.length || !q);
  }, [models, providers, q, kind]);
  const cur = value ? models[value] : undefined;
  const label = auto ? t("Auto (smart routing)") : cur ? cur.name : placeholder ?? "Select model";
  const firstProv = Object.values(providers)[0]?.id ?? "";
  return (
    <div ref={ref} className={cn("relative", className)}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)} className={cn("inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-panel2 text-xs font-medium transition hover:bg-line", compact ? "h-7 px-2" : "h-9 px-3 text-sm")}>
        <Icon n={auto ? "zap" : "brain"} className="size-3.5 text-accent" /><span className="truncate">{label}</span>
        {cur && !auto && <span className="hidden text-muted sm:inline">· {providers[cur.providerId]?.name.split(" ")[0]}</span>}
        <Icon n="down" className="size-3 text-muted" />
      </button>
      {open && (
        <div role="listbox" className={cn("fade-up absolute z-40 w-[min(92vw,27rem)] rounded-xl border border-line bg-panel p-2 shadow-2xl", up ? "bottom-full mb-2" : "top-full mt-2", "start-0")}>
          <Input autoFocus placeholder={t("Search models…")} value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
          <div className="max-h-[50vh] overflow-y-auto">
            {allowAuto && !q && (
              <button className={cn("mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-panel2", auto && "bg-accent/10")} onClick={() => { onChange(undefined, true); setOpen(false); }}>
                <Icon n="zap" className="text-accent" /><div><div className="font-medium">{t("Auto (smart routing)")}</div><div className="text-[11px] text-muted">{t("Cheapest capable model per task")}</div></div>
              </button>
            )}
            {groups.length === 0 && <div className="p-4 text-center text-sm text-muted">{t("No providers yet. Add one in Providers.")}</div>}
            {groups.map(({ p, items }) => (
              <div key={p.id} className="mb-1.5">
                <div className="flex items-center gap-2 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  {p.name}{!secrets["provider:" + p.id] && p.auth !== "none" && <Badge tone="warn">{t("no key")}</Badge>}
                </div>
                {items.map((m) => (
                  <button key={m.key} role="option" aria-selected={value === m.key && !auto} onClick={() => { onChange(m.key, false); setOpen(false); }} className={cn("flex w-full flex-col gap-1 rounded-lg px-2.5 py-1.5 text-start hover:bg-panel2", value === m.key && !auto && "bg-accent/10")}>
                    <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{m.name}</span><span className="shrink-0 text-[10.5px] text-muted">{m.contextWindow ? fmtNum(m.contextWindow) + " " + t("ctx") : t("ctx unknown")}{m.priceIn !== undefined ? ` · $${m.priceIn}/$${m.priceOut ?? "?"}` : ""}</span></div>
                    <div className="flex flex-wrap items-center gap-1"><code className="text-[10.5px] text-muted">{m.id}</code><CapBadges m={m} /></div>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-2 space-y-1.5 border-t border-line pt-2">
            <div className="text-[11px] font-medium text-muted">{t("Use a model ID not listed (e.g. gpt-6.3-astra)")}</div>
            <div className="flex gap-1.5">
              <Select value={cp || firstProv} onChange={(e) => setCp(e.target.value)} className="h-8 w-32 text-xs">{Object.values(providers).map((p) => <option key={p.id} value={p.id}>{p.name.slice(0, 18)}</option>)}</Select>
              <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t("model-id")} className="h-8 text-xs" dir="ltr" />
              <Btn s="sm" v="primary" disabled={!custom.trim() || !(cp || firstProv)} onClick={() => { const k = addCustomModel(cp || firstProv, custom, {}, { kind }); onChange(k, false); setCustom(""); setOpen(false); }}>{t("Use")}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
