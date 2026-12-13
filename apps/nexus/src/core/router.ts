import type { ModeId, ModelInfo } from "./types";

export type TaskClass = "simple" | "classify" | "summarize" | "code" | "complex" | "final";
export interface RouteNeeds { images?: boolean; minContext?: number; kind?: ModelInfo["kind"] }
export interface RouteResult { model: ModelInfo; reason: string; taskClass: TaskClass }

export function classifyTask(text: string, mode?: ModeId): TaskClass {
  const t = text.toLowerCase();
  if (mode === "code" || /```|\b(function|class|refactor|bug|stack ?trace|typescript|python|react|sql|regex|compile|unit test)\b|کد|برنامه|باگ/.test(t)) return /architect|design|migrate|entire|whole|security|معماری/.test(t) || t.length > 2500 ? "complex" : "code";
  if (/\b(classify|categorize|label|tag|extract|yes or no)\b|دسته‌?بندی/.test(t) && t.length < 1500) return "classify";
  if (/\b(summari[sz]e|tl;dr|shorten|translate)\b|خلاصه|ترجمه/.test(t)) return "summarize";
  if (mode === "think" || mode === "plan" || mode === "research" || /\b(analy[sz]e|compare|architecture|prove|strategy|trade-?offs?|evaluate|derive|optimi[sz]e)\b|تحلیل|مقایسه|استراتژی/.test(t) || t.length > 4000) return "complex";
  if (t.length < 200) return "simple";
  return "simple";
}

const target: Record<TaskClass, number> = { simple: 1, classify: 1, summarize: 2, code: 3, complex: 4, final: 4 };

/** Picks the cheapest capable model whose tier is closest to what the task needs. */
export function routeModel(text: string, candidates: ModelInfo[], opts: { mode?: ModeId; needs?: RouteNeeds; preferCheap?: boolean; taskClass?: TaskClass } = {}): RouteResult | null {
  const cls = opts.taskClass ?? classifyTask(text, opts.mode);
  const n = opts.needs ?? {};
  const pool = candidates.filter((m) => (m.kind === (n.kind ?? "chat")) && (!n.images || m.caps.imageInput === true) && (!n.minContext || (m.contextWindow ?? Infinity) >= n.minContext));
  if (!pool.length) return null;
  const want = opts.preferCheap && cls !== "complex" && cls !== "final" ? Math.max(1, target[cls] - 1) : target[cls];
  const price = (m: ModelInfo) => (m.priceIn ?? 3) + (m.priceOut ?? 15) * 0.4;
  const scored = pool.map((m) => {
    const tier = m.tier ?? 2;
    const gap = tier >= want ? tier - want : (want - tier) * 2.5; // under-powered is worse than over-powered
    return { m, score: gap * 10 + Math.log10(1 + price(m)) * 3 + (m.caps.streaming === false ? 5 : 0) + (cls === "code" && /code|coder|codestral/i.test(m.id) ? -4 : 0) };
  }).sort((a, b) => a.score - b.score);
  const pick = scored[0].m;
  return { model: pick, taskClass: cls, reason: `${cls} task → tier ${want} target; picked ${pick.name} (tier ${pick.tier ?? "?"}${pick.priceIn !== undefined ? `, $${pick.priceIn}/$${pick.priceOut ?? "?"} per 1M` : ""})` };
}
