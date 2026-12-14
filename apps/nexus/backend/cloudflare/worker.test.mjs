import { describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

class MemoryD1 {
  constructor() { this.accounts = []; this.sessions = []; this.workspaces = new Map(); this.providers = new Map(); this.attempts = []; }
  prepare(sql) {
    const db = this;
    return {
      args: [],
      bind(...args) { this.args = args; return this; },
      async first() {
        const a = this.args;
        if (sql.includes("COUNT(*) AS n FROM auth_attempts")) return { n: db.attempts.filter((x) => x.ipHash === a[0] && x.createdAt > a[1]).length };
        if (sql.includes("SELECT id,email,password_salt,password_hash FROM accounts")) return db.accounts.find((x) => x.email === a[0]) || null;
        if (sql.includes("SELECT a.id,a.email FROM sessions")) {
          const session = db.sessions.find((x) => x.tokenHash === a[0] && x.expiresAt > a[1]);
          const account = db.accounts.find((x) => x.id === session?.accountId);
          return account ? { id: account.id, email: account.email } : null;
        }
        if (sql.includes("SELECT workspace_json,version,updated_at FROM workspaces")) return db.workspaces.get(a[0]) || null;
        if (sql.includes("SELECT version FROM workspaces")) return db.workspaces.has(a[0]) ? { version: db.workspaces.get(a[0]).version } : null;
        if (sql.includes("SELECT base_url,protocol,key_iv,key_ciphertext FROM providers")) return db.providers.get(`${a[0]}:${a[1]}`) || null;
        if (sql.includes("INSERT INTO workspaces")) {
          const old = db.workspaces.get(a[0]);
          if ((old?.version ?? 0) !== a[4]) return null;
          db.workspaces.set(a[0], { workspace_json: a[1], version: a[2], updated_at: a[3] });
          return { version: a[2] };
        }
        return null;
      },
      async run() {
        const a = this.args;
        if (sql.includes("DELETE FROM auth_attempts")) { const before = db.attempts.length; db.attempts = db.attempts.filter((x) => x.ipHash !== a[0] || x.createdAt > a[1]); return { meta: { changes: before - db.attempts.length } }; }
        if (sql.includes("INSERT INTO auth_attempts")) { db.attempts.push({ ipHash: a[0], createdAt: a[1] }); return { meta: { changes: 1 } }; }
        if (sql.includes("INSERT INTO accounts")) {
          if (db.accounts.some((x) => x.email === a[1])) throw new Error("UNIQUE constraint failed");
          db.accounts.push({ id: a[0], email: a[1], password_salt: a[2], password_hash: a[3], created_at: a[4] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO sessions")) { db.sessions.push({ tokenHash: a[0], accountId: a[1], expiresAt: a[2] }); return { meta: { changes: 1 } }; }
        if (sql.includes("DELETE FROM sessions")) { const before = db.sessions.length; db.sessions = db.sessions.filter((x) => x.tokenHash !== a[0]); return { meta: { changes: before - db.sessions.length } }; }
        if (sql.includes("INSERT INTO providers")) {
          db.providers.set(`${a[0]}:${a[1]}`, { base_url: a[2], protocol: a[3], key_iv: a[4], key_ciphertext: a[5], key_hint: a[6], updated_at: a[7] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("DELETE FROM providers")) { const existed = db.providers.delete(`${a[0]}:${a[1]}`); return { meta: { changes: Number(existed) } }; }
        return { meta: { changes: 0 } };
      },
      async all() {
        const a = this.args;
        if (sql.includes("FROM providers WHERE account_id=? ORDER BY")) return { results: [...db.providers.entries()].filter(([key]) => key.startsWith(`${a[0]}:`)).map(([key, row]) => ({ id: key.split(":")[1], baseUrl: row.base_url, protocol: row.protocol, updatedAt: row.updated_at, keyHint: row.key_hint })) };
        return { results: [] };
      },
    };
  }
}

const env = () => ({
  DB: new MemoryD1(),
  CORS_ORIGINS: "https://aroman.altiora-ir.workers.dev",
  PROVIDER_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
});
const req = (path, { method = "GET", token, body, origin = "https://aroman.altiora-ir.workers.dev" } = {}) => new Request(`https://api.example${path}`, {
  method,
  headers: { ...(origin ? { origin } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

 describe("Cloudflare Worker backend", () => {
  it("answers health and exact-origin preflights with CORS headers", async () => {
    const bindings = env();
    const health = await worker.fetch(req("/health"), bindings);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true, service: "aroman-cloudflare-backend" });
    assert.equal(health.headers.get("access-control-allow-origin"), "https://aroman.altiora-ir.workers.dev");
    const preflight = await worker.fetch(req("/v1/workspace", { method: "OPTIONS" }), bindings);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-methods").includes("PUT"), true);
    const sameOrigin = await worker.fetch(req("/health", { origin: "https://api.example" }), bindings);
    assert.equal(sameOrigin.status, 200);
    assert.equal(sameOrigin.headers.get("access-control-allow-origin"), "https://api.example");
    const denied = await worker.fetch(req("/health", { origin: "https://untrusted.invalid" }), bindings);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("access-control-allow-origin"), null);
    const noOriginConfig = { ...bindings, CORS_ORIGINS: "" };
    const deniedByDefault = await worker.fetch(req("/health", { origin: "https://untrusted.invalid" }), noOriginConfig);
    assert.equal(deniedByDefault.status, 403, "cross-origin requests fail closed when no origins are configured");
    const sameOriginWithoutConfig = await worker.fetch(req("/health", { origin: "https://api.example" }), noOriginConfig);
    assert.equal(sameOriginWithoutConfig.status, 200, "the combined frontend and API remain same-origin");
  });

  it("serves built frontend assets from the same Worker without swallowing API misses", async () => {
    const bindings = env();
    let requestedPath = "";
    bindings.ASSETS = { fetch: async (request) => { requestedPath = new URL(request.url).pathname; return new Response("frontend index"); } };
    const response = await worker.fetch(req("/"), bindings);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "frontend index");
    assert.equal(requestedPath, "/");

    requestedPath = "";
    const missingApi = await worker.fetch(req("/v1/not-a-route"), bindings);
    assert.equal(missingApi.status, 404);
    assert.deepEqual(await missingApi.json(), { error: "Not found." });
    assert.equal(requestedPath, "");
  });

  it("registers separate accounts, syncs versioned workspaces, and encrypts provider keys per owner", async () => {
    const bindings = env();
    const register = async (email) => {
      const response = await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email, password: "a-strong-personal-password" } }), bindings);
      assert.equal(response.status, 201);
      assert.equal(response.headers.get("access-control-allow-origin"), "https://aroman.altiora-ir.workers.dev");
      return (await response.json()).token;
    };
    const first = await register("first@example.com");
    const second = await register("second@example.com");

    const session = await worker.fetch(req("/v1/auth/session", { token: first }), bindings);
    assert.equal((await session.json()).email, "first@example.com");
    const saved = await worker.fetch(req("/v1/workspace", { method: "PUT", token: first, body: { workspace: { projects: { one: { name: "private" } } }, version: 0 } }), bindings);
    assert.equal((await saved.json()).version, 1);
    const stale = await worker.fetch(req("/v1/workspace", { method: "PUT", token: first, body: { workspace: { projects: {} }, version: 0 } }), bindings);
    assert.equal(stale.status, 409);
    const otherWorkspace = await worker.fetch(req("/v1/workspace", { token: second }), bindings);
    assert.equal((await otherWorkspace.json()).workspace, null);

    const localEndpoint = await worker.fetch(req("/v1/account/providers/local", { method: "PUT", token: first, body: { apiKey: "user-owned-secret", baseUrl: "https://127.0.0.1/internal", protocol: "openai-chat" } }), bindings);
    assert.equal(localEndpoint.status, 400, "private IP literal endpoints are rejected by default");
    const stored = await worker.fetch(req("/v1/account/providers/openai", { method: "PUT", token: first, body: { apiKey: "user-owned-secret", baseUrl: "https://api.openai.com/v1", protocol: "openai-chat" } }), bindings);
    assert.equal(stored.status, 200);
    assert.equal(JSON.stringify(bindings.DB.providers).includes("user-owned-secret"), false);
    const ownKey = await worker.fetch(req("/v1/account/providers/openai/key", { token: first }), bindings);
    assert.equal((await ownKey.json()).apiKey, "user-owned-secret");
    const foreignKey = await worker.fetch(req("/v1/account/providers/openai/key", { token: second }), bindings);
    assert.equal(foreignKey.status, 404);
  });
});
