import type { ModelInfo, Usage } from "./types";
import { digits } from "./i18n";
import type { Lang } from "./types";

/** Heuristic estimate (no tokenizer dependency). Always flagged `estimated` in usage records. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let ascii = 0, other = 0;
  for (let i = 0; i < text.length; i++) (text.charCodeAt(i) < 128 ? ascii++ : other++);
  return Math.ceil(ascii / 3.8 + other / 1.7);
}
export const IMAGE_TOKENS = 800;

export function costOf(model: Pick<ModelInfo, "priceIn" | "priceOut" | "priceCached"> | undefined, u: Pick<Usage, "input" | "output" | "cached">): number {
  if (!model) return 0;
  const cachedRate = model.priceCached ?? model.priceIn ?? 0;
  const fresh = Math.max(0, u.input - u.cached);
  return (fresh * (model.priceIn ?? 0) + u.cached * cachedRate + u.output * (model.priceOut ?? 0)) / 1_000_000;
}

export const emptyUsage = (): Usage => ({ input: 0, output: 0, cached: 0, reasoning: 0, estimated: false });
export function addUsage(a: Usage, b: Usage): Usage {
  return { input: a.input + b.input, output: a.output + b.output, cached: a.cached + b.cached, reasoning: (a.reasoning ?? 0) + (b.reasoning ?? 0), estimated: a.estimated || b.estimated };
}

export interface BudgetPlan { status: "ok" | "optimized" | "over"; inputTokens: number; window: number; remaining: number | null; message?: string }
/** Pre-flight budget check: context window + remaining token budget. */
export function planBudget(inputTokens: number, reserveOut: number, window: number | undefined, remainingBudget: number | null): BudgetPlan {
  const win = window ?? 128_000;
  const need = inputTokens + reserveOut;
  if (need > win) return { status: "over", inputTokens, window: win, remaining: remainingBudget, message: `Input (${inputTokens}) + output reserve exceeds the context window (${win}).` };
  if (remainingBudget !== null && need > remainingBudget) return { status: "over", inputTokens, window: win, remaining: remainingBudget, message: `Estimated ${need} tokens exceeds the remaining budget (${remainingBudget}).` };
  return { status: "ok", inputTokens, window: win, remaining: remainingBudget };
}

/**
 * Effective input budget for one conversation. By default the whole model
 * context window is usable (minus the output reserve) — there is no artificial
 * 32k cap. A user-chosen cap (`conv.tokenBudget`) still narrows it; 0/undefined
 * means unlimited (full window).
 */
export function contextWindowBudget(window: number | undefined, maxOutput: number | undefined, cap?: number): number {
  const win = window && window > 0 ? window : 128_000;
  const reserve = Math.max(0, Math.min(maxOutput && maxOutput > 0 ? maxOutput : 4096, Math.floor(win * 0.5)));
  const full = Math.max(500, win - reserve);
  return cap && cap > 0 ? Math.min(cap, full) : full;
}

export const fmtNum = (n: number, lang?: Lang) => digits(n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e4 ? (n / 1e3).toFixed(1) + "k" : String(Math.round(n)), lang);
export const fmtUsd = (n: number, lang?: Lang) => digits(n === 0 ? "$0" : n < 0.01 ? "$" + n.toFixed(5) : "$" + n.toFixed(n < 1 ? 4 : 2), lang);
