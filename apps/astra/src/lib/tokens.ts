import type { Message, ModelSpec, RunMode } from './types';
import { activeLangOf, type Lang } from './i18n';
import type { WireMessage } from './api';

/* Token estimation — deliberately conservative and always flagged as estimated
   until the provider returns real usage. */

const CJK = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/;
const ARABIC = /[\u0600-\u06FF]/;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  const words = text.split(/\s+/).filter(Boolean).length;
  if (CJK.test(text)) return Math.ceil(text.length / 2);
  if (ARABIC.test(text)) return Math.ceil(text.length / 2.6);
  return Math.ceil(Math.max(words * 1.32, text.length / 4.1));
}

export function estimateMessages(messages: WireMessage[], system?: string): number {
  let t = system ? estimateTokens(system) + 4 : 0;
  for (const m of messages) t += estimateTokens(m.content) + 8;
  return t;
}

export function costOf(model: ModelSpec | undefined, input: number, output: number, cached = 0): number {
  if (!model) return 0;
  const ip = model.caps.inputPrice;
  const op = model.caps.outputPrice;
  if (ip == null && op == null) return 0;
  const billableIn = Math.max(0, input - cached);
  return ((ip ?? 0) * billableIn + (op ?? 0) * output) / 1_000_000;
}

/* Readouts follow the language of the chrome: Persian gets Persian digits, so a
   dashboard full of Latin numerals does not look like a half-finished translation. */
const digits = (s: string, lang: Lang) => (lang === 'fa' ? s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : s);

export const fmtTokens = (n: number, lang: Lang = activeLangOf()) =>
  digits(n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`, lang);

export const fmtUsd = (n: number, lang: Lang = activeLangOf()) =>
  digits(n === 0 ? '$0.00' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`, lang);

/* --------------------------- context window engine -------------------------- */

export interface ContextPlan {
  kept: WireMessage[];
  dropped: number;
  summarizedInto: number;
  estimated: number;
  fits: boolean;
  budgetTokens: number;
  contextWindow: number | null;
  warnings: string[];
}

/**
 * Sliding window + rolling hierarchical summary + duplicate removal.
 * Old messages are folded into a retained summary instead of vanishing.
 */
export function planContext(
  messages: WireMessage[],
  system: string | undefined,
  opts: { budgetTokens: number; contextWindow: number | null; summary?: string; reserveOutput: number },
): ContextPlan {
  const warnings: string[] = [];
  const usable = Math.max(1024, opts.budgetTokens - opts.reserveOutput);
  const seen = new Set<string>();
  const deduped: WireMessage[] = [];
  let dupes = 0;
  for (const m of messages) {
    const sig = `${m.role}:${m.content.slice(0, 240)}`;
    if (m.role !== 'system' && seen.has(sig)) { dupes++; continue; }
    seen.add(sig);
    deduped.push(m);
  }
  if (dupes) warnings.push(`${dupes} duplicate message${dupes > 1 ? 's' : ''} removed`);

  const sysCost = system ? estimateTokens(system) + 4 : 0;
  const summaryCost = opts.summary ? estimateTokens(opts.summary) + 12 : 0;

  // keep the newest messages that fit
  const kept: WireMessage[] = [];
  let used = sysCost + summaryCost;
  let dropped = 0;
  for (let i = deduped.length - 1; i >= 0; i--) {
    const cost = estimateTokens(deduped[i].content) + 8;
    if (used + cost > usable) { dropped = deduped.length - i; break; }
    used += cost;
    kept.unshift(deduped[i]);
  }
  if (dropped === 0 && deduped.length) dropped = 0;
  else if (dropped > 0 && kept.length === 0) { kept.push(deduped[deduped.length - 1]); dropped = Math.max(0, deduped.length - 1); }

  const estimated = used;
  const window = opts.contextWindow;
  const fits = window == null ? estimated <= opts.budgetTokens : estimated + opts.reserveOutput <= window;
  if (window && estimated + opts.reserveOutput > window)
    warnings.push(`Estimated ${estimated.toLocaleString()} + ${opts.reserveOutput.toLocaleString()} reserved exceeds the ${window.toLocaleString()} context window`);
  if (dropped) warnings.push(`${dropped} earlier message(s) folded into the rolling summary`);
  if (estimated > opts.budgetTokens)
    warnings.push(`Context is above the ${opts.budgetTokens.toLocaleString()} token budget for this conversation`);

  return { kept, dropped, summarizedInto: dropped ? 1 : 0, estimated, fits, budgetTokens: opts.budgetTokens, contextWindow: window, warnings };
}

/** Builds the rolling summary instruction used when messages get folded away. */
export function summaryInstruction(dropped: number): string {
  return `[context] ${dropped} earlier message(s) were folded into a rolling summary to stay inside the token budget. Do not ask the user to repeat them; infer continuity from what remains.`;
}

/* ---------------------------- smart model routing -------------------------- */

export interface RouteCandidate { id: string; label: string; inputPrice: number | null; outputPrice: number | null; reasoning: boolean; contextWindow: number | null }

export type TaskClass = 'classify' | 'summarize' | 'draft' | 'code' | 'analysis' | 'final';

const COMPLEXITY: Record<TaskClass, number> = { classify: 1, summarize: 2, draft: 3, code: 4, analysis: 5, final: 5 };

export function classifyTask(text: string, mode: RunMode): TaskClass {
  if (mode === 'code') return 'code';
  if (mode === 'research') return 'analysis';
  if (mode === 'plan') return 'analysis';
  if (mode === 'creative') return 'draft';
  if (mode === 'think') return 'analysis';
  const t = text.toLowerCase();
  if (/^(hi|hello|سلام|thanks|ممنون)\b/.test(t) && text.length < 40) return 'classify';
  if (t.includes('summar') || t.includes('خلاصه')) return 'summarize';
  if (/```|function|bug|refactor|test\(/.test(t)) return 'code';
  if (text.length > 600) return 'analysis';
  return 'draft';
}

export interface RouteDecision { modelId: string; reason: string; taskClass: TaskClass; estimatedCost: number }

/** Picks the cheapest model that can still do the job. Always explainable. */
export function routeModel(
  task: TaskClass,
  models: ModelSpec[],
  preferred: string,
  inputTokens: number,
  outputTokens = 700,
): RouteDecision {
  const need = COMPLEXITY[task];
  const usable = models.filter((m) => !m.disabled && m.caps.contextWindow !== 0);
  const scored = usable.map((m) => {
    const reasoningOk = need >= 4 ? m.caps.reasoning !== false : true;
    const ctxOk = m.caps.contextWindow == null || m.caps.contextWindow >= 32000;
    const score = (reasoningOk ? 2 : 0) + (ctxOk ? 1 : 0) + (m.caps.tools === true ? 1 : 0);
    const cost = costOf(m, inputTokens, outputTokens);
    return { m, score, cost };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.cost - b.cost));
  const chosen = scored[0];
  const pref = usable.find((m) => m.id === preferred);
  if (pref && (task === 'final' || task === 'analysis')) {
    return { modelId: pref.id, reason: 'pinned for this task class', taskClass: task, estimatedCost: costOf(pref, inputTokens, outputTokens) };
  }
  if (!chosen) return { modelId: preferred, reason: 'no routable model — using pinned selection', taskClass: task, estimatedCost: 0 };
  return {
    modelId: chosen.m.id,
    reason: `${task} · needs ${need >= 4 ? 'reasoning-capable' : 'efficient'} model · est. ${fmtUsd(chosen.cost)}`,
    taskClass: task,
    estimatedCost: chosen.cost,
  };
}

export function totalUsage(rows: { input: number; output: number; cached: number; costUsd: number }[]) {
  return rows.reduce((a, r) => ({
    input: a.input + r.input, output: a.output + r.output,
    cached: a.cached + r.cached, cost: a.cost + r.costUsd,
  }), { input: 0, output: 0, cached: 0, cost: 0 });
}

export function messagesOf(msgs: Message[]): WireMessage[] {
  return msgs.filter((m) => !m.error && m.role !== 'tool').map((m) => {
    const images = (m.attachments || [])
      .filter((a) => a.mime.startsWith('image/') && a.data?.startsWith('data:'))
      .map((a) => ({ mime: a.mime, data: a.data as string }));
    return { role: m.role as 'user' | 'assistant', content: m.content, ...(images.length ? { images } : {}) };
  });
}
