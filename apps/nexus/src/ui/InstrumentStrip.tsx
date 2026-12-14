import { useEffect, useMemo, useState } from "react";
import { flushNow, useStore } from "../state/store";
import { fmtNum, fmtUsd } from "../core/tokens";
import { useT } from "./kit";
import { cn } from "../utils/cn";

/**
 * Instrument strip — the one thing Astra had that Aroman did not.
 *
 * A single always-visible line of live numbers: token spend, cost, context
 * pressure, provider health, keys in memory and whether the workspace has been
 * written to disk. It is the difference between "I hope this saved" and knowing.
 *
 * Desktop: a 32px footer under the main column. Phone: the two numbers that
 * matter (cost, context) plus the save dot, so it never eats the composer.
 */
export function InstrumentStrip() {
  const t = useT();
  const usage = useStore((s) => s.usage);
  const providers = useStore((s) => s.providers);
  const secrets = useStore((s) => s.secrets);
  const convId = useStore((s) => s.settings.activeConversationId);
  const conversations = useStore((s) => s.conversations);
  const saving = useStore((s) => s.saving);
  const savedAt = useStore((s) => s.savedAt);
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
  // same default budget the context panel uses, so both readouts agree
  const budget = conv?.tokenBudget ?? 32_000;
  const ctxPct = conv ? Math.min(100, Math.round((usageIn(conv.id, usage) / budget) * 100)) : 0;
  const live = Object.values(providers).filter((p) => p.enabled && (p.auth === "none" || secrets["provider:" + p.id])).length;
  const keys = Object.values(secrets).filter(Boolean).length;

  const cell = (label: string, value: React.ReactNode, tone?: string, hideOnPhone = false) => (
    <div role="group" aria-label={label} className={cn("flex min-h-9 shrink-0 items-center gap-1.5 border-e border-line px-3", hideOnPhone && "max-sm:hidden")}>
      <span className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</span>
      <span className={cn("font-mono text-[11px] font-semibold tabular-nums", tone ?? "text-fg")}>{value}</span>
    </div>
  );

  return (
    <footer aria-label={t("Status")} className="z-20 flex h-9 shrink-0 items-stretch overflow-x-auto border-t border-line bg-panel2/95 text-fg shadow-[0_-4px_18px_-16px_rgba(0,0,0,.5)] scrollbar-none max-sm:h-10">
      <button
        onClick={() => void flushNow()}
        title={t("Writes to this browser only. Click to flush now.")}
        aria-label={saving ? t("SAVING") : savedAt ? t("SAVED") : t("LOCAL")}
        className="flex min-h-9 shrink-0 items-center gap-2 border-e border-line px-3 transition hover:bg-panel focus-visible:z-10 max-sm:min-h-10"
      >
        <span className={cn("size-2 rounded-full ring-2 ring-current/10", saving ? "bg-amber-400 dot" : savedAt ? "bg-emerald-400" : "bg-muted")} />
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">
          {saving ? t("SAVING") : savedAt ? t("SAVED") : t("LOCAL")}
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
      <div className="flex-1" />
      <div className="flex shrink-0 items-center gap-2 border-s border-line px-2.5">
        <span className="hidden text-[10px] uppercase tracking-wide text-muted md:inline">{t("Local-first · no backend")}</span>
        <span className="font-mono text-[11px]">{clock.toTimeString().slice(0, 8)}</span>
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
