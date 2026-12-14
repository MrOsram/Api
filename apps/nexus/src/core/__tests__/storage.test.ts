import { afterEach, describe, expect, it, vi } from "vitest";

function mockLocalStorage() {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => data.clear(),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("browser storage fallback", () => {
  it("persists workspace documents and collections when IndexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("localStorage", mockLocalStorage());
    const storage = await import("../storage");

    await storage.putMany("providers", [{ id: "p1", value: { name: "Example" } }]);
    await storage.setDoc("meta/settings", { lang: "fa" });

    expect(storage.getStorageMode()).toBe("localStorage");
    expect(await storage.hasDurableStorage()).toBe(true);
    expect(await storage.getAll("providers")).toEqual({ p1: { name: "Example" } });
    expect(await storage.getDoc("meta/settings")).toEqual({ lang: "fa" });

    await storage.putMany("providers", [], ["p1"]);
    expect(await storage.getAll("providers")).toEqual({});
  });

  it("rolls back a partial localStorage write if quota/storage fails", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const mock = mockLocalStorage();
    vi.stubGlobal("localStorage", mock);
    const storage = await import("../storage");
    await storage.setDoc("providers/old", { ok: true });
    const nativeSetItem = mock.setItem;
    let writes = 0;
    mock.setItem = (key, value) => {
      writes++;
      if (writes === 2) throw new DOMException("quota exceeded", "QuotaExceededError");
      nativeSetItem(key, value);
    };

    await expect(storage.putMany("providers", [
      { id: "first", value: { ok: true } }, { id: "second", value: { ok: true } },
    ])).rejects.toThrow("quota exceeded");
    expect(await storage.getDoc("providers/old")).toEqual({ ok: true });
    expect(await storage.getDoc("providers/first")).toBeUndefined();
    expect(await storage.getDoc("providers/second")).toBeUndefined();
  });
});
