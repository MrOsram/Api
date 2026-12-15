import { describe, expect, it } from "vitest";
import { blankAgent } from "../templates";
import { newConn, seedModels } from "../providers/catalog";
import {
  buildBackgroundRunPayload,
  isServerRunnableProvider,
  isServerRunnableTool,
  normalizeBackendRoot,
} from "../backgroundRuns";

describe("background server-run boundaries", () => {
  it("normalizes only backend root URLs", () => {
    expect(normalizeBackendRoot("https://aroman.example.workers.dev/")).toBe("https://aroman.example.workers.dev");
    expect(normalizeBackendRoot("http://localhost:8787")).toBe("http://localhost:8787");
    expect(() => normalizeBackendRoot("http://example.com")).toThrow(/HTTPS/);
    expect(() => normalizeBackendRoot("https://example.com/v1")).toThrow(/root URL only/);
    expect(() => normalizeBackendRoot("https://user:pass@example.com")).toThrow(/credentials/);
    expect(() => normalizeBackendRoot("https://example.com/?token=x")).toThrow(/root URL only/);
  });

  it("allows only enabled remote providers with supported auth and protocol", () => {
    const provider = newConn("miarouter", "gateway-1");
    expect(isServerRunnableProvider(provider)).toBe(true);
    expect(isServerRunnableProvider({ ...provider, enabled: false })).toBe(false);
    expect(isServerRunnableProvider({ ...provider, auth: "none" })).toBe(false);
    expect(isServerRunnableProvider({ ...provider, auth: "x-api-key" })).toBe(false);
    expect(isServerRunnableProvider({ ...provider, baseUrl: "http://localhost:11434/v1" })).toBe(false);
  });

  it("allows only read-only web tools in durable server runs", () => {
    const provider = newConn("miarouter", "gateway-1");
    const model = seedModels("miarouter", provider.id)[0];
    const agent = { ...blankAgent(), id: "agent-test-1", createdAt: 0, projectId: "project-1", modelKey: model.key, tools: ["web_search", "fetch_url"] };
    const payload = buildBackgroundRunPayload(agent, model, provider, "  Research the release notes  ");
    expect(payload.objective).toBe("Research the release notes");
    expect(payload.agent).toMatchObject({ providerId: "gateway-1", model: model.id, tools: ["web_search", "fetch_url"] });
    expect(payload.instructions).toContain(agent.systemPrompt);
    expect(() => buildBackgroundRunPayload({ ...agent, tools: ["repo_read"] }, model, provider, "task")).toThrow(/browser or a separate permissioned runtime/i);
    expect(() => buildBackgroundRunPayload(agent, model, provider, "  ")).toThrow(/cannot be empty/);
    expect(() => buildBackgroundRunPayload(agent, { ...model, kind: "image" }, provider, "task")).toThrow(/chat model/);
    expect(isServerRunnableTool("web_search")).toBe(true);
    expect(isServerRunnableTool("fetch_url")).toBe(true);
    expect(isServerRunnableTool("repo_commit_file")).toBe(false);
  });

  it("rejects providers whose model protocol differs from the server connection", () => {
    const provider = newConn("miarouter", "gateway-1");
    const model = { ...seedModels("miarouter", provider.id)[0], protocol: "anthropic-messages" as const };
    const agent = { ...blankAgent(), id: "agent-test-2", createdAt: 0, projectId: "project-1", modelKey: model.key };
    expect(() => buildBackgroundRunPayload(agent, model, provider, "task")).toThrow(/protocol override/);
  });
});
