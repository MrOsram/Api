// Local-first document storage: IndexedDB, then persistent localStorage, then
// memory-only as a last resort. Callers can surface the active mode so the UI
// never implies a write survives reload when both browser stores are blocked.
const DB = "nexus-workspace";
const STORE = "docs";
const FALLBACK_PREFIX = "nexus.workspace.fallback:";
export type StorageMode = "pending" | "indexeddb" | "localStorage" | "memory";
let mode: StorageMode = "pending";
let dbp: Promise<IDBDatabase | null> | null = null;
const mem = new Map<string, unknown>();

export const getStorageMode = (): StorageMode => mode;
const fallbackKey = (key: string) => FALLBACK_PREFIX + key;

function canUseLocalStorage(): boolean {
  try {
    const probe = `${FALLBACK_PREFIX}probe`;
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return true;
  } catch { return false; }
}

function useFallback() {
  mode = canUseLocalStorage() ? "localStorage" : "memory";
}

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") { useFallback(); return resolve(null); }
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => { mode = "indexeddb"; resolve(req.result); };
      req.onerror = () => { useFallback(); resolve(null); };
      req.onblocked = () => { useFallback(); resolve(null); };
    } catch {
      useFallback();
      resolve(null);
    }
  });
  return dbp;
}

/** True when IndexedDB or the browser's persistent localStorage fallback is available. */
export async function hasDurableStorage(): Promise<boolean> {
  await open();
  return mode === "indexeddb" || mode === "localStorage";
}

function wrap<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function localGet(key: string): unknown {
  const raw = localStorage.getItem(fallbackKey(key));
  return raw === null ? undefined : JSON.parse(raw);
}
function localPut(key: string, value: unknown) {
  localStorage.setItem(fallbackKey(key), JSON.stringify(value));
}

export async function putMany(coll: string, items: { id: string; value: unknown }[], removed: string[] = []) {
  const db = await open();
  if (!db) {
    if (mode === "localStorage") {
      const changes = [
        ...items.map((item) => [`${coll}/${item.id}`, JSON.stringify(item.value)] as const),
        ...removed.map((id) => [`${coll}/${id}`, null] as const),
      ];
      const before = changes.map(([key]) => [key, localStorage.getItem(fallbackKey(key))] as const);
      try {
        changes.forEach(([key, value]) => value === null ? localStorage.removeItem(fallbackKey(key)) : localStorage.setItem(fallbackKey(key), value));
      } catch (error) {
        // Best-effort rollback keeps a quota error from leaving half a collection written.
        for (const [key, value] of before) {
          try { value === null ? localStorage.removeItem(fallbackKey(key)) : localStorage.setItem(fallbackKey(key), value); } catch { /* caller receives the original failure */ }
        }
        throw error;
      }
      return;
    }
    items.forEach((item) => mem.set(`${coll}/${item.id}`, item.value));
    removed.forEach((id) => mem.delete(`${coll}/${id}`));
    return;
  }
  const tx = db.transaction(STORE, "readwrite");
  const st = tx.objectStore(STORE);
  items.forEach((item) => st.put(item.value, `${coll}/${item.id}`));
  removed.forEach((id) => st.delete(`${coll}/${id}`));
  await new Promise<void>((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

export async function getAll<T>(coll: string): Promise<Record<string, T>> {
  const db = await open();
  const out: Record<string, T> = {};
  if (!db) {
    if (mode === "localStorage") {
      const prefix = fallbackKey(`${coll}/`);
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) out[key.slice(prefix.length)] = localGet(key.slice(FALLBACK_PREFIX.length)) as T;
      }
    } else mem.forEach((value, key) => key.startsWith(coll + "/") && (out[key.slice(coll.length + 1)] = value as T));
    return out;
  }
  const range = IDBKeyRange.bound(coll + "/", coll + "/\uffff");
  const st = db.transaction(STORE, "readonly").objectStore(STORE);
  const [keys, vals] = await Promise.all([wrap(st.getAllKeys(range)), wrap(st.getAll(range))]);
  keys.forEach((key, i) => (out[String(key).slice(coll.length + 1)] = vals[i] as T));
  return out;
}

export async function getDoc<T>(key: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return (mode === "localStorage" ? localGet(key) : mem.get(key)) as T | undefined;
  return (await wrap(db.transaction(STORE, "readonly").objectStore(STORE).get(key))) as T | undefined;
}
export async function setDoc(key: string, value: unknown) {
  const db = await open();
  if (!db) {
    if (mode === "localStorage") localPut(key, value);
    else mem.set(key, value);
    return;
  }
  await wrap(db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key));
}
export async function delDoc(key: string) {
  const db = await open();
  if (!db) {
    if (mode === "localStorage") localStorage.removeItem(fallbackKey(key));
    else mem.delete(key);
    return;
  }
  await wrap(db.transaction(STORE, "readwrite").objectStore(STORE).delete(key));
}
export async function clearAll() {
  const db = await open();
  mem.clear();
  if (!db) {
    if (mode === "localStorage") {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(FALLBACK_PREFIX)) localStorage.removeItem(key);
      }
    }
    return;
  }
  await wrap(db.transaction(STORE, "readwrite").objectStore(STORE).clear());
}
