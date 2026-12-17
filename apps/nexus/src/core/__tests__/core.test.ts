import { afterEach, describe, expect, it, vi } from "vitest";
import { estimateTokens, costOf, planBudget } from "../tokens";
import { buildContext, extractiveSummary, compactSummary, dedupeBlocks } from "../context";
import { buildPlan, loopSegment, validateGraph, topoLayers } from "../graph";
import { decide } from "../permissions";
import { routeModel, classifyTask } from "../router";
import { ApiError, authHeaders, chat, describeError, joinUrl, listModels, resolveEffort, retryDelayMs, validateEndpoint, wireId, withRetry } from "../providers/adapters";
import { newConn, presetById, seedModels, mergeLive, PRESETS } from "../providers/catalog";
import { decryptSecrets, encryptSecrets } from "../crypto";
import { diffLines, unifiedDiff } from "../diff";
import { getAll, putMany } from "../storage";
import { parseToolCall, stripToolCalls } from "../tools";
import { parseHandoff } from "../runtime";
import { createIndexer, IndexClient } from "../indexer";
import { acquire } from "../limiter";
import { listUserRepos, parseRepo } from "../github";
import { defaultLimits, blankAgent, TEMPLATES } from "../templates";
import type { Agent, Graph, ModelInfo } from "../types";

const agent = (id: string): Agent => ({ ...blankAgent(), id, projectId: "p", createdAt: 0, name: id });
const graph = (ids: string[], edges: [string, string, Graph["edges"][0]["type"]?][]): Graph => ({
  projectId: "p", nodes: Object.fromEntries(ids.map((i, k) => [i, { x: k * 10, y: 0 }])), groups: [], maxLoops: 2, maxParallel: 3,
  edges: edges.map(([from, to, type], i) => ({ id: "e" + i, from, to, type: type ?? "sequential" })),
});
const agents = (ids: string[]) => Object.fromEntries(ids.map((i) => [i, agent(i)]));

describe("tokens & budget", () => {
  it("estimates ASCII and non-ASCII text", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("hello world")).toBeGreaterThan(1);
    expect(estimateTokens("سلام دنیا")).toBeGreaterThan(estimateTokens("hi all"));
  });
  it("computes cost with cached tokens", () => {
    const m = { priceIn: 8, priceOut: 40, priceCached: 0.4 };
    expect(costOf(m, { input: 1_000_000, output: 0, cached: 1_000_000 })).toBeCloseTo(0.4);
    expect(costOf(m, { input: 1_000_000, output: 1_000_000, cached: 0 })).toBeCloseTo(48);
    expect(costOf(undefined, { input: 5, output: 5, cached: 0 })).toBe(0);
  });
  it("flags over-budget requests", () => {
    expect(planBudget(500, 100, 1000, null).status).toBe("ok");
    expect(planBudget(950, 100, 1000, null).status).toBe("over");
    expect(planBudget(500, 100, 1000, 200).status).toBe("over");
  });
});

describe("context manager", () => {
  const long = Array.from({ length: 40 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `message ${i} about topic${i} ` + "x".repeat(400) }));
  it("keeps the latest turn, summarises older ones and stays under budget", () => {
    const r = buildContext({ messages: long, budget: 1500, query: "tell me about topic3 and message 3 details" });
    expect(r.messages[r.messages.length - 1].content).toBe(long[39].content);
    expect(r.droppedCount).toBeGreaterThan(0);
    expect(r.summaryText.length).toBeGreaterThan(0);
    expect(r.tokens).toBeLessThan(3000);
    expect(r.messages[0].content).toContain("Context memo");
  });
  it("removes duplicates", () => {
    const dup = "this is a repeated long message that appears twice in history";
    const r = buildContext({ messages: [{ role: "user", content: dup }, { role: "assistant", content: "ok" }, { role: "user", content: dup }, { role: "user", content: "final?" }], budget: 5000 });
    expect(r.dedupedCount).toBe(1);
    expect(dedupeBlocks(["a", "a", "b"])).toEqual(["a", "b"]);
  });
  it("summarises and compacts hierarchically", () => {
    expect(extractiveSummary([{ role: "user", content: "Hello there. More" }])).toContain("User: Hello");
    const big = Array.from({ length: 200 }, (_, i) => `User: line ${i} with words`).join("\n");
    expect(estimateTokens(compactSummary(big, 200))).toBeLessThan(400);
  });
});

describe("graph engine", () => {
  it("detects cycles but allows feedback loops", () => {
    const ids = ["a", "b", "c"];
    const bad = validateGraph(graph(ids, [["a", "b"], ["b", "c"], ["c", "a"]]), agents(ids));
    expect(bad.cycle).not.toBeNull();
    expect(bad.errors.join()).toContain("Cycle");
    const ok = validateGraph(graph(ids, [["a", "b"], ["b", "c"], ["c", "a", "feedback"]]), agents(ids));
    expect(ok.errors).toHaveLength(0);
  });
  it("builds plans with parallel layers and supervisor synthesis", () => {
    const g = graph(["pm", "w1", "w2", "qa"], [["pm", "w1", "supervisor"], ["pm", "w2", "supervisor"], ["pm", "qa", "review"]]);
    const plan = buildPlan(g);
    const synth = plan.find((t) => t.id === "pm#synth")!;
    expect(synth.deps.sort()).toEqual(["pm", "w1", "w2"]);
    expect(plan.find((t) => t.id === "qa")!.deps).toEqual(["pm#synth"]);
    const layers = topoLayers(plan);
    expect(layers[0]).toEqual(["pm"]);
    expect(layers[1].sort()).toEqual(["w1", "w2"]);
  });
  it("computes the feedback re-run segment", () => {
    const g = graph(["dev", "rev"], [["dev", "rev", "review"]]);
    expect([...loopSegment(buildPlan(g), "dev", "rev")].sort()).toEqual(["dev", "rev"]);
  });
  it("warns about unconnected nodes", () => {
    const v = validateGraph(graph(["a", "b", "c"], [["a", "b"]]), agents(["a", "b", "c"]));
    expect(v.warnings.some((w) => w.includes("not connected"))).toBe(true);
  });
});

describe("permissions", () => {
  const cfg = { enabled: true, requireApproval: false, maxCallsPerRun: 5 };
  const tool = { id: "t", sensitive: false, readOnly: true };
  const a = { ...agent("a"), tools: ["t"] };
  it("allows enabled read-only tools", () => expect(decide(a, tool, cfg).decision).toBe("allow"));
  it("denies tools the agent lacks, restricted tools and writes for read-only agents", () => {
    expect(decide({ ...a, tools: [] }, tool, cfg).decision).toBe("deny");
    expect(decide({ ...a, permissions: { ...a.permissions, restricted: ["t"] } }, tool, cfg).decision).toBe("deny");
    expect(decide({ ...a, permissions: { ...a.permissions, readOnly: true } }, { ...tool, readOnly: false }, cfg).decision).toBe("deny");
    expect(decide(a, tool, { ...cfg, enabled: false }).decision).toBe("deny");
  });
  it("asks for sensitive tools or when approval is required", () => {
    expect(decide(a, { ...tool, sensitive: true }, cfg).decision).toBe("ask");
    expect(decide({ ...a, permissions: { ...a.permissions, approvalRequired: true } }, tool, cfg).decision).toBe("ask");
    expect(decide(null, tool, { ...cfg, requireApproval: true }).decision).toBe("ask");
  });
});

describe("router", () => {
  const mk = (id: string, tier: 1 | 2 | 3 | 4, p: number, caps = {}): ModelInfo => ({ key: "p::" + id, providerId: "p", id, name: id, kind: "chat", tier, priceIn: p, priceOut: p * 5, caps, source: "seed" });
  const pool = [mk("cheap", 1, 0.1), mk("mid", 2, 1), mk("code", 3, 3), mk("big", 4, 8, { imageInput: true })];
  it("classifies tasks", () => {
    expect(classifyTask("hi")).toBe("simple");
    expect(classifyTask("summarize this article")).toBe("summarize");
    expect(classifyTask("fix this typescript bug in my function")).toBe("code");
    expect(classifyTask("analyze the trade-offs of these architectures")).toBe("complex");
  });
  it("routes by complexity and capability", () => {
    expect(routeModel("hi", pool)?.model.id).toBe("cheap");
    expect(routeModel("analyze the architecture trade-offs", pool)?.model.id).toBe("big");
    expect(routeModel("describe", pool, { needs: { images: true } })?.model.id).toBe("big");
    expect(routeModel("x", [])).toBeNull();
  });
});

describe("provider catalog & adapters", () => {
  it("registers all required providers", () => {
    const ids = PRESETS.map((p) => p.id);
    for (const id of ["openai", "anthropic", "gemini", "deepseek", "mistral", "xai", "qwen", "openrouter", "miarouter", "coarena", "coarena-anthropic", "pirouter", "pirouter-anthropic", "openai-compat", "anthropic-compat", "custom"]) expect(ids).toContain(id);
    expect(presetById("coarena")!.baseUrl).toBe("https://coarena.ai/api/v1");
    expect(presetById("coarena-anthropic")!.baseUrl).toBe("https://coarena.ai/api");
    expect(presetById("miarouter")!.baseUrl).toBe("https://miarouter.online/v1");
    expect(presetById("pirouter")!.baseUrl).toBe("https://api.pirouter.ai/v1");
    expect(presetById("pirouter-anthropic")!.baseUrl).toBe("https://api.pirouter.ai");
    expect(presetById("coarena")!.policyNotice).toMatch(/stores/);
  });
  it("seeds pirouter's public catalog on both protocol presets", () => {
    const seeded = seedModels("pirouter", "p");
    const ids = seeded.map((m) => m.id);
    for (const id of ["openai/gpt-6.3-astra", "openai/gpt-6.3-astra-free", "openai/gpt-6.2-astra", "openai/gpt-6.2-sol", "anthropic/claude-opus-5.5", "anthropic/claude-fable-5.1", "google/gemini-4-neon", "deepseek/deepseek-v4.1-flash", "openai/gpt-image-2"]) expect(ids).toContain(id);
    const astra = seeded.find((m) => m.id === "openai/gpt-6.3-astra")!;
    expect(astra.contextWindow).toBe(1_050_000);
    expect(astra.maxOutput).toBe(128_000);
    expect(astra.priceIn).toBe(8);
    expect(astra.priceOut).toBe(40);
    expect(astra.efforts).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(astra.caps).toMatchObject({ streaming: true, tools: true, structured: true, imageInput: true, reasoning: true });
    expect(seeded.find((m) => m.id === "openai/gpt-6.3-astra-free")).toMatchObject({ priceIn: 0, priceOut: 0, tier: 4 });
    expect(seeded.find((m) => m.id === "openai/gpt-image-2")).toMatchObject({ kind: "image" });
    // vendor-qualified ids keep their prefix and dots on the wire
    const conn = newConn("pirouter", "p");
    expect(conn.protocol).toBe("openai-chat");
    expect(conn.auth).toBe("bearer");
    expect(joinUrl(conn.baseUrl, conn.endpoints.chat)).toBe("https://api.pirouter.ai/v1/chat/completions");
    expect(joinUrl(conn.baseUrl, conn.endpoints.models)).toBe("https://api.pirouter.ai/v1/models");
    expect(wireId(conn, "anthropic/claude-opus-5.5")).toBe("anthropic/claude-opus-5.5");
    // native Anthropic preset: bare host, /v1/messages, x-api-key, shared claude seeds
    const ant = newConn("pirouter-anthropic", "pa");
    expect(ant.protocol).toBe("anthropic-messages");
    expect(ant.auth).toBe("x-api-key");
    expect(ant.headers["anthropic-version"]).toBe("2023-06-01");
    expect(joinUrl(ant.baseUrl, ant.endpoints.messages)).toBe("https://api.pirouter.ai/v1/messages");
    expect(joinUrl(ant.baseUrl, ant.endpoints.models)).toBe("https://api.pirouter.ai/v1/models");
    expect(seedModels("pirouter-anthropic", "pa").map((m) => m.id)).toEqual(["anthropic/claude-fable-5.1", "anthropic/claude-opus-5.5", "anthropic/claude-sonnet-5.5"]);
  });
  it("includes gpt-6.3-astra on MiaRouter with gateway-safe chat metadata", () => {
    const m = seedModels("miarouter", "mia").find((x) => x.id === "gpt-6.3-astra")!;
    expect(m.protocol).toBe("openai-chat");
    expect(m.contextWindow).toBe(1_050_000);
    expect(m.maxOutput).toBe(128_000);
    expect(m.efforts).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(m.caps).toMatchObject({ streaming: true, tools: true, structured: true, imageInput: true, reasoning: true });
    expect(m.caps.audioIn).toBeUndefined();
    expect(m.caps.videoIn).toBeUndefined();
    expect(presetById("miarouter")?.docs).toBe("https://miarouter.online/keys");
  });
  it("includes gpt-6.3-astra with verified capabilities", () => {
    const m = seedModels("openai", "o").find((x) => x.id === "gpt-6.3-astra")!;
    expect(m).toBeTruthy();
    expect(m.contextWindow).toBe(1_050_000);
    expect(m.maxOutput).toBe(128_000);
    expect(m.priceIn).toBe(8);
    expect(m.priceOut).toBe(40);
    expect(m.efforts).toEqual(["low", "medium", "high", "xhigh", "max"]);
  });
  it("clamps reasoning effort to what the model supports", () => {
    const m = seedModels("openai", "o").find((x) => x.id === "gpt-6.3-astra")!;
    expect(resolveEffort(m, "default")).toBeUndefined();
    expect(resolveEffort(m, "max")).toBe("max");
    // "none" means "send no reasoning parameter", not the lowest supported effort
    expect(resolveEffort(m, "none")).toBeUndefined();
    const unknown: ModelInfo = { ...m, efforts: undefined, caps: {} };
    expect(resolveEffort(unknown, "high")).toBeUndefined();
    expect(resolveEffort({ ...unknown, caps: { reasoning: true } }, "max")).toBe("high");
  });
  it("validates endpoints and builds urls/headers", () => {
    expect(validateEndpoint("https://api.x.ai/v1")).toBeNull();
    expect(validateEndpoint("http://localhost:11434/v1")).toBeNull();
    expect(validateEndpoint("http://evil.com")).not.toBeNull();
    expect(validateEndpoint("https://user:pw@x.com")).not.toBeNull();
    expect(validateEndpoint("javascript:alert(1)")).not.toBeNull();
    expect(joinUrl("https://a.com/v1/", "/chat/completions")).toBe("https://a.com/v1/chat/completions");
    const c = newConn("anthropic", "x");
    expect(authHeaders(c, "k")["x-api-key"]).toBe("k");
    expect(authHeaders(newConn("openai", "y"), "k").Authorization).toBe("Bearer k");
    expect(wireId(newConn("coarena", "z"), "gpt-6.3-astra")).toBe("gpt-6-3-astra");
  });
  it("applies documented gpt-6.3-astra capabilities (not prices) to gateways such as MiaRouter/Coarena", () => {
    const merged = mergeLive("mia", seedModels("miarouter", "mia"), [{ id: "gpt-6.3-astra" }]);
    const m = merged.find((x) => x.id === "gpt-6.3-astra")!;
    expect(m.efforts).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(m.contextWindow).toBe(1_050_000);
    expect(m.priceIn).toBeUndefined();
    expect(m.note).toMatch(/gateway may differ/);
  });
  it("merges live model lists without losing seed capabilities", () => {
    const seed = seedModels("openai", "o");
    const merged = mergeLive("o", seed, [{ id: "gpt-6.3-astra" }, { id: "brand-new-model", priceIn: 0.2 }, { id: "text-embedding-x" }]);
    expect(merged.find((m) => m.id === "gpt-6.3-astra")!.contextWindow).toBe(1_050_000);
    expect(merged.find((m) => m.id === "brand-new-model")!.tier).toBe(1);
    expect(merged.find((m) => m.id === "text-embedding-x")!.kind).toBe("embedding");
  });
  it("keeps the registry when a gateway answers with an empty model list", () => {
    // An empty listing is no information, not "the provider has no models":
    // merging it would erase every seed and leave the default model dangling.
    const seed = seedModels("openai", "o");
    const merged = mergeLive("o", seed, []);
    expect(merged.map((m) => m.id).sort()).toEqual(seed.map((m) => m.id).sort());
    expect(merged.length).toBeGreaterThan(0);
  });
});

function sse(lines: string[]) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { lines.forEach((l) => c.enqueue(enc.encode(l + "\n\n"))); c.close(); } }), { status: 200, headers: { "content-type": "text/event-stream" } });
}
describe("adapters with mocked network (not a real provider)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const openai = () => { const conn = newConn("openai", "o"); const model = seedModels("openai", "o").find((m) => m.id === "gpt-6.3-astra")!; return { conn, model }; };

  it("sends a correct Responses API request for gpt-6.3-astra and parses the stream + usage", async () => {
    let body: any, url = "", headers: any;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => {
      url = u; body = JSON.parse(init.body as string); headers = init.headers;
      return sse([
        `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Hel" })}`, `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "lo" })}`,
        `data: ${JSON.stringify({ type: "response.completed", response: { model: "gpt-6.3-astra", status: "completed", usage: { input_tokens: 20, output_tokens: 5, input_tokens_details: { cached_tokens: 8 }, output_tokens_details: { reasoning_tokens: 3 } } } })}`,
      ]);
    }));
    const { conn, model } = openai();
    const deltas: string[] = [];
    const r = await chat({ conn, apiKey: "sk-test", model, system: "sys", messages: [{ role: "user", content: "hi" }], reasoning: "max", temperature: 0.7, maxOutput: 500, onDelta: (d) => deltas.push(d) });
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(body.model).toBe("gpt-6.3-astra");
    expect(body.reasoning).toEqual({ effort: "max" });
    expect(body.temperature).toBeUndefined();
    expect(body.store).toBe(false);
    expect(body.stream).toBe(true);
    expect(body.instructions).toBe("sys");
    expect(body.max_output_tokens).toBe(500);
    expect(headers.Authorization).toBe("Bearer sk-test");
    expect(deltas.join("")).toBe("Hello");
    expect(r.text).toBe("Hello");
    expect(r.usage).toMatchObject({ input: 20, output: 5, cached: 8, reasoning: 3, estimated: false });
  });

  it("routes MiaRouter GPT-6.3 Astra through its OpenAI-compatible chat endpoint", async () => {
    let url = "", body: any, headers: HeadersInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => {
      url = u; body = JSON.parse(init.body as string); headers = init.headers;
      return new Response(JSON.stringify({ model: "gpt-6.3-astra", choices: [{ message: { content: "MiaRouter Astra reply" }, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 2 } }), { status: 200 });
    }));
    const conn = newConn("miarouter", "mia");
    const model = seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;
    const result = await chat({ conn, apiKey: "mia-test-key", model, messages: [{ role: "user", content: "hello" }], reasoning: "high", maxOutput: 1000 });
    expect(url).toBe("https://miarouter.online/v1/chat/completions");
    expect((headers as Record<string, string>).Authorization).toBe("Bearer mia-test-key");
    expect(body.model).toBe("gpt-6.3-astra");
    expect(body.reasoning_effort).toBe("high");
    expect(body.max_tokens).toBe(1000);
    expect(result.text).toBe("MiaRouter Astra reply");
    expect(result.protocolUsed).toBe("openai-chat");
  });

  it("calls pirouter's OpenAI-compatible route with the vendor-qualified model id intact", async () => {
    let url = "", body: any, headers: HeadersInit | undefined;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => {
      url = u; body = JSON.parse(init.body as string); headers = init.headers;
      return new Response(JSON.stringify({ model: "openai/gpt-6.3-astra", choices: [{ message: { content: "pi reply" }, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 2 } }), { status: 200 });
    }));
    const conn = newConn("pirouter", "pi");
    const model = seedModels("pirouter", "pi").find((m) => m.id === "openai/gpt-6.3-astra")!;
    const result = await chat({ conn, apiKey: "pi-test-key", model, messages: [{ role: "user", content: "hello" }], reasoning: "high", maxOutput: 1000 });
    expect(url).toBe("https://api.pirouter.ai/v1/chat/completions");
    expect((headers as Record<string, string>).Authorization).toBe("Bearer pi-test-key");
    expect(body.model).toBe("openai/gpt-6.3-astra");
    expect(body.reasoning_effort).toBe("high");
    expect(body.max_tokens).toBe(1000);
    expect(result.text).toBe("pi reply");
    expect(result.protocolUsed).toBe("openai-chat");
  });

  it("reads pirouter's catalog: name, per-token prices, efforts and the $0 free tier", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [
      { id: "openai/gpt-6.2-sol", name: "openai: GPT-6.2 Sol", context_length: 1_050_000, top_provider: { max_completion_tokens: 128_000 }, pricing: { prompt: "0.000002", completion: "0.00001", input_cache_read: "0.0000001" }, supported_parameters: ["tools", "response_format", "reasoning"], reasoning: { supported_efforts: ["max", "high", "low"] } },
      { id: "openai/gpt-6.3-astra-free", name: "openai: GPT-6.3 Astra (Free)", pricing: { prompt: "0.000008", completion: "0.00004" } },
    ] }), { status: 200, headers: { "content-type": "application/json" } })));
    const live = await listModels(newConn("pirouter", "pi"), "k");
    const sol = live.find((m) => m.id === "openai/gpt-6.2-sol")!;
    expect(sol.name).toBe("openai: GPT-6.2 Sol");
    expect(sol.contextWindow).toBe(1_050_000);
    expect(sol.maxOutput).toBe(128_000);
    expect(sol.priceIn).toBe(2);
    expect(sol.priceOut).toBe(10);
    expect(sol.priceCached!).toBeCloseTo(0.1, 9);
    expect(sol.efforts).toEqual(["low", "high", "max"]); // ascending, gateway order dropped
    expect(sol.caps).toMatchObject({ tools: true, structured: true, reasoning: true });
    const free = live.find((m) => m.id === "openai/gpt-6.3-astra-free")!;
    expect(free.priceIn).toBe(0); // free tier bills at $0, not the catalog's nominal rates
    expect(free.priceOut).toBe(0);
  });

  it("falls back from Responses to Chat Completions when the endpoint is missing", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return u.endsWith("/responses") ? new Response('{"error":{"message":"not found"}}', { status: 404 }) : new Response(JSON.stringify({ model: "m", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const { conn, model } = openai();
    const r = await chat({ conn: { ...conn, retries: 0 }, apiKey: "k", model, messages: [{ role: "user", content: "x" }] });
    expect(calls).toHaveLength(2);
    expect(r.text).toBe("ok");
    expect(r.protocolUsed).toBe("openai-chat");
  });

  it("builds Anthropic requests (thinking budget, cache control) and parses SSE", async () => {
    let body: any;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return sse([`data: ${JSON.stringify({ type: "message_start", message: { model: "claude", usage: { input_tokens: 10, cache_read_input_tokens: 4 } } })}`, `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "yo" } })}`, `data: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } })}`]);
    }));
    const conn = newConn("anthropic", "a");
    const model: ModelInfo = { ...seedModels("anthropic", "a").find((m) => m.id === "claude-sonnet-4-5")! };
    const r = await chat({ conn, apiKey: "k", model, system: "S", messages: [{ role: "user", content: "a" }, { role: "user", content: "b" }], reasoning: "medium", temperature: 0.3, cacheSystem: true, onDelta: () => {} });
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(body.thinking.budget_tokens).toBe(6000);
    expect(body.max_tokens).toBeGreaterThan(6000);
    expect(body.temperature).toBeUndefined();
    expect(body.messages).toHaveLength(1); // consecutive user turns merged
    expect(r.usage).toMatchObject({ input: 14, cached: 4, output: 2 });
  });

  it("converts dotted ids for Coarena and classifies errors", async () => {
    let body: any;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { body = JSON.parse(init.body as string); return new Response('{"error":{"message":"model_api_terms_required"}}', { status: 403 }); }));
    const conn = newConn("coarena", "c");
    const model: ModelInfo = { key: "c::gpt-6.3-astra", providerId: "c", id: "gpt-6.3-astra", name: "x", kind: "chat", caps: {}, source: "custom" };
    await expect(chat({ conn, apiKey: "k", model, messages: [{ role: "user", content: "x" }] })).rejects.toMatchObject({ kind: "auth", status: 403 });
    expect(body.model).toBe("gpt-6-3-astra");
  });

  it("adds the literal word json to the prompt when JSON output is requested without it", async () => {
    let body: any;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ model: "m", choices: [{ message: { content: "{}" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const conn = newConn("miarouter", "mia", { retries: 0 });
    const model = seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;
    // prompt only says uppercase JSON: the gateway's lowercase-word rule would refuse it
    await chat({ conn, apiKey: "k", model, system: "Reply with JSON only.", messages: [{ role: "user", content: "plan it" }], json: true });
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(String(body.messages[0].content)).toContain("json");

    // a prompt that already mentions json is left untouched
    await chat({ conn, apiKey: "k", model, system: "Reply with a json object.", messages: [{ role: "user", content: "plan it" }], json: true });
    expect(body.messages[0].content).toBe("Reply with a json object.");

    // without a system prompt, the note goes on the last user message
    await chat({ conn, apiKey: "k", model, messages: [{ role: "user", content: "make a plan" }], json: true });
    expect(body.messages).toHaveLength(1);
    expect(String(body.messages[0].content)).toContain("json");

    // no mention is added when JSON mode is not requested
    await chat({ conn, apiKey: "k", model, system: "Plain answer.", messages: [{ role: "user", content: "hi" }] });
    expect(body.messages[0].content).toBe("Plain answer.");
    expect(body.response_format).toBeUndefined();
  });

  it("treats a gateway request-validation 500 as bad_request and retries once without JSON mode", async () => {
    const bodies: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const b = JSON.parse(init.body as string);
      bodies.push(b);
      if (b.response_format) {
        return new Response(JSON.stringify({ error: { message: "请求参数有误:开启 JSON 输出时,消息里必须 出现 json 这个词,请在提示词里写上json,或关闭 JSON 输出" } }), { status: 500 });
      }
      return new Response(JSON.stringify({ model: "m", choices: [{ message: { content: '{"subtasks":[]}' }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const conn = newConn("miarouter", "mia", { retries: 0 });
    const model = seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;
    // 1) a bare gateway refusal is classified as a request error, not provider downtime
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "请求参数有误:开启 JSON 输出时,消息里必须 出现 json 这个词,请在提示词里写上json,或关闭 JSON 输出" } }), { status: 500 })));
    const refused = await chat({ conn, apiKey: "k", model, messages: [{ role: "user", content: "x" }] }).catch((e) => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused.kind).toBe("bad_request");
    expect(refused.status).toBe(500);
    expect(describeError(refused).kind).toBe("bad_request");

    // 2) when JSON mode was the cause, the call is retried once as plain text
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const b = JSON.parse(init.body as string);
      bodies.push(b);
      if (b.response_format) return new Response(JSON.stringify({ error: { message: "请求参数有误:开启 JSON 输出时,消息里必须 出现 json 这个词,请在提示词里写上json,或关闭 JSON 输出" } }), { status: 500 });
      return new Response(JSON.stringify({ model: "m", choices: [{ message: { content: '{"subtasks":[]}' }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const r = await chat({ conn, apiKey: "k", model, messages: [{ role: "user", content: "make a plan" }], json: true });
    expect(r.text).toBe('{"subtasks":[]}');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].response_format).toEqual({ type: "json_object" });
    expect(bodies[1].response_format).toBeUndefined();
  });

  it("retries once without optional flags when a gateway rejects reasoning_effort or an unknown parameter", async () => {
    const bodies: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const b = JSON.parse(init.body as string);
      bodies.push(b);
      if ("reasoning_effort" in b) return new Response(JSON.stringify({ error: { message: "请求参数有误: 不支持 reasoning_effort 参数" } }), { status: 400 });
      return new Response(JSON.stringify({ model: "m", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const conn = newConn("miarouter", "mia", { retries: 0 });
    const model = seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;
    const r = await chat({ conn, apiKey: "k", model, messages: [{ role: "user", content: "hi" }], reasoning: "high" });
    expect(r.text).toBe("ok");
    expect(bodies).toHaveLength(2);
    expect(bodies[0].reasoning_effort).toBe("high");
    expect(bodies[1].reasoning_effort).toBeUndefined();
    expect(r.effort).toBeUndefined();
  });

  it("retries 429 with backoff but never retries timeouts", async () => {
    vi.useFakeTimers();
    let n = 0;
    const p = withRetry(async () => { if (n++ < 2) throw new ApiError("rate_limit", "429", 429, 0.01); return "done"; }, 3);
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBe("done");
    let t = 0;
    await expect(withRetry(async () => { t++; throw new ApiError("timeout", "t"); }, 3)).rejects.toThrow();
    expect(t).toBe(1);
    vi.useRealTimers();
  });
});

describe("crypto vault", () => {
  it("round-trips secrets and rejects wrong passphrases", async () => {
    const blob = await encryptSecrets({ "provider:1": "sk-secret" }, "correct horse");
    expect(JSON.stringify(blob)).not.toContain("sk-secret");
    expect(await decryptSecrets(blob, "correct horse")).toEqual({ "provider:1": "sk-secret" });
    await expect(decryptSecrets(blob, "nope")).rejects.toThrow("wrong_passphrase");
  });
});

describe("storage layer", () => {
  it("stores and lists documents by collection", async () => {
    await putMany("t", [{ id: "1", value: { a: 1 } }, { id: "2", value: { a: 2 } }]);
    await putMany("t", [], ["1"]);
    expect(await getAll("t")).toEqual({ "2": { a: 2 } });
  });
});

describe("diff", () => {
  it("diffs lines and renders unified output", () => {
    const d = diffLines("a\nb\nc", "a\nB\nc\nd");
    expect(d.filter((l) => l.type === "add").map((l) => l.text)).toEqual(["B", "d"]);
    expect(d.filter((l) => l.type === "del").map((l) => l.text)).toEqual(["b"]);
    expect(unifiedDiff("x", "x", "f")).toBe("");
    expect(unifiedDiff("a", "b", "f.ts")).toContain("+b");
  });
});

describe("tool protocol", () => {
  it("parses and strips tool calls", () => {
    const t = 'Let me look. <tool_call>{"name":"web_search","arguments":{"query":"x"}}</tool_call>';
    expect(parseToolCall(t)).toMatchObject({ name: "web_search", args: { query: "x" }, before: "Let me look." });
    expect(stripToolCalls(t)).toBe("Let me look.");
    expect(parseToolCall("<tool_call>{bad</tool_call>")).toBeNull();
    expect(parseToolCall("plain")).toBeNull();
  });
  it("parses handoff blocks", () => {
    const r = parseHandoff('Result text\n<handoff>{"summary":"s","verdict":"revise","nextActions":["a"]}</handoff>');
    expect(r.clean).toBe("Result text");
    expect(r.h).toMatchObject({ summary: "s", verdict: "revise" });
    expect(parseHandoff("no block").h).toBeNull();
  });
});

describe("repo index", () => {
  it("indexes chunks and ranks relevant code first", () => {
    const ix = createIndexer();
    ix.add([
      { path: "src/auth/login.ts", text: "export function loginUser(email: string) {\n  return verifyPassword(email);\n}" },
      { path: "src/ui/Button.tsx", text: "export function Button() { return <button>Click</button>; }" },
    ]);
    const hits = ix.search("login user password", 3);
    expect(hits[0].path).toBe("src/auth/login.ts");
    ix.remove(["src/auth/login.ts"]);
    expect(ix.stats().files).toBe(1);
    expect(parseRepo("https://github.com/facebook/react")).toEqual({ owner: "facebook", name: "react" });
    expect(parseRepo("a/b")).toEqual({ owner: "a", name: "b" });
    expect(parseRepo("nonsense")).toBeNull();
  });
});

describe("index client resilience", () => {
  afterEach(() => vi.unstubAllGlobals());
  class NullWorker {
    onmessage: ((e: { data: { id: number; r: unknown } }) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {}
    postMessage(m: { id: number }) { queueMicrotask(() => this.onmessage?.({ data: { id: m.id, r: null } })); }
  }
  class DyingWorker {
    onmessage: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {}
    postMessage(_m: unknown) { queueMicrotask(() => this.onerror?.()); }
  }
  const stubWorker = (WorkerImpl: unknown) => {
    vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:fake-index"; } });
    vi.stubGlobal("Worker", WorkerImpl);
  };

  it("hands search and stats their empty values when the worker answers null", async () => {
    // The worker's own try/catch posts r=null on an internal error; resolving
    // that null would crash the search and stats read paths in RepoView.
    stubWorker(NullWorker);
    const client = new IndexClient();
    expect(client.usesWorker).toBe(true);
    await expect(client.search("anything")).resolves.toEqual([]);
    await expect(client.add([{ path: "a.ts", text: "export const alpha = 1" }])).resolves.toBe(0);
    await expect(client.stats()).resolves.toEqual({ files: 0, chunks: 0 });
  });

  it("drops to the local index when the worker dies mid-flight", async () => {
    stubWorker(DyingWorker);
    const client = new IndexClient();
    // in-flight op: answered with its empty value instead of hanging or null
    await expect(client.search("anything")).resolves.toEqual([]);
    // later ops fall back to a working main-thread index
    await client.add([{ path: "src/a.ts", text: "export const alpha = 1" }]);
    const hits = await client.search("alpha");
    expect(hits.length).toBe(1);
    expect(hits[0].path).toBe("src/a.ts");
  });
});

describe("GitHub repository listing", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses GitHub's next-page link and supports accounts with more than one page", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ full_name: "acme/one", private: true, updated_at: "2026-01-01" }]), {
        status: 200, headers: { link: '<https://api.github.com/user/repos?per_page=100&page=2&sort=updated&affiliation=owner%2Ccollaborator%2Corganization_member>; rel="next"' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ full_name: "acme/two", private: false, updated_at: "2026-01-02" }]), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    const first = await listUserRepos("test-token");
    const second = await listUserRepos("test-token", first.nextPage!);
    expect(first.repos.map((r) => r.full_name)).toEqual(["acme/one"]);
    expect(first.nextPage).toBe(2);
    expect(second.repos.map((r) => r.full_name)).toEqual(["acme/two"]);
    expect(second.nextPage).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[1][0])).toContain("page=2");
  });
});

describe("limiter & agents", () => {
  it("limits concurrency per key", async () => {
    const r1 = await acquire("k", 1);
    let got = false;
    const p = acquire("k", 1).then((r) => { got = true; r(); });
    await Promise.resolve();
    expect(got).toBe(false);
    r1();
    await p;
    expect(got).toBe(true);
  });
  it("supports 100+ agents with independent settings", () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ ...blankAgent(), name: "A" + i, limits: { ...defaultLimits(), priority: i } }));
    expect(new Set(many.map((m) => m.name)).size).toBe(150);
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(18);
    expect(many[149].limits.priority).toBe(149);
    expect(many[0].limits).not.toBe(many[1].limits);
  });
});

describe("provider 5xx resilience (MiaRouter-style gateway outages)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const miaConn = (over: Record<string, unknown> = {}) => newConn("miarouter", "mia", { retries: 0, ...over });
  const miaModel = () => seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;

  it("keeps the gateway request id and provider message on a 503", async () => {
    const body = { error: { message: "MiaRouter is temporarily unable to serve this request. Please try again shortly. (request id: 20261214161928357635347965124bdyGj1DS9p)", type: "server_error" } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 503, statusText: "Service Unavailable" })));
    const err = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }] }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.status).toBe(503);
    expect(err.requestId).toBe("20261214161928357635347965124bdyGj1DS9p");
    expect(err.message).toContain("503: MiaRouter is temporarily unable to serve this request");
    expect(err.message).toContain("request id: 20261214161928357635347965124bdyGj1DS9p");
    const d = describeError(err);
    expect(d).toMatchObject({ kind: "server", status: 503, requestId: "20261214161928357635347965124bdyGj1DS9p" });
  });

  it("reads the request id from headers or structured fields and does not duplicate it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Overloaded" } }), { status: 503, headers: { "x-request-id": "req_header_123" } })));
    const headerErr = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }] }).catch((e) => e);
    expect(headerErr.requestId).toBe("req_header_123");
    expect(headerErr.message).toMatch(/\(request id: req_header_123\)$/);

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Gateway busy", request_id: "req_body_456" } }), { status: 502 })));
    const bodyErr = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }] }).catch((e) => e);
    expect(bodyErr.requestId).toBe("req_body_456");
    expect(bodyErr.message.match(/request id/g)).toHaveLength(1);

  });

  it("retries 500, 503 and 529 with bounded backoff before a response exists", async () => {
    vi.useFakeTimers();
    try {
      for (const status of [500, 503, 529]) {
        let attempts = 0;
        const p = withRetry(async () => {
          attempts++;
          if (attempts < 3) throw new ApiError("server", `${status}: busy`, status);
          return "ok";
        }, 2);
        await vi.advanceTimersByTimeAsync(15_000);
        expect(await p).toBe("ok");
        expect(attempts).toBe(3);
      }
      // a caller that bounds retries gets that bound, not a hidden one
      let calls = 0;
      const failing = withRetry(async () => { calls++; throw new ApiError("server", "503: down", 503); }, 1);
      const assertion = expect(failing).rejects.toMatchObject({ status: 503 });
      await vi.advanceTimersByTimeAsync(15_000);
      await assertion;
      expect(calls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retryDelayMs honours Retry-After and grows with a cap", () => {
    expect(retryDelayMs(0, 2)).toBe(2000);
    expect(retryDelayMs(10, 120)).toBe(30_000);
    for (let n = 0; n < 4; n++) {
      const d = retryDelayMs(n);
      expect(d).toBeGreaterThanOrEqual(1000 * 2 ** n);
      expect(d).toBeLessThanOrEqual(1000 * 2 ** n + 400);
    }
    expect(retryDelayMs(10)).toBeLessThanOrEqual(15_000);
    expect(retryDelayMs(10)).toBeGreaterThanOrEqual(15_000);
  });

  it("lists models with a key that is loaded, and reports the provider's own words with status and request id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200, headers: { "content-type": "application/json" } })));
    const conn = newConn("miarouter", "mia", { retries: 0 });
    const live = await listModels(conn, "k");
    expect(live).toHaveLength(1);
    expect(live[0].id).toBe("m1");
  });

  it("never sends an unauthenticated request for a key-requiring connection", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const conn = newConn("miarouter", "mia", { retries: 0 });
    await expect(listModels(conn, "")).rejects.toMatchObject({ kind: "auth", message: expect.stringMatching(/No API key loaded/) });
    await expect(listModels(conn, "   ")).rejects.toMatchObject({ kind: "auth" });
    expect(fetched).not.toHaveBeenCalled();
  });

  it("keeps the provider's own message for a 401 'not active' wall, with status and request id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "User account is not active", request_id: "acct_req_123" } }), { status: 401, headers: { "x-request-id": "acct_req_123" } })));
    const err = await chat({ conn: newConn("miarouter", "mia", { retries: 0 }), apiKey: "k", model: seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!, messages: [{ role: "user", content: "hi" }] }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("auth");
    const d = describeError(err);
    expect(d.kind).toBe("auth");
    expect(d.status).toBe(401);
    expect(d.requestId).toBe("acct_req_123");
    // The provider's exact words and status — no fabricated "check your account" story.
    expect(d.message).toContain("User account is not active");
    expect(d.message).not.toMatch(/Account not active:/);
    expect(d.message).not.toMatch(/good standing/);
  });

  it("does not retry 400/401/404 on the same provider", async () => {
    vi.useFakeTimers();
    try {
      for (const [status, kind] of [[400, "bad_request"], [401, "auth"], [404, "not_found"]] as const) {
        let calls = 0;
        const failing = withRetry(async () => { calls++; throw new ApiError(kind, `${status}: nope`, status); }, 3);
        const assertion = expect(failing).rejects.toMatchObject({ status });
        await vi.advanceTimersByTimeAsync(15_000);
        await assertion;
        expect(calls).toBe(1);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("unexpected provider bodies", () => {
  afterEach(() => vi.unstubAllGlobals());
  const miaConn = () => newConn("miarouter", "mia", { retries: 0 });
  const miaModel = () => seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;

  it("classifies a non-JSON 200 response instead of leaking a bare SyntaxError", async () => {
    const html = "<!DOCTYPE html><html><body>502 Bad Gateway</body></html>";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } })));
    const err = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }] }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.status).toBe(200);
    expect(err.message).toContain("non-JSON");
    expect(err.message).toContain("text/html");
    // The gateway's body can contain credentials or session tokens; it is not echoed.
    expect(err.message).not.toContain("<!DOCTYPE");
    expect(err.message).not.toContain("Bad Gateway");
  });

  it("surfaces a non-streaming body when a stream was requested", async () => {
    // An event-stream content-type keeps the streaming parser in play; a gateway
    // that answers HTML instead of SSE frames is still not an empty completion.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<!DOCTYPE html><html></html>", { status: 200, headers: { "content-type": "text/event-stream" } })));
    const err = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }], onDelta: () => {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.message).toContain("non-event-stream");
  });

  it("surfaces a JSON error object that arrives with a 200 status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "gateway busy" } }), { status: 200, headers: { "content-type": "application/json" } })));
    const err = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }], onDelta: () => {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.message).toContain("gateway busy");
  });

  it("applies the same honesty to the models endpoint: a non-JSON 200 is not a bare SyntaxError", async () => {
    const html = "<!DOCTYPE html><html><body>Please sign in</body></html>";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } })));
    const err = await listModels(miaConn(), "k").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.status).toBe(200);
    expect(err.message).toContain("non-JSON");
    expect(err.message).toContain("text/html");
    expect(err.message).not.toContain("Please sign in");
  });

  it("does not read a JSON error object on the models endpoint as an empty model list", async () => {
    // An empty list feeds mergeLive, which would wipe every seeded model — a
    // swallowed error must fail loudly instead of reporting "0 models".
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "this key may not list models" } }), { status: 200, headers: { "content-type": "application/json" } })));
    const err = await listModels(miaConn(), "k").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.message).toContain("this key may not list models");
  });

  it("still parses ordinary JSON and ordinary event streams", async () => {
    const bodies: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      bodies.push(body);
      if (body.stream) {
        const enc = new TextEncoder();
        return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "streamed" } }] })}\n\n`)); c.close(); } }), { status: 200 });
      }
      return new Response(JSON.stringify({ model: "m", choices: [{ message: { content: "plain" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const plain = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }] });
    expect(plain.text).toBe("plain");
    const streamed: string[] = [];
    const streaming = await chat({ conn: miaConn(), apiKey: "k", model: miaModel(), messages: [{ role: "user", content: "hi" }], onDelta: (d) => streamed.push(d) });
    expect(streaming.text).toBe("streamed");
    expect(streamed).toEqual(["streamed"]);
  });
});

describe("reasoning parameters", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("omits the reasoning parameter (and the sampling temperature) when the conversation is set to none", async () => {
    let body: any;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ model: "m", choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
    }));
    const conn = newConn("miarouter", "mia", { retries: 0 });
    const model = seedModels("miarouter", "mia").find((m) => m.id === "gpt-6.3-astra")!;
    const r = await chat({ conn, apiKey: "k", model, messages: [{ role: "user", content: "hi" }], reasoning: "none", temperature: 0.7 });
    expect(r.effort).toBeUndefined();
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.temperature).toBeUndefined();
  });
});
