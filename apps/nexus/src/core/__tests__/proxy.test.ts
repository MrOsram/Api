// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, chat, listModels, setProviderProxyVolatileToken } from "../providers/adapters";
import { newConn, seedModels } from "../providers/catalog";

/**
 * The chat layer falls back to the backend's narrow provider relay when the
 * provider blocks direct browser calls. These tests replace `fetch` once per
 * case and assert both the relay request shape and the surfaced error.
 */
describe("provider proxy fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    setProviderProxyVolatileToken(undefined);
  });

  const conn = () => newConn("coarena", "co", { retries: 0, headers: { "anthropic-version": "2023-06-01" } });
  const models = () => seedModels("coarena", "co");
    const seedBackend = (token = "guest-token", account = false) => {
    localStorage.setItem("aroman.backend.url", "https://backend.example");
    if (account) sessionStorage.setItem("aroman.account.token", token);
    else localStorage.setItem("aroman.anonymous.workspace.tokens", JSON.stringify({ "https://backend.example": token }));
  };

  it("routes a CORS-blocked call through the backend relay when one is configured", async () => {
    seedBackend();
    const model = models()[0];
    let relayBody: any;
    let relayAuth: string | null = null;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        relayBody = JSON.parse(String(init?.body));
        relayAuth = new Headers(init?.headers).get("authorization");
        return new Response(JSON.stringify({ model: "gpt-6-2-astra", choices: [{ message: { content: "proxied answer" }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 3 } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    const result = await chat({ conn: conn(), apiKey: "sk-test-secret", model, messages: [{ role: "user", content: "hello" }] });
    expect(fetchMock).toHaveBeenCalled();
    expect(result.text).toBe("proxied answer");
    expect(result.usage.input).toBe(5);
    expect(result.usage.output).toBe(3);
    expect(relayAuth).toBe("Bearer guest-token");
    expect(relayBody.method).toBe("POST");
    expect(relayBody.baseUrl).toBe("https://coarena.ai/api/v1");
    expect(relayBody.path).toBe("/chat/completions");
    expect(relayBody.auth).toBe("bearer");
    expect(relayBody.apiKey).toBe("sk-test-secret");
    expect(relayBody.payload.model).toBe("gpt-6-astra");
    expect(relayBody.headers["anthropic-version"]).toBe("2023-06-01");
  });

  it("prefers the account token over the anonymous workspace token", async () => {
    seedBackend("account-token", true);
    let relayAuth: string | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        relayAuth = new Headers(init?.headers).get("authorization");
        return new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    await chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }] });
    expect(relayAuth).toBe("Bearer account-token");
  });

  it("uses the volatile anonymous token when localStorage has not yet written it", async () => {
    localStorage.setItem("aroman.backend.url", "https://backend.example");
    localStorage.setItem("aroman.anonymous.workspace.tokens", "{}");
    setProviderProxyVolatileToken({ baseUrl: "https://backend.example", token: "volatile-token" });
    let relayAuth: string | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        relayAuth = new Headers(init?.headers).get("authorization");
        return new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    await chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }] });
    expect(relayAuth).toBe("Bearer volatile-token");
  });

  it("keeps the original direct error when no backend URL is configured", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await expect(chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/Network\/CORS error/);
  });

  it("keeps the original direct error when the backend relay is unreachable", async () => {
    seedBackend();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => { throw new TypeError("Failed to fetch"); });
    await expect(chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/Network\/CORS error/);
  });

  it("reports the relay's error honestly instead of hiding it", async () => {
    seedBackend();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        return new Response(JSON.stringify({ error: "Provider hostname is not approved for this deployment." }), { status: 400, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    await expect(chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/Provider hostname is not approved/);
  });

  it("does not use the relay for request-shape errors", async () => {
    seedBackend();
    let relayCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) { relayCalls++; return new Response("{}", { status: 200 }); }
      return new Response(JSON.stringify({ error: { message: "bad request" } }), { status: 400, headers: { "content-type": "application/json" } });
    });
    await expect(chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }], json: true, reasoning: undefined })).rejects.toThrow(/bad request/);
    expect(relayCalls).toBe(0);
  });

  it("parses a JSON body honestly when a streaming call is answered with JSON", async () => {
    seedBackend();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        return new Response(JSON.stringify({ model: "gpt-6-astra", choices: [{ message: { content: "streamed-ish answer" }, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 4 } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    const deltas: string[] = [];
    const result = await chat({ conn: conn(), apiKey: "sk-test", model: models()[0], messages: [{ role: "user", content: "hi" }], onDelta: (d) => deltas.push(d) });
    expect(result.text).toBe("streamed-ish answer");
    expect(result.usage.input).toBe(7);
  });

  it("falls back to the relay for model-list calls on network failure", async () => {
    seedBackend();
    let relayBody: any = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        relayBody = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ data: [{ id: "gpt-6-2-astra", context_length: 1_000_000, top_provider: { max_completion_tokens: 65_536 } }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    const out = await listModels(conn(), "sk-test");
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("gpt-6-2-astra");
    expect(out[0].contextWindow).toBe(1_000_000);
    expect(relayBody.method).toBe("GET");
    expect(relayBody.path).toBe("/models");
    expect(relayBody.auth).toBe("bearer");
    expect(relayBody.apiKey).toBe("sk-test");
  });

  it("surfaces a JSON error object from a relayed model list instead of an empty list", async () => {
    seedBackend();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.startsWith("https://backend.example")) {
        return new Response(JSON.stringify({ error: { message: "list unavailable for this key" } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("Failed to fetch");
    });
    const err = await listModels(conn(), "sk-test").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("server");
    expect(err.message).toContain("list unavailable for this key");
  });
});
