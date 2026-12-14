import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import net from 'node:net';

const freePort = async () => new Promise((resolve, reject) => {
  const server = net.createServer(); server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); server.on('error', reject);
});

test('job backend health, auth, input validation, queue submission and status', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aroman-backend-'));
  const port = await freePort(); const token = 'test-token-12345678901234567890';
  const child = spawn(process.execPath, ['apps/nexus/backend/server.mjs'], { cwd: process.cwd(), env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, AROMAN_BACKEND_TOKEN: token, WORKER_CONCURRENCY: '1' }, stdio: 'ignore' });
  t.after(async () => { child.kill('SIGTERM'); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 100)); }
  assert.equal(ready, true, 'server should become ready');
  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { ok: true, service: 'aroman-job-backend' });
  assert.equal((await fetch(`${base}/v1/jobs`)).status, 401);
  const mcpDenied = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(mcpDenied.status, 401);
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  assert.equal((await fetch(`${base}/v1/jobs`, { method: 'POST', headers, body: '{}' })).status, 400);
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
