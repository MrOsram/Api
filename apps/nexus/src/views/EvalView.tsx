import { useMemo, useState } from "react";
import { useStore } from "../state/store";
import { flagTools, scoreSelection, toolMetrics, type SelectionCase } from "../core/metrics";
import { allTools } from "../core/tools";
import { selectTools } from "../core/selection";
import { Badge, Btn, Card, Empty, Field, Page, Textarea, useT } from "../ui/kit";
import { cn } from "../utils/cn";

/**
 * Evaluation.
 *
 * Two distinct things live here and are kept apart on purpose:
 *  - runtime evidence: what actually happened in this browser (call logs);
 *  - selection tests: labelled cases run through the real ranker.
 * Neither claims more than it measures.
 */

const DEMO: SelectionCase[] = [
  { text: "What does CRDT stand for?", expected: [], actual: [] },
  { text: "Read the attached repository and find the failing test", expected: ["repo_tree", "repo_read_file"], actual: [] },
  { text: "What is the latest TypeScript version today?", expected: ["web_search"], actual: [] },
  { text: "Summarise this page: https://example.com/post", expected: ["fetch_url"], actual: [] },
];

export function EvalView() {
  const t = useT();
  const logs = useStore((s) => s.toolLogs);
  const customTools = useStore((s) => s.customTools);
  const agents = useStore((s) => s.agents);
  const [cases, setCases] = useState<SelectionCase[]>(DEMO);
  const [run, setRun] = useState<{ cases: SelectionCase[]; score: ReturnType<typeof scoreSelection> } | null>(null);
  const metrics = useMemo(() => toolMetrics(Object.values(logs)), [logs]);
  const tools = useMemo(() => { try { return allTools(); } catch { return []; } }, [customTools]); // eslint-disable-line react-hooks/exhaustive-deps
  const enabled = useMemo(() => [...new Set(Object.values(agents).flatMap((a) => a.tools))], [agents]);
  const flagged = useMemo(() => flagTools(metrics, enabled, { duplicateOf: { web_search: "fetch_url" } }), [metrics, enabled]);

  const execute = () => {
    const scored = cases.map((c) => ({ ...c, actual: selectTools(c.text, tools, { maxTools: 3 }).chosen.map((x) => x.tool.id) }));
    setRun({ cases: scored, score: scoreSelection(scored) });
  };
  const exportCsv = () => {
    const rows = [["tool", "calls", "successes", "failures", "denied", "reliability", "avgMs", "unnecessaryRate"], ...metrics.map((m) => [m.tool, m.calls, m.successes, m.failures, m.denied, m.reliability.toFixed(2), m.avgMs, m.unnecessaryRate.toFixed(2)])];
    void navigator.clipboard.writeText(rows.map((r) => r.join(",")).join("\n"));
  };

  return (
    <Page title={t("Evaluation")} sub={t("Measured locally, from real calls — no telemetry")}>
      <div className="mx-auto max-w-4xl space-y-4 page-gutter">
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-semibold">{t("Tool health")}</span><Badge>{metrics.length} {t("tools used")}</Badge><Btn s="sm" onClick={exportCsv}>{t("Copy as CSV")}</Btn></div>
          {metrics.length === 0 ? <Empty icon="chart" title={t("No calls recorded yet")} hint={t("Run an agent that uses a tool; its calls, durations and failures appear here.")} /> : (
            <>
            <div className="space-y-2 sm:hidden">
              {metrics.map((m) => <div key={m.tool} className="rounded-lg border border-line p-2 text-xs">
                <code className="block break-all text-start" dir="ltr">{m.tool}</code>
                <div className="mt-2 grid grid-cols-3 gap-2 text-muted">
                  <span>{t("calls")}: <b className="text-fg">{m.calls}</b></span>
                  <span>{t("success")}: <b className="text-emerald-400">{m.successes}</b></span>
                  <span>{t("fail")}: <b className={m.failures ? "text-red-400" : "text-fg"}>{m.failures}</b></span>
                  <span>{t("denied")}: <b className="text-amber-300">{m.denied}</b></span>
                  <span className="col-span-2">{t("avg ms")}: <b className="text-fg">{m.avgMs}</b></span>
                </div>
              </div>)}
            </div>
            <table className="hidden w-full table-fixed text-xs sm:table">
              <thead><tr className="text-muted">{["tool", "calls", "success", "fail", "denied", "avg ms"].map((h) => <th key={h} className="px-1.5 py-1 text-start font-medium">{t(h)}</th>)}</tr></thead>
              <tbody>{metrics.map((m) => <tr key={m.tool} className="border-t border-line"><td className="break-all px-1.5 py-1 font-mono" dir="ltr">{m.tool}</td><td className="px-1.5 py-1">{m.calls}</td><td className="px-1.5 py-1 text-emerald-400">{m.successes}</td><td className={cn("px-1.5 py-1", m.failures ? "text-red-400" : "")}>{m.failures}</td><td className="px-1.5 py-1 text-amber-300">{m.denied}</td><td className="px-1.5 py-1 tabular-nums">{m.avgMs}</td></tr>)}</tbody>
            </table>
            </>
          )}
        </Card>

        <Card className="space-y-2">
          <div className="text-sm font-semibold">{t("Auto-flagged tools")}</div>
          <p className="text-xs text-muted">{t("Each flag comes with the action to take: unused, unreliable, noisy, expensive or duplicate.")}</p>
          {flagged.length === 0 ? <p className="text-xs text-muted">{t("Nothing flagged — either the tools are healthy or they have not been used enough to judge.")}</p> : flagged.map((f) => (
            <div key={f.tool} className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs">
              <code dir="ltr">{f.tool}</code>{f.flags.map((x) => <Badge key={x} tone="warn">{t(x)}</Badge>)}<span className="text-muted">{f.note}</span>
            </div>
          ))}
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between"><span className="text-sm font-semibold">{t("Selection accuracy")}</span><Btn s="sm" v="primary" onClick={execute}>{t("Run cases")}</Btn></div>
          <Field label={t("Cases — one per line, as request => tool,tool (empty after => means no tool)")}>
            <Textarea rows={6} dir="ltr" className="font-mono text-xs" value={cases.map((c) => `${c.text} => ${c.expected.join(",")}`).join("\n")}
              onChange={(e) => setCases(e.target.value.split("\n").filter(Boolean).map((line) => {
                const [text, exp] = line.split("=>");
                return { text: (text ?? "").trim(), expected: (exp ?? "").split(",").map((x) => x.trim()).filter(Boolean), actual: [] };
              }))} />
          </Field>
          {run && (
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={run.score.correctRate > 0.7 ? "ok" : "warn"}>{t("correct")}: {(run.score.correctRate * 100).toFixed(0)}%</Badge>
                <Badge>{run.score.correct}/{run.score.cases}</Badge>
                <Badge tone={run.score.unnecessary ? "warn" : "ok"}>{t("unnecessary invocations")}: {run.score.unnecessary}</Badge>
              </div>
              {run.cases.map((c, i) => {
                const ok = c.expected.join() === c.actual.join();
                return <div key={i} className={cn("rounded-md border px-2 py-1", ok ? "border-emerald-500/30" : "border-amber-500/30")}><div className="truncate">{c.text}</div><div className="text-muted" dir="ltr">expected [{c.expected.join(", ")}] · got [{c.actual.join(", ")}]</div></div>;
              })}
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}
