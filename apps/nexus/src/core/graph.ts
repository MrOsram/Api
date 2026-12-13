import type { Agent, Graph, GraphEdge } from "./types";

export interface PlanTask { id: string; agentId: string; phase: "main" | "synth"; deps: string[] }
export const SUPERVISE = new Set(["supervisor", "hierarchical"]);
export const synthId = (agentId: string) => agentId + "#synth";

/** Expands the visual graph into an executable task DAG (feedback edges are loop-backs, not dependencies). */
export function buildPlan(g: Pick<Graph, "nodes" | "edges">): PlanTask[] {
  const ids = Object.keys(g.nodes);
  const idSet = new Set(ids);
  const edges = g.edges.filter((e) => idSet.has(e.from) && idSet.has(e.to) && e.type !== "feedback" && e.from !== e.to);
  const supervisors = new Set(edges.filter((e) => SUPERVISE.has(e.type)).map((e) => e.from));
  const deps = new Map<string, Set<string>>();
  const add = (t: string, d: string) => { (deps.get(t) ?? deps.set(t, new Set()).get(t)!).add(d); };
  ids.forEach((id) => { deps.set(id, new Set()); if (supervisors.has(id)) deps.set(synthId(id), new Set([id])); });
  for (const e of edges) {
    if (SUPERVISE.has(e.type)) { add(e.to, e.from); add(synthId(e.from), e.to); }
    else add(e.to, supervisors.has(e.from) ? synthId(e.from) : e.from);
  }
  return [...deps.entries()].map(([id, d]) => ({ id, agentId: id.replace("#synth", ""), phase: id.endsWith("#synth") ? "synth" : "main", deps: [...d] }));
}

export function topoLayers(plan: PlanTask[]): string[][] {
  const left = new Map(plan.map((t) => [t.id, new Set(t.deps)]));
  const layers: string[][] = [];
  while (left.size) {
    const layer = [...left.entries()].filter(([, d]) => d.size === 0).map(([id]) => id);
    if (!layer.length) break;
    layers.push(layer);
    layer.forEach((id) => left.delete(id));
    left.forEach((d) => layer.forEach((id) => d.delete(id)));
  }
  return layers;
}

export interface Validation { errors: string[]; warnings: string[]; cycle: string[] | null }
export function validateGraph(g: Graph, agents: Record<string, Agent>): Validation {
  const errors: string[] = [], warnings: string[] = [];
  const ids = Object.keys(g.nodes);
  if (!ids.length) errors.push("The graph has no agents.");
  for (const id of ids) if (!agents[id]) errors.push(`Node references a missing agent (${id}).`);
  for (const e of g.edges) {
    if (e.from === e.to) errors.push(`Self-loop on “${agents[e.from]?.name ?? e.from}”.`);
    if (!g.nodes[e.from] || !g.nodes[e.to]) errors.push("Edge references a missing node.");
    if (e.type === "conditional" && !e.condition) warnings.push(`Conditional edge ${agents[e.from]?.name} → ${agents[e.to]?.name} has no condition (always fires).`);
  }
  // cycle detection on dependency edges
  const adj = new Map<string, string[]>();
  g.edges.filter((e) => e.type !== "feedback").forEach((e) => (adj.get(e.from) ?? adj.set(e.from, []).get(e.from)!).push(e.to));
  const color = new Map<string, 0 | 1 | 2>();
  let cycle: string[] | null = null;
  const stack: string[] = [];
  const dfs = (n: string) => {
    color.set(n, 1); stack.push(n);
    for (const m of adj.get(n) ?? []) {
      if (cycle) return;
      if (color.get(m) === 1) { cycle = [...stack.slice(stack.indexOf(m)), m]; return; }
      if (!color.get(m)) dfs(m);
    }
    stack.pop(); color.set(n, 2);
  };
  ids.forEach((n) => !cycle && !color.get(n) && dfs(n));
  if (cycle) errors.push(`Cycle detected: ${(cycle as string[]).map((c) => agents[c]?.name ?? c).join(" → ")}. Use a Feedback edge for intentional loops.`);
  for (const e of g.edges.filter((x) => x.type === "feedback")) {
    if (!reachable(adj, e.to, e.from)) warnings.push(`Feedback edge ${agents[e.from]?.name} → ${agents[e.to]?.name}: target is not upstream of source.`);
  }
  const linked = new Set(g.edges.flatMap((e) => [e.from, e.to]));
  if (ids.length > 1) ids.filter((i) => !linked.has(i)).forEach((i) => warnings.push(`“${agents[i]?.name ?? i}” is not connected.`));
  const out = new Map<string, number>();
  g.edges.forEach((e) => out.set(e.from, (out.get(e.from) ?? 0) + 1));
  out.forEach((n, id) => n > g.maxParallel * 3 && warnings.push(`“${agents[id]?.name}” fans out to ${n} agents (max parallel ${g.maxParallel}); they will be queued.`));
  return { errors, warnings, cycle };
}

export function reachable(adj: Map<string, string[]>, from: string, to: string): boolean {
  const seen = new Set<string>([from]);
  const q = [from];
  while (q.length) { const n = q.shift()!; if (n === to) return true; for (const m of adj.get(n) ?? []) if (!seen.has(m)) { seen.add(m); q.push(m); } }
  return false;
}

/** Tasks lying on any dependency path from `a` down to `r` (inclusive): the segment re-run by a feedback loop. */
export function loopSegment(plan: PlanTask[], a: string, r: string): Set<string> {
  const fwd = new Map<string, string[]>();
  plan.forEach((t) => t.deps.forEach((d) => (fwd.get(d) ?? fwd.set(d, []).get(d)!).push(t.id)));
  const down = new Set<string>([a]);
  const q = [a];
  while (q.length) { const n = q.shift()!; for (const m of fwd.get(n) ?? []) if (!down.has(m)) { down.add(m); q.push(m); } }
  const back = new Map(plan.map((t) => [t.id, t.deps]));
  const up = new Set<string>([r]);
  const q2 = [r];
  while (q2.length) { const n = q2.shift()!; for (const m of back.get(n) ?? []) if (!up.has(m)) { up.add(m); q2.push(m); } }
  return new Set([...down].filter((x) => up.has(x)));
}

export const edgeLabel: Record<GraphEdge["type"], string> = {
  sequential: "Sequential", parallel: "Parallel", conditional: "Conditional", delegation: "Delegation", review: "Review", feedback: "Feedback loop",
  hierarchical: "Hierarchical", supervisor: "Supervisor/Worker", artifact: "Shared artifact", approval: "Human approval",
};
export const edgeColor: Record<GraphEdge["type"], string> = {
  sequential: "#94a3b8", parallel: "#38bdf8", conditional: "#f59e0b", delegation: "#a78bfa", review: "#34d399", feedback: "#f87171",
  hierarchical: "#fb7185", supervisor: "#f472b6", artifact: "#2dd4bf", approval: "#facc15",
};
