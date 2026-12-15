import { useMemo } from "react";
import { patchSettings, useStore } from "../state/store";
import { collectSupervisorFindings } from "../core/supervisor";
import { Badge, Card, useT } from "../ui/kit";
import { BackgroundRunsPanel } from "./BackgroundRunsPanel";

function money(n: number) { return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(n); }
function number(n: number) { return new Intl.NumberFormat().format(Math.round(n)); }

/** Local, event-driven operational view. It reads persisted runtime telemetry and never calls a model. */
export function CommanderView() {
  const t = useT();
  const usage = useStore((s) => s.usage), runs = useStore((s) => s.runs), agents = useStore((s) => s.agents), logs = useStore((s) => s.toolLogs), settings = useStore((s) => s.settings);
  const data = useMemo(() => {
    const u = Object.values(usage);
    const r = Object.values(runs).sort((a, b) => b.startedAt - a.startedAt);
    const completed = r.filter((x) => x.status === "completed");
    const done = r.filter((x) => x.status === "completed" || x.status === "partial");
    const active = r.flatMap((run) => Object.values(run.tasks).filter((task) => ["queued", "planning", "running", "tool", "waiting_approval"].includes(task.status)).map((task) => ({ run, task })));
    const sum = (field: "input" | "output" | "cost") => u.reduce((n, x) => n + x[field], 0);
    const apiCalls = u.length;
    const fails = r.flatMap((x) => Object.values(x.tasks)).filter((x) => x.status === "failed").length;
    const completeRate = r.length ? completed.length / r.length : undefined;
    const avgMs = done.filter((x) => x.endedAt).reduce((n, x) => n + (x.endedAt! - x.startedAt), 0) / (done.filter((x) => x.endedAt).length || 1);
    const findings = collectSupervisorFindings(r, agents, 8);
    const byAgent = Object.values(agents).map((agent) => {
      const au = u.filter((x) => x.agentId === agent.id);
      const tasks = r.flatMap((run) => Object.values(run.tasks).filter((x) => x.agentId === agent.id));
      const toolCount = Object.values(logs).filter((x) => x.agentId === agent.id).length;
      return { agent, input: au.reduce((n, x) => n + x.input, 0), output: au.reduce((n, x) => n + x.output, 0), cost: au.reduce((n, x) => n + x.cost, 0), calls: au.length, tools: toolCount, failed: tasks.filter((x) => x.status === "failed").length, active: tasks.find((x) => ["queued", "planning", "running", "tool", "waiting_approval"].includes(x.status)) };
    }).sort((a, b) => Number(!!b.active) - Number(!!a.active) || b.calls - a.calls);
    return { input: sum("input"), output: sum("output"), cost: sum("cost"), calls: apiCalls, active, fails, completeRate, avgMs, byAgent, findings, runs: r.slice(0, 20), known: u.length > 0 || r.length > 0 };
  }, [usage, runs, agents, logs]);
  const statusLabel = (status: string) => t(status === "running" || status === "tool" ? "Working" : status === "waiting_approval" ? "Waiting for approval" : status === "queued" ? "Queued" : status === "completed" ? "Completed" : status === "failed" ? "Failed" : status);
  return <div className="h-full overflow-y-auto"><div className="mx-auto max-w-6xl space-y-5 page-gutter">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><div className="text-xs font-semibold uppercase tracking-widest text-accent">Aroman · {t("Operations")}</div><h1 className="mt-1 text-2xl font-semibold tracking-tight">{t("COMMANDER")}</h1><p className="mt-1 max-w-2xl text-sm text-muted">{t("Local supervisor · local telemetry; server tasks are tracked separately")}</p></div><Badge tone={data.active.length ? "warn" : "ok"}>{data.active.length ? t("Agents active") : t("Monitoring")}</Badge></header>
    <section aria-label={t("Global metrics")} className="grid gap-3 grid-cols-2 xl:grid-cols-4">
      {[[t("Input tokens"), number(data.input)], [t("Output tokens"), number(data.output)], [t("Metered model calls"), number(data.calls)], [t("Estimated provider cost"), money(data.cost)]].map(([label, value]) => <Card key={label} className="space-y-1"><div className="text-xs text-muted">{label}</div><div className="text-xl font-semibold tabular-nums">{value}</div></Card>)}
    </section>
    <BackgroundRunsPanel />
    <section className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(18rem,1fr)]">
      <Card className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{t("Agent fleet")}</h2><span className="text-xs text-muted">{data.byAgent.length} {t("configured agents")}</span></div>
        {data.byAgent.length ? <div className="divide-y divide-line">{data.byAgent.map(({ agent, input, output, cost, calls, tools, failed, active }) => <article key={agent.id} data-spider-surface="" data-spider-agent={agent.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(8rem,1fr)_repeat(4,minmax(4rem,auto))] sm:items-center"><div className="min-w-0"><div className="truncate text-sm font-medium">{agent.avatar} {agent.name}</div><div className="truncate text-xs text-muted">{active ? statusLabel(active.status) : agent.modelKey || t("Model not selected")}</div>{active && <div className="line-clamp-2 text-xs text-muted">{active.feedback || active.result?.objective || t("Task in progress")}</div>}</div><Metric label={t("Tokens")} value={number(input + output)} /><Metric label={t("Requests")} value={number(calls)} /><Metric label={t("Tool calls")} value={number(tools)} /><Metric label={t("Cost")} value={money(cost)} />{failed > 0 && <div className="sm:col-span-5"><Badge tone="err">{failed} {t("failed tasks")}</Badge></div>}</article>)}</div> : <p className="text-sm text-muted">{t("No agents configured yet")}</p>}
      </Card>
      <Card className="space-y-3"><h2 className="font-semibold">{t("Quality control")}</h2><div className="grid grid-cols-2 gap-2"><Metric label={t("Task completion") } value={data.completeRate === undefined ? "—" : `${Math.round(data.completeRate * 100)}%`} /><Metric label={t("Average run time")} value={data.runs.some((x) => x.endedAt) ? `${Math.round(data.avgMs / 1000)}s` : "—"} /><Metric label={t("Failed tasks")} value={number(data.fails)} /><Metric label={t("Telemetry records")} value={number(data.calls)} /></div><div className="rounded-lg border border-line bg-bg/50 p-3 text-xs leading-relaxed text-muted">{t("Quality verdicts come from runtime verification checks. No synthetic quality score or token-savings estimate is shown.")}</div><div className="flex flex-wrap gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={settings.commanderEnabled !== false} onChange={(e) => patchSettings({ commanderEnabled: e.target.checked })} />{t("Enable local supervision")}</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={settings.spiderEnabled !== false} onChange={(e) => patchSettings({ spiderEnabled: e.target.checked })} />{t("Show activity spider")}</label></div></Card>
    </section>
    {settings.commanderEnabled !== false && <Card className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{t("Supervisor findings")}</h2><Badge tone={data.findings.length ? "warn" : "ok"}>{data.findings.length ? t("Needs review") : t("No verification findings")}</Badge></div>{data.findings.length ? <ul className="space-y-2">{data.findings.map((finding, i) => <li key={`${finding.agent}-${i}`} className={finding.severity === "failure" ? "rounded-lg border border-red-500/25 bg-red-500/5 p-2.5 text-xs" : "rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5 text-xs"}><span className="font-medium">{finding.agent}</span><span className="text-muted"> · {finding.run}</span><span className="ms-2 font-medium">{finding.check}</span><Badge tone={finding.severity === "failure" ? "err" : "warn"}>{t(finding.severity === "failure" ? "Verification failed" : "Verification warning")}</Badge><p className={finding.severity === "failure" ? "mt-1 text-red-300" : "mt-1 text-amber-200"}>{finding.issue}</p></li>)}</ul> : <p className="text-xs text-muted">{t("No runtime verification warnings or failures are currently recorded.")}</p>}</Card>}
    <Card className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-semibold">{t("Recent activity")}</h2><span className="text-xs text-muted">{t("Persisted execution records")}</span></div>{data.runs.length ? <div className="divide-y divide-line">{data.runs.map((run) => { const tasks = Object.values(run.tasks); const failed = tasks.filter((x) => x.status === "failed").length; const pass = tasks.filter((x) => x.result?.verification?.ok && !x.result.verification.unverified).length; return <div key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"><span className="min-w-0 flex-1 truncate font-medium">{run.title || run.objective}</span><Badge tone={run.status === "completed" ? "ok" : run.status === "failed" ? "err" : "warn"}>{statusLabel(run.status)}</Badge><span className="text-xs text-muted">{tasks.length} {t("tasks")} · {pass} {t("verified")} · {failed} {t("failed")}</span><time className="text-xs text-muted">{new Date(run.startedAt).toLocaleString()}</time></div>; })}</div> : <p className="text-sm text-muted">{t("No execution telemetry recorded yet")}</p>}{!data.known && <p className="text-xs text-muted">{t("Metrics will appear after actual provider calls and agent runs.")}</p>}</Card>
  </div></div>;
}
function Metric({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><div className="truncate text-[10px] text-muted">{label}</div><div className="truncate text-sm font-medium tabular-nums">{value}</div></div>; }
