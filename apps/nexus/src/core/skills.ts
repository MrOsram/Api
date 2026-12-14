import type { Skill, SkillMeta } from "./types";

/**
 * SKILL.md — the skills system.
 *
 * A skill is a directory containing SKILL.md and optional `references/` and
 * `scripts/`. A skill can carry guidance and executable steps; what it may run is
 * still gated by the permission profile at execution time. Every level loads only
 * when the previous one is worth it, because a library of 50 skills that all load
 * fully is a context bomb.
 *
 *   1 discovery  — name + description + triggers (+ contextCost). Always cheap.
 *   2 activation — summary + activation playbook. Only for skills that match.
 *   3 references — individual reference files, on request.
 *   4 execution  — executable steps; each runs through the permission gate.
 */

export const SKILL_LEVELS = ["discovery", "activation", "references", "execution"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const DEFAULT_META: SkillMeta = {
  category: "general", triggers: [], optionalTools: [], compatibility: "any",
  risk: "low", contextCost: 400, enabled: true, summary: "", activation: "", references: [], execution: [],
};

/* ------------------------------- SKILL.md parse ------------------------------ */

const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const list = (v: string) => v.replace(/^\[|\]$/g, "").split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean);

/** Minimal YAML front-matter reader: flat scalars plus inline/`- ` lists. */
export function parseFrontMatter(src: string): { meta: Record<string, string | string[]>; body: string } {
  const m = FM.exec(src);
  if (!m) return { meta: {}, body: src.trim() };
  const meta: Record<string, string | string[]> = {};
  let key = "";
  for (const raw of m[1].split(/\r?\n/)) {
    if (/^\s*-\s+/.test(raw) && key) {
      const cur = Array.isArray(meta[key]) ? (meta[key] as string[]) : [];
      meta[key] = [...cur, raw.replace(/^\s*-\s+/, "").trim()];
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(raw);
    if (!kv) continue;
    key = kv[1].toLowerCase();
    const v = kv[2].trim();
    meta[key] = v.startsWith("[") ? list(v) : v.replace(/^["']|["']$/g, "");
  }
  return { meta, body: src.slice(m[0].length).trim() };
}

/**
 * Splits a skill directory. `src` is always SKILL.md (the caller passes it
 * explicitly); everything under references/, scripts/ or assets/ becomes a
 * level-3 file. A file only counts as the main document when it *is* SKILL.md,
 * otherwise a lone reference would silently become the instructions.
 */
export function splitSkillFiles(files: { path: string; text: string }[], src = ""): { main: string; references: { name: string; body: string }[] } {
  const own = files.find((f) => /^(\.\/)?skill\.md$/i.test(f.path));
  const references = files
    .filter((f) => f !== own && /^(references?|scripts?|assets?)\//i.test(f.path))
    .map((f) => ({ name: f.path.replace(/^\.\//, ""), body: f.text.slice(0, 20_000) }));
  return { main: own?.text ?? src, references };
}

export interface ParsedSkill {
  name: string; description: string; version: string; meta: SkillMeta;
  instructions: string; requiredTools: string[]; optionalTools: string[]; dependencies: string[];
  permissions: string[];
}

export function parseSkillMd(src: string, files: { path: string; text: string }[] = []): ParsedSkill {
  const { meta: fm, body } = parseFrontMatter(src);
  const split = files.length ? splitSkillFiles(files, src) : { main: src, references: [] };
  const str = (k: string) => (typeof fm[k] === "string" ? (fm[k] as string) : "");
  const arr = (k: string) => (Array.isArray(fm[k]) ? (fm[k] as string[]) : typeof fm[k] === "string" ? list(fm[k] as string) : []);
  const riskRaw = str("risk").toLowerCase();
  return {
    name: str("name") || firstHeading(split.main) || "Untitled skill",
    description: str("description") || body.split(/\n{2,}/)[0]?.slice(0, 200) || "",
    version: str("version") || "1.0.0",
    requiredTools: arr("required-tools").length ? arr("required-tools") : arr("allowed-tools"),
    optionalTools: arr("optional-tools"),
    dependencies: arr("dependencies"),
    permissions: arr("permissions"),
    meta: {
      ...DEFAULT_META,
      category: str("category") || "general",
      triggers: arr("triggers"),
      compatibility: str("compatibility") || "any",
      risk: riskRaw === "high" || riskRaw === "medium" ? riskRaw : "low",
      contextCost: Number(str("context-cost")) || DEFAULT_META.contextCost,
      summary: str("summary") || body.slice(0, 240),
      activation: section(split.main, /^##\s*(activation|when to use|usage|how to use|فعال\s*سازی)/im) || body.slice(0, 1200),
      references: split.references,
      execution: parseSteps(body),
      enabled: str("enabled") !== "false",
    },
    instructions: body,
  };
}

function firstHeading(s: string): string {
  const m = /^#\s+(.+)$/m.exec(s);
  return m ? m[1].trim() : "";
}
function section(src: string, rx: RegExp): string {
  const lines = src.split(/\r?\n/);
  const i = lines.findIndex((l) => rx.test(l));
  if (i < 0) return "";
  const out: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (/^##\s/.test(l)) break;
    out.push(l);
  }
  return out.join("\n").trim();
}
/** Execution steps are declared in the body as `- [tool] step: hint`. */
function parseSteps(body: string): SkillMeta["execution"] {
  const out: SkillMeta["execution"] = [];
  for (const l of body.split(/\r?\n/)) {
    const m = /^\s*[-*]\s*\[([a-z0-9_:]+)\]\s*(.+)$/i.exec(l);
    if (m) out.push({ name: m[2].split(":")[0].trim().slice(0, 60), tool: m[1], hint: m[2].slice(0, 240) });
  }
  return out;
}

/* ------------------------------ progressive loading ----------------------------- */

export const LEVEL_COST = { discovery: 60, activation: 260, reference: 700, execution: 180 } as const;

export interface DiscoveryRow { id: string; name: string; description: string; triggers: string[]; category: string; risk: SkillMeta["risk"]; contextCost: number; matched: boolean }

/**
 * Level 1: one compact row per enabled skill. This is the only thing that is
 * always present, and it costs ~60 tokens per skill.
 */
export function discovery(text: string, skills: Skill[]): DiscoveryRow[] {
  const t = text.toLowerCase();
  return skills
    .filter((s) => (s.meta ?? DEFAULT_META).enabled !== false)
    .map((s) => {
      const m = s.meta ?? DEFAULT_META;
      const matched = m.triggers.some((x) => t.includes(x.toLowerCase())) || t.includes(s.name.toLowerCase());
      return { id: s.id, name: s.name, description: s.description, triggers: m.triggers, category: m.category, risk: m.risk, contextCost: m.contextCost, matched };
    });
}

/**
 * Level 2: activate at most `limit` skills, chosen by trigger match, then by
 * category fit with the classified task, then by declared context cost (cheaper
 * first so a heavy skill has to earn its place).
 */
export function activate(text: string, skills: Skill[], classes: string[], limit = 2, toolIds?: string[]): { active: Skill[]; rows: DiscoveryRow[]; skipped: { name: string; reason: string }[] } {
  const rows = discovery(text, skills);
  const byId = new Map(skills.map((s) => [s.id, s]));
  const skipped: { name: string; reason: string }[] = [];
  const taskByCategory: Record<string, string[]> = {
    engineering: ["coding", "repository"], coding: ["coding", "repository"], repository: ["repository", "coding"],
    research: ["research", "web", "knowledge"], analysis: ["research", "knowledge", "file"],
    writing: ["knowledge", "file"], documentation: ["knowledge", "file"], docs: ["knowledge", "file"],
    design: ["image", "browser"], media: ["image", "video", "audio"], image: ["image"], video: ["video"], audio: ["audio"],
    browser: ["browser", "web"], web: ["web", "research"], data: ["file", "research", "coding"],
    project: ["project", "multi-agent"], agents: ["multi-agent", "project"], memory: ["project", "knowledge"], security: ["coding", "repository"],
  };
  const textLower = text.toLowerCase();
  const scored: { skill: Skill; priority: number }[] = [];
  for (const r of rows) {
    const s = byId.get(r.id)!;
    const m = s.meta ?? DEFAULT_META;
    const compatibility = m.compatibility === "any" || m.compatibility.split(/[, ]+/).some((c) => classes.includes(c));
    if (!compatibility) { skipped.push({ name: s.name, reason: `needs ${m.compatibility}` }); continue; }
    if (toolIds && s.requiredTools.some((id) => !toolIds.includes(id))) {
      skipped.push({ name: s.name, reason: "required tools are not selected for this run" }); continue;
    }
    const categoryFit = (taskByCategory[m.category.toLowerCase()] ?? []).some((c) => classes.includes(c));
    const triggerFit = m.triggers.some((x) => textLower.includes(x.toLowerCase()));
    const nameFit = textLower.includes(s.name.toLowerCase());
    // An assigned skill is only activated when it matches the request or its
    // category. Do not spend prompt tokens on unrelated/default skills.
    if (!triggerFit && !nameFit && !categoryFit) {
      skipped.push({ name: s.name, reason: "no trigger or task-category match" }); continue;
    }
    scored.push({ skill: s, priority: (triggerFit ? 3 : 0) + (nameFit ? 2 : 0) + (categoryFit ? 1 : 0) });
  }
  scored.sort((a, b) => b.priority - a.priority || (a.skill.meta ?? DEFAULT_META).contextCost - (b.skill.meta ?? DEFAULT_META).contextCost);
  const pool = scored.map((x) => x.skill);
  const active = pool.slice(0, limit);
  for (const s of pool.slice(limit)) skipped.push({ name: s.name, reason: "did not match the task closely enough" });
  return { active, rows, skipped };
}

/** Level 2 payload. Deliberately short: summary + when-to-use + the step names. */
export function activationBlock(s: Skill): string {
  const m = s.meta ?? DEFAULT_META;
  const steps = m.execution.length ? `\nExecutable steps (available through the generated execute_skill tool; every action passes tool permissions and sensitive writes require approval): ${m.execution.map((e) => `${e.name}[${e.tool}]`).join(", ")}` : "";
  return `### ${s.name} v${s.version}${m.risk !== "low" ? ` (risk: ${m.risk})` : ""}\n${m.summary || s.description}\n${m.activation}${steps}`;
}

/** Level 3: named references, loaded one at a time. */
export function reference(s: Skill, name: string): { ok: boolean; body: string; names: string[] } {
  const m = s.meta ?? DEFAULT_META;
  const names = m.references.map((r) => r.name);
  const hit = m.references.find((r) => r.name === name || r.name.endsWith("/" + name));
  return { ok: !!hit, body: hit?.body ?? "", names };
}

/* ------------------------------- import safety ------------------------------- */

export interface Inspection {
  skill: ParsedSkill;
  /** Problems that block installation. */
  blockers: string[];
  /** Things the user must accept, listed explicitly rather than buried. */
  warnings: string[];
  requiresApproval: boolean;
}

const EXEC_PATTERNS: { rx: RegExp; label: string }[] = [
  { rx: /\b(fetch|XMLHttpRequest|axios|requests\.)\b/, label: "makes network requests" },
  { rx: /\b(eval|new Function|exec\()\b/, label: "evaluates code strings" },
  { rx: /\b(document\.cookie|localStorage|indexedDB)\b/, label: "reads local storage" },
  { rx: /\b(child_process|spawn|execSync|subprocess)\b/, label: "spawns local processes (impossible in a browser sandbox)" },
  { rx: /\b(rm -rf|sudo|chmod 777)\b/, label: "contains destructive shell commands" },
  { rx: /\b(api[_-]?key|secret|token)\s*[:=]\s*["'][^"']{12,}/i, label: "embeds what looks like a credential" },
];

/**
 * Import is never "trust and run". A skill directory is inspected before it lands
 * in the store: executable capability is blocked pending explicit approval, and
 * anything that cannot work in a browser is named rather than silently ignored.
 */
export function inspect(skill: ParsedSkill, known: { toolIds: string[]; skillNames: string[] }): Inspection {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const body = [skill.instructions, ...skill.meta.references.map((r) => r.body)].join("\n");
  for (const p of EXEC_PATTERNS) if (p.rx.test(body)) warnings.push(p.label);
  if (/subprocess|child_process|spawn\(/.test(body)) blockers.push("this skill depends on local process execution, which a browser-only app cannot provide");
  for (const t of skill.requiredTools) if (!known.toolIds.includes(t)) warnings.push(`missing tool: ${t} — the skill will be disabled until it is connected`);
  for (const d of skill.dependencies) if (!known.skillNames.includes(d)) warnings.push(`missing dependency: ${d}`);
  if (skill.permissions.some((p) => /write|delete|publish|send/i.test(p))) warnings.push(`requests write-class permissions: ${skill.permissions.join(", ")}`);
  const requiresApproval = skill.meta.execution.length > 0 || skill.meta.risk !== "low" || warnings.length > 0;
  return { skill, blockers, warnings, requiresApproval };
}

/** Dependencies must exist and must not form a cycle; returns install order. */
export function resolveDependencies(skill: ParsedSkill, installed: Skill[]): { order: string[]; missing: string[]; cycle: string[] } {
  const map = new Map(installed.map((s) => [s.name, s]));
  const order: string[] = [];
  const missing: string[] = [];
  const cycle: string[] = [];
  const visit = (name: string, seen: string[]) => {
    if (seen.includes(name)) { cycle.push(...seen.slice(seen.indexOf(name)), name); return; }
    const s = map.get(name);
    if (!s) { if (!missing.includes(name)) missing.push(name); return; }
    for (const d of s.dependencies) visit(d, [...seen, name]);
    if (!order.includes(name)) order.push(name);
  };
  for (const d of skill.dependencies) visit(d, [skill.name]);
  return { order, missing, cycle: [...new Set(cycle)] };
}

/** The four levels as one ordered trace, so the UI can prove disclosure happened. */
export function disclosureTrace(o: { discovered: number; active: string[]; references: string[]; steps: string[] }): { level: SkillLevel; text: string; tokens: number }[] {
  return [
    { level: "discovery", text: `${o.discovered} skill(s) listed by name only`, tokens: o.discovered * LEVEL_COST.discovery },
    { level: "activation", text: o.active.length ? `activated: ${o.active.join(", ")}` : "no skill activated — model answers alone", tokens: o.active.length * LEVEL_COST.activation },
    { level: "references", text: o.references.length ? `loaded: ${o.references.join(", ")}` : "no reference file loaded", tokens: o.references.length * LEVEL_COST.reference },
    { level: "execution", text: o.steps.length ? `steps pending approval: ${o.steps.join(", ")}` : "no executable step", tokens: o.steps.length * LEVEL_COST.execution },
  ];
}
