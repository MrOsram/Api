import { describe, it } from "node:test";
import assert from "node:assert/strict";
import worker, { agentProviderEndpoint } from "./worker.mjs";

class MemoryD1 {
  constructor() { this.accounts = []; this.sessions = []; this.workspaces = new Map(); this.anonymousWorkspaces = new Map(); this.providers = new Map(); this.jobs = new Map(); this.runs = new Map(); this.tasks = []; this.agents = []; this.events = []; this.attempts = []; this.blobChunks = new Map(); }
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
        if (sql.includes("SELECT token_hash FROM anonymous_workspaces")) return db.anonymousWorkspaces.has(a[0]) ? { token_hash: a[0] } : null;
        if (sql.includes("SELECT workspace_json,version,updated_at FROM anonymous_workspaces")) return db.anonymousWorkspaces.get(a[0]) || null;
        if (sql.includes("SELECT version FROM anonymous_workspaces")) return db.anonymousWorkspaces.has(a[0]) ? { version: db.anonymousWorkspaces.get(a[0]).version } : null;
        if (sql.includes("SELECT version,workspace_json FROM anonymous_workspaces")) return db.anonymousWorkspaces.get(a[0]) || null;
        if (sql.includes("SELECT workspace_json,version,updated_at FROM workspaces")) return db.workspaces.get(a[0]) || null;
        if (sql.includes("SELECT version FROM workspaces")) return db.workspaces.has(a[0]) ? { version: db.workspaces.get(a[0]).version } : null;
        if (sql.includes("SELECT workspace_json,version FROM workspaces")) return db.workspaces.get(a[0]) || null;
        if (sql.includes("SELECT base_url,protocol,key_iv,key_ciphertext FROM providers")) return db.providers.get(`${a[0]}:${a[1]}`) || null;
        if (sql.includes("SELECT id FROM runs WHERE id = ? AND owner_id = ?")) {
          const row = db.runs.get(a[0]);
          return row?.owner_id === a[1] ? { id: row.id } : null;
        }
        if (sql.includes("SELECT id FROM runs WHERE id = ?")) {
          const row = db.runs.get(a[0]);
          return row ? { id: row.id } : null;
        }
        if (sql.includes("SELECT id,status FROM runs WHERE id = ? AND owner_id = ?")) {
          const row = db.runs.get(a[0]);
          return row?.owner_id === a[1] ? { id: row.id, status: row.status } : null;
        }
        if (sql.includes("SELECT id,status FROM runs WHERE id = ?")) {
          const row = db.runs.get(a[0]);
          return row ? { id: row.id, status: row.status } : null;
        }
        if (sql.includes("SELECT status FROM runs WHERE id=?")) {
          const row = db.runs.get(a[0]);
          return row ? { status: row.status } : null;
        }
        if (sql.includes("SELECT * FROM runs WHERE id = ? AND owner_id = ?")) {
          const row = db.runs.get(a[0]);
          return row?.owner_id === a[1] ? row : null;
        }
        if (sql.includes("SELECT * FROM runs WHERE id = ?")) return db.runs.get(a[0]) || null;
        if (sql.includes("SELECT * FROM jobs WHERE id=?")) return db.jobs.get(a[0]) || null;
        if (sql.includes("SELECT attempts FROM jobs WHERE id=?")) return db.jobs.has(a[0]) ? { attempts: db.jobs.get(a[0]).attempts } : null;
        if (sql.includes("UPDATE jobs SET status='running',attempts=attempts+1")) {
          const row = db.jobs.get(a[1]);
          if (!row || row.status !== "queued") return null;
          row.status = "running"; row.attempts += 1; row.started_at = a[0];
          return { id: row.id };
        }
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
        if (sql.includes("INSERT INTO anonymous_workspaces")) {
          db.anonymousWorkspaces.set(a[0], { token_hash: a[0], workspace_json: null, version: 0, created_at: a[1], updated_at: null });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE anonymous_workspaces SET workspace_json=?")) {
          const old = db.anonymousWorkspaces.get(a[3]);
          if (!old || old.version !== a[4]) return { meta: { changes: 0 } };
          db.anonymousWorkspaces.set(a[3], { ...old, workspace_json: a[0], version: a[1], updated_at: a[2] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE workspaces SET workspace_json=?")) {
          const old = db.workspaces.get(a[1]);
          if (!old || old.version !== a[2]) return { meta: { changes: 0 } };
          db.workspaces.set(a[1], { ...old, workspace_json: a[0] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO tasks")) { db.tasks.push({ id: a[0], run_id: a[1], agent_id: a[2], objective: a[3], description: a[4], instructions: a[5], constraints: a[6], output_format: a[7], depends_on: a[8], status: "queued", attempts: 0, result: null, error: null }); return { meta: { changes: 1 } }; }
        if (sql.includes("INSERT INTO agents")) { db.agents.push({ id: a[0], run_id: a[1], name: a[2], role: a[3], description: a[4], model: a[5], provider_id: a[6], tools: a[7] }); return { meta: { changes: 1 } }; }
        if (sql.includes("INSERT INTO runs")) {
          db.runs.set(a[0], { id: a[0], owner_id: a[1], project_id: a[2], objective: a[3], description: a[4], instructions: a[5], constraints: a[6], output_format: a[7], webhook_url: a[8], status: "queued", created_at: a[9], started_at: null, heartbeat_at: null, completed_at: null, result: null });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE runs SET status = 'running'")) {
          const runId = a.length > 2 ? a[2] : a[1];
          const row = db.runs.get(runId);
          if (!row || row.status !== "queued") return { meta: { changes: 0 } };
          row.status = "running"; row.started_at = a[0];
          if (a.length > 2) row.heartbeat_at = a[1];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE runs SET heartbeat_at=?")) {
          const row = db.runs.get(a[1]); if (row) row.heartbeat_at = a[0];
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE runs SET status='cancelled'")) {
          const row = db.runs.get(a[1]); if (row) { row.status = "cancelled"; row.completed_at = a[0]; row.heartbeat_at = null; }
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE runs SET status='queued'")) {
          const row = db.runs.get(a[0]); if (row?.status === "running") { row.status = "queued"; row.error = a[1] || null; row.heartbeat_at = null; }
          return { meta: { changes: row?.status === "queued" ? 1 : 0 } };
        }
        if (sql.includes("UPDATE runs SET status = ?, error = ?, completed_at = ?, heartbeat_at = NULL")) {
          const row = db.runs.get(a[3]);
          if (row && row.status === "running") { row.status = a[0]; row.error = a[1]; row.completed_at = a[2]; row.heartbeat_at = null; }
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE runs SET status = ?, result = ?, completed_at = ?")) { const row = db.runs.get(a[3]); if (row) { row.status = a[0]; row.result = a[1]; row.completed_at = a[2]; row.heartbeat_at = null; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE runs SET status = ?")) { const row = db.runs.get(a[2]); if (row) { row.status = a[0]; row.started_at = a[1]; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE runs SET result = ? WHERE id = ?")) { const row = db.runs.get(a[1]); if (row) row.result = a[0]; return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status='running'")) { const row = db.tasks.find((t) => t.id === a[0]); if (row) { row.status = "running"; row.attempts = (row.attempts || 0) + 1; row.error = null; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status='queued'")) { const rows = db.tasks.filter((t) => t.run_id === a[0] && t.status === "running"); rows.forEach((row) => { row.status = "queued"; row.error = null; }); return { meta: { changes: rows.length } }; }
        if (sql.includes("UPDATE tasks SET status='cancelled'")) { const rows = db.tasks.filter((t) => t.run_id === a[1] && ["queued", "running"].includes(t.status)); rows.forEach((row) => { row.status = "cancelled"; }); return { meta: { changes: rows.length } }; }
        if (sql.includes("UPDATE tasks SET status='skipped'")) { const row = db.tasks.find((t) => t.id === a[2]); if (row) { row.status = "skipped"; row.error = a[0]; row.completed_at = a[1]; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status='completed'")) { const row = db.tasks.find((t) => t.id === a[2]); if (row) { row.status = "completed"; row.result = a[0]; row.completed_at = a[1]; row.error = null; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status='failed'")) { const row = db.tasks.find((t) => t.id === a[2]); if (row) { row.status = "failed"; row.error = a[0]; row.completed_at = a[1]; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status = 'skipped'")) { const row = db.tasks.find((t) => t.id === a[2]); if (row) { row.status = "skipped"; row.error = a[0]; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status = 'completed'")) { const row = db.tasks.find((t) => t.id === a[2]); if (row) { row.status = "completed"; row.result = a[0]; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("UPDATE tasks SET status = 'failed'")) { const row = db.tasks.find((t) => t.id === a[2]); if (row) { row.status = "failed"; row.error = a[0]; } return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes("INSERT INTO jobs")) {
          db.jobs.set(a[0], { id: a[0], owner_id: a[1], status: a[2], attempts: a[3], created_at: a[4], run_at: a[5], input_json: a[6], key_iv: a[7], key_ciphertext: a[8] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE jobs SET status='completed'")) {
          const row = db.jobs.get(a[2]);
          if (row) { row.status = "completed"; row.result_json = a[0]; row.completed_at = a[1]; row.key_iv = null; row.key_ciphertext = null; row.error = null; }
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE jobs SET status='queued',error=?")) {
          const row = db.jobs.get(a[1]);
          if (row) { row.status = "queued"; row.error = a[0]; }
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE jobs SET status='failed'")) {
          const row = db.jobs.get(a[2]);
          if (row) { row.status = "failed"; row.error = a[0]; row.completed_at = a[1]; row.key_iv = null; row.key_ciphertext = null; }
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE jobs SET input_json=?")) {
          const row = db.jobs.get(a[1]);
          if (row) row.input_json = a[0];
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (sql.includes("UPDATE jobs SET status='cancelled'")) {
          const row = db.jobs.get(a[0]); if (row?.status === "queued") { row.status = "cancelled"; row.key_iv = null; row.key_ciphertext = null; }
          return { meta: { changes: row?.status === "cancelled" ? 1 : 0 } };
        }
        if (sql.includes("DELETE FROM jobs WHERE id=?")) { const row = db.jobs.get(a[0]); if (row && ["completed", "failed", "cancelled"].includes(row.status)) db.jobs.delete(a[0]); return { meta: { changes: Number(!db.jobs.has(a[0])) } }; }
        if (sql.includes("DELETE FROM auth_attempts")) { const before = db.attempts.length; db.attempts = db.attempts.filter((x) => x.ipHash !== a[0] || x.createdAt > a[1]); return { meta: { changes: before - db.attempts.length } }; }
        if (sql.includes("INSERT INTO auth_attempts")) { db.attempts.push({ ipHash: a[0], createdAt: a[1] }); return { meta: { changes: 1 } }; }
        if (sql.includes("INSERT INTO accounts")) {
          if (db.accounts.some((x) => x.email === a[1])) throw new Error("UNIQUE constraint failed");
          db.accounts.push({ id: a[0], email: a[1], password_salt: a[2], password_hash: a[3], created_at: a[4] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO run_events")) { db.events.push({ id: db.events.length + 1, run_id: a[0], type: a[1], text: a[2], task_id: a[3], created_at: a[4] }); return { meta: { changes: 1 } }; }
        if (sql.includes("INSERT INTO sessions")) { db.sessions.push({ tokenHash: a[0], accountId: a[1], expiresAt: a[2] }); return { meta: { changes: 1 } }; }
        if (sql.includes("DELETE FROM sessions")) { const before = db.sessions.length; db.sessions = db.sessions.filter((x) => x.tokenHash !== a[0]); return { meta: { changes: before - db.sessions.length } }; }
        if (sql.includes("INSERT INTO providers")) {
          db.providers.set(`${a[0]}:${a[1]}`, { base_url: a[2], protocol: a[3], key_iv: a[4], key_ciphertext: a[5], key_hint: a[6], updated_at: a[7] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("DELETE FROM providers")) { const existed = db.providers.delete(`${a[0]}:${a[1]}`); return { meta: { changes: Number(existed) } }; }
        if (sql.includes("DELETE FROM blob_chunks WHERE block_id=?")) {
          let changed = 0;
          for (const key of [...db.blobChunks.keys()]) if (key.startsWith(`${a[0]}:`)) { db.blobChunks.delete(key); changed++; }
          return { meta: { changes: changed } };
        }
        if (sql.includes("INSERT INTO blob_chunks")) {
          db.blobChunks.set(`${a[0]}:${a[1]}`, { chunk_index: a[1], kind: a[2], owner_id: a[3], data: a[4] });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
      async all() {
        const a = this.args;
        if (sql.includes("SELECT chunk_index,data FROM blob_chunks WHERE block_id=? ORDER BY chunk_index")) {
          return { results: [...db.blobChunks.entries()].filter(([key]) => key.startsWith(`${a[0]}:`)).map(([, row]) => row).sort((x, y) => x.chunk_index - y.chunk_index) };
        }
        if (sql.includes("SELECT * FROM runs WHERE owner_id = ? ORDER BY created_at DESC")) return { results: [...db.runs.values()].filter((run) => run.owner_id === a[0]) };
        if (sql.includes("SELECT * FROM runs ORDER BY created_at DESC")) return { results: [...db.runs.values()] };
        if (sql.includes("SELECT id,type,text,task_id,created_at FROM run_events")) return { results: db.events.filter((event) => event.run_id === a[0] && event.id > a[1]).sort((x, y) => x.id - y.id).slice(0, 200) };
        if (sql.includes("SELECT id FROM runs WHERE status='running'")) return { results: [...db.runs.values()].filter((run) => run.status === "running" && (run.heartbeat_at || run.started_at || "") < a[0]).map((run) => ({ id: run.id })) };
        if (sql.includes("FROM tasks WHERE run_id = ? AND status = 'queued'")) return { results: db.tasks.filter((t) => t.run_id === a[0] && t.status === "queued") };
        if (sql.includes("FROM agents WHERE run_id = ?")) return { results: db.agents.filter((x) => x.run_id === a[0]) };
        if (sql.includes("SELECT result FROM tasks WHERE run_id = ? AND status = 'completed'")) return { results: db.tasks.filter((t) => t.run_id === a[0] && t.status === "completed") };
        if (sql.includes("FROM tasks WHERE run_id = ?")) return { results: db.tasks.filter((t) => t.run_id === a[0]) };
        if (sql.includes("SELECT provider_id,base_url,protocol,key_iv,key_ciphertext FROM providers WHERE account_id=?")) {
          const prefix = `${a[0]}:`;
          return { results: [...db.providers.entries()].filter(([key]) => key.startsWith(prefix)).map(([key, row]) => ({
            provider_id: key.slice(prefix.length), base_url: row.base_url, protocol: row.protocol,
            key_iv: row.key_iv, key_ciphertext: row.key_ciphertext,
          })) };
        }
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
  JOBS_QUEUE: { send: async () => {} },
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
    assert.deepEqual(await health.json(), {
      ok: true, service: "aroman-cloudflare-backend", hasD1: true, hasAssets: false,
      hasAgentQueue: false, hasJobsQueue: true, hasEncryptionKey: true,
    });
    const missingKeyHealth = await worker.fetch(req("/health"), { ...bindings, PROVIDER_ENCRYPTION_KEY: "" });
    const missingKeyInfo = await missingKeyHealth.json();
    assert.equal(missingKeyInfo.hasEncryptionKey, false);
    assert.equal(missingKeyInfo.ok, false);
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

  it("runs the cron trigger's queued-run sweep and daily cleanup without throwing", async () => {
    const bindings = env();
    await worker.scheduled({ cron: "*/2 * * * *", scheduledTime: Date.now() }, bindings);
    await worker.scheduled({ cron: "0 3 * * *", scheduledTime: Date.now() }, bindings);
    // no DB configured: must return quietly instead of crashing the cron job
    await worker.scheduled({ cron: "*/2 * * * *", scheduledTime: Date.now() }, {});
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

  it("creates private backend workspaces without accounts and isolates their capability tokens", async () => {
    const bindings = env();
    const created = await worker.fetch(req("/v1/anonymous/workspace", { method: "POST", body: {} }), bindings);
    assert.equal(created.status, 201);
    const { token } = await created.json();
    assert.ok(token);
    const noAuth = await worker.fetch(req("/v1/workspace"), bindings);
    assert.equal(noAuth.status, 401);
    const saved = await worker.fetch(req("/v1/workspace", { method: "PUT", token, body: { workspace: { projects: { one: { name: "guest work" } } }, version: 0 } }), bindings);
    assert.equal(saved.status, 200);
    const hash = [...bindings.DB.anonymousWorkspaces.keys()][0];
    assert.equal(bindings.DB.anonymousWorkspaces.get(hash).workspace_json.includes("guest work"), false, "anonymous workspace blobs are encrypted at rest");
    assert.deepEqual((await (await worker.fetch(req("/v1/workspace", { token }), bindings)).json()).workspace, { projects: { one: { name: "guest work" } } });
    assert.equal((await worker.fetch(req("/v1/workspace", { method: "PUT", token, body: { workspace: { stale: true }, version: 0 } }), bindings)).status, 409);
    assert.equal((await worker.fetch(req("/v1/account/providers", { token }), bindings)).status, 401, "anonymous workspace tokens cannot access account vaults");
    const second = await worker.fetch(req("/v1/anonymous/workspace", { method: "POST", body: {} }), bindings).then((response) => response.json());
    assert.notEqual(second.token, token);
    assert.equal((await (await worker.fetch(req("/v1/workspace", { token: second.token }), bindings)).json()).workspace, null);
  });

  it("reports missing workspace encryption as an actionable service configuration error", async () => {
    const bindings = env();
    const created = await worker.fetch(req("/v1/anonymous/workspace", { method: "POST", body: {} }), bindings);
    const { token } = await created.json();
    const response = await worker.fetch(req("/v1/workspace", {
      method: "PUT",
      token,
      body: { workspace: { marker: true }, version: 0 },
    }), { ...bindings, PROVIDER_ENCRYPTION_KEY: "" });
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.match(payload.error, /PROVIDER_ENCRYPTION_KEY/);
    assert.ok(payload.requestId);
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
    assert.equal(bindings.DB.workspaces.get((await worker.fetch(req("/v1/auth/session", { token: first }), bindings).then((r) => r.json())).id).workspace_json.includes("private"), false, "workspace blobs are encrypted before persistence");
    assert.deepEqual((await (await worker.fetch(req("/v1/workspace", { token: first }), bindings)).json()).workspace, { projects: { one: { name: "private" } } });
    const stale = await worker.fetch(req("/v1/workspace", { method: "PUT", token: first, body: { workspace: { projects: {} }, version: 0 } }), bindings);
    assert.equal(stale.status, 409);
    const otherWorkspace = await worker.fetch(req("/v1/workspace", { token: second }), bindings);
    assert.equal((await otherWorkspace.json()).workspace, null);
    const secondId = (await (await worker.fetch(req("/v1/auth/session", { token: second }), bindings)).json()).id;
    bindings.DB.workspaces.set(secondId, { workspace_json: JSON.stringify({ legacyPrompt: "old plaintext workspace" }), version: 3, updated_at: "2026-01-01T00:00:00.000Z" });
    const migratedWorkspace = await worker.fetch(req("/v1/workspace", { token: second }), bindings);
    assert.deepEqual((await migratedWorkspace.json()).workspace, { legacyPrompt: "old plaintext workspace" });
    assert.equal(bindings.DB.workspaces.get(secondId).workspace_json.includes("old plaintext workspace"), false, "legacy plaintext D1 workspaces migrate on read");

    const localEndpoint = await worker.fetch(req("/v1/account/providers/local", { method: "PUT", token: first, body: { apiKey: "user-owned-secret", baseUrl: "https://127.0.0.1/internal", protocol: "openai-chat" } }), bindings);
    assert.equal(localEndpoint.status, 400, "private IP literal endpoints are rejected by default");
    const unapprovedHost = await worker.fetch(req("/v1/account/providers/custom", { method: "PUT", token: first, body: { apiKey: "user-owned-secret", baseUrl: "https://custom-provider.example/v1", protocol: "openai-chat" } }), bindings);
    assert.equal(unapprovedHost.status, 400, "Cloudflare custom provider hosts must be explicitly approved by deployment operator");
    bindings.PROVIDER_HOST_ALLOWLIST = "api.openai.com,custom-provider.example,coarena.ai";
    const approvedHost = await worker.fetch(req("/v1/account/providers/custom", { method: "PUT", token: first, body: { apiKey: "user-owned-secret", baseUrl: "https://custom-provider.example/v1", protocol: "openai-chat" } }), bindings);
    assert.equal(approvedHost.status, 200);
    const stored = await worker.fetch(req("/v1/account/providers/openai", { method: "PUT", token: first, body: { apiKey: "user-owned-secret", baseUrl: "https://api.openai.com/v1", protocol: "openai-chat" } }), bindings);
    assert.equal(stored.status, 200);
    assert.equal(JSON.stringify(bindings.DB.providers).includes("user-owned-secret"), false);
    const ownKey = await worker.fetch(req("/v1/account/providers/openai/key", { token: first }), bindings);
    assert.equal((await ownKey.json()).apiKey, "user-owned-secret");
    const foreignKey = await worker.fetch(req("/v1/account/providers/openai/key", { token: second }), bindings);
    assert.equal(foreignKey.status, 404);

    const submitted = await worker.fetch(req("/v1/jobs", { method: "POST", token: first, body: { provider: "coarena", apiKey: "per-user-job-key", model: "test-model", messages: [{ role: "user", content: "private-job-prompt-canary" }] } }), bindings);
    assert.equal(submitted.status, 202);
    const jobId = (await submitted.json()).id;
    const storedJob = bindings.DB.jobs.get(jobId);
    assert.ok(storedJob.input_json.startsWith("aroman-encrypted:v1:"));
    assert.equal(storedJob.input_json.includes("private-job-prompt-canary"), false);
    assert.equal(storedJob.key_ciphertext.includes("per-user-job-key"), false);
    const ownJob = await worker.fetch(req(`/v1/jobs/${jobId}`, { token: first }), bindings);
    assert.equal((await ownJob.json()).status, "queued");
    const cancelled = await worker.fetch(req(`/v1/jobs/${jobId}`, { method: "DELETE", token: first }), bindings);
    assert.equal((await cancelled.json()).status, "cancelled");
    const purged = await worker.fetch(req(`/v1/jobs/${jobId}`, { method: "DELETE", token: first }), bindings);
    assert.equal((await purged.json()).deleted, true, "the owner can explicitly purge terminal job data");
    assert.equal(bindings.DB.jobs.has(jobId), false);
  });

  it("keeps the provider error message and request id on failed background jobs and retries only transient statuses", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = env();
    const register = async (email) => {
      const response = await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email, password: "a-strong-personal-password" } }), bindings);
      return (await response.json()).token;
    };
    const token = await register("jobs@example.com");
    const submit = async (model) => {
      const response = await worker.fetch(req("/v1/jobs", { method: "POST", token, body: { provider: "miarouter", apiKey: "per-user-job-key", model, messages: [{ role: "user", content: "hello there" }] } }), bindings);
      assert.equal(response.status, 202);
      return (await response.json()).id;
    };
    const deliver = async (id, attempts = 1) => {
      const message = { body: { id }, attempts, acked: false, retried: null, ack() { this.acked = true; }, retry(options) { this.retried = options; return true; } };
      await worker.queue({ messages: [message] }, bindings);
      return message;
    };

    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "MiaRouter is temporarily unable to serve this request. Please try again shortly. (request id: 20261214161928357635347965124bdyGj1DS9p)" } }), { status: 503, headers: { "content-type": "application/json" } });
    const transientId = await submit("test-model");
    const retried = await deliver(transientId, 1);
    assert.deepEqual(retried.retried, { delaySeconds: 5 }, "a gateway 503 is retried through the queue");
    const queuedRow = bindings.DB.jobs.get(transientId);
    assert.equal(queuedRow.status, "queued");
    assert.match(queuedRow.error, /Provider returned HTTP 503: MiaRouter is temporarily unable to serve this request/);
    assert.match(queuedRow.error, /request id: 20261214161928357635347965124bdyGj1DS9p/);
    assert.ok(queuedRow.key_ciphertext, "the key stays available while the job is retried");

    await deliver(transientId, 1);
    const exhausted = await deliver(transientId, 1);
    assert.equal(exhausted.acked, true, "the final attempt is acknowledged once the job is failed");
    assert.equal(exhausted.retried, null);
    const failedRow = bindings.DB.jobs.get(transientId);
    assert.equal(failedRow.status, "failed");
    assert.match(failedRow.error, /request id: 20261214161928357635347965124bdyGj1DS9p/);
    assert.equal(failedRow.key_ciphertext, null, "the job key is wiped after the final failure");
    const status = await worker.fetch(req(`/v1/jobs/${transientId}`, { token }), bindings);
    assert.match((await status.json()).error, /Provider returned HTTP 503/);

    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "Invalid API key", type: "authentication_error" } }), { status: 401 });
    const fatalId = await submit("test-model");
    const fatal = await deliver(fatalId, 1);
    assert.equal(fatal.acked, true, "a 401 is not retried");
    assert.equal(fatal.retried, null);
    const fatalRow = bindings.DB.jobs.get(fatalId);
    assert.equal(fatalRow.status, "failed");
    assert.equal(fatalRow.error, "Provider returned HTTP 401: Invalid API key");
  });

  it("stores workspaces larger than a D1 row as encrypted chunks and reassembles them", async () => {
    const bindings = env();
    const register = async (email) => {
      const response = await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email, password: "a-strong-personal-password" } }), bindings);
      return (await response.json()).token;
    };
    const token = await register("chunks@example.com");
    const big = { projects: { one: { name: "big", notes: "x".repeat(2_400_000) } }, tail: "canary-end" };
    const saved = await worker.fetch(req("/v1/workspace", { method: "PUT", token, body: { workspace: big, version: 0 } }), bindings);
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).version, 1);
    const stored = bindings.DB.workspaces.get(bindings.DB.accounts.find((x) => x.email === "chunks@example.com").id);
    assert.ok(stored.workspace_json.startsWith("aroman-chunked:v1:"), "large snapshots use a chunk pointer");
    assert.ok(bindings.DB.blobChunks.size >= 2, "snapshot is split across multiple chunk rows");
    for (const row of bindings.DB.blobChunks.values()) {
      assert.ok(row.data.length < 1_500_000, "each chunk stays well below the D1 row limit");
      assert.equal(row.data.includes("canary-end"), false, "chunks are encrypted at rest");
    }
    const loaded = await worker.fetch(req("/v1/workspace", { token }), bindings);
    assert.deepEqual((await loaded.json()).workspace, big);
    const replaced = await worker.fetch(req("/v1/workspace", { method: "PUT", token, body: { workspace: { small: true }, version: 1 } }), bindings);
    assert.equal(replaced.status, 200);
    assert.equal(bindings.DB.blobChunks.size, 0, "replacing the snapshot removes the old chunks");
    assert.deepEqual((await (await worker.fetch(req("/v1/workspace", { token }), bindings)).json()).workspace, { small: true });
  });

  it("relays CORS-blocked provider calls through the narrow allowlist", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = env();
    const created = await worker.fetch(req("/v1/anonymous/workspace", { method: "POST", body: {} }), bindings);
    const { token } = await created.json();
    const upstream = [];
    globalThis.fetch = async (target, init) => {
      upstream.push({ url: String(target), method: init.method, headers: init.headers, body: init.body === undefined ? undefined : init.body });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    };

    const relay = (payload, opts = {}) => worker.fetch(req("/v1/provider/chat", { method: "POST", token: opts.token ?? token, body: payload }), bindings);
    const valid = { method: "POST", path: "/chat/completions", baseUrl: "https://api.openai.com/v1", auth: "bearer", apiKey: "sk-relay-canary", payload: { model: "m", messages: [{ role: "user", content: "hi" }] } };

    const noSession = await worker.fetch(req("/v1/provider/chat", { method: "POST", body: valid }), bindings);
    assert.equal(noSession.status, 401, "the relay requires a workspace session");
    const disallowedMethod = await relay({ ...valid, method: "DELETE" });
    assert.equal(disallowedMethod.status, 400);
    const disallowedPath = await relay({ ...valid, path: "/admin/secrets" });
    assert.equal(disallowedPath.status, 400);
    const getOnPostPath = await relay({ ...valid, method: "GET", path: "/chat/completions" });
    assert.equal(getOnPostPath.status, 400, "GET is only allowed for the models path");
    const unknownScheme = await relay({ ...valid, auth: "basic" });
    assert.equal(unknownScheme.status, 400);
    const missingKey = await relay({ ...valid, apiKey: "" });
    assert.equal(missingKey.status, 400);
    const badHost = await relay({ ...valid, baseUrl: "https://custom-provider.example/v1" });
    assert.equal(badHost.status, 400, "unapproved providers are rejected for anonymous callers");
    const localHost = await relay({ ...valid, baseUrl: "http://127.0.0.1:8787/v1" });
    assert.equal(localHost.status, 400, "private loopback endpoints are rejected by default");

    const large = await relay({ ...valid, payload: { padding: "x".repeat(600_000) } });
    assert.equal(large.status, 200, "large context payloads are relayed, not rejected at 500 KB");
    assert.equal(upstream[0].body.length > 600_000, true);
    upstream.length = 0;

    const oversized = await relay({ ...valid, apiKey: "k".repeat(4097) });
    assert.equal(oversized.status, 400);

    const customHeaderBad = await relay({ ...valid, auth: "custom-header", authHeader: "authorization", payload: { model: "m" } });
    assert.equal(customHeaderBad.status, 400);

    const copied = await relay({ ...valid, headers: { "anthropic-version": "2023-06-01", authorization: "Bearer stray-canary", "content-length": "1" } });
    assert.equal(copied.status, 200);
    assert.equal(upstream[0].method, "POST");
    assert.equal(upstream[0].url, "https://api.openai.com/v1/chat/completions");
    assert.equal(upstream[0].headers["authorization"], "Bearer sk-relay-canary", "the relay forwards the configured auth scheme, never a stray one");
    assert.equal(upstream[0].headers["anthropic-version"], "2023-06-01");
    assert.equal(upstream[0].headers["content-length"], undefined, "hop-by-hop and credential-adjacent headers are dropped");
    assert.deepEqual(JSON.parse(await copied.text()), { ok: true });

    const models = await relay({ ...valid, method: "GET", path: "/models", payload: undefined });
    assert.equal(models.status, 200);
    assert.equal(upstream[1].method, "GET");
    assert.equal(upstream[1].url, "https://api.openai.com/v1/models");
  });
});

describe("provider bodies and malformed input", () => {
  it("fails a job whose provider answers 200 with an HTML page instead of retrying it", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = env();
    const register = async (email) => (await (await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email, password: "a-strong-personal-password" } }), bindings)).json()).token;
    const token = await register("html@example.com");
    const submit = async (model) => {
      const response = await worker.fetch(req("/v1/jobs", { method: "POST", token, body: { provider: "miarouter", apiKey: "per-user-job-key", model, messages: [{ role: "user", content: "hello there" }] } }), bindings);
      assert.equal(response.status, 202);
      return (await response.json()).id;
    };
    const deliver = async (id, attempts = 1) => {
      const message = { body: { id }, attempts, acked: false, retried: null, ack() { this.acked = true; }, retry(options) { this.retried = options; return true; } };
      await worker.queue({ messages: [message] }, bindings);
      return message;
    };

    globalThis.fetch = async () => new Response("<!DOCTYPE html><html><body>502 Bad Gateway</body></html>", { status: 200, headers: { "content-type": "text/html" } });
    const id = await submit("test-model");
    const message = await deliver(id, 1);
    assert.equal(message.acked, true, "a non-JSON 200 is not worth retrying");
    assert.equal(message.retried, null);
    const row = bindings.DB.jobs.get(id);
    assert.equal(row.status, "failed");
    assert.match(row.error, /non-JSON/);
    assert.match(row.error, /text\/html/);
    assert.equal(row.error.includes("Unexpected token"), false, "no raw parser error reaches the job record");
    assert.equal(row.key_ciphertext, null, "the job key is wiped after the final failure");
  });

  it("answers 400 for malformed JSON on /v1/runs instead of 500", async () => {
    const bindings = env();
    const register = async (email) => (await (await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email, password: "a-strong-personal-password" } }), bindings)).json()).token;
    const token = await register("malformed@example.com");
    const response = await worker.fetch(new Request("https://api.example/v1/runs", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: "{not json",
    }), bindings);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Invalid JSON/);
  });

  it("returns null for a corrupt stored result instead of failing the read", async () => {
    const bindings = env();
    const register = async (email) => (await (await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email, password: "a-strong-personal-password" } }), bindings)).json()).token;
    const token = await register("corrupt@example.com");
    const runId = "11111111-1111-4111-8111-111111111111";
    await bindings.DB.prepare("INSERT INTO runs (id, owner_id, project_id, objective, description, instructions, constraints, output_format, webhook_url, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind(runId, bindings.DB.accounts[0].id, "project", "legacy run", "", "", "", "", "", new Date().toISOString()).run();
    await bindings.DB.prepare("UPDATE runs SET status = ?, result = ?, completed_at = ?").bind("completed", "{not json", new Date().toISOString(), runId).run();
    const response = await worker.fetch(req(`/v1/runs/${runId}`, { token }), bindings);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.result, null);
    assert.equal(body.status, "completed");
  });

  it("authenticates, scopes and queues agent runs with the production D1 and Queue APIs", async () => {
    const bindings = env();
    const sentMessages = [];
    bindings.AGENT_RUN_QUEUE = { send: async (message) => { sentMessages.push(message); } };
    const register = async (email) => {
      const response = await worker.fetch(req("/v1/auth/register", {
        method: "POST",
        body: { email, password: "a-strong-personal-password" },
      }), bindings);
      assert.equal(response.status, 201);
      return (await response.json()).token;
    };
    const ownerToken = await register("run-owner@example.com");
    const otherToken = await register("other-owner@example.com");
    const runInput = { projectId: "project-1", objective: "Run a durable background task", ownerId: "forged-owner" };

    const unauthenticated = await worker.fetch(req("/v1/runs", { method: "POST", body: runInput }), bindings);
    assert.equal(unauthenticated.status, 401);

    const created = await worker.fetch(req("/v1/runs", { method: "POST", token: ownerToken, body: runInput }), bindings);
    const createdBody = await created.json();
    assert.equal(created.status, 202, JSON.stringify(createdBody));
    const run = createdBody;
    assert.equal(bindings.DB.runs.get(run.id).owner_id, bindings.DB.accounts[0].id);
    assert.deepEqual(sentMessages, [{ type: "run", runId: run.id }]);

    // A second run reuses the same client-local task-1/agent-1 IDs. The
    // database primary keys must be namespaced so one run cannot overwrite another.
    const secondCreated = await worker.fetch(req("/v1/runs", {
      method: "POST", token: ownerToken,
      body: { projectId: "project-1", objective: "Run the same agent again" },
    }), bindings);
    assert.equal(secondCreated.status, 202);
    const secondRun = await secondCreated.json();
    assert.notEqual(secondRun.id, run.id);
    assert.equal(bindings.DB.tasks.filter((task) => task.run_id === run.id).length, 1);
    assert.equal(bindings.DB.tasks.filter((task) => task.run_id === secondRun.id).length, 1);
    assert.equal(bindings.DB.agents.filter((agent) => agent.run_id === run.id).length, 1);
    assert.equal(bindings.DB.agents.filter((agent) => agent.run_id === secondRun.id).length, 1);
    assert.notEqual(
      bindings.DB.tasks.find((task) => task.run_id === run.id).id,
      bindings.DB.tasks.find((task) => task.run_id === secondRun.id).id,
    );
    assert.notEqual(
      bindings.DB.agents.find((agent) => agent.run_id === run.id).id,
      bindings.DB.agents.find((agent) => agent.run_id === secondRun.id).id,
    );

    const ownerList = await worker.fetch(req("/v1/runs", { token: ownerToken }), bindings);
    assert.equal((await ownerList.json()).runs.length, 2);
    const otherList = await worker.fetch(req("/v1/runs", { token: otherToken }), bindings);
    assert.equal((await otherList.json()).runs.length, 0);

    const otherRead = await worker.fetch(req(`/v1/runs/${run.id}`, { token: otherToken }), bindings);
    assert.equal(otherRead.status, 404);
    const ownerRead = await worker.fetch(req(`/v1/runs/${run.id}`, { token: ownerToken }), bindings);
    assert.equal(ownerRead.status, 200);
  });

  it("counts a task skipped for an unmet dependency as skipped, not failed", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} }, MIAROUTER_API_KEY: "test-provider-key" };
    const runId = "22222222-2222-4222-8222-222222222222";
    await bindings.DB.prepare("INSERT INTO runs (id, owner_id, project_id, objective, description, instructions, constraints, output_format, webhook_url, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind(runId, "user-1", "project", "dependency audit", "", "", "", "", "", new Date().toISOString()).run();
    await bindings.DB.prepare("INSERT INTO tasks (id, run_id, agent_id, objective, description, instructions, constraints, output_format, depends_on, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind("task-1", runId, "agent-1", "first", "", "", "", "", "[]", new Date().toISOString()).run();
    await bindings.DB.prepare("INSERT INTO tasks (id, run_id, agent_id, objective, description, instructions, constraints, output_format, depends_on, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind("task-2", runId, "agent-1", "second", "", "", "", "", '["missing-task"]', new Date().toISOString()).run();
    await bindings.DB.prepare("INSERT INTO tasks (id, run_id, agent_id, objective, description, instructions, constraints, output_format, depends_on, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind("task-3", runId, "agent-1", "third", "", "", "", "", '["task-1"]', new Date().toISOString()).run();
    await bindings.DB.prepare("INSERT INTO agents (id, run_id, name, role, description, model, provider_id, tools) VALUES (?,?,?,?,?,?,?,?)")
      .bind("agent-1", runId, "Worker", "executor", "", "gpt-6.3-astra", "miarouter", "[]").run();
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: "first done" } }] }), { status: 200, headers: { "content-type": "application/json" } });
    const message = { body: { type: "run", runId }, attempts: 1, acked: false, retried: null, ack() { this.acked = true; }, retry() { this.retried = true; return true; } };
    await worker.queue({ messages: [message] }, bindings);
    assert.equal(message.acked, true);
    const run = bindings.DB.runs.get(runId);
    assert.equal(run.status, "partial");
    const result = JSON.parse(run.result);
    assert.deepEqual(result.stats, { total: 3, completed: 2, failed: 0, skipped: 1 });
    const skipped = bindings.DB.tasks.find((task) => task.id === "task-2");
    assert.equal(skipped.status, "skipped");
    assert.equal(skipped.error, "Dependencies did not complete successfully: missing-task");
    const chained = bindings.DB.tasks.find((task) => task.id === "task-3");
    assert.equal(chained.status, "completed", "a task whose dependency completed in the same run is not skipped");
  });
});

 

describe("durable background run execution", () => {
  it("executes dependent tasks in topological order and hands prerequisite output to the next agent", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} }, MIAROUTER_API_KEY: "durable-run-test-key" };
    const register = await worker.fetch(req("/v1/auth/register", {
      method: "POST",
      body: { email: "durable-graph@example.com", password: "a-strong-personal-password" },
    }), bindings);
    const token = (await register.json()).token;
    const created = await worker.fetch(req("/v1/runs", {
      method: "POST",
      token,
      body: {
        projectId: "project-graph",
        objective: "Run a two-agent dependency graph",
        agents: {
          researcher: { name: "Researcher", role: "researcher", model: "test-model", providerId: "miarouter", tools: [] },
          synthesizer: { name: "Synthesizer", role: "synthesizer", model: "test-model", providerId: "miarouter", tools: [] },
        },
        // Deliberately insert the dependent task first; the worker must sort by dependencies.
        tasks: [
          { id: "synthesis", agentId: "synthesizer", objective: "Synthesize the research", dependsOn: ["research"] },
          { id: "research", agentId: "researcher", objective: "Research the topic", dependsOn: [] },
        ],
      },
    }), bindings);
    assert.equal(created.status, 202);
    const { id: runId } = await created.json();

    const prompts = [];
    globalThis.fetch = async (_url, init) => {
      const payload = JSON.parse(init.body);
      prompts.push(payload.messages?.[1]?.content || payload.input || "");
      const answer = prompts.length === 1 ? "UPSTREAM_FACT: durable queues survive refresh." : "The upstream fact confirms durable execution.";
      return new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    };
    const message = {
      body: { type: "run", runId }, attempts: 1, acked: false, retried: null,
      ack() { this.acked = true; }, retry(options) { this.retried = options; return true; },
    };
    await worker.queue({ messages: [message] }, bindings);

    assert.equal(message.acked, true);
    assert.equal(message.retried, null);
    assert.equal(prompts.length, 2);
    assert.match(prompts[1], /UPSTREAM_FACT: durable queues survive refresh/);
    const storedRun = bindings.DB.runs.get(runId);
    assert.equal(storedRun.status, "completed");
    assert.equal(storedRun.heartbeat_at, null);
    const storedTasks = bindings.DB.tasks.filter((task) => task.run_id === runId);
    assert.deepEqual(storedTasks.map((task) => task.status), ["completed", "completed"]);
    assert.ok(bindings.DB.events.some((event) => event.type === "task_started"));
    assert.ok(bindings.DB.events.some((event) => event.type === "task_complete"));

    const eventsResponse = await worker.fetch(req(`/v1/runs/${runId}/events?after=0`, { token }), bindings);
    assert.equal(eventsResponse.status, 200);
    const events = await eventsResponse.json();
    assert.ok(events.events.some((event) => event.type === "task_complete"));
    assert.ok(events.nextCursor > 0);
  });

  it("requeues an interrupted task after a transient Queue failure and resumes it", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} }, MIAROUTER_API_KEY: "queue-retry-test-key" };
    const register = await worker.fetch(req("/v1/auth/register", {
      method: "POST",
      body: { email: "queue-retry@example.com", password: "a-strong-personal-password" },
    }), bindings);
    const token = (await register.json()).token;
    const created = await worker.fetch(req("/v1/runs", {
      method: "POST", token, body: { projectId: "p", objective: "Resume this run after a worker error" },
    }), bindings);
    const { id: runId } = await created.json();

    const originalPrepare = bindings.DB.prepare.bind(bindings.DB);
    let failFirstEvent = true;
    bindings.DB.prepare = (sql) => {
      const statement = originalPrepare(sql);
      if (sql.includes("INSERT INTO run_events")) {
        const originalRun = statement.run.bind(statement);
        statement.run = async () => {
          if (failFirstEvent) {
            failFirstEvent = false;
            throw new Error("simulated worker interruption");
          }
          return originalRun();
        };
      }
      return statement;
    };
    let providerCalls = 0;
    globalThis.fetch = async () => {
      providerCalls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "Recovered task result." } }] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    };

    const firstDelivery = {
      body: { type: "run", runId }, attempts: 1, acked: false, retried: null,
      ack() { this.acked = true; }, retry(options) { this.retried = options; return true; },
    };
    await worker.queue({ messages: [firstDelivery] }, bindings);
    assert.equal(firstDelivery.retried !== null, true);
    assert.equal(firstDelivery.acked, false);
    assert.equal(bindings.DB.runs.get(runId).status, "queued");
    assert.equal(bindings.DB.tasks.find((task) => task.run_id === runId).status, "queued");
    assert.equal(providerCalls, 0);

    const secondDelivery = {
      body: { type: "run", runId }, attempts: 2, acked: false, retried: null,
      ack() { this.acked = true; }, retry(options) { this.retried = options; return true; },
    };
    await worker.queue({ messages: [secondDelivery] }, bindings);

    assert.equal(secondDelivery.acked, true);
    assert.equal(secondDelivery.retried, null);
    assert.equal(providerCalls, 1);
    assert.equal(bindings.DB.runs.get(runId).status, "completed");
    assert.equal(bindings.DB.tasks.find((task) => task.run_id === runId).status, "completed");
    assert.equal(bindings.DB.tasks.find((task) => task.run_id === runId).attempts, 2);
    assert.ok(bindings.DB.events.some((event) => event.type === "run_requeued"));
  });

  it("allows only the run owner to cancel a queued execution", async () => {
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} } };
    const register = async (email) => (await (await worker.fetch(req("/v1/auth/register", {
      method: "POST", body: { email, password: "a-strong-personal-password" },
    }), bindings)).json()).token;
    const owner = await register("cancel-owner@example.com");
    const other = await register("cancel-other@example.com");
    const created = await worker.fetch(req("/v1/runs", {
      method: "POST", token: owner, body: { projectId: "p", objective: "Cancelable run" },
    }), bindings);
    const { id } = await created.json();

    const denied = await worker.fetch(req(`/v1/runs/${id}`, { method: "DELETE", token: other }), bindings);
    assert.equal(denied.status, 404);
    const cancelled = await worker.fetch(req(`/v1/runs/${id}`, { method: "DELETE", token: owner }), bindings);
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).status, "cancelled");
    assert.equal(bindings.DB.runs.get(id).status, "cancelled");
  });
});

describe("durable server-agent web tools", () => {
  it("executes web search and public-page reading from the authenticated Queue worker", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} }, MIAROUTER_API_KEY: "durable-tool-test-key" };
    const register = await worker.fetch(req("/v1/auth/register", {
      method: "POST",
      body: { email: "durable-tools@example.com", password: "a-strong-personal-password" },
    }), bindings);
    const token = (await register.json()).token;

    const tavilyUpload = await worker.fetch(req("/v1/account/providers/tavily", {
      method: "PUT", token,
      body: { apiKey: "tavily-vault-secret", baseUrl: "", protocol: "openai-chat" },
    }), bindings);
    assert.equal(tavilyUpload.status, 200);

    const created = await worker.fetch(req("/v1/runs", {
      method: "POST", token,
      body: {
        projectId: "tool-project",
        objective: "Research Cloudflare D1 and read the official guide",
        agents: {
          "agent-1": {
            name: "Web researcher", role: "researcher", description: "Research using public web sources",
            model: "test-model", providerId: "miarouter", tools: ["web_search", "fetch_url"],
          },
        },
      },
    }), bindings);
    assert.equal(created.status, 202);
    const { id: runId } = await created.json();

    let providerCalls = 0, searchCalls = 0, pageCalls = 0;
    const providerPrompts = [];
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url === "https://miarouter.online/v1/chat/completions") {
        providerCalls++;
        const body = JSON.parse(init.body);
        providerPrompts.push(body.messages?.[1]?.content || "");
        const content = providerCalls === 1
          ? '<tool_call>{"name":"web_search","arguments":{"query":"Cloudflare D1","limit":2}}</tool_call>'
          : providerCalls === 2
            ? '<tool_call>{"name":"fetch_url","arguments":{"url":"https://docs.example.com/d1"}}</tool_call>'
            : "The official D1 guide confirms durable SQLite storage.";
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
          status: 200, headers: { "content-type": "application/json" },
        });
      }
      if (url === "https://api.tavily.com/search") {
        searchCalls++;
        assert.equal(init.headers.authorization, "Bearer tavily-vault-secret");
        const search = JSON.parse(init.body);
        assert.equal(search.query, "Cloudflare D1");
        return new Response(JSON.stringify({ results: [
          { title: "D1 guide", url: "https://docs.example.com/d1", content: "D1 is a SQLite database at the edge." },
        ] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "https://docs.example.com/d1") {
        pageCalls++;
        assert.equal(init.redirect, "manual");
        return new Response("<html><head><title>D1 documentation</title><script>leakSecret()</script></head><body><main>Durable SQLite storage on the edge.</main></body></html>", {
          status: 200, headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      throw new Error("Unexpected outbound URL: " + url);
    };

    const message = {
      body: { type: "run", runId }, attempts: 1, acked: false, retried: null,
      ack() { this.acked = true; }, retry(options) { this.retried = options; return true; },
    };
    await worker.queue({ messages: [message] }, bindings);

    assert.equal(message.acked, true);
    assert.equal(message.retried, null);
    assert.equal(providerCalls, 3);
    assert.equal(searchCalls, 1);
    assert.equal(pageCalls, 1);
    assert.match(providerPrompts[1], /D1 is a SQLite database at the edge/);
    assert.match(providerPrompts[2], /Durable SQLite storage on the edge/);
    assert.doesNotMatch(providerPrompts[2], /leakSecret/);
    const run = bindings.DB.runs.get(runId);
    assert.equal(run.status, "completed");
    assert.match(run.result, /official D1 guide confirms durable SQLite storage/);
    const toolEvents = bindings.DB.events.filter((event) => event.run_id === runId && event.type.startsWith("tool_"));
    assert.deepEqual(toolEvents.map((event) => event.type), [
      "tool_started", "tool_complete", "tool_started", "tool_complete",
    ]);
  });

  it("rejects local and write-capable tools before creating a queued run", async () => {
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} } };
    const register = await worker.fetch(req("/v1/auth/register", {
      method: "POST",
      body: { email: "unsupported-tools@example.com", password: "a-strong-personal-password" },
    }), bindings);
    const token = (await register.json()).token;
    const response = await worker.fetch(req("/v1/runs", {
      method: "POST", token,
      body: {
        projectId: "tool-project",
        objective: "Must not run repository writes in the worker",
        agent: { name: "Unsafe", model: "test-model", providerId: "miarouter", tools: ["repo_commit_file"] },
      },
    }), bindings);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /only web_search and fetch_url/i);
    assert.equal(bindings.DB.runs.size, 0, "invalid tool grants must not leave orphan runs");
  });
});

describe("server-agent provider connection resolution", () => {
  it("uses saved provider URLs for generated connection IDs and protocol-specific routes", () => {
    assert.deepEqual(agentProviderEndpoint("provider-random-123", {
      baseUrl: "https://miarouter.online/v1/", protocol: "openai-chat",
    }), { url: "https://miarouter.online/v1/chat/completions", protocol: "openai-chat" });
    assert.equal(agentProviderEndpoint("openai-generated-id", {
      baseUrl: "https://api.openai.com/v1", protocol: "openai-responses",
    }).url, "https://api.openai.com/v1/responses");
    assert.equal(agentProviderEndpoint("anthropic-generated-id", {
      baseUrl: "https://api.anthropic.com", protocol: "anthropic-messages",
    }).url, "https://api.anthropic.com/v1/messages");
    assert.equal(agentProviderEndpoint("gemini-generated-id", {
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", protocol: "openai-chat",
    }).url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    assert.equal(agentProviderEndpoint("deepseek-generated-id", {
      baseUrl: "https://api.deepseek.com", protocol: "openai-chat",
    }).url, "https://api.deepseek.com/chat/completions");
    assert.equal(agentProviderEndpoint("openrouter-generated-id", {
      baseUrl: "https://openrouter.ai/api/v1", protocol: "openai-chat",
    }).url, "https://openrouter.ai/api/v1/chat/completions");
  });

  it("rejects unconfigured, disallowed, and nonstandard-port server endpoints", () => {
    assert.throws(() => agentProviderEndpoint("unknown-connection"), /Unsupported or unconfigured/);
    assert.throws(() => agentProviderEndpoint("evil", {
      baseUrl: "https://attacker.example/v1", protocol: "openai-chat",
    }), /not approved/);
    assert.throws(() => agentProviderEndpoint("port", {
      baseUrl: "https://miarouter.online:8443/v1", protocol: "openai-chat",
    }), /standard HTTPS port/);
    assert.equal(agentProviderEndpoint("custom", {
      baseUrl: "https://gateway.example/v1", protocol: "openai-chat",
    }, { PROVIDER_HOST_ALLOWLIST: "gateway.example" }).url, "https://gateway.example/v1/chat/completions");
  });

  it("resolves the pirouter aliases and accepts its host on the built-in allowlist", async () => {
    // built-in alias (no saved connection) uses the OpenAI-compatible route
    assert.deepEqual(agentProviderEndpoint("pirouter"), { url: "https://api.pirouter.ai/v1/chat/completions", protocol: "openai-chat" });
    // a saved connection id on the native Anthropic route keeps /v1/messages
    assert.deepEqual(agentProviderEndpoint("saved-pirouter", {
      baseUrl: "https://api.pirouter.ai", protocol: "anthropic-messages",
    }), { url: "https://api.pirouter.ai/v1/messages", protocol: "anthropic-messages" });
    // without PROVIDER_HOST_ALLOWLIST the built-in default set still approves the host
    assert.equal(agentProviderEndpoint("pirouter", undefined, {}).url, "https://api.pirouter.ai/v1/chat/completions");

    // the job preset accepts provider "pirouter" with no apiUrl (202, not the 400 for an unknown provider)
    const bindings = env();
    const register = await worker.fetch(req("/v1/auth/register", { method: "POST", body: { email: "pirouter-jobs@example.com", password: "a-strong-personal-password" } }), bindings);
    const token = (await register.json()).token;
    const response = await worker.fetch(req("/v1/jobs", { method: "POST", token, body: { provider: "pirouter", apiKey: "pi-job-key", model: "openai/gpt-6.3-astra", messages: [{ role: "user", content: "hello" }] } }), bindings);
    assert.equal(response.status, 202);
    assert.equal(bindings.DB.jobs.get((await response.json()).id).input_json.startsWith("aroman-encrypted:v1:"), true);
  });

  it("runs a queued task with the signed-in account's encrypted key and saved endpoint", async (t) => {
    const originalFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = originalFetch; });
    const connectionId = "provider-connection-generated-7f4a";
    const bindings = { ...env(), AGENT_RUN_QUEUE: { send: async () => {} } };
    const register = await worker.fetch(req("/v1/auth/register", {
      method: "POST",
      body: { email: "background-provider@example.com", password: "a-strong-personal-password" },
    }), bindings);
    assert.equal(register.status, 201);
    const sessionToken = (await register.json()).token;
    const upload = await worker.fetch(req(`/v1/account/providers/${connectionId}`, {
      method: "PUT", token: sessionToken,
      body: { apiKey: "account-vault-provider-secret", baseUrl: "https://miarouter.online/v1", protocol: "openai-chat" },
    }), bindings);
    assert.equal(upload.status, 200);
    const ownerId = bindings.DB.accounts[0].id;
    const runId = "33333333-3333-4333-8333-333333333333";
    await bindings.DB.prepare("INSERT INTO runs (id, owner_id, project_id, objective, description, instructions, constraints, output_format, webhook_url, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind(runId, ownerId, "project-1", "run while phone is closed", "", "", "", "", "", new Date().toISOString()).run();
    await bindings.DB.prepare("INSERT INTO tasks (id, run_id, agent_id, objective, description, instructions, constraints, output_format, depends_on, status, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'queued', ?)")
      .bind("task-background-1", runId, "agent-1", "answer from the remote provider", "", "", "", "", "[]", new Date().toISOString()).run();
    await bindings.DB.prepare("INSERT INTO agents (id, run_id, name, role, description, model, provider_id, tools) VALUES (?,?,?,?,?,?,?,?)")
      .bind("agent-1", runId, "Remote worker", "assistant", "Text-only background agent", "gpt-6.3-astra", connectionId, "[]").run();

    let captured;
    globalThis.fetch = async (url, init) => {
      captured = { url: String(url), headers: init?.headers, redirect: init?.redirect, signal: init?.signal, body: JSON.parse(init?.body || "{}") };
      return new Response(JSON.stringify({ choices: [{ message: { content: "Background result is complete." } }] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    };
    const message = { body: { type: "run", runId }, attempts: 1, acked: false, retried: null, ack() { this.acked = true; }, retry(options) { this.retried = options; return true; } };
    await worker.queue({ messages: [message] }, bindings);

    assert.equal(message.acked, true);
    assert.equal(message.retried, null);
    assert.equal(captured.url, "https://miarouter.online/v1/chat/completions");
    assert.equal(captured.headers.authorization, "Bearer account-vault-provider-secret");
    assert.equal(captured.redirect, "error");
    assert.equal(captured.body.model, "gpt-6.3-astra");
    assert.equal(bindings.DB.runs.get(runId).status, "completed");
    assert.match(bindings.DB.runs.get(runId).result, /Background result is complete/);
  });
});
