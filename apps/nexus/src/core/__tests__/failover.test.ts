import { afterEach, describe, expect, it, vi } from "vitest";
import { setDeps, type EngineDeps } from "../deps";
import { ApiError } from "../providers/adapters";
import { newConn, seedModels } from "../providers/catalog";
import { callModel, converse, defaultFallbackKey } from "../runtime";
import type { ModelInfo, ProviderConn, Settings } from "../types";

const primaryConn = (over: Partial<ProviderConn> = {}) => newConn("miarouter", "mia", { retries: 0, ...over });
const fallbackConn = () => newConn("coarena", "co", { retries: 0, policyAck: true });
const models = (): ModelInfo[] => [
  ...seedModels("miarouter", "mia"),
  ...seedModels("coarena", "co"),
];
const primaryKey = "mia::gpt-6.3-astra";
const fallbackKey = "co::gpt-6-astra";

function deps(over: Partial<EngineDeps> = {}): EngineDeps {
  return {
    models,
    conns: () => [primaryConn({ fallbackModel: fallbackKey }), fallbackConn()],
    secret: (name: string) => (name.startsWith("provider:") ? "test-key" : undefined),
    connectionAccess: () => ({ access: "read" }),
    usageRecords: () => [],
    recordUsage: () => {},
    settings: () => ({ search: { provider: "wikipedia", readerOptIn: false }, cacheResults: false, router: { enabled: false, preferCheap: false } } as unknown as Settings),
    toolConfig: () => ({ enabled: true, requireApproval: false, maxCallsPerRun: 20 }),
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

const ok = (content: string) => new Response(JSON.stringify({
  model: "m", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 },
}), { status: 200 });

const mia503 = () => new Response(JSON.stringify({
  error: { message: "MiaRouter is temporarily unable to serve this request. Please try again shortly. (request id: 20261214161928357635347965124bdyGj1DS9p)" },
}), { status: 503, statusText: "Service Unavailable" });

describe("provider failover and health on gateway 5xx", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the provider's configured Fallback model when the caller names none", async () => {
    const patches: { id: string; patch: Record<string, unknown> }[] = [];
    setDeps(deps({ markProvider: (id, patch) => { patches.push({ id, patch }); } }));
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return url.startsWith("https://miarouter.online") ? mia503() : ok("fallback answer");
    }));
    expect(defaultFallbackKey(primaryKey)).toBe(fallbackKey);
    const r = await callModel({ modelKey: primaryKey, messages: [{ role: "user", content: "hello" }], meta: { kind: "chat" } });
    expect(r.failedOver).toBe(true);
    expect(r.modelKey).toBe(fallbackKey);
    expect(r.text).toBe("fallback answer");
    expect(urls).toEqual([
      "https://miarouter.online/v1/chat/completions",
      "https://coarena.ai/api/v1/chat/completions",
    ]);
    // The failing provider is marked failed with the gateway message; the one that answered is healthy again.
    expect(patches[0]).toMatchObject({ id: "mia", patch: { status: "error" } });
    expect(String(patches[0].patch.lastError)).toContain("503: MiaRouter is temporarily unable");
    expect(String(patches[0].patch.lastError)).toContain("request id: 20261214161928357635347965124bdyGj1DS9p");
    expect(patches[1]).toMatchObject({ id: "co", patch: { status: "ok", lastError: undefined } });
  });

  it("ignores a fallback that is disabled, missing a key, or not acknowledged", () => {
    const base = deps();
    setDeps(deps({ conns: () => [primaryConn({ fallbackModel: fallbackKey }), fallbackConn()] }));
    expect(defaultFallbackKey(primaryKey)).toBe(fallbackKey);
    setDeps({ ...base, conns: () => [primaryConn({ fallbackModel: fallbackKey }), fallbackConn()], secret: () => undefined });
    expect(defaultFallbackKey(primaryKey)).toBeUndefined();
    setDeps({ ...base, conns: () => [primaryConn({ fallbackModel: fallbackKey }), fallbackConn()], secret: (n) => (n === "provider:mia" ? "k" : undefined) });
    expect(defaultFallbackKey(primaryKey)).toBeUndefined();
    setDeps({ ...base, conns: () => [primaryConn({ fallbackModel: fallbackKey }), { ...fallbackConn(), enabled: false }] });
    expect(defaultFallbackKey(primaryKey)).toBeUndefined();
    setDeps({ ...base, conns: () => [primaryConn({ fallbackModel: fallbackKey }), { ...fallbackConn(), policyAck: false }] });
    expect(defaultFallbackKey(primaryKey)).toBeUndefined();
    setDeps({ ...base, conns: () => [primaryConn({ fallbackModel: primaryKey }), fallbackConn()] });
    expect(defaultFallbackKey(primaryKey)).toBeUndefined();
  });

  it("keeps the primary error and request id when the fallback fails too", async () => {
    setDeps(deps());
    vi.stubGlobal("fetch", vi.fn(async () => mia503()));
    const err = await callModel({ modelKey: primaryKey, messages: [{ role: "user", content: "hello" }], meta: { kind: "chat" } }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.status).toBe(503);
    expect(err.requestId).toBe("20261214161928357635347965124bdyGj1DS9p");
    expect(err.message).toContain("503: MiaRouter is temporarily unable");
    expect(err.message).toContain("fallback gpt-6-astra also failed");
  });

  it("stays on the fallback model for the remaining tool-loop turns", async () => {
    setDeps(deps());
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith("https://miarouter.online")) return mia503();
      if (urls.filter((u) => u.startsWith("https://coarena.ai")).length === 1) {
        return ok('<tool_call>{"name":"lookup","arguments":{"q":"x"}}</tool_call>');
      }
      return ok("final answer");
    }));
    const tool = {
      id: "lookup", name: "lookup", description: "Look up a value", params: { q: "optional query" }, category: "search" as const,
      sensitive: false, readOnly: true, run: async () => "found it",
    };
    const r = await converse({
      modelKey: primaryKey, system: "sys", messages: [{ role: "user", content: "do it" }], tools: [tool],
      ctx: { projectId: "p", agent: null, depth: 0 }, limits: { maxIterations: 3, maxToolCalls: 3, tokenBudget: 10_000 },
      meta: { kind: "chat" },
    });
    expect(r.text).toBe("final answer");
    expect(r.modelKey).toBe(fallbackKey);
    expect(urls.filter((u) => u.startsWith("https://miarouter.online"))).toHaveLength(1);
    expect(urls.filter((u) => u.startsWith("https://coarena.ai"))).toHaveLength(2);
    expect(r.warnings.filter((w) => w === `Failed over to ${fallbackKey}`)).toHaveLength(1);
  });
});
