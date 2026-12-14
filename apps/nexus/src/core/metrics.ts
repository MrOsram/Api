import type { ToolLog } from "./types";

/**
 * Tool and skill evaluation, computed from local logs only.
 *
 * There is no telemetry and no hidden service: these numbers come from calls the
 * user already made in this browser, which also means they start empty and honest
 * rather than pre-filled with flattering figures.
 */

export interface ToolMetrics {
  tool: string;
  calls: number;
  successes: number;
  failures: number;
  denied: number;
  /** success / calls, 0 when unused. */
  reliability: number;
  /** Mean duration of successful calls, ms. */
  avgMs: number;
  /** Share of calls whose output the model never cited — a proxy for waste. */
  unnecessaryRate: number;
}

export interface SkillMetrics {
  skill: string;
  activations: number;
  /** activations that produced at least one executed step. */
  executed: number;
  /** activations that produced a different tool choice than the default plan. */
  influenced: number;
  costTokens: number;
}

export function toolMetrics(logs: ToolLog[], o: { since?: number } = {}): ToolMetrics[] {
  const rows = logs.filter((l) => (o.since ? l.ts >= o.since : true));
  const by = new Map<string, ToolMetrics>();
  for (const l of rows) {
    const m = by.get(l.tool) ?? { tool: l.tool, calls: 0, successes: 0, failures: 0, denied: 0, reliability: 0, avgMs: 0, unnecessaryRate: 0 };
    // denials are a policy outcome, not a tool defect — they are counted apart
    if (l.error && /denied/i.test(l.error)) m.denied++;
    else {
      m.calls++;
      if (l.error) m.failures++;
      else { m.successes++; m.avgMs += l.ms ?? 0; }
    }
    if (!l.error && l.output.length < 40) m.unnecessaryRate += 1; // empty-ish result
    by.set(l.tool, m);
  }
  for (const m of by.values()) {
    m.reliability = m.calls ? m.successes / m.calls : 0;
    m.avgMs = m.successes ? Math.round(m.avgMs / m.successes) : 0;
    m.unnecessaryRate = m.calls ? m.unnecessaryRate / m.calls : 0;
  }
  return [...by.values()].sort((a, b) => b.calls - a.calls);
}

export type Flag = "unused" | "unreliable" | "expensive" | "noisy" | "duplicate";
export interface Flagged { tool: string; flags: Flag[]; note: string }

/**
 * Auto-flagging. Each flag carries the action to take, because "this tool looks
 * bad" without a remedy is just noise.
 */
export function flagTools(metrics: ToolMetrics[], enabled: string[], o: { duplicateOf?: Record<string, string>; minCalls?: number } = {}): Flagged[] {
  const minCalls = o.minCalls ?? 3;
  const out: Flagged[] = [];
  for (const id of enabled) {
    const m = metrics.find((x) => x.tool === id);
    const flags: Flag[] = [];
    const notes: string[] = [];
    if (!m || m.calls === 0) { flags.push("unused"); notes.push("never called — consider removing it from the agent"); }
    else {
      if (m.calls >= minCalls && m.reliability < 0.6) { flags.push("unreliable"); notes.push(`${Math.round(m.reliability * 100)}% success over ${m.calls} calls`); }
      if (m.calls >= minCalls && m.unnecessaryRate > 0.5) { flags.push("noisy"); notes.push("more than half of its results were empty or unused"); }
      if (m.calls >= minCalls && m.avgMs > 15_000) { flags.push("expensive"); notes.push(`${(m.avgMs / 1000).toFixed(1)}s average — cache or defer it`); }
    }
    if (o.duplicateOf?.[id]) { flags.push("duplicate"); notes.push(`overlaps ${o.duplicateOf[id]} — keep one`); }
    if (flags.length) out.push({ tool: id, flags, note: notes.join("; ") });
  }
  return out;
}

/** Selection quality is only meaningful against a labelled set; this scores one. */
export interface SelectionCase { text: string; expected: string[]; actual: string[] }
export interface SelectionScore {
  cases: number;
  correct: number;
  correctRate: number;
  /** Invocations that should not have happened at all. */
  unnecessary: number;
  unnecessaryRate: number;
  /** Cases where the right tool was chosen but a required one was omitted. */
  partial: number;
}

export function scoreSelection(cases: SelectionCase[]): SelectionScore {
  if (!cases.length) return { cases: 0, correct: 0, correctRate: 0, unnecessary: 0, unnecessaryRate: 0, partial: 0 };
  let correct = 0, unnecessary = 0, partial = 0;
  for (const c of cases) {
    const exp = new Set(c.expected), act = new Set(c.actual);
    const extra = [...act].filter((x) => !exp.has(x));
    const missing = [...exp].filter((x) => !act.has(x));
    unnecessary += extra.length;
    if (!extra.length && !missing.length) correct++;
    else if (missing.length && extra.length === 0) partial++;
  }
  return {
    cases: cases.length, correct, correctRate: correct / cases.length,
    unnecessary, unnecessaryRate: unnecessary / cases.length, partial,
  };
}
