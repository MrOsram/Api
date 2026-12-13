// Web Crypto vault: PBKDF2(SHA-256, 310k) -> AES-GCM-256. Secrets never touch localStorage.
export interface VaultBlob { v: 1; salt: string; iv: string; data: string; iter: number }
const ITER = 310_000;
const b64 = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  u.forEach((x) => (s += String.fromCharCode(x)));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(pass: string, salt: Uint8Array, iter: number) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptSecrets(secrets: Record<string, string>, pass: string, saltB64?: string): Promise<VaultBlob> {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ITER);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(JSON.stringify(secrets)));
  return { v: 1, salt: b64(salt), iv: b64(iv), data: b64(ct), iter: ITER };
}

export async function decryptSecrets(blob: VaultBlob, pass: string): Promise<Record<string, string>> {
  const key = await deriveKey(pass, unb64(blob.salt), blob.iter);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv) as BufferSource }, key, unb64(blob.data) as BufferSource);
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    throw new Error("wrong_passphrase");
  }
}

export const maskKey = (k?: string) => (!k ? "" : k.length <= 8 ? "••••" : `${k.slice(0, 3)}••••${k.slice(-3)}`);
