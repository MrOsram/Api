import { useMemo } from "react";
import { patchSettings, useStore } from "../state/store";
import { fmtNum, fmtUsd } from "../core/tokens";
import { Badge, Card, Empty, Input, Page, useT } from "../ui/kit";
import type { UsageRecord } from "../core/types";

function Table({ title, rows }: { title: string; rows: { k: string; i: number; o: number; c: number; $: number; n: number }[] }) {
  const t = useT();
  const max = Math.max(1, ...rows.map((r) => r.i + r.o));
  return (
    <Card className="space-y-2"><div className="text-sm font-semibold">{title}</div>
      {rows.length === 0 && <div className="text-xs text-muted">{t("No data")}</div>}
      {rows.slice(0, 8).map((r) => (
        <div key={r.k} className="space-y-1"><div className="flex justify-between gap-2 text-xs"><span className="truncate">{r.k}</span><span className="shrink-0 text-muted">{fmtNum(r.i)} in · {fmtNum(r.o)} out{r.c ? ` · ${fmtNum(r.c)} cached` : ""} · {fmtUsd(r.$)}</span></div>
          <div className="h-1.5 rounded-full bg-panel2"><div className="h-full rounded-full bg-accent" style={{ width: ((r.i + r.o) / max) * 100 + "%" }} /></div></div>
      ))}
    </Card>
  );
}

export function UsageView() {
  const t = useT();
  const usage = useStore((s) => s.usage), models = useStore((s) => s.models), providers = useStore((s) => s.providers), agents = useStore((s) => s.agents), projects = useStore((s) => s.projects), daily = useStore((s) => s.settings.dailyBudgetUsd);
  const recs = useMemo(() => Object.values(usage), [usage]);
  const agg = (key: (r: UsageRecord) => string) => {
    const m = new Map<string, { k: string; i: number; o: number; c: number; $: number; n: number }>();
    recs.forEach((r) => { const k = key(r) || "—"; const x = m.get(k) ?? { k, i: 0, o: 0, c: 0, $: 0, n: 0 }; x.i += r.input; x.o += r.output; x.c += r.cached; x.$ += r.cost; x.n++; m.set(k, x); });
    return [...m.values()].sort((a, b) => b.i + b.o - (a.i + a.o));
  };
  const tot = useMemo(() => recs.reduce((a, r) => ({ i: a.i + r.input, o: a.o + r.output, c: a.c + r.cached, $: a.$ + r.cost, estI: a.estI + (r.estimated ? r.input + r.output : 0), actI: a.actI + (r.estimated ? 0 : r.input + r.output) }), { i: 0, o: 0, c: 0, $: 0, estI: 0, actI: 0 }), [recs]);
  const days = useMemo(() => { const out: { d: string; t: number; $: number }[] = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); const key = d.toDateString(); const rs = recs.filter((r) => new Date(r.ts).toDateString() === key); out.push({ d: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }), t: rs.reduce((a, r) => a + r.input + r.output, 0), $: rs.reduce((a, r) => a + r.cost, 0) }); } return out; }, [recs]);
  const today = days[days.length - 1];
  const maxD = Math.max(1, ...days.map((d) => d.t));
  return (
    <Page title={t("Usage")} sub={t("Actual figures come from provider usage reports; estimates are labelled")}>
      <div className="mx-auto max-w-5xl space-y-4 page-gutter">
        {recs.length === 0 ? <Empty icon="chart" title={t("No usage recorded yet")} hint={t("Every model call is logged locally with input, output, cached tokens and cost.")} /> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[["Input tokens", fmtNum(tot.i)], ["Output tokens", fmtNum(tot.o)], ["Cached tokens", fmtNum(tot.c)], ["Total cost", fmtUsd(tot.$)]].map(([k, v]) => <Card key={k}><div className="text-xs text-muted">{k}</div><div className="mt-1 break-words text-xl font-semibold tracking-tight sm:text-2xl">{v}</div></Card>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card><div className="text-xs text-muted">{t("Today")}</div><div className="text-lg font-semibold">{fmtNum(today.t)} tokens · {fmtUsd(today.$)}</div></Card>
              <Card><div className="text-xs text-muted">{t("Actual (provider-reported)")}</div><div className="text-lg font-semibold">{fmtNum(tot.actI)} <Badge tone="ok">{t("actual")}</Badge></div></Card>
              <Card><div className="text-xs text-muted">{t("Estimated (no usage reported)")}</div><div className="text-lg font-semibold">{fmtNum(tot.estI)} <Badge tone="warn">{t("estimated")}</Badge></div></Card>
            </div>
            <Card><div className="mb-3 text-sm font-semibold">{t("Daily usage (14 days)")}</div>
              <div className="flex h-36 items-end gap-1.5" dir="ltr">{days.map((d) => <div key={d.d} className="group flex flex-1 flex-col items-center gap-1" title={`${d.d}: ${fmtNum(d.t)} tokens, ${fmtUsd(d.$)}`}><div className="w-full rounded-t bg-accent/80 transition group-hover:bg-accent" style={{ height: Math.max(2, (d.t / maxD) * 100) + "%" }} /><span className="text-[9px] text-muted">{d.d.split(" ")[1] ?? d.d}</span></div>)}</div></Card>
            <div className="grid gap-3 lg:grid-cols-2">
              <Table title={t("By model")} rows={agg((r) => models[r.modelKey]?.name ?? r.modelKey)} />
              <Table title={t("By provider")} rows={agg((r) => providers[r.providerId]?.name ?? r.providerId)} />
              <Table title={t("By agent")} rows={agg((r) => (r.agentId ? agents[r.agentId]?.name ?? "deleted agent" : "No agent"))} />
              <Table title={t("By project")} rows={agg((r) => (r.projectId ? projects[r.projectId]?.name ?? "deleted project" : "—"))} />
              <Table title={t("By activity")} rows={agg((r) => r.kind)} />
            </div>
          </>
        )}
        <Card className="flex flex-wrap items-center gap-3"><div className="text-sm"><div className="font-medium">{t("Daily spending limit (USD)")}</div><div className="text-xs text-muted">{t("Requests are blocked once the last 24 h exceed this amount. Per-provider budgets are in Providers.")}</div></div>
          <Input type="number" step="any" className="ms-auto w-32" value={daily ?? ""} placeholder={t("No limit")} onChange={(e) => patchSettings({ dailyBudgetUsd: e.target.value ? Number(e.target.value) : undefined })} aria-label={t("Daily budget")} /></Card>
      </div>
    </Page>
  );
}
