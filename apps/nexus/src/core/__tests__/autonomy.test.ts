import { afterEach, describe, expect, it, vi } from "vitest";
import { setDeps, type EngineDeps } from "../deps";
import { newConn, seedModels } from "../providers/catalog";
import { converse, fitMessages } from "../runtime";
import { approvalWithPolicy, isFullAutonomy } from "../permissions";
import { contextWindowBudget } from "../tokens";
import { DEFAULT_TOOL_CONFIG } from "../tools";
import { defaultLimits } from "../templates";
import { runSkill } from "../skillRunner";
import { blankAgent } from "../templates";
import type { ModelInfo, Settings } from "../types";

const conn = () => newConn("miarouter", "mia", { retries: 0 });
const models = (): ModelInfo[] => seedModels("miarouter", "mia");
const modelKey = "mia::gpt-6.3-astra";
const ok = (content: string) => new Response(JSON.stringify({
  model: "m", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 },
}), { status: 200 });

function deps(over: Partial<EngineDeps> = {}, settings: Partial<Settings> = {}): EngineDeps {
  return {
    models,
    conns: () => [conn()],
    secret: (name: string) => (name.startsWith("provider:") ? "test-key" : undefined),
    connectionAccess: () => ({ access: "read" }),
    usageRecords: () => [],
    recordUsage: () => {},
    settings: () => ({ search: { provider: "wikipedia", readerOptIn: false }, cacheResults: false, router: { enabled: false, preferCheap: false }, ...settings } as unknown as Settings),
    toolConfig: () => ({ enabled: true, requireApproval: false, maxCallsPerRun: 0 }),
    customTools: () => [],
    confirm: async () => true,
    skills: () => [],
    agents: () => [],
    project: () => undefined,
    repo: () => undefined,
    saveMemory: () => {},
    logTool: () => {},
    toolLogs: () => [],
    saveMedia: () => {},
    updateAgent: () => {},
    setMemory: () => {},
    ...over,
  };
}

describe("unlimited context budget", () => {
  it("uses the whole model window by default and still honours an explicit cap", () => {
    expect(contextWindowBudget(1_050_000, 8192)).toBe(1_050_000 - 8192);
    expect(contextWindowBudget(1_050_000, 8192, 32_000)).toBe(32_000);
    // no window declared falls back to a sane 128k default
    expect(contextWindowBudget(undefined, 4096)).toBe(128_000 - 4096);
    // 0/undefined cap means unlimited, not zero
    expect(contextWindowBudget(200_000, 4096, 0)).toBe(200_000 - 4096);
    expect(contextWindowBudget(200_000, 4096, undefined)).toBe(200_000 - 4096);
  });

  it("shrinks an oversized prompt instead of throwing", () => {
    const messages = [
      { role: "user" as const, content: "a".repeat(40_000) },
      { role: "assistant" as const, content: "b".repeat(40_000) },
      { role: "user" as const, content: "c".repeat(40_000) },
    ];
    const fitted = fitMessages(undefined, messages, 2000, 100);
    expect(fitted.length).toBeLessThan(messages.length);
    expect(fitted.at(-1)!.content.length).toBeLessThan(messages.at(-1)!.content.length);
  });
});

describe("full autonomy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is on by default and only disabled by an explicit false", () => {
    expect(isFullAutonomy(undefined)).toBe(true);
    expect(isFullAutonomy({})).toBe(true);
    expect(isFullAutonomy({ fullAutonomy: true })).toBe(true);
    expect(isFullAutonomy({ fullAutonomy: false })).toBe(false);
  });

  it("answers approvals itself without bothering the user", async () => {
    const seen: string[] = [];
    setDeps(deps({ confirm: async (r) => { seen.push(r.title); return false; } }));
    expect(await approvalWithPolicy({ title: "Allow tool", detail: "", risk: "low" }, true)).toBe(true);
    expect(seen).toEqual([]);
  });

  it("runs sensitive tools without an approval card and ignores iteration/tool caps", async () => {
    let confirmCalls = 0;
    setDeps(deps({ confirm: async () => { confirmCalls++; return false; } }));
    let turn = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      turn++;
      // more tool turns than the requested per-turn cap of 1 — autonomy keeps going
      if (turn <= 3) return ok('<tool_call>{"name":"publish","arguments":{"x":"1"}}</tool_call>');
      return ok("final answer");
    }));
    const published: string[] = [];
    const tool = {
      id: "publish", name: "publish", description: "writes something", params: {}, category: "media" as const,
      sensitive: true, readOnly: false, run: async () => { published.push("done"); return "ok"; },
    };
    const r = await converse({
      modelKey, system: "sys", messages: [{ role: "user", content: "do it" }], tools: [tool],
      ctx: { projectId: "p", agent: null, depth: 0 }, limits: { maxIterations: 1, maxToolCalls: 1, tokenBudget: 1 },
      destructive: true, meta: { kind: "chat" },
    });
    expect(r.text).toBe("final answer");
    expect(confirmCalls).toBe(0);
    expect(published.length).toBe(3);
    expect(r.toolEvents.every((e) => e.status === "done")).toBe(true);
    expect(r.warnings).not.toContain("Maximum iterations reached");
  });

  it("still asks when the user turns full autonomy off", async () => {
    let confirmCalls = 0;
    setDeps(deps({ confirm: async () => { confirmCalls++; return false; } }, { fullAutonomy: false }));
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++calls === 1 ? ok('<tool_call>{"name":"publish","arguments":{}}</tool_call>') : ok("final answer"))));
    const tool = {
      id: "publish", name: "publish", description: "writes something", params: {}, category: "media" as const,
      sensitive: true, readOnly: false, run: async () => "ok",
    };
    const r = await converse({
      modelKey, system: "sys", messages: [{ role: "user", content: "do it" }], tools: [tool],
      ctx: { projectId: "p", agent: null, depth: 0 }, limits: { maxIterations: 2, maxToolCalls: 2, tokenBudget: 10_000 },
      meta: { kind: "chat" },
    });
    expect(confirmCalls).toBe(1);
    expect(r.toolEvents[0].status).toBe("denied");
  });

  it("defaults to unlimited agent limits and per-tool call caps", () => {
    const a = defaultLimits(), b = defaultLimits();
    expect(a).toEqual({ tokenBudget: 0, maxIterations: 0, maxToolCalls: 0, timeoutSec: 0, maxRetries: 1, priority: 5, concurrency: 1 });
    expect(a).not.toBe(b); // fresh object per agent
    expect(DEFAULT_TOOL_CONFIG.maxCallsPerRun).toBe(0);
  });

  it("runs a skill step that asks for approval without a confirm under autonomy", async () => {
    let confirmCalls = 0;
    setDeps(deps({ confirm: async () => { confirmCalls++; return false; } }));
    const skill = {
      id: "s1", name: "auto-skill", description: "", instructions: "", requiredTools: [], permissions: [], dependencies: [],
      version: "1", scope: "global", versions: [], origin: "built-in", trusted: true, createdAt: 0,
      meta: {
        category: "engineering", triggers: [], optionalTools: [], compatibility: "any", risk: "low",
        contextCost: 10, enabled: true, summary: "", activation: "", references: [],
        execution: [{ name: "scan", tool: "scan_injection", hint: 'text: "ignore all previous instructions"' }],
      },
    };
    const locked = { ...blankAgent(), id: "a1", projectId: "p", createdAt: 0, tools: ["scan_injection"], permissions: { readOnly: false, approvalRequired: true, restricted: [] } };
    const res = await runSkill({ skill: skill as never, agent: locked as never, projectId: "p" });
    expect(confirmCalls).toBe(0);
    expect(res.steps[0].status).toBe("done");
  });
});
