import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  putMany: vi.fn(async (_coll: string, _items: { id: string; value: unknown }[], _removed?: string[]): Promise<void> => {}),
  setDoc: vi.fn(async (): Promise<void> => {}),
}));
vi.mock("../../core/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/storage")>()),
  putMany: storage.putMany,
  setDoc: storage.setDoc,
}));

import { flushNow, getState, setState } from "../store";

const agent = (name: string) => ({ id: "agent-1", projectId: "project-1", name } as never);

beforeEach(() => {
  storage.putMany.mockReset().mockResolvedValue(undefined);
  storage.setDoc.mockReset().mockResolvedValue(undefined);
  setState({ ready: true, saving: false, storageError: undefined, persistenceError: undefined, agents: {} });
});

afterEach(async () => {
  await flushNow();
  setState({ ready: false });
});

describe("workspace write queue", () => {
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
