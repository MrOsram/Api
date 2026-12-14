import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import net from 'node:net';
import http from 'node:http';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';

const freePort = async () => new Promise((resolve, reject) => {
  const server = net.createServer(); server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); server.on('error', reject);
});
const encryptFixture = (value, key) => {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
};
const decryptFixture = (record, key) => {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8');
};

test('provider chat relay: narrow allowlist, honest passthrough, CORS only for approved origins', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aroman-backend-relay-'));
  const port = await freePort(); const token = 'relay-test-token-12345678901234567890';
  const upstream = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const { url } = req;
      res.setHeader('content-type', 'application/json');
      if (url.endsWith('/models')) {
        res.end(JSON.stringify({ data: [{ id: 'relay-model', context_length: 128_000 }] }));
        return;
      }
      if (url.startsWith('/failures')) {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: { message: 'Upstream rejected the key', type: 'authentication_error' } }));
        return;
      }
      res.end(JSON.stringify({ relayed: true, method: req.method, url, body: raw ? JSON.parse(raw) : null, authorization: req.headers.authorization || null, xCustomAuth: req.headers['x-custom-auth'] || null, cacheControl: req.headers['cache-control'] || null }));
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;
  const child = spawn(process.execPath, ['apps/nexus/backend/server.mjs'], { cwd: process.cwd(), env: { ...process.env, NODE_ENV: 'test', PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, AROMAN_BACKEND_TOKEN: token, AROMAN_ALLOWED_ORIGINS: 'https://app.example.test', ALLOW_LOCAL_PROVIDER_URLS: 'true' }, stdio: 'ignore' });
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([once(child, 'exit').catch(() => {}), new Promise(r => setTimeout(r, 5000))]);
    upstream.close();
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 100)); }
  assert.equal(ready, true, 'server should become ready');
  const workspace = await (await fetch(`${base}/v1/anonymous/workspace`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  const anonymousAuth = { authorization: `Bearer ${workspace.token}`, 'content-type': 'application/json' };
  const upstreamUrl = `http://127.0.0.1:${upstreamPort}/v1`;
  const relay = (payload, opts = {}) => fetch(`${base}/v1/provider/chat`, {
    method: 'POST',
    headers: { ...(anonymousAuth.authorization ? { authorization: anonymousAuth.authorization } : {}), 'content-type': 'application/json', ...(opts.origin ? { origin: opts.origin } : {}) },
    body: JSON.stringify(payload),
  });

  const noSession = await fetch(`${base}/v1/provider/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-relay-canary', payload: { model: 'm' } }) });
  assert.equal(noSession.status, 401);

  const httpOpts = { origin: 'https://untrusted.example.test' };
  const ok = await relay({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-relay-canary', payload: { model: 'm', messages: [{ role: 'user', content: 'hello' }] } }, httpOpts);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(ok.headers.get('access-control-allow-origin'), null, 'unapproved origins get no CORS grant');
  const okBody = await ok.json();
  assert.equal(okBody.relayed, true);
  assert.equal(okBody.method, 'POST');
  assert.equal(okBody.url, '/v1/chat/completions');
  assert.equal(okBody.authorization, 'Bearer sk-relay-canary');
  assert.equal(okBody.body.model, 'm');

  const models = await relay({ method: 'GET', path: '/models', baseUrl: upstreamUrl, auth: 'x-api-key', apiKey: 'sk-relay-models-canary' });
  assert.equal(models.status, 200);
  assert.deepEqual(await models.json(), { data: [{ id: 'relay-model', context_length: 128_000 }] });

  const customHeader = await relay({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'custom-header', authHeader: 'x-custom-auth', apiKey: 'sk-custom-canary', payload: { model: 'm' } });
  assert.equal(customHeader.status, 200);
  assert.equal((await customHeader.json()).xCustomAuth, 'sk-custom-canary', 'custom auth scheme forwards the configured header name');

  const upstreamFailure = await relay({ method: 'POST', path: '/chat/completions', baseUrl: `http://127.0.0.1:${upstreamPort}/failures/v1`, auth: 'bearer', apiKey: 'sk-relay-canary', payload: { model: 'm' } });
  assert.equal(upstreamFailure.status, 401, 'upstream error statuses propagate to the caller');
  assert.match(JSON.stringify((await upstreamFailure.json()).error), /Upstream rejected the key/, 'the upstream error detail still reaches the caller');
  assert.equal((await relay({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-x', payload: { padding: 'x'.repeat(600_000) } })).status, 200, 'large context payloads are relayed, not rejected at 500 KB');

  const badPath = await relay({ method: 'POST', path: '/admin/secrets', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-x', payload: { model: 'm' } });
  assert.equal(badPath.status, 400);
  const badMethod = await relay({ method: 'DELETE', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-x', payload: { model: 'm' } });
  assert.equal(badMethod.status, 400);
  const getOnPostPath = await relay({ method: 'GET', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-x' });
  assert.equal(getOnPostPath.status, 400);
  const badHost = await relay({ method: 'POST', path: '/chat/completions', baseUrl: 'https://169.254.169.254/v1', auth: 'bearer', apiKey: 'sk-x', payload: { model: 'm' } });
  assert.equal(badHost.status, 400, 'private/link-local endpoints are rejected');
  const noKey = await relay({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', payload: { model: 'm' } });
  assert.equal(noKey.status, 400, 'missing API key is rejected');
  const disallowedScheme = await relay({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'basic', payload: { model: 'm' } });
  assert.equal(disallowedScheme.status, 400);

  const allowedCors = await relay({ method: 'POST', path: '/chat/completions', baseUrl: upstreamUrl, auth: 'bearer', apiKey: 'sk-relay-canary', payload: { model: 'm' } }, { origin: 'https://app.example.test' });
  assert.equal(allowedCors.headers.get('access-control-allow-origin'), 'https://app.example.test', 'approved origins get CORS grant');
});

test('job backend health, auth, input validation, queue submission and status', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aroman-backend-'));
  const legacyJob = { id: 'legacy-job-migration', status: 'queued', attempts: 0, createdAt: new Date().toISOString(), runAt: Date.now() + 60 * 60_000, input: { apiUrl: 'https://api.example.test/v1/chat/completions', apiKey: 'legacy-plaintext-job-secret', model: 'test-model', messages: [{ role: 'user', content: 'legacy test' }] } };
  const legacyResultJob = { id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', status: 'completed', attempts: 1, createdAt: new Date().toISOString(), runAt: Date.now(), result: { text: 'legacy result secret' }, input: { apiUrl: 'https://api.example.test/v1/chat/completions', model: 'test-model', messages: [{ role: 'user', content: 'legacy completed prompt' }] } };
  await writeFile(path.join(dir, 'jobs.json'), JSON.stringify([legacyJob, legacyResultJob]), { mode: 0o600 });
  const port = await freePort(); const token = 'test-token-12345678901234567890';
  const child = spawn(process.execPath, ['apps/nexus/backend/server.mjs'], { cwd: process.cwd(), env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, AROMAN_BACKEND_TOKEN: token, AROMAN_ALLOWED_ORIGINS: 'https://app.example.test', WORKER_CONCURRENCY: '1' }, stdio: 'ignore' });
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([once(child, 'exit').catch(() => {}), new Promise(r => setTimeout(r, 5000))]);
    await rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 100)); }
  assert.equal(ready, true, 'server should become ready');
  const duplicate = spawn(process.execPath, ['apps/nexus/backend/server.mjs'], { cwd: process.cwd(), env: { ...process.env, PORT: String(await freePort()), HOST: '127.0.0.1', DATA_DIR: dir, AROMAN_BACKEND_TOKEN: token }, stdio: 'ignore' });
  const [duplicateCode] = await once(duplicate, 'exit');
  assert.equal(duplicateCode, 1, 'a second process cannot open the same JSON data directory');
  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { ok: true, service: 'aroman-job-backend' });
  const allowedOrigin = await fetch(`${base}/health`, { headers: { origin: 'https://app.example.test' } });
  assert.equal(allowedOrigin.headers.get('access-control-allow-origin'), 'https://app.example.test');
  const deniedOrigin = await fetch(`${base}/health`, { headers: { origin: 'https://untrusted.example.test' } });
  assert.equal(deniedOrigin.headers.get('access-control-allow-origin'), null, 'unconfigured browser origins cannot read API responses');
  const migratedJobs = JSON.parse(await readFile(path.join(dir, 'jobs.json'), 'utf8'));
  assert.equal(migratedJobs[0].input.apiKey, undefined);
  assert.ok(migratedJobs[0].input.apiKeyEncrypted?.data);
  assert.equal(JSON.stringify(migratedJobs).includes('legacy-plaintext-job-secret'), false, 'legacy pending job credentials migrate to encrypted storage');
  assert.equal(JSON.stringify(migratedJobs).includes('legacy test'), false, 'legacy pending prompts migrate to encrypted storage');
  assert.ok(migratedJobs[1].resultEncrypted?.data);
  assert.equal(JSON.stringify(migratedJobs).includes('legacy result secret'), false, 'legacy results migrate to encrypted storage');
  const legacyResultResponse = await fetch(`${base}/v1/jobs/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa`, { headers: { authorization: `Bearer ${token}` } });
  assert.deepEqual((await legacyResultResponse.json()).result, { text: 'legacy result secret' }, 'encrypted legacy results are still returned to authorized callers');
  const purgeLegacy = await fetch(`${base}/v1/jobs/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  assert.equal((await purgeLegacy.json()).deleted, true, 'authorized callers can explicitly purge terminal job data');
  assert.equal((await fetch(`${base}/v1/jobs/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa`, { headers: { authorization: `Bearer ${token}` } })).status, 404);
  assert.equal((await fetch(`${base}/v1/jobs`)).status, 401);
  const mcpDenied = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(mcpDenied.status, 401);
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  assert.equal((await fetch(`${base}/v1/jobs`, { method: 'POST', headers, body: '{}' })).status, 400);
  const localEndpoint = await fetch(`${base}/v1/jobs`, { method: 'POST', headers, body: JSON.stringify({ apiUrl: 'http://127.0.0.1:8080/internal', apiKey: 'test-key', model: 'm', messages: [{ role: 'user', content: 'x' }] }) });
  assert.equal(localEndpoint.status, 400, 'production-style backend config rejects loopback provider URLs');
  const embeddedCredentials = await fetch(`${base}/v1/jobs`, { method: 'POST', headers, body: JSON.stringify({ apiUrl: 'https://user:password@provider.example/v1', apiKey: 'test-key', model: 'm', messages: [{ role: 'user', content: 'x' }] }) });
  assert.equal(embeddedCredentials.status, 400, 'provider URLs cannot embed credentials');

  // Anonymous visitors get backend-persisted, encrypted workspaces without accounts.
  const anonymousResponse = await fetch(`${base}/v1/anonymous/workspace`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(anonymousResponse.status, 201);
  const anonymous = await anonymousResponse.json();
  assert.ok(anonymous.token);
  const anonymousAuth = { authorization: `Bearer ${anonymous.token}`, 'content-type': 'application/json' };
  assert.equal((await fetch(`${base}/v1/workspace`, { headers: { 'content-type': 'application/json' } })).status, 401);
  assert.equal((await fetch(`${base}/v1/workspace`, { headers: anonymousAuth })).status, 200);
  assert.equal((await (await fetch(`${base}/v1/workspace`, { headers: anonymousAuth })).json()).workspace, null);
  assert.equal((await fetch(`${base}/v1/workspace`, { method: 'PUT', headers: anonymousAuth, body: JSON.stringify({ workspace: { guest: 'private anonymous project' }, version: 0 }) })).status, 200);
  assert.deepEqual((await (await fetch(`${base}/v1/workspace`, { headers: anonymousAuth })).json()).workspace, { guest: 'private anonymous project' });
  assert.equal((await fetch(`${base}/v1/workspace`, { method: 'PUT', headers: anonymousAuth, body: JSON.stringify({ workspace: { stale: true }, version: 0 }) })).status, 409);
  assert.equal((await fetch(`${base}/v1/account/providers`, { headers: anonymousAuth })).status, 401, 'anonymous workspace tokens cannot access account-only routes');
  const anonymousRecord = JSON.parse(await readFile(path.join(dir, 'anonymous-workspaces.json'), 'utf8'))[0];
  assert.notEqual(anonymousRecord.tokenHash, anonymous.token, 'only a hash of the anonymous bearer capability is persisted');
  assert.equal(JSON.stringify(anonymousRecord).includes('private anonymous project'), false, 'anonymous workspace data is encrypted at rest');

  // Every person owns an isolated account, workspace, and manually supplied key.
  const register = async (email) => fetch(`${base}/v1/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) });
  const firstResponse = await register('first@example.test');
  assert.equal(firstResponse.status, 201);
  const first = await firstResponse.json();
  const firstAuth = { authorization: `Bearer ${first.token}`, 'content-type': 'application/json' };
  const second = await (await register('second@example.test')).json();
  const secondAuth = { authorization: `Bearer ${second.token}`, 'content-type': 'application/json' };
  assert.notEqual(first.token, second.token);
  assert.equal((await fetch(`${base}/v1/auth/session`, { headers: firstAuth })).status, 200);
  assert.equal((await fetch(`${base}/v1/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'third@example.test', password: 'short' }) })).status, 400);
  const savedProvider = await fetch(`${base}/v1/account/providers/openai`, { method: 'PUT', headers: firstAuth, body: JSON.stringify({ apiKey: 'person-one-secret', baseUrl: 'https://api.openai.com/v1', protocol: 'openai-responses' }) });
  assert.equal(savedProvider.status, 200);
  const providerList = await (await fetch(`${base}/v1/account/providers`, { headers: firstAuth })).json();
  assert.equal(providerList.providers[0].keyHint, '••••cret');
  assert.equal(JSON.stringify(providerList).includes('person-one-secret'), false);
  assert.equal((await fetch(`${base}/v1/account/providers/openai/key`, { headers: secondAuth })).status, 404);
  assert.deepEqual((await (await fetch(`${base}/v1/account/providers`, { headers: secondAuth })).json()).providers, []);
  const revealedKey = await (await fetch(`${base}/v1/account/providers/openai/key`, { headers: firstAuth })).json();
  assert.equal(revealedKey.apiKey, 'person-one-secret');
  const preflight = await fetch(`${base}/v1/workspace`, { method: 'OPTIONS', headers: { origin: 'https://app.example.test', 'access-control-request-method': 'PUT' } });
  assert.match(preflight.headers.get('access-control-allow-methods') || '', /\bPUT\b/, 'cross-origin PUT (workspace/provider sync) must pass CORS preflight');
  assert.equal((await fetch(`${base}/v1/account/providers/tmp-provider`, { method: 'DELETE', headers: firstAuth })).status, 404, 'deleting an unknown provider reports 404');
  assert.equal((await fetch(`${base}/v1/account/providers/tmp-provider`, { method: 'PUT', headers: firstAuth, body: JSON.stringify({ apiKey: 'temporary-secret' }) })).status, 200);
  assert.equal((await fetch(`${base}/v1/account/providers/tmp-provider`, { method: 'DELETE', headers: firstAuth })).status, 200);
  assert.equal((await fetch(`${base}/v1/account/providers/tmp-provider/key`, { headers: firstAuth })).status, 404, 'deleted provider key is gone');
  const savedWorkspace = await fetch(`${base}/v1/workspace`, { method: 'PUT', headers: firstAuth, body: JSON.stringify({ workspace: { projects: ['my private project'] }, version: 0 }) });
  assert.equal(savedWorkspace.status, 200);
  assert.equal((await (await fetch(`${base}/v1/workspace`, { headers: firstAuth })).json()).workspace.projects[0], 'my private project');
  assert.equal((await (await fetch(`${base}/v1/workspace`, { headers: secondAuth })).json()).workspace, null);
  const accountStoreAfterWorkspace = await readFile(path.join(dir, 'accounts.json'), 'utf8');
  assert.equal(accountStoreAfterWorkspace.includes('my private project'), false, 'workspace data is encrypted at rest');
  assert.equal((await fetch(`${base}/v1/workspace`, { method: 'PUT', headers: firstAuth, body: JSON.stringify({ workspace: { stale: true }, version: 0 }) })).status, 409);
  const privateJobResponse = await fetch(`${base}/v1/jobs`, { method: 'POST', headers: firstAuth, body: JSON.stringify({ provider: 'coarena', apiKey: 'first-user-job-secret', model: 'claude.fable.5', messages: [{ role: 'user', content: 'queued-prompt-canary-271828' }] }) });
  assert.equal(privateJobResponse.status, 202);
  const privateJob = await privateJobResponse.json();
  const jobStore = await readFile(path.join(dir, 'jobs.json'), 'utf8');
  assert.equal(jobStore.includes('first-user-job-secret'), false, 'queued job API keys are encrypted at rest');
  assert.equal(jobStore.includes('queued-prompt-canary-271828'), false, 'queued prompts are encrypted at rest');
  const storedPrivateJob = JSON.parse(jobStore).find(j => j.id === privateJob.id);
  if (['queued', 'running'].includes(storedPrivateJob?.status)) assert.ok(storedPrivateJob.input.apiKeyEncrypted?.data);
  assert.equal(storedPrivateJob?.input?.apiKey, undefined);
  const firstJobs = await (await fetch(`${base}/v1/jobs`, { headers: firstAuth })).json();
  const secondJobs = await (await fetch(`${base}/v1/jobs`, { headers: secondAuth })).json();
  assert.equal(firstJobs.jobs.some(j => j.id === privateJob.id), true);
  assert.equal(secondJobs.jobs.some(j => j.id === privateJob.id), false);
  assert.equal((await fetch(`${base}/v1/jobs/${privateJob.id}`, { headers: secondAuth })).status, 404);
  const persistedAccounts = await (await import('node:fs/promises')).readFile(path.join(dir, 'accounts.json'), 'utf8');
  assert.equal(persistedAccounts.includes('person-one-secret'), false, 'API keys must be encrypted at rest');
  assert.equal((await fetch(`${base}/v1/auth/session`, { method: 'DELETE', headers: firstAuth })).status, 200);
  assert.equal((await fetch(`${base}/v1/workspace`, { headers: firstAuth })).status, 401);
  const listedTools = await fetch(`${base}/mcp`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) });
  const mcp = await listedTools.json();
  assert.ok(mcp.result.tools.some(tool => tool.name === 'video_transcribe'));
  assert.ok(mcp.result.tools.some(tool => tool.name === 'video_trim'));
  const blockedDownload = await fetch(`${base}/mcp`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'video_download', arguments: { url: 'https://127.0.0.1/internal' } } }) });
  const blocked = await blockedDownload.json();
  assert.equal(blocked.result.isError, true, 'private and local download targets must be blocked');
  const accepted = await fetch(`${base}/v1/jobs`, { method: 'POST', headers, body: JSON.stringify({ provider: 'coarena', apiKey: 'secret-key', model: 'claude.fable.5', messages: [{ role: 'user', content: 'hello' }] }) });
  assert.equal(accepted.status, 202);
  const { id } = await accepted.json(); assert.ok(id);
  const jobResponse = await fetch(`${base}/v1/jobs/${id}`, { headers: { authorization: `Bearer ${token}` } });
  const job = await jobResponse.json();
  assert.ok(['queued', 'running', 'failed', 'cancelled'].includes(job.status));
  assert.equal('input' in job, false, 'secret inputs must never be returned');
  const listed = await fetch(`${base}/v1/jobs`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await listed.json()).jobs.some(j => j.id === id), true);
});
