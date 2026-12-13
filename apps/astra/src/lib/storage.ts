/* Local-first storage engine — IndexedDB for structured data, WebCrypto for
   secrets. No plaintext key ever reaches localStorage/sessionStorage. */

const DB_NAME = 'astra-workbench';
const DB_VERSION = 1;
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch { /* fall back below */ }
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T | undefined>((res, rej) => {
      const tx = db.transaction('kv', 'readonly');
      const r = tx.objectStore('kv').get(key);
      r.onsuccess = () => res(r.result as T);
      r.onerror = () => rej(r.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`astra:${key}`);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch { return undefined; }
  }
}

export async function idbDel(key: string): Promise<void> {
  try {
    const db = await open();
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').delete(key);
  } catch { /* noop */ }
}

/* ----------------------------- crypto helpers ----------------------------- */

const enc = new TextEncoder();
const dec = new TextDecoder();

function bufToB64(b: ArrayBuffer): string {
  const bytes = new Uint8Array(b); let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function b64ToBuf(s: string): ArrayBuffer {
  const bin = atob(s); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export async function deriveKey(passphrase: string, saltB64: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64ToBuf(saltB64) as unknown as BufferSource, iterations: 310_000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export function newSalt(): string { return bufToB64(crypto.getRandomValues(new Uint8Array(16)).buffer); }

export async function encryptJSON(key: CryptoKey, data: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data)));
  return JSON.stringify({ v: 1, iv: bufToB64(iv.buffer), ct: bufToB64(ct) });
}

export async function decryptJSON<T>(key: CryptoKey, blob: string): Promise<T | null> {
  try {
    const p = JSON.parse(blob);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b64ToBuf(p.iv)) as unknown as BufferSource }, key, b64ToBuf(p.ct));
    return JSON.parse(dec.decode(pt)) as T;
  } catch { return null; }
}

/* -------------------------------- key vault ------------------------------- */
/* Runtime-only map. Session-scoped by default; opt-in encrypted-at-rest.      */

const vault = new Map<string, string>();        // `${providerId}:${keyId}` -> plaintext
let vaultKey: CryptoKey | null = null;
const listeners = new Set<() => void>();

export const KeyVault = {
  subscribe(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); },
  notify() { listeners.forEach((f) => f()); },
  set(providerId: string, keyId: string, secret: string) {
    vault.set(`${providerId}:${keyId}`, secret); this.notify();
  },
  get(providerId: string, keyId?: string): string | undefined {
    if (keyId) return vault.get(`${providerId}:${keyId}`);
    for (const [k, v] of vault) if (k.startsWith(`${providerId}:`) && v) return v;
    return undefined;
  },
  has(providerId: string, keyId: string) { return vault.has(`${providerId}:${keyId}`); },
  delete(providerId: string, keyId: string) { vault.delete(`${providerId}:${keyId}`); this.notify(); },
  wipe() { vault.clear(); vaultKey = null; this.notify(); },
  count() { return vault.size; },
  /** all secrets currently in memory — used only by explicit export */
  all() { return Object.fromEntries(vault); },
  async persist(providerId: string, keyId: string, secret: string) {
    if (!vaultKey) return false;
    const blob = await encryptJSON(vaultKey, { secret });
    const cur = (await idbGet<Record<string, string>>('secrets')) || {};
    cur[`${providerId}:${keyId}`] = blob;
    await idbSet('secrets', cur);
    return true;
  },
  async loadAll(passphrase: string): Promise<boolean> {
    const meta = await idbGet<{ salt: string }>('secrets-meta');
    const cur = await idbGet<Record<string, string>>('secrets');
    if (!meta || !cur) return false;
    const k = await deriveKey(passphrase, meta.salt);
    let ok = 0;
    for (const [k2, blob] of Object.entries(cur)) {
      const v = await decryptJSON<{ secret: string }>(k, blob);
      if (v) { vault.set(k2, v.secret); ok++; }
    }
    if (!ok) return false;
    vaultKey = k; this.notify(); return true;
  },
  async enablePersist(passphrase: string): Promise<void> {
    const salt = newSalt();
    vaultKey = await deriveKey(passphrase, salt);
    await idbSet('secrets-meta', { salt });
    const cur: Record<string, string> = {};
    for (const [k, v] of vault) cur[k] = await encryptJSON(vaultKey, { secret: v });
    await idbSet('secrets', cur);
  },
  key() { return vaultKey; },
  async wipeStored() { await idbDel('secrets'); await idbDel('secrets-meta'); },
};

/* ------------------------------ import / export --------------------------- */

export function download(filename: string, text: string, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
