import type { Agent, AgentResult, Graph, GraphEdge, Run, TaskState, TraceEvent } from "./types";
import { D } from "./deps";
import { buildPlan, loopSegment, synthId, type PlanTask } from "./graph";
import { AgentInput, runAgent } from "./runtime";
import { describeError } from "./providers/adapters";
import { clipText } from "./context";
import { isFullAutonomy } from "./permissions";

const TERMINAL = new Set(["completed", "failed", "cancelled", "skipped"]);
const uid = () => Math.random().toString(36).slice(2, 10);

export function createRun(projectId: string, objective: string, graph: Graph, title?: string): Run {
  const tasks: Record<string, TaskState> = {};
  buildPlan(graph).forEach((t) => (tasks[t.id] = { id: t.id, agentId: t.agentId, phase: t.phase, deps: t.deps, status: "queued", attempts: 0, loop: 0 }));
  return { id: uid(), projectId, title: title ?? objective.slice(0, 60), objective, status: "running", tasks, events: [], startedAt: Date.now() };
}

/** Reset failed/cancelled/skipped/interrupted tasks so execute() can resume; completed results are preserved. */
export function prepareResume(run: Run): Run {
  const tasks = { ...run.tasks };
  for (const [id, t] of Object.entries(tasks)) if (t.status !== "completed") tasks[id] = { ...t, status: "queued", error: undefined };
  return { ...run, tasks, status: "running", endedAt: undefined };
}
export function prepareRetry(run: Run, taskId: string): Run {
  const tasks = { ...run.tasks };
  const down = new Set([taskId]);
  let grew = true;
  while (grew) { grew = false; for (const t of Object.values(tasks)) if (!down.has(t.id) && t.deps.some((d) => down.has(d))) { down.add(t.id); grew = true; } }
  down.forEach((id) => { if (id === taskId || tasks[id].status === "skipped" || tasks[id].status === "cancelled") tasks[id] = { ...tasks[id], status: "queued", error: undefined, result: id === taskId ? undefined : tasks[id].result }; });
  return { ...run, tasks, status: "running", endedAt: undefined };
}

const conditionMet = (e: GraphEdge, r?: AgentResult) => !e.condition?.trim() || !!r && (`${r.decision ?? ""} ${r.summary}`).toLowerCase().includes(e.condition.trim().toLowerCase());

export interface ExecOpts { graph: Graph; agents: Record<string, Agent>; signal: AbortSignal; onChange: (r: Run) => void; maxParallel: number }

export async function executeRun(input: Run, o: ExecOpts): Promise<Run> {
  const run: Run = { ...input, tasks: { ...input.tasks }, events: [...input.events] };
  const plan = buildPlan(o.graph);
  const planById = new Map<string, PlanTask>(plan.map((t) => [t.id, t]));
  const emit = () => o.onChange({ ...run, tasks: { ...run.tasks }, events: run.events.slice(-400) });
  const ev = (type: TraceEvent["type"], text: string, t?: TaskState) => { run.events.push({ ts: Date.now(), type, text, taskId: t?.id, agentId: t?.agentId }); };
  const set = (id: string, p: Partial<TaskState>) => { run.tasks[id] = { ...run.tasks[id], ...p }; emit(); };
  const nameOf = (agentId: string) => o.agents[agentId]?.name ?? agentId;
  const running = new Map<string, Promise<void>>();
  const budgetStarts = Object.keys(run.tasks).length * (o.graph.maxLoops + 2) + 10;
  let starts = 0;
  ev("info", `Run started: ${Object.keys(run.tasks).length} tasks, parallel ≤ ${o.maxParallel}`); emit();

  const incoming = (agentId: string) => o.graph.edges.filter((e) => e.to === agentId && e.type !== "feedback");
  const srcTask = (e: GraphEdge, tid: string): TaskState | undefined => {
    const dep = planById.get(tid)!.deps.find((d) => d === synthId(e.from) || d === e.from) ?? (run.tasks[synthId(e.from)] ? synthId(e.from) : e.from);
    return run.tasks[dep];
  };

  async function runTask(t: TaskState) {
    const agent = o.agents[t.agentId];
    const p = planById.get(t.id)!;
    // human approval edges (full autonomy approves handoffs itself instead of pausing)
    const approvals = incoming(t.agentId).filter((x) => x.type === "approval");
    if (approvals.length && !isFullAutonomy(D().settings())) {
      for (const e of approvals) {
        const src = srcTask(e, t.id);
        set(t.id, { status: "waiting_approval" }); ev("approval", `Waiting for approval before ${agent.name}`, t);
        const ok = await D().confirm({ title: `Approve handoff to “${agent.name}”?`, detail: `From ${nameOf(e.from)}:\n${src?.result?.summary ?? ""}`, risk: "medium" });
        if (!ok) { set(t.id, { status: "skipped", error: "Rejected by user", endedAt: Date.now() }); ev("approval", `Rejected: ${agent.name}`, t); return; }
      }
    }
    const inputs: AgentInput[] = [];
    let objective = run.objective, feedback = t.feedback;
    if (p.phase === "main") {
      for (const e of incoming(t.agentId)) {
        const s = srcTask(e, t.id);
        if (e.tolerateFailure && s && s.status !== "completed") {
          inputs.push({ from: e.from, fromName: nameOf(e.from), taskId: s.id, summary: `Specialist task ${s.status}: ${s.error ?? "no result was produced"}`, result: s.error ? `Failure detail: ${s.error}` : undefined, mode: "summary" });
          continue;
        }
        if (!s?.result || s.status !== "completed" || !conditionMet(e, s.result)) continue;
        inputs.push({ from: e.from, fromName: nameOf(e.from), taskId: s.id, summary: s.result.summary, result: e.type === "artifact" ? undefined : s.result.result, artifacts: s.result.artifacts, decisions: s.result.decisions, mode: e.type === "artifact" ? "artifacts" : e.type === "review" ? "full" : "summary" });
        if (e.type === "delegation" || SUPERVISE_TYPES.has(e.type)) if (s.result.nextActions.length) objective = `${run.objective}\n\nYour delegated sub-task(s): ${s.result.nextActions.join("; ")}`;
      }
    } else {
      for (const d of p.deps) { const s = run.tasks[d]; if (s?.result && d !== t.agentId) inputs.push({ from: s.agentId, fromName: nameOf(s.agentId), taskId: s.id, summary: s.result.summary, result: s.result.result, decisions: s.result.decisions, mode: "summary" }); }
      const own = run.tasks[t.agentId];
      if (own?.result) inputs.unshift({ from: t.agentId, fromName: "Your earlier plan", taskId: own.id, summary: own.result.summary, result: own.result.result, mode: "summary" });
    }
    const isReviewer = incoming(t.agentId).some((e) => e.type === "review");
    set(t.id, { status: "planning", startedAt: Date.now(), attempts: t.attempts + 1 }); ev("status", `${agent.name} started`, t);
    try {
      const result = await runAgent({
        agent, taskId: t.id, objective, inputs, feedback, phase: p.phase, projectId: run.projectId, signal: o.signal, reviewer: isReviewer,
        onStatus: (s) => { if (run.tasks[t.id].status !== s) set(t.id, { status: s }); },
        onEvent: (type, text) => { ev(type, text, t); emit(); },
      });
      // A run that returns no text is not a success: record it honestly as failed.
      // "Completed" with an empty result would otherwise count toward the run's
      // success rate and hand an empty final answer to the run's output.
      if (!result.result?.trim()) {
        set(t.id, { status: "failed", error: "The agent produced no text", endedAt: Date.now(), result });
        ev("error", `${agent.name} failed — the agent produced no text`, t);
        return;
      }
      set(t.id, { status: "completed", result, endedAt: Date.now(), modelKey: result.modelKey, feedback: undefined });
      ev("status", `${agent.name} completed (${result.usage.input + result.usage.output} tokens)`, t);
      // feedback loops
      for (const fe of o.graph.edges.filter((x) => x.type === "feedback" && x.from === t.agentId)) {
        const needs = result.verdict === "revise" || (fe.condition ? conditionMet(fe, result) && !!fe.condition : false);
        const target = run.tasks[fe.to];
        if (needs && target && target.loop < o.graph.maxLoops && starts < budgetStarts) {
          const seg = loopSegment(plan, fe.to, t.id);
          seg.forEach((id) => { const st = run.tasks[id]; if (st) run.tasks[id] = { ...st, status: "queued", result: id === t.id ? undefined : st.result, loop: id === fe.to ? st.loop + 1 : st.loop, feedback: id === fe.to ? clipText(result.result, 1200) : undefined }; });
          ev("info", `Feedback loop ${nameOf(fe.from)} → ${nameOf(fe.to)} (iteration ${target.loop + 1}/${o.graph.maxLoops})`, t); emit();
        } else if (needs) ev("info", `Feedback loop limit reached (${o.graph.maxLoops}); continuing with current result`, t);
      }
    } catch (e) {
      const d = describeError(e);
      if (o.signal.aborted || d.kind === "aborted") { set(t.id, { status: "cancelled", error: "Cancelled", endedAt: Date.now() }); ev("status", `${agent.name} cancelled`, t); }
      else { set(t.id, { status: "failed", error: `${d.kind}: ${d.message}`, endedAt: Date.now() }); ev("error", `${agent.name} failed — ${d.message}`, t); }
    }
  }

  for (;;) {
    if (o.signal.aborted) break;
    // propagate skips and find ready tasks
    const ready: TaskState[] = [];
    for (const t of Object.values(run.tasks)) {
      if (t.status !== "queued") continue;
      const ds = t.deps.map((d) => run.tasks[d]).filter(Boolean);
      const inc = t.phase === "main" ? incoming(t.agentId) : [];
      const tolerateFailedInputs = inc.length > 0 && inc.every((e) => e.tolerateFailure === true);
      if (!tolerateFailedInputs && ds.some((d) => d.status === "failed" || d.status === "cancelled" || d.status === "skipped")) { set(t.id, { status: "skipped", error: "Upstream task did not complete", endedAt: Date.now() }); continue; }
      const dependencyReady = (d: TaskState) => d.status === "completed" || (tolerateFailedInputs && TERMINAL.has(d.status));
      if (!ds.every(dependencyReady)) continue;
      if (inc.length && !tolerateFailedInputs && !inc.some((e) => { const s = srcTask(e, t.id); return s?.status === "completed" && conditionMet(e, s.result); })) { set(t.id, { status: "skipped", error: "No active incoming branch", endedAt: Date.now() }); ev("info", `${nameOf(t.agentId)} skipped (condition not met)`, t); continue; }
      ready.push(t);
    }
    ready.sort((a, b) => (o.agents[b.agentId]?.limits.priority ?? 0) - (o.agents[a.agentId]?.limits.priority ?? 0));
    for (const t of ready) {
      if (running.size >= o.maxParallel) break;
      if (starts >= budgetStarts) { set(t.id, { status: "failed", error: "Run start budget exceeded (possible infinite loop)" }); continue; }
      starts++;
      set(t.id, { status: "planning" });
      const pr = runTask(run.tasks[t.id]).finally(() => running.delete(t.id));
      running.set(t.id, pr);
    }
    if (!running.size) { if (!ready.length) break; else continue; }
    await Promise.race(running.values());
  }
  if (o.signal.aborted) {
    await Promise.allSettled(running.values());
    for (const t of Object.values(run.tasks)) if (!TERMINAL.has(t.status)) run.tasks[t.id] = { ...t, status: "cancelled" };
  }
  const all = Object.values(run.tasks);
  const done = all.filter((t) => t.status === "completed");
  run.status = o.signal.aborted ? "cancelled" : all.every((t) => t.status === "completed" || t.status === "skipped") && done.length ? "completed" : done.length ? "partial" : "failed";
  const hasDownstream = new Set(all.flatMap((t) => t.deps));
  const sinks = done.filter((t) => !hasDownstream.has(t.id));
  // A task with no downstream is the run's deliverable. When no sink exists — the
  // chain failed or was skipped — do not present an intermediate task's raw output as
  // the final answer: leave the text empty so callers can say honestly that there is none.
  run.finalText = sinks.length ? sinks.map((t) => (sinks.length > 1 ? `## ${nameOf(t.agentId)}\n` : "") + (t.result?.result ?? "")).join("\n\n") : "";
  run.endedAt = Date.now();
  ev("info", `Run ${run.status}`); emit();
  return run;
}
const SUPERVISE_TYPES = new Set(["supervisor", "hierarchical"]);
