import type { AgentConfig, AgentGraph, ArtifactEnvelope, GraphEdge, NodeStatus, TokenUsage } from './types';
import { streamChat, ProviderError } from './api';
import { KeyVault } from './storage';
import { estimateTokens, planContext, summaryInstruction } from './tokens';
import type { ProviderConfig, ModelSpec } from './types';

export const EDGE_KINDS: { id: GraphEdge['kind']; label: string; desc: string }[] = [
  { id: 'sequential', label: 'Sequential', desc: 'B runs after A finishes' },
  { id: 'parallel', label: 'Parallel', desc: 'A and B may run at the same time' },
  { id: 'conditional', label: 'Conditional', desc: 'B runs only when the condition holds' },
  { id: 'delegation', label: 'Delegation', desc: 'A hands a subtask to B' },
  { id: 'review', label: 'Review', desc: 'B reviews A output and reports back' },
  { id: 'feedback', label: 'Feedback loop', desc: 'B result can send work back to A (bounded)' },
  { id: 'hierarchical', label: 'Hierarchical', desc: 'Parent owns child lifecycle' },
  { id: 'supervisor', label: 'Supervisor / worker', desc: 'A dispatches and aggregates, B executes' },
  { id: 'artifact', label: 'Shared artifact', desc: 'Both read the same artifact' },
  { id: 'approval', label: 'Human approval', desc: 'Pauses until the operator approves' },
];

export function outgoing(g: AgentGraph, nodeId: string): GraphEdge[] { return g.edges.filter((e) => e.from === nodeId); }
export function incoming(g: AgentGraph, nodeId: string): GraphEdge[] { return g.edges.filter((e) => e.to === nodeId); }

export interface Validation { ok: boolean; cycles: string[][]; orphans: string[]; issues: string[] }

/** Kahn's algorithm — detects feedback loops before anything is dispatched. */
export function validateGraph(g: AgentGraph): Validation {
  const ids = g.nodes.map((n) => n.id);
  const indeg = new Map<string, number>(ids.map((i) => [i, 0]));
  const adj = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const e of g.edges) {
    if (!indeg.has(e.to) || !adj.has(e.from)) continue;
    if (e.kind === 'feedback') continue; // feedback edges are explicitly bounded
    indeg.set(e.to, indeg.get(e.to)! + 1);
    adj.get(e.from)!.push(e.to);
  }
  const queue = ids.filter((i) => indeg.get(i) === 0);
  const order: string[] = [];
  while (queue.length) {
    const n = queue.shift()!;
    order.push(n);
    for (const m of adj.get(n) || []) {
      indeg.set(m, indeg.get(m)! - 1);
      if (indeg.get(m) === 0) queue.push(m);
    }
  }
  const remaining = ids.filter((i) => !order.includes(i));
  const issues: string[] = [];
  if (!g.nodes.length) issues.push('Graph has no nodes');
  if (remaining.length) issues.push(`Cycle detected involving ${remaining.length} node(s)`);
  const connected = new Set<string>();
  g.edges.forEach((e) => { connected.add(e.from); connected.add(e.to); });
  const orphans = ids.filter((i) => !connected.has(i));
  if (orphans.length) issues.push(`${orphans.length} node(s) are not wired to anything`);
  const multiRoot = ids.filter((i) => incoming(g, i).length === 0 && ids.length > 1);
  if (multiRoot.length > 1) issues.push(`${multiRoot.length} independent entry points — they will run in parallel`);
  return { ok: remaining.length === 0 && g.nodes.length > 0, cycles: remaining.length ? [remaining] : [], orphans, issues };
}

/** Dependency levels: every node in level N only depends on levels < N. */
export function schedule(g: AgentGraph): string[][] {
  const v = validateGraph(g);
  const indeg = new Map<string, number>(g.nodes.map((n) => [n.id, 0]));
  const adj = new Map<string, string[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of g.edges) {
    if (e.kind === 'feedback' || !indeg.has(e.to)) continue;
    indeg.set(e.to, indeg.get(e.to)! + 1);
    adj.get(e.from)!.push(e.to);
  }
  const levels: string[][] = [];
  let frontier = g.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const done = new Set<string>();
  let guard = 0;
  while (frontier.length && guard++ < 500) {
    levels.push([...frontier]);
    frontier.forEach((f) => done.add(f));
    const next: string[] = [];
    for (const f of frontier) {
      for (const m of adj.get(f) || []) {
        indeg.set(m, indeg.get(m)! - 1);
        if (indeg.get(m) === 0 && !done.has(m)) next.push(m);
      }
    }
    frontier = next;
  }
  if (!v.ok && done.size < g.nodes.length) {
    const rest = g.nodes.filter((n) => !done.has(n.id)).map((n) => n.id);
    if (rest.length) levels.push(rest);
  }
  return levels;
}

export interface RunHooks {
  onStatus: (nodeId: string, status: NodeStatus, detail?: string) => void;
  onEnvelope: (nodeId: string, env: ArtifactEnvelope) => void;
  onTokens: (nodeId: string, usage: TokenUsage, costUsd: number) => void;
  onError: (nodeId: string, err: string) => void;
}

export interface RunOptions {
  graph: AgentGraph;
  agents: Record<string, AgentConfig>;
  providers: Record<string, ProviderConfig>;
  models: Record<string, ModelSpec[]>;
  seed: string;
  maxParallel: number;
  signal: AbortSignal;
  hooks: RunHooks;
  /** shared artifacts keyed by producing node id */
  onArtifact?: (nodeId: string, env: ArtifactEnvelope) => void;
}

async function mapLimit<T>(items: T[], limit: number, fn: (t: T) => Promise<void>): Promise<void> {
  const q = [...items];
  const workers = Array.from({ length: Math.max(1, Math.min(limit, q.length)) }, async () => {
    while (q.length) {
      const item = q.shift();
      if (item === undefined) break;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/** Executes the graph level by level with bounded concurrency. */
export async function runGraph(o: RunOptions): Promise<ArtifactEnvelope[]> {
  const { graph, hooks, signal } = o;
  const results = new Map<string, ArtifactEnvelope>();
  const levels = schedule(graph);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));

  for (const level of levels) {
    if (signal.aborted) { level.forEach((id) => hooks.onStatus(id, 'cancelled')); break; }
    await mapLimit(level, o.maxParallel, async (nodeId) => {
      const node = byId.get(nodeId);
      if (!node) return;
      const agent = o.agents[node.agentId];
      if (!agent) { hooks.onError(nodeId, 'Agent no longer exists'); hooks.onStatus(nodeId, 'failed'); return; }

      // human-approval gate on incoming approval edges
      const approvals = graph.edges.filter((e) => e.to === nodeId && e.kind === 'approval');
      if (approvals.length) {
        hooks.onStatus(nodeId, 'approval', 'Waiting for operator approval');
        const ok = await new Promise<boolean>((res) => {
          const h = (ev: Event) => res((ev as CustomEvent).detail === 'approve');
          window.addEventListener('graph-approval', h as EventListener, { once: true });
          signal.addEventListener('abort', () => res(false), { once: true });
        });
        if (!ok) { hooks.onStatus(nodeId, 'cancelled'); return; }
      }

      const inputs = incoming(graph, nodeId)
        .map((e) => results.get(e.from))
        .filter(Boolean) as ArtifactEnvelope[];

      hooks.onStatus(nodeId, 'planning');
      const started = Date.now();
      try {
        const provider = o.providers[agent.providerId];
        const key = provider ? KeyVault.get(provider.id) : undefined;
        if (!provider || !key) throw new ProviderError(401, 'No API key for this agent’s provider', 'auth', 'Add and test a key in Providers first.');
        const modelList = o.models[provider.id] || [];
        const model = modelList.find((m) => m.id === agent.modelId) || modelList[0];

        const upstream = inputs.map((i) => `[${i.agentId}] ${i.result}`.slice(0, 4000)).join('\n---\n');
        const objective = `${agent.objectives || agent.description || agent.name}\n\n${upstream ? `Input from upstream agents:\n${upstream}` : o.seed}`;

        const wire = [{ role: 'user' as const, content: objective }];
        const plan = planContext(wire, agent.systemPrompt, {
          budgetTokens: agent.contextBudget,
          contextWindow: model?.caps.contextWindow ?? null,
          reserveOutput: agent.maxOutputTokens,
        });
        const system = [agent.systemPrompt, agent.customInstructions, agent.constraints && `Constraints:\n${agent.constraints}`,
          plan.dropped ? summaryInstruction(plan.dropped) : ''].filter(Boolean).join('\n\n');

        hooks.onStatus(nodeId, 'running');
        let acc = '';
        const res = await streamChat({
          provider, apiKey: key, model: agent.modelId, messages: plan.kept.length ? plan.kept : wire,
          system, signal, temperature: agent.temperature, maxTokens: agent.maxOutputTokens,
          reasoning: agent.reasoning,
          onDelta: (t) => { acc += t; if (t) hooks.onStatus(nodeId, 'running'); },
        });

        const env: ArtifactEnvelope = {
          taskId: `tsk-${nodeId}-${started.toString(36)}`,
          agentId: agent.id,
          status: 'completed',
          objective: objective.slice(0, 400),
          inputRefs: inputs.map((i) => i.taskId),
          result: res.text || acc,
          artifacts: [],
          decisions: [],
          warnings: plan.warnings,
          tokenUsage: res.usage,
          nextActions: outgoing(graph, nodeId).map((e) => `→ ${o.agents[graph.nodes.find((n) => n.id === e.to)?.agentId || '']?.name || e.to}`),
          startedAt: started,
          finishedAt: Date.now(),
        };
        results.set(nodeId, env);
        hooks.onEnvelope(nodeId, env);
        hooks.onTokens(nodeId, res.usage, 0);
        hooks.onStatus(nodeId, 'completed');
      } catch (e) {
        if ((e as Error).name === 'AbortError' || (e as ProviderError).kind === 'aborted') {
          hooks.onStatus(nodeId, 'cancelled'); return;
        }
        const err = e as ProviderError;
        hooks.onError(nodeId, err.message);
        hooks.onStatus(nodeId, 'failed');
        results.set(nodeId, {
          taskId: `tsk-${nodeId}-${started.toString(36)}`, agentId: agent.id, status: 'failed',
          objective: agent.description, inputRefs: [], result: `FAILED: ${err.message}\nHINT: ${err.hint || ''}`,
          artifacts: [], decisions: [], warnings: [err.hint || ''], tokenUsage: { input: 0, output: 0, cached: 0, estimated: true },
          nextActions: [], startedAt: started, finishedAt: Date.now(),
        });
        hooks.onEnvelope(nodeId, results.get(nodeId)!);
      }
    });
  }
  return [...results.values()];
}

export function envelopeToMarkdown(env: ArtifactEnvelope, name: string): string {
  const lines = [
    `### ${name} — ${env.status.toUpperCase()}`,
    `**Task** \`${env.taskId}\` · ${env.tokenUsage.estimated ? '~' : ''}${estimateTokens(env.result)} tokens out`,
    '',
    env.result || '_(no output)_',
  ];
  if (env.warnings.length) lines.push('', ...env.warnings.map((w) => `> ⚠ ${w}`));
  if (env.nextActions.length) lines.push('', ...env.nextActions.map((n) => `- ${n}`));
  return lines.join('\n');
}
