import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const freePort = async () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    server.close((error) => error ? reject(error) : resolve(port));
  });
});
const encrypt = (value, key) => {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') };
};
const decrypt = (record, key) => {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8');
};

test('rotates existing snapshot encryption to an external key file without losing data', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aroman-key-rotation-'));
  const externalKeyFile = path.join(os.tmpdir(), `aroman-key-${randomUUID()}`);
  const oldKey = randomBytes(32), newKey = randomBytes(32), token = 'rotation-test-token-1234567890123456';
  const jobId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
  const accountId = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
  const providerKey = 'provider-secret-to-rotate';
  const workspaceSecret = 'workspace-secret-to-rotate';
  const jobPrompt = 'queued-prompt-to-rotate';
  const jobApiKey = 'queued-api-key-to-rotate';
  const job = {
    id: jobId, ownerId: accountId, status: 'queued', attempts: 0,
    createdAt: new Date().toISOString(), runAt: Date.now() + 60_000,
    input: {
      apiUrl: 'https://api.openai.com/v1/chat/completions', model: 'test', protocol: 'openai-chat', maxOutput: 10,
      apiKeyEncrypted: encrypt(jobApiKey, oldKey), messagesEncrypted: encrypt(JSON.stringify([{ role: 'user', content: jobPrompt }]), oldKey), headers: {},
    },
  };
  const account = {
    id: accountId, email: 'rotation@example.test', salt: 'salt', passwordHash: '0'.repeat(128), sessions: [],
    providers: { openai: { secret: encrypt(providerKey, oldKey), baseUrl: 'https://api.openai.com/v1', protocol: 'openai-chat' } },
    workspaceEncrypted: encrypt(JSON.stringify({ note: workspaceSecret }), oldKey), workspaceVersion: 1,
  };
  await writeFile(path.join(dir, 'encryption.key'), oldKey, { mode: 0o600 });
  await writeFile(path.join(dir, 'accounts.json'), JSON.stringify([account]), { mode: 0o600 });
  await writeFile(path.join(dir, 'jobs.json'), JSON.stringify([job]), { mode: 0o600 });
  await writeFile(externalKeyFile, newKey.toString('hex'), { mode: 0o600 });

  const port = await freePort();
  const child = spawn(process.execPath, ['apps/nexus/backend/server.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, AROMAN_BACKEND_TOKEN: token, AROMAN_ENCRYPTION_KEY_FILE: externalKeyFile },
    stdio: 'ignore',
  });
  t.after(async () => {
    if (child.exitCode === null) { child.kill('SIGTERM'); await new Promise((resolve) => child.once('exit', resolve)); }
    await rm(dir, { recursive: true, force: true });
    await rm(externalKeyFile, { force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {}
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, 'backend should start after completing the key rotation');

  await assert.rejects(readFile(path.join(dir, 'encryption.key')),{ code: 'ENOENT' }, 'the colocated legacy key is removed only after successful migration');
  const accounts = JSON.parse(await readFile(path.join(dir, 'accounts.json'), 'utf8'));
  assert.equal(decrypt(accounts[0].providers.openai.secret, newKey), providerKey);
  assert.deepEqual(JSON.parse(decrypt(accounts[0].workspaceEncrypted, newKey)), { note: workspaceSecret });
  const jobs = JSON.parse(await readFile(path.join(dir, 'jobs.json'), 'utf8'));
  assert.equal(decrypt(jobs[0].input.apiKeyEncrypted, newKey), jobApiKey);
  assert.equal(JSON.parse(decrypt(jobs[0].input.messagesEncrypted, newKey))[0].content, jobPrompt);
  assert.equal(JSON.stringify({ accounts, jobs }).includes(providerKey), false);
  assert.equal(JSON.stringify({ accounts, jobs }).includes(workspaceSecret), false);
  assert.equal(JSON.stringify({ accounts, jobs }).includes(jobPrompt), false);

  const response = await fetch(`${base}/v1/jobs/${jobId}`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'queued');
});
