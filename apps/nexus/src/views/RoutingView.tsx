import { useMemo, useState } from "react";
import { patchSettings, useStore } from "../state/store";
import { allTools } from "../core/tools";
import { DEFAULT_WEIGHTS, selectTools, classify, type Weights } from "../core/selection";
import { POLICIES, RULES, evaluateRules, looksDestructive, type RuleContext } from "../core/rules";
import { toolStats } from "../core/toolStats";
import { Badge, Btn, Card, Field, Page, Tabs, Textarea, useT } from "../ui/kit";
import { cn } from "../utils/cn";

/**
 * Routing & selection.
 *
 * Everything on this page is live: the tester runs the real classifier and the
 * real ranker against the real tool list, so what it shows is the choice the
 * runtime would make, not an illustration of it.
 */

const CRITERIA: (keyof Weights)[] = ["suitability", "quality", "reliability", "cost", "latency", "privacy"];

export function RoutingView() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const customTools = useStore((s) => s.customTools);
  const [tab, setTab] = useState<"policy" | "tester" | "rules">("policy");
  const [probe, setProbe] = useState("");
  const policy = POLICIES[settings.routingPolicy ?? "balanced"] ?? POLICIES.balanced;
  const weights: Weights = { ...policy.weights, ...(settings.selectionWeights as Partial<Weights> | undefined), ...DEFAULT_WEIGHTS, ...(settings.selectionWeights as Partial<Weights> | undefined) };
  const tools = useMemo(() => { try { return allTools(); } catch { return []; } }, [customTools]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => { try { return toolStats(); } catch { return {}; } }, []);
  const plan = useMemo(() => probe.trim() ? selectTools(probe, tools, { weights, stats, maxTools: 4 }) : null, [probe, tools, weights, stats]);
  const analysis = useMemo(() => probe.trim() ? classify(probe) : null, [probe]);
  const ctx: RuleContext | null = analysis ? {
    text: probe, classes: analysis.classes, modelKnowsIt: analysis.classes.includes("conversation") || analysis.classes.includes("knowledge"),
    needsFreshness: analysis.needsFreshness, singleTarget: /\b(this|the) (page|file|repo)\b|این فایل|این صفحه/i.test(probe),
    independent: analysis.complexity >= 3, cachedValid: false, destructive: looksDestructive(probe), toolCalls: 0,
    agents: analysis.classes.includes("multi-agent") ? 3 : 1, modelTier: 0, cheapestSufficientTier: 0,
  } : null;
  const fired = ctx ? evaluateRules(ctx) : [];
  const total = CRITERIA.reduce((n, k) => n + weights[k], 0) || 1;
  const setW = (k: keyof Weights, v: number) => patchSettings({ selectionWeights: { ...(settings.selectionWeights ?? {}), [k]: Math.max(0, Math.min(60, v)) } });

  return (
    <Page title={t("Routing & selection")} sub={t("Seven stages, ten rules, and the weights that decide")} actions={
      <Tabs value={tab} onChange={setTab} items={[{ id: "policy", label: t("Policy"), icon: "route" }, { id: "tester", label: t("Tester"), icon: "search" }, { id: "rules", label: t("Rules"), icon: "check" }]} />
    }>
      <div className="mx-auto max-w-4xl space-y-4 page-gutter">
        {tab === "policy" && (
          <>
            <Card className="space-y-2">
              <div className="text-sm font-semibold">{t("Routing policy")}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.values(POLICIES).map((p) => (
                  <button key={p.id} onClick={() => patchSettings({ routingPolicy: p.id, selectionWeights: undefined })}
                    className={cn("rounded-lg border px-3 py-2 text-start text-sm", settings.routingPolicy === p.id || (!settings.routingPolicy && p.id === "balanced") ? "border-accent bg-accent/10" : "border-line")}>
                    <div className="flex items-center gap-2 font-semibold">{t(p.title)}{(settings.routingPolicy ?? "balanced") === p.id && <Badge tone="ok">{t("active")}</Badge>}</div>
                    <div className="text-xs text-muted">{t(p.description)}</div>
                    <div className="mt-1 text-[11px] text-muted">{t("max agents")}: {p.maxAgents} · {t("cheap model preferred")}: {p.preferCheapModel ? t("yes") : t("no")}</div>
                  </button>
                ))}
              </div>
            </Card>

            <Card className="space-y-2">
              <div className="flex items-center justify-between"><span className="text-sm font-semibold">{t("Ranking weights")}</span><Badge>{total}%</Badge></div>
              <p className="text-xs text-muted">{t("Hard constraints run before ranking, so a cheap tool never wins by being cheap when it cannot do the job.")}</p>
              <div className="space-y-2">
                {CRITERIA.map((k) => (
                  <div key={k} className="flex items-center gap-3">
                    <span className="w-24 text-xs font-mono">{k}</span>
                    <input type="range" min={0} max={60} value={weights[k]} onChange={(e) => setW(k, Number(e.target.value))} aria-label={k} className="flex-1 accent-accent" />
                    <span className="w-10 text-end text-xs tabular-nums">{weights[k]}%</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-muted">{t("Tool schemas per request")}</span>
                  <input type="number" min={1} max={24} value={settings.maxToolsPerRequest ?? 4}
                    onChange={(e) => patchSettings({ maxToolsPerRequest: Math.max(1, Math.min(24, Number(e.target.value) || 4)) })}
                    className="h-7 w-16 rounded-md border border-line bg-panel2 px-2 text-xs" aria-label={t("Tool schemas per request")} />
                </label>
                <Btn s="sm" onClick={() => patchSettings({ selectionWeights: undefined, maxToolsPerRequest: undefined })}>{t("Reset to policy defaults")}</Btn>
              </div>
              <p className="text-[11px] text-muted">{t("This is a display limit, not a ban: a request that names a tool explicitly still gets it.")}</p>
            </Card>

            <Card className="space-y-1 text-xs text-muted">
              <div className="text-sm font-semibold text-fg">{t("The seven stages")}</div>
              {[
                "1 — Classify the task (deterministic patterns, no extra model call)",
                "2 — Match capabilities and reject incompatible tools before ranking",
                "3 — Retrieve the skills that match, at level 2 only",
                "4 — Rank by weight, with hard constraints first",
                "5 — Plan: a compact plan goes to the timeline, never into the prompt",
                "6 — Execute: sequential, parallel, approval, retry, resume",
                "7 — Verify: a 200 response is not success",
              ].map((s) => <div key={s}>{t(s)}</div>)}
            </Card>
          </>
        )}

        {tab === "tester" && (
          <>
            <Card className="space-y-2">
              <Field label={t("Try a request")} hint={t("Runs the real classifier and ranker — no model call, no cost.")}>
                <Textarea rows={3} value={probe} onChange={(e) => setProbe(e.target.value)} dir="auto" placeholder={t("e.g. Read the attached repo and explain why the build fails")} />
              </Field>
            </Card>
            {plan && analysis && (
              <>
                <Card className="space-y-1 text-xs">
                  <div className="text-sm font-semibold">{t("Classification")}</div>
                  <div className="flex flex-wrap gap-1">{analysis.classes.map((c) => <Badge key={c} tone="info">{c}</Badge>)}<Badge>{t("complexity")}: {analysis.complexity}</Badge>{analysis.needsFreshness && <Badge tone="warn">{t("needs freshness")}</Badge>}{analysis.highAccuracy && <Badge tone="warn">{t("high accuracy")}</Badge>}</div>
                </Card>
                <Card className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{t("Selected")}</span><Badge tone="ok">{plan.chosen.length}</Badge><span className="text-muted">{plan.rationale}</span></div>
                  {plan.chosen.length === 0 && <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-emerald-300">{t("No tool. This is a valid outcome, not a failure.")}</p>}
                  {plan.chosen.map((c) => (
                    <div key={c.tool.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-1">
                      <code className="font-semibold" dir="ltr">{c.tool.id}</code><Badge>{c.latency}</Badge><Badge>cost {c.costTier}</Badge>
                      <span className="w-full text-muted">{c.tool.description}</span>
                    </div>
                  ))}
                  {plan.rejected.length > 0 && <details><summary className="cursor-pointer text-muted">{t("Rejected")} ({plan.rejected.length})</summary>{plan.rejected.map((r) => <div key={r.id} className="flex gap-2"><code dir="ltr">{r.id}</code><span className="text-muted">{r.reason}</span></div>)}</details>}
                </Card>
                <Card className="space-y-1 text-xs">
                  <div className="text-sm font-semibold">{t("Rules")}</div>
                  {fired.map((r) => <div key={r.rule} className={cn("rounded-md border px-2 py-1", r.fired ? "border-amber-500/40 bg-amber-500/10 text-amber-200" : "border-line text-muted")}><b>{r.fired ? t("fires") : t("quiet")}</b> · {r.rule} — {r.advice}</div>)}
                </Card>
              </>
            )}
          </>
        )}

        {tab === "rules" && (
          <Card className="space-y-2">
            <div className="text-sm font-semibold">{t("Ten selection rules")}</div>
            <p className="text-xs text-muted">{t("Encoded in code, not in the prompt: a rule in a prompt is a suggestion, a rule in code is a constraint.")}</p>
            <div className="divide-y divide-line rounded-lg border border-line">
              {RULES.map((r, i) => (
                <div key={r.id} className="px-2.5 py-2 text-xs"><div className="flex gap-2"><Badge>{i + 1}</Badge><code dir="ltr">{r.id}</code></div><div className="text-muted">{t(r.title)}</div></div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </Page>
  );
}
