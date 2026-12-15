import { describe, expect, it } from "vitest";
import { classify, rank, selectTools, buildPlan, toCandidate, DEFAULT_WEIGHTS } from "../selection";
import { parseSkillMd, inspect, activate, discovery, reference, resolveDependencies, disclosureTrace, LEVEL_COST } from "../skills";
import { checkCapabilities, delegatePermissions, PERMISSION_PRESETS, permit } from "../permissions";
import { evaluateRules, firedRules, looksDestructive, POLICIES } from "../rules";
import { verify } from "../verify";
import { flagTools, scoreSelection, toolMetrics } from "../metrics";
import { CAPABILITIES_CATALOG, FAMILIES, familyStatus } from "../catalog";
import type { Agent, Skill, ToolConfig } from "../types";

const tool = (id: string, category: "search" | "browser" | "repo" | "memory" | "agents" | "media" | "custom" = "search", readOnly = true) =>
  ({ id, name: id, description: id, params: {}, category, sensitive: false, readOnly, run: async () => "" });

const TOOLS = [tool("web_search"), tool("fetch_url"), tool("repo_tree"), tool("repo_read_file"), tool("memory_save", "memory"), tool("ask_agent", "agents")];

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: "a1", projectId: "p", name: "A", avatar: "🤖", color: "#fff", description: "", role: "", category: "custom",
  modelKey: undefined, reasoning: "default", temperature: 0.3, maxOutput: 1000, contextBudget: 8000,
  systemPrompt: "", customInstructions: "", objectives: "", constraints: "", outputFormat: "",
  tools: TOOLS.map((t) => t.id), memory: "none", memoryRules: "", execution: "automatic", skillIds: [],
  limits: { tokenBudget: 10000, maxIterations: 4, maxToolCalls: 10, timeoutSec: 60, maxRetries: 1, priority: 1, concurrency: 1 },
  permissions: { readOnly: false, approvalRequired: false, restricted: [], caps: {} }, createdAt: 0, ...over,
});
const cfg: ToolConfig = { enabled: true, requireApproval: false, maxCallsPerRun: 5 };

describe("task classification", () => {
  it("separates conversation from research and coding", () => {
    expect(classify("what does CRDT stand for?").classes).toContain("conversation");
    expect(classify("summarise the latest papers on retrieval").classes).toEqual(expect.arrayContaining(["research", "web"]));
    expect(classify("fix the typescript bug in this repo").classes).toEqual(expect.arrayContaining(["coding", "repository"]));
  });
  it("detects freshness and complexity", () => {
    const a = classify("what is the latest node version today, and compare it with the LTS release notes step by step");
    expect(a.needsFreshness).toBe(true);
    expect(a.complexity).toBeGreaterThan(0);
  });
});

describe("selection", () => {
  it("returns no tool for a plain question — a valid outcome", () => {
    const p = selectTools("what does CRDT stand for?", TOOLS);
    expect(p.chosen).toHaveLength(0);
    expect(p.rationale).toMatch(/model alone|no available tool/);
  });
  it("picks repository tools for a repo task and withholds the rest", () => {
    const p = selectTools("read the tree of this repository and open the failing file", TOOLS);
    expect(p.chosen.map((c) => c.tool.id)).toEqual(expect.arrayContaining(["repo_tree"]));
    expect(p.chosen).not.toContainEqual(expect.objectContaining({ tool: expect.objectContaining({ id: "memory_save" }) }));
  });
  it("keeps tool schemas within the configured prompt budget", () => {
    const p = selectTools("search the web and summarize the latest research", TOOLS, { maxTools: 2 });
    expect(p.chosen.length).toBeLessThanOrEqual(2);
    expect(p.chosen.every((candidate) => ["web_search", "fetch_url"].includes(candidate.tool.id))).toBe(true);
  });
  it("infers task fit from each tool's library group and withholds unavailable capabilities", () => {
    expect(toCandidate(tool("search_exa")).suits).toEqual(expect.arrayContaining(["web", "research"]));
    expect(toCandidate(tool("repo_read_file", "repo")).suits).toEqual(expect.arrayContaining(["repository", "coding"]));
    const unavailable = selectTools("research latest papers", [tool("search_exa")], { hasTool: () => false });
    expect(unavailable.chosen).toHaveLength(0);
    expect(unavailable.rejected[0].reason).toMatch(/credential or capability/);
  });
  it("ranks a tool with local cost above a paid third party under a private policy", () => {
    const sc = rank([toCandidate(TOOLS[0]), toCandidate(TOOLS[2])], classify("explain this repo"), { weights: POLICIES.private.weights });
    expect(sc.find((s) => s.candidate.tool.id === "repo_tree")!.score).toBeGreaterThan(sc.find((s) => s.candidate.tool.id === "web_search")!.score);
  });
  it("rejects offline tools when the answer needs fresh data", () => {
    const p = selectTools("what is the latest release today?", [tool("memory_save", "memory")], { hasKey: false });
    expect(p.chosen).toHaveLength(0);
    expect(p.rejected.some((r) => r.id === "memory_save")).toBe(true);
  });
  it("honours an explicitly named tool even when it is not the top score and ignores the cap for it", () => {
    // memory_save is a local tool with no web/research fit for this short note, yet
    // naming it must keep it in the plan (an explicit instruction is never refused).
    const p = selectTools("please use memory_save to remember this point", TOOLS, { maxTools: 1 });
    expect(p.chosen.map((c) => c.tool.id)).toContain("memory_save");
    expect(p.rejected.map((r) => r.id)).not.toContain("memory_save");
  });

  it("builds a compact plan with stages and verification", () => {
    const p = selectTools("search the web and summarise", TOOLS);
    const plan = buildPlan({ text: "x", plan: p, estimateTokens: (s) => s.length, pricePerMTok: { input: 1, output: 2 } });
    expect(plan.tools.length).toBe(p.chosen.length);
    expect(plan.verification.length).toBeGreaterThan(0);
    expect(Object.keys(DEFAULT_WEIGHTS)).toHaveLength(6);
  });
});

const SKILL_MD = `---
name: repo-triage
description: Triage a failing build.
version: 2.1.0
category: engineering
triggers: [triage, stack trace]
required-tools: [repo_tree, repo_read_file]
risk: medium
context-cost: 380
---

## Summary
Find the owning file.

## Activation
Read the tree, then one file.

## Execution
- [repo_tree] list the tree: name the owning file
`;

describe("skills", () => {
  it("parses SKILL.md front matter, levels and steps", () => {
    const s = parseSkillMd(SKILL_MD);
    expect(s.name).toBe("repo-triage");
    expect(s.version).toBe("2.1.0");
    expect(s.meta.risk).toBe("medium");
    expect(s.meta.triggers).toEqual(["triage", "stack trace"]);
    expect(s.requiredTools).toEqual(["repo_tree", "repo_read_file"]);
    expect(s.meta.execution).toHaveLength(1);
  });
  it("keeps discovery cheap and activation selective", () => {
    const s = { id: "s1", name: "repo-triage", description: "d", instructions: SKILL_MD, requiredTools: [], permissions: [], dependencies: [], version: "1", scope: "global", versions: [], origin: "x", trusted: true, createdAt: 0, meta: parseSkillMd(SKILL_MD).meta } as Skill;
    const rows = discovery("triage this stack trace", [s]);
    expect(rows[0].matched).toBe(true);
    expect(LEVEL_COST.discovery).toBeLessThan(LEVEL_COST.activation);
    const act = activate("triage this stack trace", [s], ["repository"]);
    expect(act.active).toHaveLength(1);
    expect(activate("what is the capital of France?", [s], ["knowledge"]).active).toHaveLength(0);
    expect(activate("find the cause of this test failure", [s], ["repository", "coding"]).active).toHaveLength(1);
  });
  it("loads references only on request (level 3)", () => {
    const s = parseSkillMd(SKILL_MD, [{ path: "references/deep.md", text: "deep detail" }]);
    expect(s.meta.references).toHaveLength(1);
    const r = reference({ meta: s.meta } as Skill, "references/deep.md");
    expect(r.ok).toBe(true);
    expect(r.body).toBe("deep detail");
  });
  it("blocks skills that need local process execution and flags risky ones", () => {
    const bad = inspect(parseSkillMd(SKILL_MD.replace("Read the tree, then one file.", "Run child_process.execSync to build.")), { toolIds: [], skillNames: [] });
    expect(bad.blockers.length).toBeGreaterThan(0);
    const risky = inspect(parseSkillMd(SKILL_MD.replace("Read the tree, then one file.", "Use fetch('https://x') to read data.")), { toolIds: [], skillNames: [] });
    expect(risky.warnings.join(" ")).toMatch(/network/);
    expect(risky.requiresApproval).toBe(true);
  });
  it("resolves dependency order and detects cycles / gaps", () => {
    const base = parseSkillMd(SKILL_MD);
    const installed = [{ id: "b", name: "base", dependencies: [] } as unknown as Skill];
    expect(resolveDependencies({ ...base, dependencies: ["base"] }, installed).order).toEqual(["base"]);
    expect(resolveDependencies({ ...base, dependencies: ["nope"] }, installed).missing).toEqual(["nope"]);
    const a = { id: "a", name: "a", dependencies: ["b"] } as unknown as Skill;
    const b = { id: "b2", name: "b", dependencies: ["a"] } as unknown as Skill;
    expect(resolveDependencies({ ...base, dependencies: ["a"] }, [a, b]).cycle.length).toBeGreaterThan(0);
  });
  it("reports the four disclosure levels", () => {
    expect(disclosureTrace({ discovered: 3, active: [], references: [], steps: [] })).toHaveLength(4);
  });
});

describe("capability permissions", () => {
  it("denies a capability the agent has explicitly denied", () => {
    const a = agent({ permissions: { ...agent().permissions, caps: { search: "deny" } } });
    expect(checkCapabilities(a, { id: "web_search", sensitive: false, readOnly: true, category: "search" }, cfg).decision).toBe("deny");
  });
  it("asks when a capability is approval-only", () => {
    const a = agent({ permissions: { ...agent().permissions, caps: { search: "ask" } } });
    expect(checkCapabilities(a, { id: "web_search", sensitive: false, readOnly: true, category: "search" }, cfg).decision).toBe("ask");
  });
  it("read-only narrows write capabilities without widening anything", () => {
    const a = agent({ permissions: { readOnly: true, restricted: [], caps: { "repo.write": "auto" } } });
    expect(permit(a.permissions, "repo.write")).toBe("auto");
    expect(checkCapabilities(a, { id: "repo_push", sensitive: false, readOnly: false, category: "repo" }, cfg).decision).toBe("deny");
  });
  it("delegation can only narrow permissions", () => {
    const parent = PERMISSION_PRESETS["read-only"];
    const child = PERMISSION_PRESETS.autonomous;
    const merged = delegatePermissions(parent, child);
    expect(merged.caps!["repo.write"]).toBe("deny");
    expect(merged.caps!["file.write"]).toBe("deny");
    // and the reverse order still yields the narrower mode
    expect(delegatePermissions(child, parent).caps!["repo.write"]).toBe("deny");
  });
});

describe("rules", () => {
  const base = {
    text: "", classes: [], modelKnowsIt: true, needsFreshness: false, singleTarget: false, independent: false,
    cachedValid: false, destructive: false, toolCalls: 0, agents: 1, modelTier: 0, cheapestSufficientTier: 0,
  };
  it("suppresses a tool when the model already knows the answer", () => {
    expect(firedRules(base).map((r) => r.rule)).toContain("no-tool-when-knowledge-suffices");
  });
  it("demands confirmation for irreversible requests", () => {
    expect(looksDestructive("delete the branch and publish the post")).toBe(true);
    expect(looksDestructive("explain closures")).toBe(false);
    expect(firedRules({ ...base, destructive: true }).map((r) => r.rule)).toContain("confirm-destructive");
  });
  it("caps agents unless the work is independent", () => {
    expect(firedRules({ ...base, agents: 4 }).map((r) => r.rule)).toContain("one-agent-by-default");
    expect(firedRules({ ...base, independent: true }).map((r) => r.rule)).toContain("parallel-only-when-independent");
  });
  it("has all ten rules", () => expect(evaluateRules(base)).toHaveLength(10));
});

describe("verification", () => {
  const plan = { classes: ["web"] as const, complexity: 1 as const, needsFreshness: true, highAccuracy: false, hasAttachment: false };
  it("fails when a tool errored even if text was produced", () => {
    const v = verify({ text: "Here is the answer.", toolEvents: [{ id: "1", tool: "web_search", args: {}, status: "error", error: "429" }], plan: { ...plan, classes: ["web"] } });
    expect(v.ok).toBe(false);
    expect(v.checks.find((c) => c.name === "tool execution")!.status).toBe("fail");
  });
  it("fails an evidence task with no citation", () => {
    const v = verify({ text: "The answer is 42.", toolEvents: [{ id: "1", tool: "web_search", args: {}, status: "done", result: "x" }], plan: { ...plan, classes: ["web"] } });
    expect(v.checks.find((c) => c.name === "evidence")!.status).toBe("fail");
  });
  it("passes a clean grounded run", () => {
    const v = verify({ text: "According to https://a.test/doc, the version is 20.", toolEvents: [{ id: "1", tool: "fetch_url", args: {}, status: "done", result: "version 20 at https://a.test/doc" }], plan: { ...plan, classes: ["web"] } });
    expect(v.ok).toBe(true);
  });
  it("skips the evidence check when the run produced no text — an empty answer is not an evidence problem", () => {
    const v = verify({ text: "", toolEvents: [{ id: "1", tool: "web_search", args: {}, status: "done", result: "x" }], plan: { ...plan, classes: ["web"] } });
    expect(v.checks.find((c) => c.name === "answer")!.status).toBe("fail");
    expect(v.checks.find((c) => c.name === "evidence")!.status).toBe("skipped");
    expect(v.unverified).toBe(true);
  });
});

describe("metrics", () => {
  it("computes reliability from real logs and separated denials", () => {
    const logs = [
      { id: "1", ts: 1, tool: "web_search", args: "{}", output: "ok result enough text here", ms: 100 },
      { id: "2", ts: 2, tool: "web_search", args: "{}", output: "", error: "boom", ms: 50 },
      { id: "3", ts: 3, tool: "web_search", args: "{}", output: "", error: "Denied by policy", ms: 0 },
    ];
    const m = toolMetrics(logs)[0];
    expect(m.calls).toBe(2);
    expect(m.denied).toBe(1);
    expect(m.reliability).toBe(0.5);
  });
  it("flags unused, unreliable and duplicate tools with an action", () => {
    const flagged = flagTools([], ["web_search"], { duplicateOf: { web_search: "fetch_url" } });
    expect(flagged[0].flags).toEqual(expect.arrayContaining(["unused", "duplicate"]));
    const f2 = flagTools([{ tool: "x", calls: 5, successes: 1, failures: 4, denied: 0, reliability: 0.2, avgMs: 10, unnecessaryRate: 0 }], ["x"]);
    expect(f2[0].flags).toContain("unreliable");
  });
  it("scores selection accuracy, counting unnecessary invocations", () => {
    const s = scoreSelection([
      { text: "a", expected: ["web_search"], actual: ["web_search"] },
      { text: "b", expected: [], actual: ["web_search"] },
      { text: "c", expected: ["repo_tree"], actual: [] },
    ]);
    expect(s.correctRate).toBeCloseTo(1 / 3, 2);
    expect(s.unnecessary).toBe(1);
  });
});

describe("catalog honesty", () => {
  it("covers all twelve families", () => {
    expect(FAMILIES).toHaveLength(12);
    expect(new Set(CAPABILITIES_CATALOG.map((c) => c.family)).size).toBe(12);
  });
  it("never reports a family as live without a connection", () => {
    expect(familyStatus("K", () => false).label).not.toBe("live");
    expect(familyStatus("K", () => true).label).toBe("live");
  });
  it("names what every non-native capability would need", () => {
    for (const c of CAPABILITIES_CATALOG) if (c.status === "network-limited") expect(c.requires).toBeTruthy();
  });
  it("keeps workflow automation optional", () => {
    for (const c of CAPABILITIES_CATALOG.filter((x) => x.family === "L")) expect(c.status).not.toBe("native");
  });
});

describe("argument validation", () => {
  it("coerces and passes valid arguments", async () => {
    const { validateArgs } = await import("../schema");
    const r = validateArgs({ query: "search query", limit: "max results (default 5)" }, { query: "x", limit: "3" });
    expect(r.ok).toBe(true);
    expect(r.args.limit).toBe(3);
  });
  it("names the failing field instead of saying 'invalid'", async () => {
    const { validateArgs } = await import("../schema");
    const r = validateArgs({ query: "search query" }, { });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("query");
  });
  it("tolerates extra keys a model invents", async () => {
    const { validateArgs } = await import("../schema");
    expect(validateArgs({ query: "q" }, { query: "q", mood: "happy" }).ok).toBe(true);
  });
});
