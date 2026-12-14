const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
});
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_PROVIDER_RESPONSE_BYTES = 1_500_000;
const MAX_PROVIDER_ERROR_BYTES = 16_384;
const PROVIDER_REQUEST_ID = /request[ _-]?id\s*[:=]\s*([A-Za-z0-9._-]{4,})/i;
const nowIso = () => new Date().toISOString();
/** Read at most `maxBytes` of a response body without failing on oversized payloads. */
async function readBoundedPrefix(response, maxBytes) {
  if (!response.body) return "";
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const piece = value.byteLength > maxBytes - size ? value.subarray(0, maxBytes - size) : value;
      chunks.push(piece);
      size += piece.byteLength;
    }
  } catch { /* keep whatever arrived */ }
  await reader.cancel().catch(() => {});
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return decoder.decode(bytes);
}
/** Keep the provider's own error text and support request id instead of a bare status. */
async function providerErrorMessage(response) {
  const text = await readBoundedPrefix(response, MAX_PROVIDER_ERROR_BYTES);
  let detail = "";
  try {
    const parsed = JSON.parse(text);
    const e = parsed?.error ?? parsed;
    const raw = typeof e === "string" ? e : e?.message ?? e?.error ?? parsed?.message;
    detail = typeof raw === "string" ? raw : raw ? JSON.stringify(raw) : "";
  } catch { detail = text; }
  detail = String(detail || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const headerId = response.headers.get("x-request-id") || response.headers.get("request-id") || response.headers.get("x-amzn-requestid");
  const requestId = (headerId && headerId.trim()) || PROVIDER_REQUEST_ID.exec(detail)?.[1] || PROVIDER_REQUEST_ID.exec(text)?.[1];
  const message = `Provider returned HTTP ${response.status}${detail ? `: ${detail}` : "."}`;
  return requestId && !message.includes(requestId) ? `${message} (request id: ${requestId})` : message;
}
async function readLimitedText(response, maxBytes = MAX_PROVIDER_RESPONSE_BYTES) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) { await response.body?.cancel(); throw new Error("Provider response exceeded the 1.5 MB result limit."); }
  if (!response.body) return "";
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error("Provider response exceeded the 1.5 MB result limit."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return decoder.decode(bytes);
}
const randomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));
const toHex = (bytes) => [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
const toB64 = (bytes) => {
  // Chunked: spreading a multi-MB array into fromCharCode overflows the call stack (workspaces are up to 5 MB).
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const sha256 = async (text) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
const token = () => {
  const bytes = randomBytes(32);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const bearer = (request) => /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "")?.[1] || "";
const allowedProtocols = new Set(["openai-chat", "openai-responses", "anthropic-messages"]);
const jobPresets = {
  miarouter: { apiUrl: "https://miarouter.online/v1/chat/completions", protocol: "openai-chat", modelStyle: "dash" },
  coarena: { apiUrl: "https://coarena.ai/api/v1/chat/completions", protocol: "openai-chat", modelStyle: "dash" },
  "coarena-anthropic": { apiUrl: "https://coarena.ai/api/v1/messages", protocol: "anthropic-messages", modelStyle: "dash" },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const requireInput = (condition, message) => { if (!condition) throw new HttpError(400, message); };

async function readJson(request, maxBytes = 1024 * 1024) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) throw new HttpError(413, "Request too large.");
  const text = await request.text();
  if (encoder.encode(text).byteLength > maxBytes) throw new HttpError(413, "Request too large.");
  try {
    const data = JSON.parse(text || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not object");
    return data;
  } catch { throw new HttpError(400, "Invalid JSON object."); }
}

function isAllowedOrigin(request, env, origin) {
  if (!origin) return true;
  // The combined Worker must always accept its own origin, including a custom
  // domain not known when the static CORS allowlist was authored.
  if (origin === new URL(request.url).origin) return true;
  const allowed = String(env.CORS_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean);
  return allowed.includes(origin);
}

function responseHeaders(request, env) {
  const origin = request.headers.get("origin");
  const headers = { "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", vary: "Origin" };
  if (origin && isAllowedOrigin(request, env, origin)) headers["access-control-allow-origin"] = origin;
  return headers;
}

function checkOrigin(request, env) {
  const origin = request.headers.get("origin");
  if (!isAllowedOrigin(request, env, origin)) throw new HttpError(403, "This website is not allowed to use the backend.");
}
function withHeaders(response, headers) {
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

async function passwordHash(password, saltHex) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = Uint8Array.from(saltHex.match(/.{2}/g), (x) => parseInt(x, 16));
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310_000 }, material, 256);
  return toHex(new Uint8Array(bits));
}

function constantStringEqual(a, b) {
  const left = encoder.encode(String(a)), right = encoder.encode(String(b));
  let diff = left.length ^ right.length;
  const max = Math.max(left.length, right.length);
  for (let i = 0; i < max; i++) diff |= (left[i % (left.length || 1)] || 0) ^ (right[i % (right.length || 1)] || 0);
  return diff === 0;
}

async function cryptoKey(env) {
  const raw = String(env.PROVIDER_ENCRYPTION_KEY || "");
  if (!/^[a-f0-9]{64}$/i.test(raw)) throw new Error("Set PROVIDER_ENCRYPTION_KEY to a random 32-byte hex value.");
  const bytes = Uint8Array.from(raw.match(/.{2}/g), (x) => parseInt(x, 16));
  return crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptSecret(value, env) {
  const iv = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(env), encoder.encode(value));
  return { iv: toB64(iv), ciphertext: toB64(new Uint8Array(encrypted)) };
}
async function decryptSecret(record, env) {
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(record.iv) }, await cryptoKey(env), fromB64(record.ciphertext));
  return decoder.decode(clear);
}
const SEALED_JSON_PREFIX = "aroman-encrypted:v1:";
async function encryptJson(value, env) {
  const encrypted = await encryptSecret(JSON.stringify(value), env);
  return SEALED_JSON_PREFIX + JSON.stringify(encrypted);
}
async function decryptJson(value, env) {
  if (typeof value !== "string" || !value.startsWith(SEALED_JSON_PREFIX)) return JSON.parse(value);
  const encrypted = JSON.parse(value.slice(SEALED_JSON_PREFIX.length));
  return JSON.parse(await decryptSecret(encrypted, env));
}

async function authenticate(request, env) {
  const value = bearer(request);
  if (!value || value.length > 256) return null;
  const hash = await sha256(value);
  const row = await env.DB.prepare("SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>? LIMIT 1").bind(hash, Date.now()).first();
  return row ? { id: row.id, email: row.email, token: value } : null;
}
async function authenticateAnonymous(request, env) {
  const value = bearer(request);
  if (!value || value.length > 256) return null;
  const hash = await sha256(value);
  const row = await env.DB.prepare("SELECT token_hash FROM anonymous_workspaces WHERE token_hash=? LIMIT 1").bind(hash).first();
  return row ? { token: value, tokenHash: hash } : null;
}
async function requireAccount(request, env) {
  const account = await authenticate(request, env);
  if (!account) throw new HttpError(401, "Sign in to your personal workspace.");
  return account;
}
function isOperator(request, env) {
  const expected = String(env.AROMAN_BACKEND_TOKEN || "");
  const actual = bearer(request);
  return expected.length >= 24 && constantStringEqual(actual, expected);
}

async function rateLimit(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const ipHash = await sha256(ip);
  const since = Date.now() - 60_000;
  await env.DB.prepare("DELETE FROM auth_attempts WHERE ip_hash=? AND created_at<=?").bind(ipHash, since).run();
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM auth_attempts WHERE ip_hash=? AND created_at>?").bind(ipHash, since).first();
  if (Number(row?.n || 0) >= 20) throw new HttpError(429, "Too many sign-in attempts. Try again in a minute.");
  await env.DB.prepare("INSERT INTO auth_attempts (ip_hash,created_at) VALUES (?,?)").bind(ipHash, Date.now()).run();
}

async function registerOrLogin(request, env, registering) {
  await rateLimit(request, env);
  const input = await readJson(request);
  const email = String(input.email || "").trim().toLowerCase();
  const password = input.password;
  requireInput(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254, "Enter a valid email address.");
  requireInput(typeof password === "string" && password.length >= 12 && password.length <= 1024, "Password must contain at least 12 characters.");
  let account;
  if (registering) {
    const id = crypto.randomUUID(), salt = toHex(randomBytes(16)), hash = await passwordHash(password, salt);
    try {
      await env.DB.prepare("INSERT INTO accounts (id,email,password_salt,password_hash,created_at) VALUES (?,?,?,?,?)").bind(id, email, salt, hash, nowIso()).run();
    } catch (error) {
      if (/unique|constraint/i.test(String(error))) throw new HttpError(409, "An account with this email already exists.");
      throw error;
    }
    account = { id, email };
  } else {
    const row = await env.DB.prepare("SELECT id,email,password_salt,password_hash FROM accounts WHERE email=? LIMIT 1").bind(email).first();
    const salt = row?.password_salt || "61726f6d616e2d696e76616c69642d73616c74";
    const actual = await passwordHash(password, salt);
    if (!row || !constantStringEqual(actual, row.password_hash)) throw new HttpError(401, "Email or password is incorrect.");
    account = { id: row.id, email: row.email };
  }
  const session = token(), sessionHash = await sha256(session), expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  await env.DB.prepare("INSERT INTO sessions (token_hash,account_id,expires_at,created_at) VALUES (?,?,?,?)").bind(sessionHash, account.id, expiresAt, Date.now()).run();
  return json({ account, token: session, expiresAt: new Date(expiresAt).toISOString() }, registering ? 201 : 200);
}

const DEFAULT_PROVIDER_HOSTS = new Set(["miarouter.online", "coarena.ai", "api.openai.com", "api.anthropic.com"]);
function validateProviderUrl(value, dev = false, env = {}) {
  let url;
  try { url = new URL(value); } catch { throw new HttpError(400, "Provider endpoint must be an absolute HTTPS URL."); }
  const hostname = url.hostname.toLowerCase();
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  const ipLiteral = hostname.startsWith("[") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
  const localHttp = dev && localHost && url.protocol === "http:";
  if (url.username || url.password || (url.protocol !== "https:" && !localHttp) || (ipLiteral && !localHttp) || (localHost && !localHttp)) {
    throw new HttpError(400, "Provider endpoint must use HTTPS on a DNS hostname, without credentials. HTTP localhost is development-only.");
  }
  if (hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) throw new HttpError(400, "Local and internal provider hostnames are not allowed.");
  const configuredHosts = String(env.PROVIDER_HOST_ALLOWLIST || "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  const allowedHosts = configuredHosts.length ? new Set(configuredHosts) : DEFAULT_PROVIDER_HOSTS;
  if (!localHttp && !allowedHosts.has(hostname)) throw new HttpError(400, "Provider hostname is not approved for this Cloudflare deployment. Ask its operator to add the exact hostname to PROVIDER_HOST_ALLOWLIST.");
  return url;
}

async function anonymousWorkspaceRoutes(request, env, url, anonymous) {
  const p = url.pathname;
  if (p === "/v1/workspace" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT workspace_json,version,updated_at FROM anonymous_workspaces WHERE token_hash=?").bind(anonymous.tokenHash).first();
    const workspace = row?.workspace_json ? await decryptJson(row.workspace_json, env) : null;
    return json({ workspace, version: Number(row?.version || 0), updatedAt: row?.updated_at || null });
  }
  if (p === "/v1/workspace" && request.method === "PUT") {
    const input = await readJson(request, 6 * 1024 * 1024);
    requireInput(input.workspace && typeof input.workspace === "object" && !Array.isArray(input.workspace), "Workspace must be a JSON object.");
    const serialized = JSON.stringify(input.workspace);
    requireInput(encoder.encode(serialized).byteLength <= 5 * 1024 * 1024, "Workspace exceeds the 5 MB limit.");
    const current = await env.DB.prepare("SELECT version FROM anonymous_workspaces WHERE token_hash=?").bind(anonymous.tokenHash).first();
    const expectedVersion = input.version === undefined ? Number(current?.version || 0) : Number(input.version);
    requireInput(Number.isInteger(expectedVersion) && expectedVersion >= 0, "Workspace version must be a non-negative integer.");
    const nextVersion = expectedVersion + 1, updatedAt = nowIso();
    const saved = await env.DB.prepare("UPDATE anonymous_workspaces SET workspace_json=?,version=?,updated_at=? WHERE token_hash=? AND version=?").bind(await encryptJson(input.workspace, env), nextVersion, updatedAt, anonymous.tokenHash, expectedVersion).run();
    if (!saved.meta?.changes) throw new HttpError(409, "Workspace changed in another session; fetch the latest copy before saving.");
    return json({ workspace: input.workspace, version: nextVersion, updatedAt });
  }
  throw new HttpError(404, "Not found.");
}

async function accountRoutes(request, env, url, account) {
  const p = url.pathname;
  if (p === "/v1/auth/session" && request.method === "GET") return json({ id: account.id, email: account.email });
  if (p === "/v1/auth/session" && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(account.token)).run();
    return json({ ok: true });
  }
  if (p === "/v1/workspace" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT workspace_json,version,updated_at FROM workspaces WHERE account_id=?").bind(account.id).first();
    const workspace = row ? await decryptJson(row.workspace_json, env) : null;
    if (row && !row.workspace_json.startsWith(SEALED_JSON_PREFIX)) {
      const sealed = await encryptJson(workspace, env);
      await env.DB.prepare("UPDATE workspaces SET workspace_json=? WHERE account_id=? AND version=?").bind(sealed, account.id, row.version).run();
    }
    return json({ workspace, version: Number(row?.version || 0), updatedAt: row?.updated_at || null });
  }
  if (p === "/v1/workspace" && request.method === "PUT") {
    const input = await readJson(request, 6 * 1024 * 1024);
    requireInput(input.workspace && typeof input.workspace === "object" && !Array.isArray(input.workspace), "Workspace must be a JSON object.");
    const serialized = JSON.stringify(input.workspace);
    requireInput(encoder.encode(serialized).byteLength <= 5 * 1024 * 1024, "Workspace exceeds the 5 MB limit.");
    let expectedVersion = input.version;
    if (expectedVersion === undefined) {
      const current = await env.DB.prepare("SELECT version FROM workspaces WHERE account_id=?").bind(account.id).first();
      expectedVersion = Number(current?.version || 0);
    }
    requireInput(Number.isInteger(Number(expectedVersion)) && Number(expectedVersion) >= 0, "Workspace version must be a non-negative integer.");
    expectedVersion = Number(expectedVersion);
    const nextVersion = expectedVersion + 1, updatedAt = nowIso();
    const saved = await env.DB.prepare("INSERT INTO workspaces (account_id,workspace_json,version,updated_at) VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET workspace_json=excluded.workspace_json, version=excluded.version, updated_at=excluded.updated_at WHERE workspaces.version=? RETURNING version").bind(account.id, await encryptJson(input.workspace, env), nextVersion, updatedAt, expectedVersion).first();
    if (!saved) throw new HttpError(409, "Workspace changed on another device; fetch the latest copy before saving.");
    return json({ workspace: input.workspace, version: nextVersion, updatedAt });
  }
  const providerMatch = p.match(/^\/v1\/account\/providers\/([a-zA-Z0-9._-]{1,80})(\/key)?$/);
  if (providerMatch) {
    const id = decodeURIComponent(providerMatch[1]), keyRoute = !!providerMatch[2];
    if (keyRoute && request.method === "GET") {
      const row = await env.DB.prepare("SELECT base_url,protocol,key_iv,key_ciphertext FROM providers WHERE account_id=? AND provider_id=?").bind(account.id, id).first();
      if (!row) throw new HttpError(404, "Provider API key not found.");
      return json({ id, apiKey: await decryptSecret({ iv: row.key_iv, ciphertext: row.key_ciphertext }, env), baseUrl: row.base_url, protocol: row.protocol });
    }
    if (!keyRoute && request.method === "PUT") {
      const input = await readJson(request);
      requireInput(typeof input.apiKey === "string" && input.apiKey.trim().length > 0 && input.apiKey.length <= 4096, "Enter an API key yourself; keys are never provisioned automatically.");
      const baseUrl = input.baseUrl || "";
      requireInput(typeof baseUrl === "string" && baseUrl.length <= 2048, "Invalid provider endpoint.");
      if (baseUrl) validateProviderUrl(baseUrl, env.ALLOW_LOCAL_PROVIDER_URLS === "true", env);
      const protocol = input.protocol || "openai-chat";
      requireInput(allowedProtocols.has(protocol), "Unsupported provider protocol.");
      const secret = await encryptSecret(input.apiKey.trim(), env), updatedAt = nowIso(), keyHint = `••••${input.apiKey.trim().slice(-4)}`;
      await env.DB.prepare("INSERT INTO providers (account_id,provider_id,base_url,protocol,key_iv,key_ciphertext,key_hint,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(account_id,provider_id) DO UPDATE SET base_url=excluded.base_url,protocol=excluded.protocol,key_iv=excluded.key_iv,key_ciphertext=excluded.key_ciphertext,key_hint=excluded.key_hint,updated_at=excluded.updated_at").bind(account.id, id, baseUrl, protocol, secret.iv, secret.ciphertext, keyHint, updatedAt).run();
      return json({ provider: { id, baseUrl, protocol, updatedAt, keyHint } });
    }
    if (!keyRoute && request.method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM providers WHERE account_id=? AND provider_id=?").bind(account.id, id).run();
      if (!result.meta.changes) throw new HttpError(404, "Provider not found.");
      return json({ ok: true });
    }
  }
  if (p === "/v1/account/providers" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT provider_id AS id,base_url AS baseUrl,protocol,updated_at AS updatedAt,key_hint AS keyHint FROM providers WHERE account_id=? ORDER BY provider_id").bind(account.id).all();
    return json({ providers: rows.results });
  }
  return json({ error: "Not found." }, 404);
}

function cleanHeaders(input) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]{1,80}$/i.test(key) || typeof value !== "string" || value.length > 4096) continue;
    if (["authorization", "x-api-key", "host", "cookie", "set-cookie", "content-length", "connection"].includes(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

async function createJob(request, env, account) {
  const input = await readJson(request);
  const preset = jobPresets[input.provider];
  requireInput((typeof input.apiUrl === "string" || preset) && typeof input.apiKey === "string" && input.apiKey.length > 0 && input.apiKey.length <= 4096 && typeof input.model === "string" && input.model.length > 0 && input.model.length <= 200 && Array.isArray(input.messages) && input.messages.length >= 1 && input.messages.length <= 100, "Expected apiUrl (or supported provider), apiKey, model, and 1–100 messages.");
  const protocol = input.protocol || preset?.protocol || "openai-chat";
  requireInput(allowedProtocols.has(protocol), "Unsupported protocol.");
  const endpoint = validateProviderUrl(input.apiUrl || preset.apiUrl, env.ALLOW_LOCAL_PROVIDER_URLS === "true", env);
  const serializedMessages = JSON.stringify(input.messages);
  requireInput(encoder.encode(serializedMessages).byteLength <= 500_000 && input.messages.every((m) => m && ["system", "user", "assistant", "tool"].includes(m.role) && typeof m.content === "string"), "Messages are invalid or exceed the 500 KB limit.");
  const id = crypto.randomUUID(), secret = await encryptSecret(input.apiKey, env);
  const safeInput = { apiUrl: endpoint.toString(), model: preset?.modelStyle === "dash" ? input.model.replace(/[._]/g, "-") : input.model, protocol, maxOutput: Math.min(8192, Math.max(1, Number(input.maxOutput) || 2048)), messages: input.messages, headers: cleanHeaders(input.headers) };
  await env.DB.prepare("INSERT INTO jobs (id,owner_id,status,attempts,created_at,run_at,input_json,key_iv,key_ciphertext) VALUES (?,?,?,?,?,?,?,?,?)").bind(id, account?.id || null, "queued", 0, nowIso(), Date.now(), await encryptJson(safeInput, env), secret.iv, secret.ciphertext).run();
  try { await env.JOBS_QUEUE.send({ id }); }
  catch (error) {
    await env.DB.prepare("UPDATE jobs SET status='failed',error=?,key_iv=NULL,key_ciphertext=NULL WHERE id=?").bind("The background queue is unavailable.", id).run();
    throw new HttpError(503, "The background queue is unavailable.");
  }
  return json({ id, status: "queued" }, 202);
}

async function publicJob(row, env) {
  let result;
  if (row.result_json) {
    result = await decryptJson(row.result_json, env);
    if (!row.result_json.startsWith(SEALED_JSON_PREFIX)) {
      const sealed = await encryptJson(result, env);
      await env.DB.prepare("UPDATE jobs SET result_json=? WHERE id=? AND result_json=?").bind(sealed, row.id, row.result_json).run();
    }
  }
  return { id: row.id, status: row.status, attempts: row.attempts, createdAt: row.created_at, startedAt: row.started_at, completedAt: row.completed_at, result, error: row.error || undefined };
}
async function jobsRoute(request, env, url, account, operator) {
  if (url.pathname === "/v1/jobs" && request.method === "POST") return createJob(request, env, account);
  if (url.pathname === "/v1/jobs" && request.method === "GET") {
    const rows = operator
      ? await env.DB.prepare("SELECT * FROM jobs ORDER BY created_at DESC LIMIT 100").all()
      : await env.DB.prepare("SELECT * FROM jobs WHERE owner_id=? ORDER BY created_at DESC LIMIT 100").bind(account.id).all();
    return json({ jobs: await Promise.all(rows.results.map((row) => publicJob(row, env))) });
  }
  const match = url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})$/i);
  if (match) {
    const row = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(match[1]).first();
    if (!row || (!operator && row.owner_id !== account?.id)) throw new HttpError(404, "Job not found.");
    if (request.method === "GET") return json(await publicJob(row, env));
    if (request.method === "DELETE") {
      if (row.status === "queued") {
        await env.DB.prepare("UPDATE jobs SET status='cancelled',key_iv=NULL,key_ciphertext=NULL WHERE id=? AND status='queued'").bind(row.id).run();
        return json({ id: row.id, status: "cancelled" });
      }
      if (row.status === "running") throw new HttpError(409, "A running job cannot be cancelled yet.");
      await env.DB.prepare("DELETE FROM jobs WHERE id=? AND status IN ('completed','failed','cancelled')").bind(row.id).run();
      return json({ id: row.id, deleted: true });
    }
  }
  return json({ error: "Not found." }, 404);
}

async function runJob(id, env) {
  const row = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(id).first();
  if (!row || row.status !== "queued") return;
  const started = nowIso();
  const claimed = await env.DB.prepare("UPDATE jobs SET status='running',attempts=attempts+1,started_at=? WHERE id=? AND status='queued' RETURNING id").bind(started, id).first();
  if (!claimed) return;
  const current = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(id).first();
  try {
    const input = await decryptJson(current.input_json, env);
    if (!current.input_json.startsWith(SEALED_JSON_PREFIX)) {
      await env.DB.prepare("UPDATE jobs SET input_json=? WHERE id=? AND status='running'").bind(await encryptJson(input, env), id).run();
    }
    const apiKey = await decryptSecret({ iv: current.key_iv, ciphertext: current.key_ciphertext }, env);
    const headers = { "content-type": "application/json", ...input.headers };
    let payload;
    if (input.protocol === "anthropic-messages") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] ||= "2023-06-01";
      const system = input.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      payload = { model: input.model, max_tokens: input.maxOutput, messages: input.messages.filter((m) => m.role !== "system"), ...(system ? { system } : {}) };
    } else {
      headers.authorization = `Bearer ${apiKey}`;
      payload = input.protocol === "openai-responses"
        ? { model: input.model, input: input.messages.filter((m) => m.role !== "system"), ...(input.messages.some((m) => m.role === "system") ? { instructions: input.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n") } : {}), max_output_tokens: input.maxOutput }
        : { model: input.model, messages: input.messages, max_tokens: input.maxOutput };
    }
    const response = await fetch(input.apiUrl, { method: "POST", headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(120_000), redirect: "error" });
    if (!response.ok) {
      const error = new Error(await providerErrorMessage(response));
      error.status = response.status;
      // 401/400/404 will not fix themselves on retry; 408/409/429 and 5xx are retried.
      error.retryable = !(response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status));
      throw error;
    }
    const text = await readLimitedText(response);
    const result = JSON.parse(text);
    await env.DB.prepare("UPDATE jobs SET status='completed',result_json=?,completed_at=?,key_iv=NULL,key_ciphertext=NULL,error=NULL WHERE id=?").bind(await encryptJson(result, env), nowIso(), id).run();
  } catch (error) {
    const latest = await env.DB.prepare("SELECT attempts FROM jobs WHERE id=?").bind(id).first();
    const retry = Number(latest?.attempts || 1) < 3 && error?.retryable !== false;
    const message = String(error?.message || error).slice(0, 1000);
    if (retry) {
      await env.DB.prepare("UPDATE jobs SET status='queued',error=? WHERE id=?").bind(message, id).run();
      throw error;
    }
    await env.DB.prepare("UPDATE jobs SET status='failed',error=?,completed_at=?,key_iv=NULL,key_ciphertext=NULL WHERE id=?").bind(message, nowIso(), id).run();
  }
}

export default {
  async fetch(request, env) {
    const headers = responseHeaders(request, env);
    try {
      checkOrigin(request, env);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      const url = new URL(request.url);
      if (url.pathname === "/health" && request.method === "GET") return json({ ok: true, service: "aroman-cloudflare-backend" }, 200, headers);
      if ((url.pathname === "/v1/auth/register" || url.pathname === "/v1/auth/login") && request.method === "POST") return withHeaders(await registerOrLogin(request, env, url.pathname.endsWith("/register")), headers);
      if (url.pathname === "/v1/anonymous/workspace" && request.method === "POST") {
        await rateLimit(request, env);
        const anonymousToken = token(), tokenHash = await sha256(anonymousToken);
        await env.DB.prepare("INSERT INTO anonymous_workspaces (token_hash,workspace_json,version,created_at,updated_at) VALUES (?,NULL,0,?,NULL)").bind(tokenHash, Date.now()).run();
        return withHeaders(json({ token: anonymousToken }, 201), headers);
      }
      if (url.pathname === "/v1/workspace") {
        const account = await authenticate(request, env);
        if (account) return withHeaders(await accountRoutes(request, env, url, account), headers);
        const anonymous = await authenticateAnonymous(request, env);
        if (!anonymous) throw new HttpError(401, "Workspace session is invalid. Start a new anonymous workspace or sign in.");
        return withHeaders(await anonymousWorkspaceRoutes(request, env, url, anonymous), headers);
      }
      if (url.pathname.startsWith("/v1/account/") || url.pathname === "/v1/auth/session") {
        const account = await requireAccount(request, env);
        return withHeaders(await accountRoutes(request, env, url, account), headers);
      }
      if (url.pathname === "/v1/jobs" || url.pathname.startsWith("/v1/jobs/")) {
        const operator = isOperator(request, env);
        const account = operator ? null : await requireAccount(request, env);
        if (!env.JOBS_QUEUE && request.method === "POST") throw new HttpError(503, "Background queue is not configured.");
        return withHeaders(await jobsRoute(request, env, url, account, operator), headers);
      }
      // Never let the SPA fallback turn a misspelled API request into index.html.
      if (url.pathname === "/v1" || url.pathname.startsWith("/v1/")) return json({ error: "Not found." }, 404, headers);
      if (url.pathname === "/health") return json({ error: "Not found." }, 404, headers);
      if (env.ASSETS && (request.method === "GET" || request.method === "HEAD")) return env.ASSETS.fetch(request);
      return json({ error: "Not found." }, 404, headers);
    } catch (error) {
      return json({ error: error instanceof HttpError ? error.message : "Internal server error." }, error.status || 500, headers);
    }
  },

  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        await runJob(message.body?.id, env);
        message.ack();
      } catch (error) {
        if (message.attempts >= 3) {
          message.ack();
        } else {
          message.retry({ delaySeconds: Math.min(30, 5 * message.attempts) });
        }
      }
    }
  },
};
