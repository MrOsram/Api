import { useMemo, useState } from "react";
import { patchSettings, setState, update, useStore } from "../state/store";
import { Badge, Card, Icon, Meter, Spinner, Tabs, Toggle, useT, useTP, useLocale } from "./kit";
import { estimateTokens, fmtNum, fmtUsd } from "../core/tokens";
import { CapBadges } from "./ModelPicker";
import { allTools } from "../core/tools";
import { cancelRun, resumeRun } from "../state/actions";
import type { Run } from "../core/types";
import { cn } from "../utils/cn";

const statusTone = (s: string) => (s === "completed" ? "ok" : s === "failed" ? "err" : s === "cancelled" || s === "skipped" ? "neutral" : s === "waiting_approval" ? "warn" : "accent") as "ok" | "err" | "neutral" | "warn" | "accent";

export function RunTimeline({ run, compact }: { run: Run; compact?: boolean }) {
  const loc = useLocale();
  const t = useT();
  const tp = useTP();
  const agents = useStore((s) => s.agents), busy = useStore((s) => !!s.busy["run:" + run.id]);
  const tasks = Object.values(run.tasks);
  const done = tasks.filter((t) => ["completed", "skipped"].includes(t.status)).length;
  const tokens = tasks.reduce((a, t) => a + (t.result ? t.result.usage.input + t.result.usage.output : 0), 0);
  const cost = tasks.reduce((a, t) => a + (t.result?.cost ?? 0), 0);
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0"><div className="truncate text-sm font-medium">{run.title}</div><div className="text-[11px] text-muted">{tp("{done}/{total} tasks · {tokens} tok · {cost}", { done: fmtNum(done), total: fmtNum(tasks.length), tokens: fmtNum(tokens), cost: fmtUsd(cost) })}</div></div>
        <Badge tone={run.status === "completed" ? "ok" : run.status === "running" ? "accent" : run.status === "failed" ? "err" : "warn"}>{t(run.status)}</Badge>
      </div>
      <Meter value={done} max={tasks.length} />
      <div className="space-y-1">
        {tasks.map((task) => {
          const a = agents[task.agentId];
          const active = ["planning", "running", "tool", "waiting_approval"].includes(task.status);
          return (
            <div key={task.id} className="rounded-lg border border-line bg-panel2/50 px-2.5 py-1.5 text-xs">
              <div className="flex items-center gap-2">
                {active ? <Spinner className="text-accent" /> : <span className="size-2 rounded-full" style={{ background: a?.color ?? "#888" }} />}
                <span className="min-w-0 flex-1 truncate font-medium">{a?.avatar} {a?.name ?? task.agentId}{task.phase === "synth" ? " · " + t("synthesis") : ""}</span>
                <Badge tone={statusTone(task.status)}>{t(task.status.replace("_", " "))}</Badge>
              </div>
              {!compact && (task.modelKey || task.result) && <div className="mt-0.5 ps-4 text-[10.5px] text-muted">{task.modelKey?.split("::")[1]} {task.result && `· ${fmtNum(task.result.usage.input + task.result.usage.output)} ${t("tok")}`}{task.loop > 0 && ` · ${t("loop")} ${fmtNum(task.loop)}`}</div>}
              {task.error && <div className="mt-0.5 ps-4 text-[10.5px] text-red-400">{task.error}</div>}
            </div>
          );
        })}
      </div>
      {!compact && run.events.length > 0 && (
        <div className="max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-line bg-bg/50 p-2 font-mono text-[10.5px] text-muted" dir="ltr">
          {run.events.slice(-60).map((e, i) => <div key={i} className={cn(e.type === "error" && "text-red-400", e.type === "approval" && "text-amber-400")}>{new Date(e.ts).toLocaleTimeString(loc)} {e.text}</div>)}
        </div>
      )}
      <div className="flex gap-1.5">
        {busy ? <button className="rounded-md border border-line px-2 py-1 text-xs hover:bg-panel2" onClick={() => cancelRun(run.id)}>{t("Cancel run")}</button>
          : (run.status === "failed" || run.status === "partial" || run.status === "cancelled") && <button className="rounded-md border border-line px-2 py-1 text-xs hover:bg-panel2" onClick={() => resumeRun(run.id)}>{t("Resume")}</button>}
      </div>
    </div>
  );
}

export function RightPanel() {
  const t = useT();
  const tp = useTP();
  const [tab, setTab] = useState<"ctx" | "act" | "tools">("ctx");
  const cid = useStore((s) => s.settings.activeConversationId), pid = useStore((s) => s.settings.activeProjectId);
  const conv = useStore((s) => (cid ? s.conversations[cid] : undefined));
  const models = useStore((s) => s.models), agents = useStore((s) => s.agents), usage = useStore((s) => s.usage), runs = useStore((s) => s.runs);
  const providers = useStore((s) => s.providers), project = useStore((s) => s.projects[pid]), toolConfigs = useStore((s) => s.toolConfigs), customTools = useStore((s) => s.customTools);
  const model = conv?.modelKey ? models[conv.modelKey] : undefined;
  const agent = conv?.agentId ? agents[conv.agentId] : undefined;
  const est = useMemo(() => (conv?.messages ?? []).reduce((a, m) => a + estimateTokens(m.content), 0), [conv?.messages]);
  const cu = useMemo(() => Object.values(usage).filter((u) => u.conversationId === cid).reduce((a, u) => ({ i: a.i + u.input, o: a.o + u.output, c: a.c + u.cached, $: a.$ + u.cost }), { i: 0, o: 0, c: 0, $: 0 }), [usage, cid]);
  const pu = useMemo(() => Object.values(usage).filter((u) => u.projectId === pid).reduce((a, u) => a + u.input + u.output, 0), [usage, pid]);
  const lastRun = useMemo(() => Object.values(runs).filter((r) => r.projectId === pid).sort((a, b) => b.startedAt - a.startedAt)[0], [runs, pid]);
  const tools = useMemo(() => { try { return allTools(); } catch { return []; } }, [customTools]); // eslint-disable-line react-hooks/exhaustive-deps
  const budget = conv?.tokenBudget && conv.tokenBudget > 0 ? conv.tokenBudget : (model?.contextWindow ?? 128_000);
  const toolEvents = conv?.messages.flatMap((m) => m.toolEvents ?? []).slice(-8) ?? [];
  const connections = useStore((s) => s.connections);
  const gh = connections[`github:${pid}`];
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="border-b border-line p-2.5"><Tabs value={tab} onChange={setTab} items={[{ id: "ctx", label: t("Context"), icon: "layers" }, { id: "act", label: t("Activity"), icon: "zap" }, { id: "tools", label: t("Tools"), icon: "tool" }]} /></div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === "ctx" && (
          <>
            <Card className="space-y-2 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Active agent")}</div>
              {agent ? <div className="flex items-center gap-2 text-sm"><span className="grid size-7 place-items-center rounded-lg" style={{ background: agent.color + "33" }}>{agent.avatar}</span><div><div className="font-medium">{agent.name}</div><div className="text-xs text-muted">{agent.role}</div></div></div>
                : <div className="text-sm text-muted">None — plain assistant{Object.values(agents).some((a) => a.projectId === pid) ? ". Use @name to address an agent." : "."}</div>}
            </Card>
            <Card className="space-y-2 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Selected model")}</div>
              {conv?.auto ? <div className="text-sm">{t("Auto-routing: the cheapest capable model is chosen per message.")}</div> : model ? (
                <>
                  <div className="text-sm font-medium">{model.name}</div>
                  <div className="text-xs text-muted">{providers[model.providerId]?.name} · <code>{model.id}</code></div>
                  <div className="flex flex-wrap gap-1"><CapBadges m={model} />{Object.values(model.caps).every((v) => v === undefined) && <Badge>{t("capabilities unknown")}</Badge>}</div>
                  <dl className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 text-xs">
                    <dt className="text-muted">{t("Context")}</dt><dd>{model.contextWindow ? fmtNum(model.contextWindow) : "Unknown"}</dd>
                    <dt className="text-muted">{t("Max output")}</dt><dd>{model.maxOutput ? fmtNum(model.maxOutput) : "Unknown"}</dd>
                    <dt className="text-muted">{t("Price in/out")}</dt><dd>{model.priceIn !== undefined ? `$${model.priceIn} / $${model.priceOut ?? "?"}` : "Unknown"}</dd>
                    {model.efforts && <><dt className="text-muted">{t("Efforts")}</dt><dd>{model.efforts.join(", ")}</dd></>}
                  </dl>
                </>
              ) : <div className="text-sm text-muted">{t("No model selected.")}</div>}
            </Card>
            <Card className="space-y-2 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Context usage")}</div>
              <div className="flex justify-between text-xs"><span>{tp("~{count} tokens in conversation", { count: fmtNum(est) })}</span><span className="text-muted">{conv?.tokenBudget && conv.tokenBudget > 0 ? tp("budget {count}", { count: fmtNum(budget) }) : t("unlimited (full window)")}</span></div>
              <Meter value={est} max={budget} />
              {conv?.summary && <div className="text-[11px] text-muted">{tp("History condensed: {count} older messages are replaced by a recoverable summary.", { count: fmtNum(conv.summary.upTo) })}</div>}
              <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
                <div><div className="font-semibold">{fmtNum(cu.i)}</div><div className="text-[10px] text-muted">{t("input")}</div></div>
                <div><div className="font-semibold">{fmtNum(cu.o)}</div><div className="text-[10px] text-muted">{t("output")}</div></div>
                <div><div className="font-semibold">{fmtUsd(cu.$)}</div><div className="text-[10px] text-muted">{t("cost")}</div></div>
              </div>
              {project?.tokenBudget ? <><div className="flex justify-between pt-1 text-xs"><span>{t("Project budget")}</span><span>{fmtNum(pu)} / {fmtNum(project.tokenBudget)}</span></div><Meter value={pu} max={project.tokenBudget} /></> : <div className="text-[11px] text-muted">{tp("Project usage: {count} tokens (no budget set)", { count: fmtNum(pu) })}</div>}
            </Card>
            <Card className="space-y-1.5 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Connections")}</div>
              {gh
                ? <div className="flex items-center gap-2 text-sm"><Icon n="git" className="size-4 text-muted" /><span className="min-w-0 flex-1 truncate">@{gh.account}</span><Badge tone="ok">{t("connected")}</Badge></div>
                : <div className="text-xs text-muted">{t("No account connected")}</div>}
              <button type="button" onClick={() => patchSettings({ view: "connections" })} className="inline-flex items-center gap-1 text-xs text-accent hover:underline"><Icon n="link" className="size-3.5" />{gh ? t("Manage") : t("Connect GitHub")}</button>
            </Card>
            {conv && conv.messages.some((m) => m.attachments?.length) && (
              <Card className="space-y-1 p-3"><div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Attached files")}</div>
                {conv.messages.flatMap((m) => m.attachments ?? []).slice(-10).map((a) => <div key={a.id} className="flex items-center gap-2 text-xs"><Icon n={a.kind === "image" ? "image" : "file"} className="size-3.5 text-muted" /><span className="truncate">{a.name}</span></div>)}
              </Card>
            )}
          </>
        )}
        {tab === "act" && (
          <>
            {lastRun ? <RunTimeline run={lastRun} compact /> : <div className="py-8 text-center text-sm text-muted">{t("No agent runs yet. Build a graph and run it from")} <b>{t("Agent Graph")}</b>{t(", or use")} <code>/team</code> {t("in chat.")}</div>}
            {toolEvents.length > 0 && <Card className="space-y-1.5 p-3"><div className="text-[11px] font-semibold uppercase tracking-wide text-muted">{t("Recent tool calls")}</div>{toolEvents.map((e) => <div key={e.id} className="flex items-center gap-2 text-xs"><Badge tone={e.status === "done" ? "ok" : e.status === "error" || e.status === "denied" ? "err" : "warn"}>{e.status}</Badge><code>{e.tool}</code>{e.ms !== undefined && <span className="ms-auto text-muted">{e.ms}ms</span>}</div>)}</Card>}
          </>
        )}
        {tab === "tools" && (
          <div className="space-y-2">
            {tools.map((tool) => {
              const cfg = toolConfigs[tool.id] ?? { enabled: true, requireApproval: false, maxCallsPerRun: 0 };
              return (
                <div key={tool.id} className="flex items-center gap-2 rounded-lg border border-line bg-panel2/40 px-2.5 py-2">
                  <div className="min-w-0 flex-1"><div className="flex items-center gap-1.5 text-sm font-medium"><code>{tool.name}</code>{(tool.sensitive || cfg.requireApproval) && <Badge tone="warn">{t("approval")}</Badge>}</div><div className="truncate text-[11px] text-muted">{tool.description}</div></div>
                  <Toggle on={cfg.enabled} label={"Toggle " + tool.name} onChange={(v) => update("toolConfigs", tool.id, { ...cfg, enabled: v })} />
                </div>
              );
            })}
            <button className="w-full rounded-lg border border-dashed border-line py-2 text-xs text-muted hover:text-fg" onClick={() => patchSettings({ view: "skills" })}>{t("Manage tools & skills →")}</button>
          </div>
        )}
      </div>
      <span className="hidden">{void setState}</span>
    </div>
  );
}
