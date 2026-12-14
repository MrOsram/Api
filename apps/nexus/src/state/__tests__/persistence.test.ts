import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  docs: new Map<string, unknown>(),
  putMany: vi.fn(async (_coll: string, _items: { id: string; value: unknown }[], _removed?: string[]): Promise<void> => {}),
  setDoc: vi.fn(async (key: string, value: unknown): Promise<void> => { storage.docs.set(key, value); }),
  getDoc: vi.fn(async <T>(key: string): Promise<T | undefined> => storage.docs.get(key) as T | undefined),
  hasDurableStorage: vi.fn(async (): Promise<boolean> => true),
}));
vi.mock("../../core/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/storage")>()),
  putMany: storage.putMany,
  setDoc: storage.setDoc,
  getDoc: storage.getDoc,
  hasDurableStorage: storage.hasDurableStorage,
}));

import { flushNow, flushOnPageLifecycle, getState, saveSecret, setState } from "../store";

const agent = (name: string) => ({ id: "agent-1", projectId: "project-1", name } as never);

beforeEach(() => {
  storage.docs.clear();
  storage.putMany.mockReset().mockResolvedValue(undefined);
  storage.setDoc.mockReset().mockImplementation(async (key, value) => { storage.docs.set(key, value); });
  storage.getDoc.mockReset().mockImplementation(async (key) => storage.docs.get(key));
  storage.hasDurableStorage.mockReset().mockResolvedValue(true);
  setState({ ready: true, saving: false, storageError: undefined, persistenceError: undefined, agents: {}, secrets: {} });
});

afterEach(async () => {
  await flushNow();
  setState({ ready: false });
});

describe("workspace write queue", () => {
  it("saves API tokens to browser storage in plaintext so they can be restored after refresh", async () => {
    await saveSecret("provider:openai", "sk-live-example");

    expect(storage.setDoc).toHaveBeenCalledWith("meta/secrets", { "provider:openai": "sk-live-example" });
    expect(getState().secrets["provider:openai"]).toBe("sk-live-example");

    setState({ ready: false, secrets: {} });
    await (await import("../store")).boot();
    expect(getState().secrets["provider:openai"]).toBe("sk-live-example");
  });

  it("drains edits made while an earlier flush is still writing", async () => {
    let releaseFirst!: () => void;
    storage.putMany
      .mockImplementationOnce(() => new Promise<void>((resolve) => { releaseFirst = resolve; }))
      .mockResolvedValue(undefined);

    setState({ agents: { "agent-1": agent("Before flush") } });
    const first = flushNow();
    await vi.waitFor(() => expect(storage.putMany).toHaveBeenCalledTimes(1));

    setState({ agents: { "agent-1": agent("Edited during flush") } });
    const manualRetry = flushNow();
    releaseFirst();
    await Promise.all([first, manualRetry]);

    expect(storage.putMany).toHaveBeenCalledTimes(2);
    expect(storage.putMany.mock.calls[1][1]).toEqual([
      { id: "agent-1", value: expect.objectContaining({ name: "Edited during flush" }) },
    ]);
    expect(getState().storageError).toBeUndefined();
  });

  it("flushes recent edits immediately when the page is leaving", async () => {
    setState({ agents: { "agent-1": agent("Save before refresh") } });

    flushOnPageLifecycle();
    await vi.waitFor(() => expect(storage.putMany).toHaveBeenCalled());

    expect(storage.putMany.mock.calls.flatMap((call) => call[1])).toContainEqual({
      id: "agent-1", value: expect.objectContaining({ name: "Save before refresh" }),
    });
  });

  it("keeps failed collection writes dirty and retries them on request", async () => {
    storage.putMany.mockRejectedValueOnce(new Error("quota exceeded"));
    setState({ agents: { "agent-1": agent("Retry me") } });

    await flushNow();
    expect(getState().storageError).toContain("quota exceeded");
    expect(storage.putMany).toHaveBeenCalledTimes(1);

    await flushNow();
    expect(storage.putMany).toHaveBeenCalledTimes(2);
    expect(getState().storageError).toBeUndefined();
  });
});
