import type { Agent, Skill } from "./types";
import { D } from "./deps";
import { checkCapabilities, isFullAutonomy, toolCapabilities } from "./permissions";
import { DEFAULT_TOOL_CONFIG, allTools, type ToolCtx } from "./tools";
import { validateArgs } from "./schema";
import { reference as readReference, DEFAULT_META } from "./skills";

/**
 * Level 4 of a skill: actually running its steps.
 *
 * The ladder is now complete end to end — discovery, activation, references, and
 * execution. A step is a named tool call with a hint; the runner resolves the tool,
 * runs the same capability gate and approval prompt as any other call, and records
 * what happened. A step whose tool is not enabled fails with that reason instead of
 * being skipped quietly.
 */

export interface StepResult {
  name: string;
  tool: string;
  status: "done" | "denied" | "error" | "skipped";
  output?: string;
  error?: string;
  ms: number;
}

export interface SkillRunResult {
  skill: string;
  steps: StepResult[];
  ok: boolean;
  /** Reference files loaded during the run (level 3), for the trace. */
  references: string[];
}

export interface RunSkillOpts {
  skill: Skill;
  agent: Agent | null;
  projectId: string;
  /** Values the caller supplies for the step hints, keyed by step name. */
  values?: Record<string, Record<string, unknown>>;
  /** Optional exact step names; omitted means all declared steps. */
  stepNames?: string[];
  /** Stop before running anything: used by the UI to preview the plan. */
  dryRun?: boolean;
  signal?: AbortSignal;
  onStep?: (r: StepResult) => void;
  /** Called when a step needs a reference file, so the trace can show level 3. */
  onReference?: (name: string) => void;
  /** Tool helpers supplied by the active agent runtime (image, media, delegation, attachments). */
  toolContext?: Partial<ToolCtx>;
  /** Shared with direct tool calls so skill steps consume the same per-agent budget. */
  toolBudget?: { remaining: number; perTool: Map<string, number> };
}

export async function runSkill(o: RunSkillOpts): Promise<SkillRunResult> {
  const meta = o.skill.meta ?? DEFAULT_META;
  const tools = allTools();
  const steps: StepResult[] = [];
  const references: string[] = [];
  const selectedStepNames = o.stepNames ? new Set(o.stepNames) : undefined;
  const fullAuto = isFullAutonomy(D().settings());
  const unknownSteps = selectedStepNames && [...selectedStepNames].filter((name) => !meta.execution.some((step) => step.name === name));
  if (unknownSteps?.length) throw new Error(`Unknown skill step${unknownSteps.length === 1 ? "" : "s"}: ${unknownSteps.join(", ")}`);

  // Level 3 happens lazily: any reference the step hints mention is loaded now.
  for (const ref of meta.references) {
    if (Object.values(o.values ?? {}).some((v) => JSON.stringify(v).includes(ref.name))) {
      const r = readReference(o.skill, ref.name);
      if (r.ok) { references.push(ref.name); o.onReference?.(ref.name); }
    }
  }

  if (!meta.enabled) {
    return { skill: o.skill.name, steps: [], ok: false, references, };
  }

  let processedSteps = 0;
  for (const step of meta.execution) {
    if (selectedStepNames && !selectedStepNames.has(step.name)) {
      const r: StepResult = { name: step.name, tool: step.tool, status: "skipped", output: "Not selected for this run.", ms: 0 };
      steps.push(r); o.onStep?.(r);
      continue;
    }
    if (!fullAuto && processedSteps >= 12) {
      const r: StepResult = { name: step.name, tool: step.tool, status: "skipped", error: "Skill execution is capped at 12 selected steps per run.", ms: 0 };
      steps.push(r); o.onStep?.(r);
      break;
    }
    processedSteps++;
    if (o.signal?.aborted) {
      const r: StepResult = { name: step.name, tool: step.tool, status: "skipped", error: "Run cancelled.", ms: 0 };
      steps.push(r); o.onStep?.(r);
      break;
    }
    const tool = tools.find((t) => t.id === step.tool || t.name === step.tool);
    if (!tool) {
      const r: StepResult = { name: step.name, tool: step.tool, status: "error", error: `Tool “${step.tool}” is not available in this build.`, ms: 0 };
      steps.push(r); o.onStep?.(r); continue;
    }
    if (o.dryRun) {
      const r: StepResult = { name: step.name, tool: tool.id, status: "skipped", output: `would run: ${step.hint}`, ms: 0 };
      steps.push(r); o.onStep?.(r); continue;
    }
    if (o.toolBudget && o.toolBudget.remaining <= 0) {
      const r: StepResult = { name: step.name, tool: tool.id, status: "skipped", error: "Agent tool-call budget exhausted.", ms: 0 };
      steps.push(r); o.onStep?.(r);
      break;
    }
    if (o.toolBudget) o.toolBudget.remaining--;
    const cfg = { ...DEFAULT_TOOL_CONFIG, ...D().toolConfig(tool.id) };
    const count = (o.toolBudget?.perTool.get(tool.id) ?? 0) + 1;
    o.toolBudget?.perTool.set(tool.id, count);
    const dec = !fullAuto && cfg.maxCallsPerRun > 0 && count > cfg.maxCallsPerRun
      ? { decision: "deny" as const, reason: "Per-run call limit reached" }
      : checkCapabilities(o.agent, { ...tool, caps: toolCapabilities(tool.id, tool.category) } as never, cfg);
    const t0 = performance.now();
    if (dec.decision === "deny") {
      const r: StepResult = { name: step.name, tool: tool.id, status: "denied", error: dec.reason, ms: 0 };
      steps.push(r); o.onStep?.(r); continue;
    }
    if (dec.decision === "ask" && !fullAuto) {
      const go = await D().confirm({
        title: `Skill step “${step.name}” needs approval`,
        detail: `${o.skill.name} → ${tool.name}\n${step.hint}\n(${dec.reason})`,
        risk: tool.readOnly ? "low" : "high",
      });
      if (!go) {
        const r: StepResult = { name: step.name, tool: tool.id, status: "denied", error: "Denied by user", ms: 0 };
        steps.push(r); o.onStep?.(r); continue;
      }
    }
    try {
      const args = o.values?.[step.name] ?? inferArgs(step.hint, tool.params);
      const validated = validateArgs(tool.params, args);
      if (!validated.ok) throw new Error(`Invalid skill step arguments: ${validated.error}`);
      const out = await tool.run(validated.args, {
        ...o.toolContext, projectId: o.projectId, agent: o.agent, depth: 0, signal: o.signal,
      });
      const r: StepResult = { name: step.name, tool: tool.id, status: "done", output: out.slice(0, 2000), ms: Math.round(performance.now() - t0) };
      steps.push(r); o.onStep?.(r);
      D().logTool({ id: `sk-${Date.now().toString(36)}-${steps.length}`, ts: Date.now(), tool: tool.id, agentId: o.agent?.id, args: JSON.stringify(args).slice(0, 400), output: out.slice(0, 1200), ms: r.ms });
    } catch (e) {
      const r: StepResult = { name: step.name, tool: tool.id, status: "error", error: (e as Error).message, ms: Math.round(performance.now() - t0) };
      steps.push(r); o.onStep?.(r);
    }
  }
  return { skill: o.skill.name, steps, ok: !o.signal?.aborted && steps.every((s) => s.status === "done" || s.status === "skipped" && !s.error), references };
}

/**
 * Step hints are written for a human ("name the owning file"), so an automatic
 * run needs a sensible default. Explicit values always win; otherwise a single
 * required parameter is left empty for the tool to report precisely, rather than
 * inventing input.
 */
export function inferArgs(hint: string, params: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, desc] of Object.entries(params)) {
    const quoted = new RegExp(`${key}\\s*[:=]\\s*["“”']([^"”’]+)["”’]`, "i").exec(hint);
    if (quoted) { out[key] = quoted[1]; continue; }
    if (/optional|may be omitted/i.test(desc)) continue;
    if (/limit|count|max/i.test(key)) out[key] = 5;
    else if (/true or false|boolean/i.test(desc)) out[key] = true;
  }
  return out;
}
