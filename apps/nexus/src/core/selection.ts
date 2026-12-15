import type { ModeId } from "./types";
import type { ToolDef } from "./tools";
import { libraryById } from "./library";

/**
 * Intelligent tool selection.
 *
 * The premise: an agent is useful because it knows *when* not to use a tool. A
 * registry of 300 tools must not become 300 tool schemas in every request — that
 * is slower, pricier and measurably worse at picking. So every request is
 * classified, candidates are matched and scored, and only the smallest set that
 * can actually do the job is handed to the model.
 *
 * The weights are user-editable (Settings → Selection) because the right trade-off
 * between quality, cost and privacy is a product decision, not a constant.
 */

export type TaskClass =
  | "conversation" | "knowledge" | "coding" | "repository" | "web" | "research"
  | "browser" | "file" | "image" | "video" | "audio" | "project" | "multi-agent" | "custom";

export interface Weights {
  /** How well the tool fits the classified task. */
  suitability: number;
  /** Expected output quality (how well the tool sees the world). */
  quality: number;
  /** Track record from local tool logs. */
  reliability: number;
  /** Cheaper is better. */
  cost: number;
  /** Faster is better. */
  latency: number;
  /** Local / read-only beats sending data to a third party. */
  privacy: number;
}

export const DEFAULT_WEIGHTS: Weights = { suitability: 30, quality: 20, reliability: 15, cost: 15, latency: 10, privacy: 10 };

/** Cost tier: 0 = free & local, 3 = paid external service. */
export type CostTier = 0 | 1 | 2 | 3;
/** Time to first useful byte, roughly. */
export type LatencyTier = "local" | "fast" | "slow";

export interface Candidate {
  tool: ToolDef;
  /** Classified tasks this tool is suited to. Empty = general purpose. */
  suits: TaskClass[];
  costTier: CostTier;
  latency: LatencyTier;
  /** Free-text note shown in the plan so the choice is explainable. */
  note?: string;
  /** An optional key required by the implementation (checked before exposing the tool). */
  requiresKey?: string;
}

export interface ToolStats { calls: number; failures: number }

export interface TaskAnalysis {
  classes: TaskClass[];
  /** 0 = trivial chat, 1 = one step, 2 = several steps, 3 = deep pipeline. */
  complexity: 0 | 1 | 2 | 3;
  /** The answer must reflect events after the model's cutoff. */
  needsFreshness: boolean;
  /** A wrong answer is expensive: ask for two sources, verify. */
  highAccuracy: boolean;
  /** The user supplied something to operate on (a file, a repo, an image). */
  hasAttachment: boolean;
}

export interface Scored {
  candidate: Candidate;
  score: number;
  /** Per-criterion points, so the plan can be explained rather than asserted. */
  parts: Record<keyof Weights, number>;
}

export interface SelectionPlan {
  analysis: TaskAnalysis;
  chosen: Candidate[];
  rejected: { id: string; reason: string }[];
  /** Why no tool was selected, when that is the right answer. */
  rationale: string;
  estimatedCalls: number;
}

/* ------------------------------- classification ------------------------------ */

const RX = {
  repo: /\b(repo|repository|codebase|git(hub)?|pull request|\bpr\b|commit|branch|diff|monorepo|فایل‌?های پروژه|مخزن|کدبیس)\b/i,
  code: /```|\b(function|class|refactor|bug|stack ?trace|typescript|javascript|python|react|sql|regex|compile|unit test|api|endpoint)\b|کد|برنامه|باگ/i,
  research: /\b(research|study|papers?|literature|survey|cite|citation|sources?|evidence|تحقیق|پژوهش|مقاله|منبع)\b/i,
  web: /\b(latest|news|today|current|price|weather|release|version|who is|what is the .* of|جستجو|اخبار|امروز|آخرین)\b/i,
  browser: /\b(open the (page|site)|click|fill (in|out)|log ?in|screenshot|navigate|browser|مرورگر|سایت را باز)\b/i,
  image: /\b(image|picture|illustration|logo|photo|draw|render an? image|تصویر|عکس|نقاشی)\b/i,
  video: /\b(video|clip|animation|storyboard|ویدیو|ویدئو|انیمیشن)\b/i,
  audio: /\b(audio|voice|speech|transcribe|tts|podcast|صدا|گفتار|تبدیل گفتار)\b/i,
  file: /\b(pdf|docx?|spreadsheet|excel|xlsx|csv|pptx?|slides?|zip|ocr|document|فایل|سند|اکسل|پاورپوینت)\b/i,
  project: /\b(plan|milestone|roadmap|schedule|delegate|assign|track progress|برنامه‌ریزی|زمان‌بندی|تخصیص)\b/i,
  multi: /\b(team|agents|orchestrate|workflow|pipeline|parallel|چند ?ایجنت|تیم|گردش کار)\b/i,
  custom: /\b(custom tool|http request|api endpoint|openapi|swagger|mcp server|custom api)\b|ابزار سفارشی|درخواست http/i,
};

export function classify(text: string, o: { mode?: ModeId; hasAttachment?: boolean; agents?: number } = {}): TaskAnalysis {
  const t = text ?? "";
  const classes: TaskClass[] = [];
  if (RX.repo.test(t)) classes.push("repository");
  if (RX.code.test(t)) classes.push("coding");
  if (RX.research.test(t)) classes.push("research");
  if (RX.web.test(t)) classes.push("web");
  if (RX.browser.test(t)) classes.push("browser");
  if (RX.image.test(t)) classes.push("image");
  if (RX.video.test(t)) classes.push("video");
  if (RX.audio.test(t)) classes.push("audio");
  if (RX.file.test(t) || o.hasAttachment) classes.push("file");
  if (RX.multi.test(t)) classes.push("multi-agent");
  if (RX.custom.test(t)) classes.push("custom");
  if (RX.project.test(t)) classes.push("project");
  if (!classes.length) classes.push(t.length > 240 ? "knowledge" : "conversation");
  if (o.mode === "code") classes.push("coding");
  if (o.mode === "research") classes.push("research");
  if (o.mode === "agent") classes.push("browser");

  const unique = [...new Set(classes)];
  const complexity: TaskAnalysis["complexity"] =
    unique.length >= 3 || /step by step|compare|evaluate|architect|مقایسه|ارزیابی/i.test(t) ? 3
      : unique.length === 2 || t.length > 900 ? 2
        : 1;
  return {
    classes: unique,
    complexity,
    needsFreshness: RX.web.test(t) && /\b(latest|news|today|current|now|price|امروز|آخرین|فعلی)\b/i.test(t),
    highAccuracy: /\b(legal|medical|financial|security|production|مهم|حقوقی|پزشکی|مالی|امنیت)\b/i.test(t),
    hasAttachment: !!o.hasAttachment,
  };
}

/* --------------------------------- scoring ---------------------------------- */

const LAT: Record<LatencyTier, number> = { local: 1, fast: 0.7, slow: 0.3 };
const COST: Record<CostTier, number> = { 0: 1, 1: 0.8, 2: 0.45, 3: 0.2 };

/**
 * Rule-based, deterministic, and explainable by construction.
 * A learned ranker can sit behind this later; without training data it would only
 * hide the reasons, and the reasons are what make the plan auditable.
 */
export function rank(
  candidates: Candidate[],
  a: TaskAnalysis,
  o: { weights?: Partial<Weights>; stats?: Record<string, ToolStats> } = {},
): Scored[] {
  const w = { ...DEFAULT_WEIGHTS, ...o.weights };
  const total = Object.values(w).reduce((x, y) => x + y, 0) || 1;
  return candidates.map((c) => {
    const fit = c.suits.length === 0 ? 0.6 : a.classes.some((k) => c.suits.includes(k)) ? 1 : 0.05;
    const st = o.stats?.[c.tool.id];
    const reliability = st && st.calls > 0 ? Math.max(0, 1 - st.failures / st.calls) : 0.75;
    // privacy: local tools perfect, paid third parties worst
    const privacy = c.costTier === 0 ? 1 : c.costTier === 1 ? 0.8 : c.costTier === 2 ? 0.5 : 0.3;
    const quality = c.costTier === 0 ? 0.8 : c.costTier >= 2 ? 1 : 0.85;
    const parts = {
      suitability: (fit * w.suitability) / total,
      quality: (quality * w.quality) / total,
      reliability: (reliability * w.reliability) / total,
      cost: (COST[c.costTier] * w.cost) / total,
      latency: (LAT[c.latency] * w.latency) / total,
      privacy: (privacy * w.privacy) / total,
    } as Record<keyof Weights, number>;
    const score = Object.values(parts).reduce((x, y) => x + y, 0);
    return { candidate: c, score, parts };
  });
}

/**
 * Hard constraints run before ranking, so a cheaper tool never wins by being
 * cheap when it cannot do the job. Returns a rejection reason per tool.
 */
export function constraints(c: Candidate, a: TaskAnalysis, hasKey: boolean): string | null {
  if (c.tool.sensitive && !hasKey) return "needs a connected provider key";
  if (c.suits.length && !a.classes.some((k) => c.suits.includes(k))) return `not a ${c.suits.join("/")} tool`;
  return null;
}

export interface SelectOpts {
  weights?: Partial<Weights>;
  stats?: Record<string, ToolStats>;
  /** Cap on how many tool schemas the model may see at once. 0/undefined = unlimited. Configurable in Settings. */
  maxTools?: number;
  /** Tools already enabled on the agent; filtering happened upstream. */
  hasKey?: boolean;
  /** Per-tool runtime availability check (credentials, attached repo, capability). */
  hasTool?: (tool: ToolDef) => boolean;
}

const CATALOG_SUITS: Record<string, TaskClass[]> = {
  web_search: ["web", "research", "knowledge", "browser"],
  fetch_url: ["web", "research", "browser", "knowledge"],
  repo_search: ["repository", "coding"],
  repo_read_file: ["repository", "coding"],
  repo_tree: ["repository", "coding"],
  memory_save: ["project", "multi-agent", "knowledge"],
  ask_agent: ["multi-agent", "project"],
  generate_image: ["image"],
};
const CATALOG_COST: Record<string, CostTier> = { web_search: 2, fetch_url: 1, generate_image: 3 };
const CATALOG_LATENCY: Record<string, LatencyTier> = { web_search: "fast", fetch_url: "fast", generate_image: "slow" };
const GROUP_SUITS: Record<string, TaskClass[]> = {
  agents: ["multi-agent", "project"], protocol: ["custom"], browser: ["browser", "web"],
  search: ["web", "research", "knowledge"], code: ["repository", "coding"],
  docs: ["file", "knowledge"], memory: ["project", "knowledge"], ui: ["browser"],
  eval: ["project", "knowledge"], security: ["coding", "repository"], media: ["image", "video", "audio"],
  workflow: ["project", "multi-agent"],
};
const CATEGORY_SUITS: Record<ToolDef["category"], TaskClass[]> = {
  search: ["web", "research", "knowledge"], browser: ["browser", "web", "research"],
  repo: ["repository", "coding"], memory: ["project", "knowledge"],
  agents: ["multi-agent", "project"], media: ["image", "video", "audio"], custom: ["custom"],
};

/** Wrap a real implementation with task-fit, credential, cost and latency metadata. */
export function toCandidate(tool: ToolDef): Candidate {
  const lib = libraryById(tool.id);
  const mediaSuit = tool.id.includes("video") ? ["video"] as TaskClass[]
    : /audio|speech|transcrib|voice|tts/i.test(tool.id) ? ["audio"] as TaskClass[]
      : /image|photo|illustrat/i.test(tool.id) ? ["image"] as TaskClass[] : undefined;
  const suits = CATALOG_SUITS[tool.id] ?? mediaSuit ?? (lib ? GROUP_SUITS[lib.group] : undefined) ?? CATEGORY_SUITS[tool.category];
  const costTier = CATALOG_COST[tool.id] ?? (lib?.requiresKey ? 2 : tool.category === "custom" || tool.sensitive ? 2 : tool.category === "media" ? 3 : 0);
  const latency = CATALOG_LATENCY[tool.id] ?? (lib?.availability === "provider" || lib?.availability === "network-limited" ? "slow" : "local");
  return { tool, suits, costTier, latency, requiresKey: lib?.requiresKey };
}

/**
 * The whole decision, in one call: classify → filter → rank → choose.
 *
 * `noTool` is a first-class outcome. For "what does CRDT mean" the correct plan is
 * zero tools, and the engine says so out loud instead of attaching a search call
 * because it was available.
 */
export function selectTools(text: string, available: ToolDef[], o: SelectOpts & { mode?: ModeId; hasAttachment?: boolean } = {}): SelectionPlan {
  const analysis = classify(text, { mode: o.mode, hasAttachment: o.hasAttachment });
  const candidates = available.map(toCandidate);
  // Tools the user named in the request. An explicit instruction is honoured beyond
  // the score ranking and the maxTools cap: a ceiling shapes the default, never
  // refuses an instruction. Only missing credentials / availability still stand.
  const explicitIds = new Set(available.filter((t) => new RegExp(`\\b${t.id}\\b`, "i").test(text)).map((t) => t.id));
  const rejected: { id: string; reason: string }[] = [];
  const usable: Candidate[] = [];
  for (const c of candidates) {
    // Hide a tool the current workspace cannot execute (missing key, repo, or host capability).
    if (o.hasTool && !o.hasTool(c.tool)) { rejected.push({ id: c.tool.id, reason: "required credential or capability is not available" }); continue; }
    if (c.requiresKey && o.hasKey === false) { rejected.push({ id: c.tool.id, reason: `requires the ${c.requiresKey} key` }); continue; }
    const named = explicitIds.has(c.tool.id);
    // freshness: an offline/local tool cannot answer "what happened today" — but a
    // tool the user named explicitly is still honoured (it will run and be verified).
    if (!named && analysis.needsFreshness && c.costTier === 0 && (["repository", "coding"] as TaskClass[]).some((k) => c.suits.includes(k))) {
      rejected.push({ id: c.tool.id, reason: "cannot provide fresh information" }); continue;
    }
    let bad = constraints(c, analysis, o.hasKey !== false);
    // A named tool is not rejected for mere task-fit mismatch; it was asked for.
    if (bad && named && bad.startsWith("not a ")) bad = null;
    if (bad) { rejected.push({ id: c.tool.id, reason: bad }); continue; }
    usable.push(c);
  }
  const scored = rank(usable, analysis, { weights: o.weights, stats: o.stats }).sort((a, b) => b.score - a.score);
  // 0 or omitted means no artificial ceiling on the default (non-explicit) tools.
  const cap = o.maxTools && o.maxTools > 0 ? o.maxTools : Infinity;
  // A named or task-fit tool is eligible; a tool with no fit is skipped unless named.
  const relevant = scored.filter((s) => explicitIds.has(s.candidate.tool.id) || s.candidate.suits.length === 0 || analysis.classes.some((k) => s.candidate.suits.includes(k)));
  // Explicitly named tools are always chosen; the cap applies only to the rest.
  const named = relevant.filter((s) => explicitIds.has(s.candidate.tool.id));
  const others = relevant.filter((s) => !explicitIds.has(s.candidate.tool.id));
  const chosen = [...named, ...others.slice(0, cap)].map((s) => s.candidate);
  for (const s of others.slice(cap)) rejected.push({ id: s.candidate.tool.id, reason: "lower score than the selected set" });
  const rationale = !chosen.length
    ? analysis.classes.includes("conversation")
      ? "answered from the model alone — no tool needed"
      : "no available tool matches this task"
    : `selected ${chosen.map((c) => c.tool.id).join(", ")} for ${analysis.classes.join(" + ")}`;
  return { analysis, chosen, rejected, rationale, estimatedCalls: chosen.length };
}

/* ------------------------------ plan formatting ----------------------------- */

export interface ExecutionPlan {
  task: string;
  classes: TaskClass[];
  model?: string;
  tools: string[];
  skills: string[];
  stages: { order: number; tools: string[]; parallel: boolean }[];
  estimatedTokens: number;
  estimatedCost: number;
  verification: string[];
}

/**
 * Compact, human-readable plan. Kept short on purpose: the plan is for the user
 * and the execution timeline, never a bloating prompt for the model.
 */
export function buildPlan(o: {
  text: string; plan: SelectionPlan; model?: string; skills?: string[];
  estimateTokens: (s: string) => number; pricePerMTok?: { input: number; output: number };
}): ExecutionPlan {
  const tools = o.plan.chosen.map((c) => c.tool.id);
  // step 1: read/lookup tools; step 2: the tools that only make sense afterwards
  const readish = o.plan.chosen.filter((c) => c.tool.readOnly).map((c) => c.tool.id);
  const writeish = o.plan.chosen.filter((c) => !c.tool.readOnly).map((c) => c.tool.id);
  const stages = [
    ...(readish.length ? [{ order: 1, tools: readish, parallel: readish.length > 1 }] : []),
    ...(writeish.length ? [{ order: readish.length ? 2 : 1, tools: writeish, parallel: false }] : []),
  ];
  const estimatedTokens = o.estimateTokens(o.text) + 900 + tools.length * 180;
  const price = o.pricePerMTok ?? { input: 0, output: 0 };
  const estimatedCost = (estimatedTokens * price.input + 900 * price.output) / 1_000_000;
  const verification: string[] = [];
  if (tools.some((t) => t.startsWith("repo") || t === "fetch_url" || t === "web_search")) verification.push("check the returned sources exist and are readable");
  if (tools.includes("generate_image")) verification.push("confirm an image artifact came back, not just a 200");
  if (!tools.length) verification.push("answer must stand on its own — no external claim");
  return {
    task: o.text.slice(0, 160), classes: o.plan.analysis.classes, model: o.model,
    tools, skills: o.skills ?? [], stages, estimatedTokens, estimatedCost, verification,
  };
}
