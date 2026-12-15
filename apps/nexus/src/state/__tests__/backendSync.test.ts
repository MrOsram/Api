// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginWorkspaceSync, stopWorkspaceSync } from "../backendSync";
import { getState, setSecret, setState } from "../store";

beforeEach(() => {
  stopWorkspaceSync();
  setState({ ready: true, backendSync: undefined, secrets: {} });
});

afterEach(async () => {
  stopWorkspaceSync();
  await new Promise((resolve) => setTimeout(resolve, 550));
  vi.unstubAllGlobals();
});

describe("account-backed workspace sync", () => {
  it("autosaves every workspace collection without uploading browser secrets", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({ version: 12 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    setSecret("provider:private", "browser-only-key");
    beginWorkspaceSync("https://api.example", "account-token", 11);

    setState((state) => ({
      conversations: {
        ...state.conversations,
        "cloud-chat": { id: "cloud-chat", title: "Synced chat", messages: [] } as never,
      },
    }));
    await new Promise((resolve) => setTimeout(resolve, 900));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe("PUT");
    const body = JSON.parse(String(init?.body));
    expect(body.version).toBe(11);
    expect(body.workspace.collections.conversations["cloud-chat"].title).toBe("Synced chat");
    expect(body.workspace).not.toHaveProperty("secrets");
    expect(body.workspace.collections).not.toHaveProperty("secrets");
    expect(getState().backendSync).toMatchObject({ status: "synced", version: 12 });
  });


  it("recovers automatically when the backend returns after a transient network failure", async () => {
    let unavailable = true;
    const fetchMock = vi.fn(async () => {
      if (unavailable) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ workspace: null, version: 3 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    beginWorkspaceSync("https://api.example", "account-token", 3);

    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => {
      expect(getState().backendSync?.status).toBe("reconnecting");
    });

    unavailable = false;
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => {
      expect(getState().backendSync).toMatchObject({ status: "synced", version: 3 });
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("pauses rather than overwriting a newer workspace on a version conflict", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "Workspace changed on another device." }), {
      status: 409,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    beginWorkspaceSync("https://api.example", "account-token", 2);
    setState((state) => ({ reports: { ...state.reports, report: { id: "report", title: "Local edit" } as never } }));
    await new Promise((resolve) => setTimeout(resolve, 900));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getState().backendSync).toMatchObject({ status: "conflict", version: 2 });
  });
});
