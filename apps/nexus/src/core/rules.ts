import type { TaskClass } from "./selection";

/**
 * Selection rules & routing policies.
 *
 * These are the heuristics that stop a capable system from being an expensive one.
 * They are encoded as code rather than prompt text because a rule in a prompt is a
 * suggestion, and a rule in code is a constraint.
 */

export interface RuleContext {
  text: string;
  classes: TaskClass[];
  /** The model can answer from its own weights with acceptable accuracy. */
  modelKnowsIt: boolean;
  /** The answer depends on something that changed recently. */
  needsFreshness: boolean;
  /** The user pointed at exactly one page/file/repo. */
  singleTarget: boolean;
  /** Independent sub-tasks were detected. */
  independent: boolean;
  /** A previous result for the same call is still valid. */
  cachedValid: boolean;
  /** The upcoming action cannot be undone (send, publish, pay, delete). */
  destructive: boolean;
  /** Tool calls already made in this run. */
  toolCalls: number;
  /** Agents that would be started for this request. */
  agents: number;
  /** Tier price of the chosen model, 0 = cheapest. */
  modelTier: number;
  /** Cheapest tier that satisfies the task. */
  cheapestSufficientTier: number;
}

export interface RuleResult { rule: string; fired: boolean; advice: string }

export interface RuleDef { id: string; title: string; check: (c: RuleContext) => RuleResult }

const DESTRUCTIVE_RX = /\b(send|publish|post|deploy|delete|remove|purchase|buy|pay|transfer|send email|merge|push)\b|ارسال|انتشار|حذف|خرید|پرداخت|ادغام/i;

export function looksDestructive(text: string): boolean {
  return DESTRUCTIVE_RX.test(text ?? "");
}

/** The ten rules, in the order they are evaluated. */
export const RULES: RuleDef[] = [
  {
    id: "no-tool-when-knowledge-suffices",
    title: "No tool if model knowledge suffices",
    check: (c) => ({ rule: "no-tool-when-knowledge-suffices", fired: c.modelKnowsIt && !c.needsFreshness, advice: "answer directly; attaching a tool would add cost without adding accuracy" }),
  },
  {
    id: "no-search-without-freshness",
    title: "No search when freshness is not needed",
    check: (c) => ({ rule: "no-search-without-freshness", fired: !c.needsFreshness && c.classes.includes("web"), advice: "this is a general question, not a current-events one — skip search" }),
  },
  {
    id: "no-crawl-for-one-page",
    title: "No crawl for a single page",
    check: (c) => ({ rule: "no-crawl-for-one-page", fired: c.singleTarget && (c.classes.includes("web") || c.classes.includes("research")), advice: "extract this one page instead of crawling the site" }),
  },
  {
    id: "no-whole-repo-for-one-file",
    title: "No whole-repo read for one file",
    check: (c) => ({ rule: "no-whole-repo-for-one-file", fired: c.singleTarget && c.classes.includes("repository"), advice: "read the named file, not the tree" }),
  },
  {
    id: "one-agent-by-default",
    title: "One agent by default",
    check: (c) => ({ rule: "one-agent-by-default", fired: c.agents > 1 && !c.independent && c.classes.length < 2, advice: "a single agent can finish this; extra agents multiply cost and drift" }),
  },
  {
    id: "parallel-only-when-independent",
    title: "Parallel only for independent work",
    check: (c) => ({ rule: "parallel-only-when-independent", fired: c.independent, advice: "run these branches in parallel" }),
  },
  {
    id: "sequential-when-dependent",
    title: "Sequential when steps depend on each other",
    check: (c) => ({ rule: "sequential-when-dependent", fired: !c.independent && c.classes.length >= 2, advice: "step 2 needs step 1's output — no parallel shortcut" }),
  },
  {
    id: "cheapest-sufficient-model",
    title: "Cheapest sufficient model",
    check: (c) => ({ rule: "cheapest-sufficient-model", fired: c.modelTier > c.cheapestSufficientTier, advice: "a cheaper model meets the same bar for this task" }),
  },
  {
    id: "no-rerun-valid-result",
    title: "Do not re-run a still-valid tool result",
    check: (c) => ({ rule: "no-rerun-valid-result", fired: c.cachedValid, advice: "reuse the cached result; the underlying data has not changed" }),
  },
  {
    id: "confirm-destructive",
    title: "Confirm destructive / irreversible actions",
    check: (c) => ({ rule: "confirm-destructive", fired: c.destructive, advice: "ask the user before this action — it cannot be undone" }),
  },
];

export function evaluateRules(c: RuleContext): RuleResult[] {
  return RULES.map((r) => r.check(c));
}

/** Only the ones that actually change behaviour, for the UI and the trace. */
export const firedRules = (c: RuleContext) => evaluateRules(c).filter((r) => r.fired);

/* ------------------------------- routing policies ------------------------------ */

export interface RoutingPolicy {
  id: "economy" | "balanced" | "quality" | "private";
  title: string;
  description: string;
  /** Multiplier applied to the ranking weights. */
  weights: { suitability: number; quality: number; reliability: number; cost: number; latency: number; privacy: number };
  /** Never start more than this many agents without asking. */
  maxAgents: number;
  /** Prefer the cheapest model that clears the bar. */
  preferCheapModel: boolean;
}

export const POLICIES: Record<RoutingPolicy["id"], RoutingPolicy> = {
  economy: {
    id: "economy", title: "Economy", description: "Do the job at the lowest cost; accept slower or narrower tools.",
    weights: { suitability: 26, quality: 12, reliability: 14, cost: 28, latency: 10, privacy: 10 }, maxAgents: 1, preferCheapModel: true,
  },
  balanced: {
    id: "balanced", title: "Balanced", description: "The default trade-off between quality, cost and privacy.",
    weights: { suitability: 30, quality: 20, reliability: 15, cost: 15, latency: 10, privacy: 10 }, maxAgents: 2, preferCheapModel: false,
  },
  quality: {
    id: "quality", title: "Quality", description: "Prefer the stronger tool and model even when it costs more.",
    weights: { suitability: 32, quality: 30, reliability: 16, cost: 6, latency: 6, privacy: 10 }, maxAgents: 3, preferCheapModel: false,
  },
  private: {
    id: "private", title: "Private", description: "Keep data local; third-party services need explicit approval.",
    weights: { suitability: 26, quality: 14, reliability: 12, cost: 8, latency: 8, privacy: 32 }, maxAgents: 1, preferCheapModel: true,
  },
};

export const DEFAULT_POLICY: RoutingPolicy["id"] = "balanced";
