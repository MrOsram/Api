// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => {
  const state: Record<string, any> = {
    runs: {},
    conversations: {},
  };
  const serverRequest = vi.fn();
  const update = vi.fn((collection: string, id: string, patch: unknown) => {
    const current = state[collection]?.[id];
    state[collection] ||= {};
    state[collection][id] = typeof patch === "function" ? (patch as (value: unknown) => unknown)(current) : { ...current, ...(patch as object) };
  });
  return { state, serverRequest, update, flushNow: vi.fn(async () => {}) };
});

vi.mock("../store", () => ({
  getState: () => harness.state,
  update: harness.update,
  flushNow: harness.flushNow,
}));
vi.mock("../session", () => ({
  readAccountSessionToken: () => "account-session-token",
}));
vi.mock("../../core/backgroundRuns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/backgroundRuns")>();
  return { ...actual, serverRequest: harness.serverRequest };
});

import {
  flushBackgroundLink,
  registerBackgroundRun,
  resumeBackgroundRuns,
  submitBackgroundRun,
} from "../backgroundExecution";

beforeEach(() => {
  localStorage.clear();
  harness.state.runs = {};
  harness.state.conversations = {};
  harness.serverRequest.mockReset();
  harness.update.mockClear();
  harness.flushNow.mockClear();
  localStorage.setItem("aroman.backend.url", "https://aroman.example.workers.dev");
});

describe("durable background execution recovery", () => {
  it("reports missing cloud credentials instead of silently falling back to the browser", async () => {
    harness.serverRequest.mockResolvedValueOnce({ providers: [] });

    const result = await submitBackgroundRun({ projectId: "p", objective: "task" }, ["provider-1"]);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/encrypted account vault/i);
  });

  it("registers the accepted remote run immediately and flushes its workspace link", async () => {
    harness.serverRequest
      .mockResolvedValueOnce({ providers: [{ id: "provider-1" }] })
      .mockResolvedValueOnce({ id: "remote-run-1", status: "queued" });

    const result = await submitBackgroundRun({ projectId: "p", objective: "task" }, ["provider-1"]);
    expect(result).toEqual({ ok: true, id: "remote-run-1", status: "queued" });

    registerBackgroundRun({ remoteRunId: "remote-run-1", conversationId: "conversation-1", messageId: "message-1" });
    const registry = JSON.parse(localStorage.getItem("aroman.background.runs") || "[]");
    expect(registry).toEqual([expect.objectContaining({
      remoteRunId: "remote-run-1",
      conversationId: "conversation-1",
      messageId: "message-1",
    })]);

    await flushBackgroundLink();
    expect(harness.flushNow).toHaveBeenCalledOnce();
  });

  it("reattaches a run after refresh even when the conversation message lacks remote metadata", async () => {
    harness.state.runs = {
      "local-run-2": {
        id: "local-run-2", projectId: "project-1", title: "Test", objective: "finish after refresh",
        status: "queued", tasks: {}, events: [], startedAt: Date.now(),
      },
    };
    harness.state.conversations = {
      "conversation-1": {
        id: "conversation-1",
        messages: [{ id: "message-1", role: "assistant", content: "Queued…" }],
      },
    };
    // The graph layer records Activity first; the chat layer then attaches its
    // message. These must merge into one recovery record rather than overwrite.
    registerBackgroundRun({ remoteRunId: "remote-run-2", localRunId: "local-run-2" });
    registerBackgroundRun({ remoteRunId: "remote-run-2", conversationId: "conversation-1", messageId: "message-1" });
    harness.serverRequest.mockImplementation(async (_backend: string, _token: string, route: string) => {
      if (route === "/v1/runs/remote-run-2") {
        return {
          id: "remote-run-2",
          projectId: "project-1",
          objective: "finish after refresh",
          status: "completed",
          createdAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          result: { summary: "Recovered answer from the server." },
          tasks: [],
        };
      }
      if (route.startsWith("/v1/runs/remote-run-2/events")) return { events: [], nextCursor: 3 };
      throw new Error("Unexpected route: " + route);
    });

    resumeBackgroundRuns();

    await vi.waitFor(() => {
      expect(harness.state.conversations["conversation-1"].messages[0].content)
        .toBe("Recovered answer from the server.");
    });
    expect(harness.serverRequest).toHaveBeenCalledWith(
      "https://aroman.example.workers.dev",
      "account-session-token",
      "/v1/runs/remote-run-2",
    );
    expect(harness.state.runs["local-run-2"].status).toBe("completed");
    expect(JSON.parse(localStorage.getItem("aroman.background.runs") || "[]")).toEqual([]);
  });
});
