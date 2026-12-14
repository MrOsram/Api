// Local-First storage engine: IndexedDB (single doc store, key = "collection/id").
// Falls back to in-memory when IndexedDB is unavailable (private mode etc.).
const DB = "nexus-workspace";
const STORE = "docs";
let dbp: Promise<IDBDatabase | null> | null = null;
const mem = new Map<string, unknown>();

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}

/** True only when workspace writes can survive a reload in IndexedDB. */
export async function hasDurableStorage(): Promise<boolean> { return !!(await open()); }

function wrap<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function putMany(coll: string, items: { id: string; value: unknown }[], removed: string[] = []) {
  const db = await open();
  if (!db) {
    items.forEach((i) => mem.set(`${coll}/${i.id}`, i.value));
    removed.forEach((id) => mem.delete(`${coll}/${id}`));
    return;
  }
  const tx = db.transaction(STORE, "readwrite");
  const st = tx.objectStore(STORE);
  items.forEach((i) => st.put(i.value, `${coll}/${i.id}`));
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
    mem.forEach((v, k) => k.startsWith(coll + "/") && (out[k.slice(coll.length + 1)] = v as T));
    return out;
  }
  const range = IDBKeyRange.bound(coll + "/", coll + "/\uffff");
  const st = db.transaction(STORE, "readonly").objectStore(STORE);
  const [keys, vals] = await Promise.all([wrap(st.getAllKeys(range)), wrap(st.getAll(range))]);
  keys.forEach((k, i) => (out[String(k).slice(coll.length + 1)] = vals[i] as T));
  return out;
}

export async function getDoc<T>(key: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return mem.get(key) as T | undefined;
  return (await wrap(db.transaction(STORE, "readonly").objectStore(STORE).get(key))) as T | undefined;
}
export async function setDoc(key: string, value: unknown) {
  const db = await open();
  if (!db) return void mem.set(key, value);
  await wrap(db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key));
}
export async function delDoc(key: string) {
  const db = await open();
  if (!db) return void mem.delete(key);
  await wrap(db.transaction(STORE, "readwrite").objectStore(STORE).delete(key));
}
export async function clearAll() {
  const db = await open();
  mem.clear();
  if (db) await wrap(db.transaction(STORE, "readwrite").objectStore(STORE).clear());
}
