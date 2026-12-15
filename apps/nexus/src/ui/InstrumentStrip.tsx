import { useEffect, useMemo, useState } from "react";
import { flushNow, patchSettings, useStore } from "../state/store";
import { fmtNum, fmtUsd } from "../core/tokens";
import { Icon, useT } from "./kit";
import { cn } from "../utils/cn";

/**
 * Instrument strip — the one thing Astra had that Aroman did not.
 *
 * A single always-visible line of live numbers: token spend, cost, context
 * pressure, provider health, keys in memory, local persistence and account
 * sync. It is the difference between "I hope this saved" and knowing.
 *
 * Desktop: a compact footer under the main column. Phone: the key numbers and
 * both local-save and cloud-sync states, with wrapping instead of overflow.
 */
export function InstrumentStrip() {
  const t = useT();
  const usage = useStore((s) => s.usage);
  const providers = useStore((s) => s.providers);
  const secrets = useStore((s) => s.secrets);
  const convId = useStore((s) => s.settings.activeConversationId);
  const conversations = useStore((s) => s.conversations);
  const models = useStore((s) => s.models);
  const saving = useStore((s) => s.saving);
  const savedAt = useStore((s) => s.savedAt);
  const storageError = useStore((s) => s.storageError);
  const storageDurable = useStore((s) => s.storageDurable);
  const backendSync = useStore((s) => s.backendSync);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const i = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(i);
  }, []);

  const totals = useMemo(() => {
    let input = 0, output = 0, cached = 0, cost = 0;
    for (const u of Object.values(usage)) {
      input += u.input; output += u.output; cached += u.cached; cost += u.cost;
    }
    // a provider that last reported an error is a real failure, unlike a guess
    const failed = Object.values(providers).filter((p) => p.status === "error").length;
    return { input, output, cached, cost, failed };
  }, [usage, providers]);

  const conv = convId ? conversations[convId] : undefined;
  // same default budget the context panel uses, so both readouts agree:
  // unlimited means the selected model's full context window
  const model = conv?.modelKey ? models[conv.modelKey] : undefined;
  const budget = conv?.tokenBudget && conv.tokenBudget > 0 ? conv.tokenBudget : (model?.contextWindow ?? 128_000);
  const ctxPct = conv ? Math.min(100, Math.round((usageIn(conv.id, usage) / budget) * 100)) : 0;
  const live = Object.values(providers).filter((p) => p.enabled && (p.auth === "none" || secrets["provider:" + p.id])).length;
  const keys = Object.values(secrets).filter(Boolean).length;
  const syncKey = backendSync?.status === "connecting" ? "CONNECTING"
    : backendSync?.status === "reconnecting" ? "RECONNECTING"
      : backendSync?.status === "syncing" ? "SYNCING"
        : backendSync?.status === "synced" ? "SYNCED"
          : backendSync?.status === "conflict" ? "CONFLICT"
            : backendSync?.status === "offline" ? "OFFLINE"
              : backendSync?.status === "error" ? "ATTENTION" : "LOCAL";
  const syncTone = !backendSync ? "text-muted" : backendSync.status === "synced" ? "text-emerald-400"
    : ["connecting", "reconnecting", "syncing", "offline"].includes(backendSync.status) ? "text-amber-400" : "text-red-400";

  const cell = (label: string, value: React.ReactNode, tone?: string, hideOnPhone = false) => (
    <div role="group" aria-label={label} className={cn("flex min-h-9 shrink-0 items-center gap-1.5 border-e border-line px-3", hideOnPhone && "max-sm:hidden")}>
      <span className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</span>
      <span className={cn("font-mono text-[11px] font-semibold tabular-nums", tone ?? "text-fg")}>{value}</span>
    </div>
  );

  return (
    <footer aria-label={t("Status")} className="z-20 flex min-h-9 shrink-0 flex-wrap items-stretch border-t border-line bg-panel2/95 text-fg shadow-[0_-4px_18px_-16px_rgba(0,0,0,.5)] max-sm:min-h-10">
      <button
        onClick={() => void flushNow()}
        title={storageError ? `${t("Local save failed — tap to retry")}: ${storageError}` : storageDurable ? t("Writes to this browser only. Click to flush now.") : t("This browser has no durable local storage; changes will be lost when the page reloads.")}
        aria-label={storageError ? t("SAVE ERROR") : saving ? t("SAVING") : storageDurable && savedAt ? t("SAVED") : t("LOCAL")}
        className="flex min-h-9 shrink-0 items-center gap-2 border-e border-line px-3 transition hover:bg-panel focus-visible:z-10 max-sm:min-h-10"
      >
        <span className={cn("size-2 rounded-full ring-2 ring-current/10", storageError ? "bg-red-400" : saving ? "bg-amber-400 dot" : storageDurable && savedAt ? "bg-emerald-400" : "bg-muted")} />
        <span className={cn("text-[10px] font-semibold uppercase tracking-wide", storageError ? "text-red-400" : "text-muted") }>
          {storageError ? t("SAVE ERROR") : saving ? t("SAVING") : storageDurable && savedAt ? t("SAVED") : t("LOCAL")}
        </span>
      </button>
      {cell(t("TOK IN"), fmtNum(totals.input), undefined, true)}
      {cell(t("TOK OUT"), fmtNum(totals.output), "text-accent", true)}
      {cell(t("CACHED"), fmtNum(totals.cached), "text-emerald-400", true)}
      {cell(t("COST"), fmtUsd(totals.cost), "text-amber-400")}
      {cell(t("CTX"), ctxPct + "%", ctxPct > 85 ? "text-amber-400" : undefined)}
      {cell(t("PROVIDERS LIVE"), `${live}/${Object.keys(providers).length}`, live ? "text-emerald-400" : "text-amber-400", true)}
      {cell(t("KEYS IN RAM"), String(keys), keys ? "text-amber-400" : "text-muted", true)}
      {totals.failed > 0 && cell(t("FAILED"), String(totals.failed), "text-red-400", true)}
      <div className="hidden flex-1 md:block" />
      <button
        onClick={() => patchSettings({ view: "settings" })}
        title={backendSync?.error || t("Open account sync settings")}
        aria-label={`${t("CLOUD")}: ${t(syncKey)}`}
        className="flex min-h-9 shrink-0 items-center gap-1.5 border-s border-line px-2.5 transition hover:bg-panel focus-visible:z-10 max-sm:min-h-10"
      >
        <Icon n="cloud" className={cn("size-3.5", syncTone)} />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">{backendSync ? t("CLOUD") : t("LOCAL")}</span>
        {backendSync && <span className={cn("text-[10px] font-semibold uppercase tracking-wide", syncTone)}>{t(syncKey)}</span>}
      </button>
      <div className="hidden shrink-0 items-center border-s border-line px-2.5 md:flex">
        <span className="font-mono text-[11px] text-muted">{clock.toTimeString().slice(0, 8)}</span>
      </div>
    </footer>
  );
}

/** Sum of the conversation's reported tokens, so CTX matches the panel above. */
function usageIn(convId: string, usage: Record<string, { conversationId?: string; input: number; output: number }>) {
  let n = 0;
  for (const u of Object.values(usage)) if (u.conversationId === convId) n += u.input + u.output;
  return n;
}
