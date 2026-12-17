import http from 'node:http';
import { unlinkSync } from 'node:fs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { handleMcp } from './video-tools.mjs';
import { AccountStore, accountError } from './accounts.mjs';
import { resolveProviderEndpoint, requestProvider, providerErrorMessage } from './provider-network.mjs';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const STORE = path.join(DATA_DIR, 'jobs.json');
const TOKEN = process.env.AROMAN_BACKEND_TOKEN;
const ALLOWED_ORIGINS = (process.env.AROMAN_ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
// No artificial context/message size limit: 64 MiB is only a transport safeguard.
const MAX_BODY = 64 * 1024 * 1024;
// Bound queued and running work by default; set MAX_JOBS=0 only when external admission controls exist.
const maxJobsSetting = process.env.MAX_JOBS?.trim();
const configuredMaxJobs = maxJobsSetting ? Number(maxJobsSetting) : 1000;
const MAX_JOBS = Number.isFinite(configuredMaxJobs) && configuredMaxJobs >= 0 ? configuredMaxJobs : 1000;
const WORKER_CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY || 4));
const ALLOW_LOCAL_PROVIDER_URLS = process.env.ALLOW_LOCAL_PROVIDER_URLS === 'true' && process.env.NODE_ENV !== 'production';
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';
const JOB_RETENTION_MS = Math.max(0, Number(process.env.JOB_RETENTION_HOURS ?? 168) || 0) * 3_600_000;
let activeWorkers = 0;
const RETRY_MS = 5000;
let jobs = [];
let writing = Promise.resolve();

// ---------- agent runs (server-side execution) ----------
const RUNS_STORE = path.join(DATA_DIR, 'runs.json');
let runs = [];
let runsWriting = Promise.resolve();
const RUN_QUEUE = [];
let runWorkerActive = false;

// ---------- server configuration ----------
const SERVER_CONFIG_FILE = path.join(DATA_DIR, 'server-config.json');
let serverConfig = {};
let serverConfigWriting = Promise.resolve();

async function loadServerConfig() {
  try { serverConfig = JSON.parse(await readFile(SERVER_CONFIG_FILE, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function persistServerConfig() {
  serverConfigWriting = serverConfigWriting.catch(() => {}).then(async () => {
    const writeSecure = async (file, value) => {
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
      await rename(temp, file);
    };
    await writeSecure(SERVER_CONFIG_FILE, serverConfig);
  });
  return serverConfigWriting;
}

async function loadRuns() {
  try { runs = JSON.parse(await readFile(RUNS_STORE, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!Array.isArray(runs)) throw new Error('Invalid runs store: expected an array.');
}

function persistRuns() {
  runsWriting = runsWriting.catch(() => {}).then(async () => {
    const writeSecure = async (file, value) => {
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
      await rename(temp, file);
    };
    await writeSecure(RUNS_STORE, runs);
  });
  return runsWriting;
}

// Provider endpoints for server-side API calls
const SERVER_PROVIDERS = {
  miarouter: { apiUrl: 'https://miarouter.online/v1/chat/completions', protocol: 'openai-chat', modelStyle: 'dash' },
  coarena: { apiUrl: 'https://coarena.ai/api/v1/chat/completions', protocol: 'openai-chat', modelStyle: 'dash' },
  'coarena-anthropic': { apiUrl: 'https://coarena.ai/api/v1/messages', protocol: 'anthropic-messages', modelStyle: 'dash' },
  pirouter: { apiUrl: 'https://api.pirouter.ai/v1/chat/completions', protocol: 'openai-chat' },
};

// Simple agent execution on server
async function serverCallModel(providerId, apiKey, model, messages, maxOutput) {
  const preset = SERVER_PROVIDERS[providerId];
  if (!preset) throw new Error(`Unknown provider: ${providerId}`);
  
  let endpoint;
  try { endpoint = await resolveProviderEndpoint(preset.apiUrl, { allowLocal: ALLOW_LOCAL_PROVIDER_URLS }); }
  catch (error) { throw new Error(error.message); }
  
  const headers = { 'content-type': 'application/json' };
  headers.authorization = `Bearer ${apiKey}`;
  
  const payload = {
    model,
    messages,
    ...(maxOutput > 0 ? { max_tokens: maxOutput } : {}),
  };
  
  const response = await requestProvider(endpoint, { headers, body: JSON.stringify(payload), timeoutMs: 120_000 });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(providerErrorMessage(response));
  }
  
  let result;
  try { result = JSON.parse(response.text); }
  catch {
    // A 2xx body that is not JSON (an HTML interstitial from a gateway, a
    // truncated stream) must not become an empty answer: the task fails with a
    // message that names the status instead of a bare "Unexpected token".
    throw Object.assign(new Error(`Provider returned HTTP ${response.status} with a non-JSON body. The gateway may be serving an error or login page; check its status or switch providers.`), { retryable: !(response.status >= 200 && response.status < 300) });
  }
  return {
    text: result.choices?.[0]?.message?.content || '',
    usage: {
      input: result.usage?.prompt_tokens || 0,
      output: result.usage?.completion_tokens || 0,
    },
  };
}

async function executeTask(task, agents, projectId, providerKeys) {
  const agent = agents[task.agentId];
  if (!agent) throw new Error(`Agent not found: ${task.agentId}`);
  
  // Get provider info from agent
  const providerId = agent.providerId || 'miarouter';
  const apiKey = providerKeys[providerId];
  if (!apiKey) throw new Error(`No API key for provider: ${providerId}`);
  
  // Build system prompt for the agent
  const systemPrompt = `You are ${agent.name}, a ${agent.role || 'helpful assistant'}.\n\n${agent.description || ''}\n\n${task.objective || ''}\n\n${task.instructions || ''}\n\n${task.constraints ? 'Constraints: ' + task.constraints : ''}\n\nOutput format: ${task.outputFormat || 'Provide a clear, concise response.'}`;
  
  // Call the model with retry logic
  const maxRetries = task.retries ?? 2;
  let lastError = null;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await serverCallModel(
        providerId,
        apiKey,
        agent.model || 'gpt-4o',
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: task.objective || task.description || 'Execute this task.' },
        ]
      );
      
      return {
        taskId: task.id,
        agentId: task.agentId,
        result: result.text,
        summary: result.text,
        decision: 'approved',
        usage: result.usage,
        completedAt: new Date().toISOString(),
        attempts: attempt + 1,
      };
    } catch (err) {
      lastError = err;
      // Don't retry on auth errors or client errors
      if (err.message.includes('401') || err.message.includes('403') || err.message.includes('Invalid token')) {
        throw err; // Don't retry auth errors
      }
      if (attempt < maxRetries) {
        // Wait before retry (exponential backoff)
        await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
      }
    }
  }
  
  // All retries exhausted
  throw lastError || new Error('Task execution failed after all retries');
}

async function executeRun(runningRun) {
  runningRun.status = 'running';
  runningRun.startedAt = new Date().toISOString();
  runningRun.events = runningRun.events || [];
  runningRun.tasks = runningRun.tasks || {};
  
  try {
    await persistRuns();
    
    // Get provider keys for this run from server config or environment
    const providerKeys = {
      miarouter: serverConfig.miarouterApiKey || process.env.MIAROUTER_API_KEY || '',
      coarena: serverConfig.coarenaApiKey || process.env.COARENA_API_KEY || '',
      pirouter: serverConfig.pirouterApiKey || process.env.PIROUTER_API_KEY || '',
    };
    
    if (!providerKeys.miarouter && !providerKeys.coarena && !providerKeys.pirouter) {
      throw new Error('No provider API keys configured on server. Use POST /v1/server/config to set miarouterApiKey, coarenaApiKey or pirouterApiKey, or set environment variables.');
    }
    
    // Build agent lookup from run data
    const agents = runningRun.agents || {};
    if (!agents['agent-1'] && runningRun.agents?.['agent-1']) {
      agents['agent-1'] = runningRun.agents['agent-1'];
    }
    
    // Ensure at least one default agent
    if (!Object.keys(agents).length) {
      agents['agent-1'] = {
        id: 'agent-1',
        name: runningRun.agentName || 'Server Agent',
        role: runningRun.agentRole || 'autonomous agent',
        description: runningRun.agentDescription || 'Executes tasks on the server',
        model: runningRun.agentModel || 'gpt-4o',
        providerId: runningRun.agentProviderId || 'miarouter',
        tools: [],
      };
    }
    
    // Get all tasks
    const allTasks = Object.values(runningRun.tasks).filter(t => t.status === 'queued');
    if (allTasks.length === 0) {
      runningRun.status = 'completed';
      runningRun.completedAt = new Date().toISOString();
      runningRun.result = { ok: true, summary: 'No tasks to execute.' };
      await persistRuns();
      return;
    }
    
    // Build dependency graph
    const taskMap = new Map();
    allTasks.forEach(t => taskMap.set(t.id, t));
    
    // Calculate dependencies for each task
    const getDependencies = (taskId) => {
      const task = taskMap.get(taskId);
      if (!task || !task.dependsOn) return [];
      return task.dependsOn.filter(dep => taskMap.has(dep));
    };
    
    const getDependents = (taskId) => {
      return allTasks.filter(t => t.dependsOn && t.dependsOn.includes(taskId));
    };
    
    // Execute tasks with dependency management
    const completedTasks = new Map();
    const failedTasks = new Map();
    const inProgress = new Set();
    
    const executeTaskWithDeps = async (taskId) => {
      if (inProgress.has(taskId)) return;
      if (completedTasks.has(taskId) || failedTasks.has(taskId)) return;
      
      const deps = getDependencies(taskId);
      // Wait for all dependencies to complete
      for (const depId of deps) {
        if (completedTasks.has(depId)) continue;
        if (failedTasks.has(depId)) {
          // Skip this task if a dependency failed
          runningRun.tasks[taskId] = { 
            ...runningRun.tasks[taskId], 
            status: 'skipped', 
            skippedReason: `Dependency ${depId} failed` 
          };
          runningRun.events.push({ ts: Date.now(), type: 'task_skipped', text: `Task skipped: ${taskId} (dependency ${depId} failed)`, taskId: taskId });
          failedTasks.set(taskId, 'skipped');
          await persistRuns();
          return;
        }
        await new Promise(resolve => {
          const check = () => {
            if (completedTasks.has(depId) || failedTasks.has(depId)) resolve();
            else setTimeout(check, 100);
          };
          check();
        });
      }
      
      if (failedTasks.has(taskId)) return;
      if (completedTasks.has(taskId)) return;
      
      inProgress.add(taskId);
      runningRun.tasks[taskId] = { ...runningRun.tasks[taskId], status: 'running' };
      runningRun.events.push({ ts: Date.now(), type: 'task_start', text: `Starting task: ${taskId}`, taskId: taskId });
      await persistRuns();
      
      try {
        const task = taskMap.get(taskId);
        const agent = agents[task.agentId] || agents['agent-1'];
        
        const result = await executeTask(task, agents, runningRun.projectId, providerKeys);
        runningRun.tasks[taskId] = { 
          ...runningRun.tasks[taskId], 
          status: 'completed', 
          result: result 
        };
        completedTasks.set(taskId, result);
        runningRun.events.push({ ts: Date.now(), type: 'task_complete', text: `Task completed: ${taskId}`, taskId: taskId });
      } catch (err) {
        runningRun.tasks[taskId] = { 
          ...runningRun.tasks[taskId], 
          status: 'failed', 
          error: err.message 
        };
        failedTasks.set(taskId, err.message);
        runningRun.events.push({ ts: Date.now(), type: 'task_failed', text: `Task failed: ${taskId} - ${err.message}`, taskId: taskId });
      }
      
      inProgress.delete(taskId);
      await persistRuns();
      
      // Trigger execution of dependent tasks
      const dependents = getDependents(taskId);
      for (const dep of dependents) {
        if (!completedTasks.has(dep.id) && !failedTasks.has(dep.id) && !inProgress.has(dep.id)) {
          await executeTaskWithDeps(dep.id);
        }
      }
    };
    
    // Start execution of tasks with no dependencies
    const tasksWithNoDeps = allTasks.filter(t => !getDependencies(t.id).length);
    const promises = tasksWithNoDeps.map(t => executeTaskWithDeps(t.id));
    await Promise.allSettled(promises);
    
    // Wait for all in-progress tasks to complete
    while (inProgress.size > 0) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    // Generate final result
    const completedResults = Array.from(completedTasks.values());
    const failedCount = failedTasks.size;
    const completedCount = completedTasks.size;
    const totalCount = allTasks.length;
    
    let finalText = '';
    if (completedResults.length > 0) {
      finalText = completedResults.map(r => r.summary).join('\n\n');
    } else if (failedCount > 0) {
      finalText = `Execution completed with ${failedCount} failure(s).`;
    } else {
      finalText = 'No results generated.';
    }
    
    runningRun.status = failedCount === 0 && completedCount > 0 ? 'completed' : 
                        completedCount > 0 ? 'partial' : 'failed';
    runningRun.completedAt = new Date().toISOString();
    runningRun.result = {
      ok: completedCount > 0,
      summary: finalText,
      taskResults: completedResults,
      stats: {
        total: totalCount,
        completed: completedCount,
        failed: failedCount,
        skipped: allTasks.length - completedCount - failedCount,
      },
    };
    
    runningRun.events.push({ ts: Date.now(), type: 'run_complete', text: `Run completed: ${completedCount}/${totalCount} tasks succeeded`, taskId: undefined });
    
    // Send webhook notification if configured
    if (runningRun.webhookUrl) {
      try {
        const webhookPayload = {
          runId: runningRun.id,
          status: runningRun.status,
          result: runningRun.result,
          completedAt: runningRun.completedAt,
        };
        await fetch(runningRun.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(webhookPayload),
        }).catch(() => {
          runningRun.events.push({ ts: Date.now(), type: 'webhook_failed', text: 'Failed to send webhook notification' });
        });
      } catch (err) {
        runningRun.events.push({ ts: Date.now(), type: 'webhook_error', text: err.message });
      }
    }
    
  } catch (err) {
    runningRun.status = 'failed';
    runningRun.error = err.message;
    runningRun.completedAt = new Date().toISOString();
    runningRun.events.push({ ts: Date.now(), type: 'run_failed', text: err.message });
    
    // Send webhook notification for failures too
    if (runningRun.webhookUrl) {
      try {
        await fetch(runningRun.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            runId: runningRun.id,
            status: 'failed',
            error: err.message,
            completedAt: runningRun.completedAt,
          }),
        }).catch(() => {});
      } catch (e) { /* ignore webhook errors */ }
    }
  }
  
  try { await persistRuns(); } catch (err) { console.error('Unable to persist completed run:', err); }
}

// Background worker to process run queue
async function processRunQueue() {
  if (runWorkerActive) return;
  runWorkerActive = true;
  
  try {
    while (RUN_QUEUE.length > 0) {
      const runId = RUN_QUEUE.shift();
      const run = runs.find(r => r.id === runId);
      if (run && run.status === 'queued') {
        await executeRun(run);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  } finally {
    runWorkerActive = false;
  }
}

function queueRun(runId) {
  RUN_QUEUE.push(runId);
  processRunQueue();
}

if (!TOKEN || TOKEN.length < 24) {
  console.error('Set AROMAN_BACKEND_TOKEN to a random secret of at least 24 characters.');
  process.exit(1);
}

await mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
const instanceLockPath = path.join(DATA_DIR, '.aroman-backend.lock');
let instanceLock;
try {
  try { instanceLock = await open(instanceLockPath, 'wx', 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // Recover from a stale lock left by a crashed/killed process (SIGKILL, power loss).
    let holder = 0;
    try { holder = Number(JSON.parse(await readFile(instanceLockPath, 'utf8')).pid) || 0; } catch {}
    let alive = true;
    if (holder > 0) { try { process.kill(holder, 0); } catch (e) { alive = e.code === 'EPERM'; } } else alive = false;
    if (alive && holder !== process.pid) throw error;
    await unlink(instanceLockPath).catch(() => {});
    instanceLock = await open(instanceLockPath, 'wx', 0o600);
  }
  await instanceLock.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
} catch (error) {
  if (error.code === 'EEXIST') throw new Error(`DATA_DIR is already locked by another backend process (or a stale lock). Verify no process is using this directory, then remove ${instanceLockPath} before restarting.`);
  throw error;
}
process.on('exit', () => { try { unlinkSync(instanceLockPath); } catch {} });
const accounts = await new AccountStore(DATA_DIR).init();
try { jobs = JSON.parse(await readFile(STORE, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
if (!Array.isArray(jobs)) throw new Error('Invalid job store: expected an array.');
await loadRuns();
await loadServerConfig();
let migrateJobStore = false;
for (const job of jobs) {
  if (job.status === 'running') { job.status = 'queued'; job.runAt = Date.now(); migrateJobStore = true; }
  if (job.input?.apiKey) {
    if (['queued', 'running'].includes(job.status)) job.input.apiKeyEncrypted = accounts.encrypt(job.input.apiKey);
    delete job.input.apiKey;
    migrateJobStore = true;
  }
  if (job.input?.apiKeyEncrypted) {
    if (accounts.hasPreviousKey) {
      const encrypted = accounts.reencryptIfOld(job.input.apiKeyEncrypted);
      if (encrypted !== job.input.apiKeyEncrypted) { job.input.apiKeyEncrypted = encrypted; migrateJobStore = true; }
    } else accounts.decrypt(job.input.apiKeyEncrypted);
  }
  if (Array.isArray(job.input?.messages)) {
    job.input.messagesEncrypted = accounts.encrypt(JSON.stringify(job.input.messages));
    delete job.input.messages;
    migrateJobStore = true;
  }
  if (job.input?.messagesEncrypted) {
    if (accounts.hasPreviousKey) {
      const encrypted = accounts.reencryptIfOld(job.input.messagesEncrypted);
      if (encrypted !== job.input.messagesEncrypted) { job.input.messagesEncrypted = encrypted; migrateJobStore = true; }
    } else accounts.decrypt(job.input.messagesEncrypted);
  }
  if (Object.hasOwn(job, 'result')) {
    job.resultEncrypted = accounts.encrypt(JSON.stringify(job.result));
    delete job.result;
    migrateJobStore = true;
  }
  if (job.resultEncrypted) {
    if (accounts.hasPreviousKey) {
      const encrypted = accounts.reencryptIfOld(job.resultEncrypted);
      if (encrypted !== job.resultEncrypted) { job.resultEncrypted = encrypted; migrateJobStore = true; }
    } else accounts.decrypt(job.resultEncrypted);
  }
  if (!['queued', 'running'].includes(job.status) && job.input?.apiKeyEncrypted) {
    delete job.input.apiKeyEncrypted;
    migrateJobStore = true;
  }
}
const persist = () => {
  writing = writing.catch(() => {}).then(async () => {
    const tmp = `${STORE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(jobs), { mode: 0o600 });
    await rename(tmp, STORE);
  });
  return writing;
};
if (migrateJobStore) await persist();
if (accounts.hasPreviousKey) await accounts.finishKeyRotation();
const safeEqual = (a, b) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const send = (res, status, payload, origin) => {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.includes(origin)) headers['access-control-allow-origin'] = origin;
  res.writeHead(status, headers);
  res.end(status === 204 ? '' : JSON.stringify(payload));
};
async function body(req, maxBytes = MAX_BODY) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected a JSON object.');
    return parsed;
  } catch { throw Object.assign(new Error('Invalid JSON object.'), { status: 400 }); }
}
function providerHeaders(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const headers = {};
  for (const [name, value] of Object.entries(input)) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]{1,80}$/i.test(name) || typeof value !== 'string' || value.length > 4096) continue;
    if (['authorization', 'x-api-key', 'host', 'cookie', 'set-cookie', 'content-length', 'connection'].includes(name.toLowerCase())) continue;
    headers[name] = value;
  }
  return headers;
}
const RELAY_PATHS = new Set(['/chat/completions', '/responses', '/v1/messages', '/models']);
const RELAY_ALLOWED_METHODS = new Set(['POST', 'GET']);
const RELAY_AUTH_SCHEMES = new Set(['bearer', 'x-api-key', 'custom-header', 'none']);
const RELAY_MAX_PAYLOAD_BYTES = 60 * 1024 * 1024;

/** Narrow provider relay: forwards the exact provider request a browser could
 *  not send itself (CORS-blocked provider) to the allowlisted provider. Not a
 *  generic fetch proxy: known provider paths, HTTPS public hosts, bounded
 *  payload, bounded auth scheme. Mirrors the Cloudflare worker's relay. */
async function handleProviderChatRelay(req, res) {
  const input = await body(req);
  const method = input.method === undefined ? 'POST' : input.method;
  if (!RELAY_ALLOWED_METHODS.has(method)) throw Object.assign(new Error('Unsupported relay method.'), { status: 400 });
  const path = typeof input.path === 'string' ? input.path : '';
  if (!RELAY_PATHS.has(path)) throw Object.assign(new Error('Provider path is not allowed.'), { status: 400 });
  if (method === 'GET' && path !== '/models') throw Object.assign(new Error('Provider path is not allowed for GET.'), { status: 400 });
  const auth = typeof input.auth === 'string' ? input.auth : 'none';
  if (!RELAY_AUTH_SCHEMES.has(auth)) throw Object.assign(new Error('Unsupported auth scheme.'), { status: 400 });
  if (typeof input.baseUrl !== 'string') throw Object.assign(new Error('Expected baseUrl.'), { status: 400 });
  const baseUrl = input.baseUrl.replace(/\/+$/, '') + path;
  let target;
  try { target = await resolveProviderEndpoint(baseUrl, { allowLocal: ALLOW_LOCAL_PROVIDER_URLS }); }
  catch (error) { throw Object.assign(new Error(error.message), { status: 400 }); }
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey : '';
  if (apiKey.length > 4096) throw Object.assign(new Error('Invalid API key.'), { status: 400 });
  if (auth !== 'none' && !apiKey.trim()) throw Object.assign(new Error('Missing API key.'), { status: 400 });
  const headers = { 'content-type': 'application/json', ...providerHeaders(input.headers) };
  if (auth === 'bearer') headers.authorization = `Bearer ${apiKey}`;
  else if (auth === 'x-api-key') headers['x-api-key'] = apiKey;
  else if (auth === 'custom-header') {
    const name = typeof input.authHeader === 'string' ? input.authHeader : '';
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]{1,80}$/i.test(name) || ['authorization', 'x-api-key', 'host', 'cookie', 'set-cookie', 'content-length', 'connection'].includes(name.toLowerCase())) {
      throw Object.assign(new Error('Invalid custom auth header name.'), { status: 400 });
    }
    headers[name] = apiKey;
  }
  let payload;
  if (method === 'POST') {
    if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) throw Object.assign(new Error('Expected a JSON object payload.'), { status: 400 });
    payload = JSON.stringify(input.payload);
    if (Buffer.byteLength(payload) > RELAY_MAX_PAYLOAD_BYTES) throw Object.assign(new Error('Relay payload is too large.'), { status: 413 });
  }
  const response = await requestProvider(target, { method, headers, body: method === 'POST' ? payload : undefined, timeoutMs: 120_000 });
  const origin = req.headers.origin;
  const corsHeaders = { 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'POST,OPTIONS', vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.includes(origin)) corsHeaders['access-control-allow-origin'] = origin;
  res.writeHead(response.status, { 'content-type': response.headers?.['content-type'] || 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...corsHeaders });
  res.end(response.text);
}

const worker = async (job) => {
  const { apiUrl, model, protocol = 'openai-chat', maxOutput } = job.input;
  const messages = JSON.parse(accounts.decrypt(job.input.messagesEncrypted));
  const apiKey = accounts.decrypt(job.input.apiKeyEncrypted);
  const headers = { 'content-type': 'application/json', ...providerHeaders(job.input.headers) };
  let payload;
  if (protocol === 'anthropic-messages') {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] ||= '2023-06-01';
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
    payload = { model, max_tokens: maxOutput > 0 ? maxOutput : 4096, messages: messages.filter(m => m.role !== 'system'), ...(system ? { system } : {}) };
  } else {
    headers.authorization = `Bearer ${apiKey}`;
    payload = protocol === 'openai-responses'
      ? { model, input: messages.filter(m => m.role !== 'system'), ...(messages.some(m => m.role === 'system') ? { instructions: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n') } : {}), ...(maxOutput > 0 ? { max_output_tokens: maxOutput } : {}) }
      : { model, messages, ...(maxOutput > 0 ? { max_tokens: maxOutput } : {}) };
  }
  const target = await resolveProviderEndpoint(apiUrl, { allowLocal: ALLOW_LOCAL_PROVIDER_URLS });
  const response = await requestProvider(target, { headers, body: JSON.stringify(payload), timeoutMs: 120_000 });
  if (response.status < 200 || response.status >= 300) {
    const error = new Error(providerErrorMessage(response));
    error.status = response.status;
    // A provider 401/400/404 will not succeed on a timer: retrying only burns
    // queue capacity. 408/409/429 and 5xx (the gateway 503s) are retried.
    error.retryable = !(response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status));
    throw error;
  }
  return JSON.parse(response.text);
};
async function execute(job) {
  job.status = 'running'; job.startedAt = new Date().toISOString(); job.attempts++;
  try {
    await persist();
    const result = await worker(job);
    job.status = 'completed'; job.resultEncrypted = accounts.encrypt(JSON.stringify(result)); job.completedAt = new Date().toISOString();
  } catch (err) {
    job.error = String(err.message || err);
    if (job.attempts < 3 && !job.cancelRequested && err.retryable !== false) { job.status = 'queued'; job.runAt = Date.now() + RETRY_MS * job.attempts; }
    else job.status = job.cancelRequested ? 'cancelled' : 'failed';
  }
  if (['completed', 'failed', 'cancelled'].includes(job.status) && job.input?.apiKeyEncrypted) delete job.input.apiKeyEncrypted;
  try { await persist(); } catch (err) { console.error('Unable to persist completed job:', err); }
}
function publicJob(job) {
  const { input, ownerId, result, resultEncrypted, ...visible } = job;
  if (resultEncrypted) visible.result = JSON.parse(accounts.decrypt(resultEncrypted));
  else if (result !== undefined) visible.result = result;
  return visible;
}
async function runQueue() {
  while (activeWorkers < WORKER_CONCURRENCY) {
    const job = jobs.find(j => j.status === 'queued' && j.runAt <= Date.now());
    if (!job) return;
    activeWorkers++;
    execute(job).catch(err => console.error('Worker error:', err)).finally(() => { activeWorkers--; });
  }
}
const pruneJobs = () => {
  if (!JOB_RETENTION_MS) return;
  const cutoff = Date.now() - JOB_RETENTION_MS;
  const kept = jobs.filter(j => ['queued', 'running'].includes(j.status) || Date.parse(j.completedAt || j.startedAt || j.createdAt) > cutoff);
  if (kept.length !== jobs.length) { jobs = kept; persist().catch(e => console.error('Unable to persist job pruning:', e)); }
};
pruneJobs();
setInterval(pruneJobs, 3_600_000).unref();
setInterval(() => runQueue().catch(e => console.error('Queue error:', e)), 250).unref();

const authAttempts = new Map();
setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [ip, attempts] of authAttempts) {
    const current = attempts.filter((at) => at > cutoff);
    if (current.length) authAttempts.set(ip, current);
    else authAttempts.delete(ip);
  }
}, 60_000).unref();
const server = http.createServer(async (req, res) => {
  const reply = (status, payload) => send(res, status, payload, req.headers.origin);
  if (req.method === 'OPTIONS') return reply(204, {});
  if (req.url === '/health' && req.method === 'GET') return reply(200, { ok: true, service: 'aroman-job-backend' });
  const accountToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const requestUrl = new URL(req.url, 'http://backend');
  const authRoute = requestUrl.pathname === '/v1/auth/register' || requestUrl.pathname === '/v1/auth/login';
  if (authRoute && req.method === 'POST') {
    const forwarded = TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
    const ip = forwarded || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const attempts = (authAttempts.get(ip) || []).filter((at) => at > now - 60_000);
    if (attempts.length >= 20) return reply(429, { error: 'Too many sign-in attempts. Try again in a minute.' });
    attempts.push(now); authAttempts.set(ip, attempts);
    try {
      const input = await body(req);
      const isRegister = requestUrl.pathname.endsWith('/register');
      const result = isRegister ? await accounts.register(input.email, input.password) : await accounts.login(input.email, input.password);
      return reply(isRegister ? 201 : 200, result);
    } catch (error) { return reply(error.status || 500, accountError(error)); }
  }
  if (requestUrl.pathname === '/v1/anonymous/workspace' && req.method === 'POST') {
    const forwarded = TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
    const ip = forwarded || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const attempts = (authAttempts.get(ip) || []).filter((at) => at > now - 60_000);
    if (attempts.length >= 20) return reply(429, { error: 'Too many workspace requests. Try again in a minute.' });
    attempts.push(now); authAttempts.set(ip, attempts);
    const result = accounts.createAnonymousWorkspace();
    try { await accounts.persist(); return reply(201, result); }
    catch (error) { return reply(error.status || 500, accountError(error)); }
  }
  if (requestUrl.pathname === '/v1/workspace') {
    const account = accounts.authenticate(accountToken);
    const anonymous = account ? null : accounts.authenticateAnonymous(accountToken);
    if (!account && !anonymous) return reply(401, { error: 'Workspace session is invalid. Start a new anonymous workspace or sign in.' });
    try {
      if (req.method === 'GET') return reply(200, account ? await accounts.getWorkspace(account) : await accounts.getAnonymousWorkspace(anonymous));
      if (req.method === 'PUT') {
        const input = await body(req);
        return reply(200, account
          ? await accounts.putWorkspace(account, input.workspace, input.version)
          : await accounts.putAnonymousWorkspace(anonymous, input.workspace, input.version));
      }
      return reply(404, { error: 'Not found.' });
    } catch (error) { return reply(error.status || 500, accountError(error)); }
  }
  if (requestUrl.pathname === '/v1/provider/chat' && req.method === 'POST') {
    const serviceAccess = safeEqual(accountToken, TOKEN);
    const relayAccount = serviceAccess ? null : accounts.authenticate(accountToken);
    const relayAnonymous = serviceAccess ? null : accounts.authenticateAnonymous(accountToken);
    if (!serviceAccess && !relayAccount && !relayAnonymous) return reply(401, { error: 'Workspace session is invalid. Start a new anonymous workspace or sign in.' });
    try {
      await handleProviderChatRelay(req, res);
      return;
    } catch (error) {
      if (res.headersSent) { res.destroy?.(); return; }
      return reply(error.status || 500, { error: error.status ? error.message : 'Internal server error.' });
    }
  }
  if (requestUrl.pathname.startsWith('/v1/account/') || requestUrl.pathname === '/v1/auth/session') {
    const account = accounts.authenticate(accountToken);
    if (!account) return reply(401, { error: 'Sign in to your personal workspace.' });
    try {
      if (requestUrl.pathname === '/v1/auth/session' && req.method === 'DELETE') {
        await accounts.logout(account, accountToken);
        return reply(200, { ok: true });
      }
      if (requestUrl.pathname === '/v1/auth/session' && req.method === 'GET') return reply(200, { id: account.id, email: account.email });
      if (requestUrl.pathname === '/v1/workspace' && req.method === 'GET') return reply(200, await accounts.getWorkspace(account));
      if (requestUrl.pathname === '/v1/workspace' && req.method === 'PUT') {
        const input = await body(req);
        return reply(200, await accounts.putWorkspace(account, input.workspace, input.version));
      }
      const provider = requestUrl.pathname.match(/^\/v1\/account\/providers\/([a-zA-Z0-9._-]{1,80})(?:\/key)?$/);
      if (provider) {
        const id = decodeURIComponent(provider[1]);
        const keyPath = requestUrl.pathname.endsWith('/key');
        if (keyPath && req.method === 'GET') {
          const result = await accounts.getProviderKey(account, id);
          return result ? reply(200, result) : reply(404, { error: 'Provider API key not found.' });
        }
        if (!keyPath && req.method === 'PUT') return reply(200, { provider: await accounts.putProvider(account, id, await body(req)) });
        if (!keyPath && req.method === 'DELETE') return (await accounts.deleteProvider(account, id)) ? reply(200, { ok: true }) : reply(404, { error: 'Provider not found.' });
      }
      if (requestUrl.pathname === '/v1/account/providers' && req.method === 'GET') return reply(200, { providers: accounts.listProviders(account) });
      return reply(404, { error: 'Not found.' });
    } catch (error) { return reply(error.status || 500, accountError(error)); }
  }
  const serviceAccess = safeEqual(accountToken, TOKEN);
  const userAccount = accounts.authenticate(accountToken);
  if (!serviceAccess && !userAccount) return reply(401, { error: 'Unauthorized' });
  if (requestUrl.pathname === '/mcp' && req.method === 'POST') return handleMcp(req, res, send, body);
  // Server config endpoints (service-token only)
  const configMatch = requestUrl.pathname.match(/^\/v1\/server\/config$/);
  if (configMatch) {
    if (serviceAccess) {
      if (req.method === 'POST') {
        const input = await body(req);
        if (typeof input !== 'object' || input === null) return reply(400, { error: 'Expected a JSON object.' });
        serverConfig = { ...serverConfig, ...input };
        await persistServerConfig();
        return reply(200, { ok: true, config: serverConfig });
      }
      if (req.method === 'GET') return reply(200, { config: serverConfig });
      if (req.method === 'DELETE') {
        const input = await body(req);
        if (input && typeof input === 'object') {
          for (const key of Object.keys(input)) {
            delete serverConfig[key];
          }
          await persistServerConfig();
        }
        return reply(200, { ok: true, config: serverConfig });
      }
    }
    return reply(403, { error: 'Service access required.' });
  }
  try {
    const url = new URL(req.url, 'http://backend');
    if (url.pathname === '/v1/jobs' && req.method === 'POST') {
      const input = await body(req);
      const providers = {
        miarouter: { apiUrl: 'https://miarouter.online/v1/chat/completions', protocol: 'openai-chat', modelStyle: 'dash' },
        coarena: { apiUrl: 'https://coarena.ai/api/v1/chat/completions', protocol: 'openai-chat', modelStyle: 'dash' },
        'coarena-anthropic': { apiUrl: 'https://coarena.ai/api/v1/messages', protocol: 'anthropic-messages', modelStyle: 'dash' },
        pirouter: { apiUrl: 'https://api.pirouter.ai/v1/chat/completions', protocol: 'openai-chat' },
        'pirouter-anthropic': { apiUrl: 'https://api.pirouter.ai/v1/messages', protocol: 'anthropic-messages' },
      };
      const preset = providers[input.provider];
      if ((typeof input.apiUrl !== 'string' && !preset) || typeof input.apiKey !== 'string' || typeof input.model !== 'string' || !Array.isArray(input.messages) || input.messages.length < 1) return reply(400, { error: 'Expected apiUrl (or supported provider), apiKey, model, and at least one message.' });
      const protocol = input.protocol || preset?.protocol || 'openai-chat';
      if (!['openai-chat', 'openai-responses', 'anthropic-messages'].includes(protocol)) return reply(400, { error: 'Unsupported protocol. Use openai-chat, openai-responses, or anthropic-messages.' });
      let endpoint; try { endpoint = await resolveProviderEndpoint(input.apiUrl || preset.apiUrl, { allowLocal: ALLOW_LOCAL_PROVIDER_URLS }); } catch (error) { return reply(400, { error: error.message }); }
      if (!input.apiKey || input.apiKey.length > 4096 || input.model.length > 200) return reply(400, { error: 'Invalid API key or model.' });
      const pendingJobs = jobs.filter(j => j.status === 'queued' || j.status === 'running').length;
      if (MAX_JOBS > 0 && pendingJobs >= MAX_JOBS) return reply(429, { error: 'Configured pending-job capacity reached. Retry later.' });
      if (input.messages.some(m => !m || !['system', 'user', 'assistant', 'tool'].includes(m.role) || typeof m.content !== 'string')) return reply(400, { error: 'Messages are invalid.' });
      const job = { id: randomUUID(), ownerId: userAccount?.id || null, status: 'queued', attempts: 0, createdAt: new Date().toISOString(), runAt: Date.now(), input: { apiUrl: endpoint.url.toString(), apiKeyEncrypted: accounts.encrypt(input.apiKey), model: preset?.modelStyle === 'dash' ? input.model.replace(/\./g, '-').replace(/_/g, '-') : input.model, protocol, maxOutput: Number(input.maxOutput) > 0 ? Number(input.maxOutput) : undefined, messagesEncrypted: accounts.encrypt(JSON.stringify(input.messages)), headers: providerHeaders(input.headers) } };
      jobs.push(job); await persist();
      return reply( 202, { id: job.id, status: job.status });
    }
    const match = url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]+)$/i);
    if (match) {
      const job = jobs.find(j => j.id === match[1] && (serviceAccess || j.ownerId === userAccount?.id));
      if (!job) return reply( 404, { error: 'Job not found.' });
      if (req.method === 'DELETE' && ['queued', 'running'].includes(job.status)) { job.cancelRequested = true; if (job.status === 'queued') { job.status = 'cancelled'; delete job.input.apiKeyEncrypted; } await persist(); return reply(200, { id: job.id, status: job.status }); }
      if (req.method === 'DELETE') { jobs = jobs.filter((item) => item.id !== job.id); await persist(); return reply(200, { id: job.id, deleted: true }); }
      if (req.method === 'GET') return reply(200, publicJob(job));
    }
    if (url.pathname === '/v1/jobs' && req.method === 'GET') return reply(200, { jobs: jobs.filter(j => serviceAccess || j.ownerId === userAccount?.id).reverse().map(publicJob) });

    // ---------- agent runs (server-side execution) ----------
    if (url.pathname === '/v1/runs' && req.method === 'POST') {
      const input = await body(req);
      if (!userAccount) return reply(401, { error: 'Sign in to submit agent runs.' });
      if (typeof input.projectId !== 'string' || typeof input.objective !== 'string') {
        return reply(400, { error: 'Expected projectId and objective.' });
      }
      
      // Accept either simple objective or full task graph
      let tasks;
      let edges = [];
      let agents = {};
      
      if (input.tasks && Array.isArray(input.tasks) && input.tasks.length > 0) {
        // Full task graph provided
        tasks = input.tasks.map((t, i) => ({
          id: t.id || `task-${i + 1}`,
          agentId: t.agentId || 'agent-1',
          objective: t.objective || input.objective,
          description: t.description || '',
          instructions: t.instructions || '',
          constraints: t.constraints || input.constraints || '',
          outputFormat: t.outputFormat || input.outputFormat || 'Provide a clear, concise response.',
          dependsOn: t.dependsOn || [],
          status: 'queued',
          attempts: 0,
        }));
        edges = input.edges || [];
      } else {
        // Simple single-task run
        tasks = [{
          id: 'task-1',
          agentId: 'agent-1',
          objective: input.objective,
          description: input.description || '',
          instructions: input.instructions || '',
          constraints: input.constraints || '',
          outputFormat: input.outputFormat || 'Provide a clear, concise response.',
          dependsOn: [],
          status: 'queued',
          attempts: 0,
        }];
      }
      
      // Build agents map
      if (input.agents && typeof input.agents === 'object') {
        agents = { ...input.agents };
      }
      if (input.agent) {
        agents['agent-1'] = input.agent;
      }
      // Ensure default agent exists
      if (!agents['agent-1']) {
        agents['agent-1'] = {
          id: 'agent-1',
          name: input.agentName || 'Server Agent',
          role: input.agentRole || 'autonomous agent',
          description: input.agentDescription || 'Executes tasks on the server',
          model: input.agentModel || 'gpt-4o',
          providerId: input.agentProviderId || 'miarouter',
          tools: [],
        };
      }
      // Ensure all referenced agents exist
      tasks.forEach(t => {
        if (!agents[t.agentId]) {
          agents[t.agentId] = agents['agent-1'];
        }
      });
      
      const run = {
        id: randomUUID(),
        ownerId: userAccount.id,
        projectId: input.projectId,
        objective: input.objective,
        description: input.description || '',
        instructions: input.instructions || '',
        constraints: input.constraints || '',
        outputFormat: input.outputFormat || 'Provide a clear, concise response.',
        webhookUrl: input.webhookUrl || '',
        tasks: Object.fromEntries(tasks.map(t => [t.id, t])),
        edges: edges,
        agents: agents,
        status: 'queued',
        createdAt: new Date().toISOString(),
        startedAt: undefined,
        completedAt: undefined,
        result: undefined,
        error: undefined,
        events: [],
      };
      runs.push(run);
      await persistRuns();
      // Queue for server-side execution
      queueRun(run.id);
      return reply(202, { id: run.id, status: run.status });
    }
    const runMatch = url.pathname.match(/^\/v1\/runs\/([0-9a-f-]+)$/i);
    if (runMatch) {
      const run = runs.find(r => r.id === runMatch[1] && (serviceAccess || r.ownerId === userAccount?.id));
      if (!run) return reply(404, { error: 'Run not found.' });
      if (req.method === 'DELETE' && run.status === 'queued') {
        run.status = 'cancelled';
        await persistRuns();
        return reply(200, { id: run.id, status: run.status });
      }
      if (req.method === 'GET') return reply(200, {
        id: run.id,
        projectId: run.projectId,
        objective: run.objective,
        description: run.description,
        instructions: run.instructions,
        constraints: run.constraints,
        outputFormat: run.outputFormat,
        webhookUrl: run.webhookUrl || undefined,
        status: run.status,
        createdAt: run.createdAt,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        result: run.result,
        error: run.error,
        events: run.events,
        tasks: Object.fromEntries(
          Object.entries(run.tasks).map(([id, t]) => [id, {
            id: t.id,
            agentId: t.agentId,
            objective: t.objective,
            status: t.status,
            result: t.result,
            error: t.error,
          }])
        ),
      });
    }
    if (url.pathname === '/v1/runs' && req.method === 'GET') {
      return reply(200, { runs: runs.filter(r => serviceAccess || r.ownerId === userAccount?.id).reverse() });
    }

    return reply( 404, { error: 'Not found.' });
  } catch (error) { return reply( error.status || 500, { error: error.status ? error.message : 'Internal server error.' }); }
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close();
  await persistRuns().catch(() => {});
  server.closeAllConnections?.();
  await writing.catch(() => {});
  await instanceLock.close().catch(() => {});
  await unlink(instanceLockPath).catch(() => {});
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
server.listen(PORT, HOST, () => console.log(`Aroman job backend listening on http://${HOST}:${PORT}`));
