/**
 * Cloudflare Worker for Server-Side Agent Execution
 * 
 * Uses:
 * - D1 Database: Store runs, tasks, config
 * - Queues: Process tasks asynchronously  
 * - R2 (optional): Store large task artifacts
 * 
 * Endpoints:
 * - POST /runs - Submit a new agent run
 * - GET /runs/:id - Get run status and results
 * - GET /runs - List runs
 * - POST /server/config - Configure provider API keys
 * - GET /health - Health check
 */

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const nowIso = () => new Date().toISOString();
const randomUUID = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
};

const bearer = (request) => /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "")?.[1] || "";

// Queue names
const RUN_QUEUE = "agent-run-queue";
const TASK_QUEUE = "agent-task-queue";

// D1 database name
const D1_DATABASE = "aroman-backend-db";

/**
 * Get D1 database connection
 */
async function getDb() {
  const db = await ENV[D1_DATABASE].bind();
  return db;
}

/**
 * Get or create server config
 */
async function getConfig(db) {
  const result = await db.prepare("SELECT data FROM server_config LIMIT 1").first();
  if (result && result.data) {
    try { return JSON.parse(result.data); } catch { return {}; }
  }
  return {};
}

/**
 * Save server config
 */
async function saveConfig(db, config) {
  const existing = await db.prepare("SELECT id FROM server_config LIMIT 1").first();
  if (existing) {
    await db.prepare("UPDATE server_config SET data = ? WHERE id = ?").bind(JSON.stringify(config), existing.id);
  } else {
    await db.prepare("INSERT INTO server_config (data) VALUES (?)").bind(JSON.stringify(config));
  }
}

/**
 * Create a new run
 */
async function createRun(db, runData) {
  const runId = randomUUID();
  const now = nowIso();
  
  await db.prepare(`
    INSERT INTO runs (id, owner_id, project_id, objective, description, instructions, constraints, output_format, webhook_url, status, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, NULL, NULL)
  `).bind(
    runId,
    runData.ownerId,
    runData.projectId,
    runData.objective,
    runData.description || '',
    runData.instructions || '',
    runData.constraints || '',
    runData.outputFormat || 'Provide a clear, concise response.',
    runData.webhookUrl || '',
    now
  );
  
  // Insert tasks
  for (const task of runData.tasks) {
    await db.prepare(`
      INSERT INTO tasks (id, run_id, agent_id, objective, description, instructions, constraints, output_format, depends_on, status, attempts, result, error)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, NULL, NULL)
    `).bind(
      task.id,
      runId,
      task.agentId,
      task.objective || runData.objective,
      task.description || '',
      task.instructions || '',
      task.constraints || runData.constraints || '',
      task.outputFormat || runData.outputFormat || 'Provide a clear, concise response.',
      JSON.stringify(task.dependsOn || []),
      now
    );
  }
  
  // Insert agents
  for (const [agentId, agent] of Object.entries(runData.agents || {})) {
    await db.prepare(`
      INSERT OR REPLACE INTO agents (id, run_id, name, role, description, model, provider_id, tools)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      agentId,
      runId,
      agent.name || 'Agent',
      agent.role || '',
      agent.description || '',
      agent.model || 'gpt-4o',
      agent.providerId || 'miarouter',
      JSON.stringify(agent.tools || [])
    );
  }
  
  return runId;
}

/**
 * Get run by ID
 */
async function getRun(db, runId) {
  const run = await db.prepare(`
    SELECT * FROM runs WHERE id = ?
  `).bind(runId).first();
  
  if (!run) return null;
  
  const tasks = await db.prepare(`
    SELECT * FROM tasks WHERE run_id = ?
  `).bind(runId).all();
  
  const agents = await db.prepare(`
    SELECT * FROM agents WHERE run_id = ?
  `).bind(runId).all();
  
  return {
    ...run,
    tasks: tasks.map(t => ({
      ...t,
      depends_on: JSON.parse(t.depends_on || '[]'),
    })),
    agents: agents.map(a => ({
      ...a,
      tools: JSON.parse(a.tools || '[]'),
    })),
  };
}

/**
 * Update task status and result
 */
async function updateTask(db, taskId, status, result = null, error = null) {
  await db.prepare(`
    UPDATE tasks SET status = ?, result = ?, error = ?, completed_at = ?
    WHERE id = ?
  `).bind(
    status,
    result ? JSON.stringify(result) : null,
    error,
    nowIso(),
    taskId
  );
}

/**
 * Update run status and result
 */
async function updateRun(db, runId, status, result = null, error = null) {
  await db.prepare(`
    UPDATE runs SET status = ?, result = ?, error = ?, completed_at = ?
    WHERE id = ?
  `).bind(
    status,
    result ? JSON.stringify(result) : null,
    error,
    nowIso(),
    runId
  );
}

/**
 * Add event to run
 */
async function addEvent(db, runId, type, text, taskId = null) {
  await db.prepare(`
    INSERT INTO run_events (run_id, type, text, task_id, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(runId, type, text, taskId, nowIso());
}

/**
 * Enqueue a run for processing
 */
async function enqueueRun(runId) {
  await ENV[RUN_QUEUE].push({ type: 'run', runId });
}

/**
 * Process a run - entry point from queue
 */
async function processRun(runId) {
  const db = await getDb();
  const run = await getRun(db, runId);
  
  if (!run) {
    console.error('Run not found:', runId);
    return;
  }
  
  if (run.status !== 'queued') {
    console.log('Run already processed:', runId, run.status);
    return;
  }
  
  // Mark run as running
  await db.prepare("UPDATE runs SET status = 'running', started_at = ? WHERE id = ?").bind(nowIso(), runId);
  await addEvent(db, runId, 'run_started', 'Execution started');
  
  const config = await getConfig(db);
  
  // Get provider keys from config
  const providerKeys = {
    miarouter: config.miarouterApiKey || '',
    coarena: config.coarenaApiKey || '',
    pirouter: config.pirouterApiKey || '',
  };
  
  if (!providerKeys.miarouter && !providerKeys.coarena && !providerKeys.pirouter) {
    await updateRun(db, runId, 'failed', null, 'No provider API keys configured');
    await addEvent(db, runId, 'run_failed', 'No provider API keys configured');
    return;
  }
  
  // Process all tasks
  const tasks = run.tasks.filter(t => t.status === 'queued');
  
  for (const task of tasks) {
    try {
      await processTask(db, runId, task, run.agents, providerKeys);
    } catch (err) {
      console.error('Task failed:', task.id, err.message);
      await updateTask(db, task.id, 'failed', null, err.message);
      await addEvent(db, runId, 'task_failed', `Task ${task.id} failed: ${err.message}`, task.id);
    }
  }
  
  // Calculate final result
  const completedTasks = run.tasks.filter(t => t.status === 'completed');
  const failedTasks = run.tasks.filter(t => t.status === 'failed');
  const skippedTasks = run.tasks.filter(t => t.status === 'skipped');
  
  let finalStatus = 'completed';
  if (failedTasks.length > 0 && completedTasks.length === 0) {
    finalStatus = 'failed';
  } else if (failedTasks.length > 0 || skippedTasks.length > 0) {
    finalStatus = 'partial';
  }
  
  const result = {
    ok: completedTasks.length > 0,
    summary: completedTasks.map(t => t.result?.summary || '').join('\n\n'),
    stats: {
      total: run.tasks.length,
      completed: completedTasks.length,
      failed: failedTasks.length,
      skipped: skippedTasks.length,
    },
    taskResults: completedTasks.map(t => ({
      taskId: t.id,
      agentId: t.agentId,
      result: t.result?.result,
      summary: t.result?.summary,
    })),
  };
  
  await updateRun(db, runId, finalStatus, result);
  await addEvent(db, runId, 'run_complete', `Run completed: ${completedTasks.length}/${run.tasks.length} tasks succeeded`);
  
  // Send webhook if configured
  if (run.webhookUrl) {
    try {
      await fetch(run.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: run.id,
          status: finalStatus,
          result,
          completedAt: nowIso(),
        }),
      }).catch(() => {
        console.error('Webhook failed for run:', runId);
      });
    } catch (err) {
      console.error('Webhook error:', err.message);
    }
  }
}

/**
 * Process a single task
 */
async function processTask(db, runId, task, agents, providerKeys) {
  const agent = agents[task.agentId] || agents['agent-1'];
  
  if (!agent) {
    throw new Error(`Agent not found: ${task.agentId}`);
  }
  
  const providerId = agent.providerId || 'miarouter';
  const apiKey = providerKeys[providerId];
  
  if (!apiKey) {
    throw new Error(`No API key for provider: ${providerId}`);
  }
  
  // Build system prompt
  const systemPrompt = `You are ${agent.name}, a ${agent.role || 'helpful assistant'}.
${agent.description || ''}
${task.objective || ''}
${task.instructions || ''}
${task.constraints ? 'Constraints: ' + task.constraints : ''}
Output format: ${task.outputFormat || 'Provide a clear, concise response.'}`;
  
  // Call provider API
  const result = await callProvider(
    providerId,
    apiKey,
    agent.model || 'gpt-4o',
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: task.objective || task.description || 'Execute this task.' },
    ]
  );
  
  const taskResult = {
    taskId: task.id,
    agentId: task.agentId,
    result: result.text,
    summary: result.text,
    decision: 'approved',
    usage: result.usage,
    completedAt: nowIso(),
    attempts: 1,
  };
  
  await updateTask(db, task.id, 'completed', taskResult);
  await addEvent(db, runId, 'task_complete', `Task ${task.id} completed`, task.id);
  
  return taskResult;
}

/**
 * Call provider API
 */
async function callProvider(providerId, apiKey, model, messages, maxOutput) {
  const endpoints = {
    miarouter: 'https://miarouter.online/v1/chat/completions',
    coarena: 'https://coarena.ai/api/v1/chat/completions',
    pirouter: 'https://api.pirouter.ai/v1/chat/completions',
  };
  
  const url = endpoints[providerId];
  if (!url) throw new Error(`Unknown provider: ${providerId}`);
  
  const headers = {
    'content-type': 'application/json',
    'authorization': `Bearer ${apiKey}`,
  };
  
  const payload = {
    model,
    messages,
    max_tokens: maxOutput > 0 ? maxOutput : 4096,
  };
  
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  
  if (response.status >= 400) {
    const text = await readBoundedPrefix(response, 16384);
    throw new Error(`Provider error ${response.status}: ${text}`);
  }
  
  const data = await response.json();
  
  return {
    text: data.choices?.[0]?.message?.content || '',
    usage: {
      input: data.usage?.prompt_tokens || 0,
      output: data.usage?.completion_tokens || 0,
    },
  };
}

/**
 * Worker entry point - handles HTTP requests
 */
export default {
  async fetch(request, env, ctx) {
    // Set env for use in functions
    globalThis.ENV = env;
    
    const url = new URL(request.url);
    const method = request.method;
    const token = bearer(request);
    
    // Service token for admin operations
    const serviceToken = env.AROMAN_BACKEND_TOKEN || '';
    const isService = token === serviceToken;
    
    // User token - for this demo, we'll use basic auth
    // In production, you'd validate against D1 users table
    const isValidUser = token && token.length > 10;
    
    try {
      // Health check
      if (url.pathname === '/health' && method === 'GET') {
        return json({
          ok: true,
          service: 'aroman-agent-worker',
          queue: RUN_QUEUE,
        });
      }
      
      // API endpoints
      if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/runs') || url.pathname.startsWith('/server')) {
        // Check authentication
        if (url.pathname.startsWith('/server/config') && !isService) {
          return json({ error: 'Service access required' }, 403);
        }
        
        if (!isValidUser && !isService) {
          return json({ error: 'Unauthorized' }, 401);
        }
        
        const db = await getDb();
        
        // POST /v1/runs - Submit a new run
        if (url.pathname === '/v1/runs' && method === 'POST') {
          const body = await request.json();
          
          if (!body.projectId || !body.objective) {
            return json({ error: 'projectId and objective are required' }, 400);
          }
          
          // Build tasks
          let tasks;
          if (body.tasks && Array.isArray(body.tasks)) {
            tasks = body.tasks.map((t, i) => ({
              id: t.id || `task-${i + 1}`,
              agentId: t.agentId || 'agent-1',
              objective: t.objective || body.objective,
              description: t.description || '',
              instructions: t.instructions || '',
              constraints: t.constraints || body.constraints || '',
              outputFormat: t.outputFormat || body.outputFormat || 'Provide a clear, concise response.',
              dependsOn: t.dependsOn || [],
            }));
          } else {
            tasks = [{
              id: 'task-1',
              agentId: 'agent-1',
              objective: body.objective,
              description: body.description || '',
              instructions: body.instructions || '',
              constraints: body.constraints || '',
              outputFormat: body.outputFormat || 'Provide a clear, concise response.',
              dependsOn: [],
            }];
          }
          
          // Build agents
          const agents = { ...body.agents };
          if (body.agent) {
            agents['agent-1'] = body.agent;
          }
          if (!agents['agent-1']) {
            agents['agent-1'] = {
              id: 'agent-1',
              name: body.agentName || 'Server Agent',
              role: body.agentRole || 'autonomous agent',
              description: body.agentDescription || 'Executes tasks on the server',
              model: body.agentModel || 'gpt-4o',
              providerId: body.agentProviderId || 'miarouter',
              tools: [],
            };
          }
          
          // Create run in database
          const runId = await createRun(db, {
            ownerId: body.ownerId || 'user-1',
            projectId: body.projectId,
            objective: body.objective,
            description: body.description || '',
            instructions: body.instructions || '',
            constraints: body.constraints || '',
            outputFormat: body.outputFormat || 'Provide a clear, concise response.',
            webhookUrl: body.webhookUrl || '',
            tasks,
            agents,
          });
          
          // Enqueue for processing
          await enqueueRun(runId);
          
          return json({ id: runId, status: 'queued' }, 202);
        }
        
        // GET /v1/runs/:id - Get run status
        const runMatch = url.pathname.match(/^\/v1\/runs\/([a-f0-9-]+)$/i);
        if (runMatch) {
          const run = await getRun(db, runMatch[1]);
          if (!run) return json({ error: 'Run not found' }, 404);
          
          return json({
            id: run.id,
            projectId: run.project_id,
            objective: run.objective,
            description: run.description,
            instructions: run.instructions,
            constraints: run.constraints,
            outputFormat: run.output_format,
            webhookUrl: run.webhook_url || undefined,
            status: run.status,
            createdAt: run.created_at,
            startedAt: run.started_at,
            completedAt: run.completed_at,
            result: run.result ? JSON.parse(run.result) : null,
            error: run.error,
            tasks: run.tasks.map(t => ({
              id: t.id,
              agentId: t.agent_id,
              objective: t.objective,
              status: t.status,
              result: t.result ? JSON.parse(t.result) : null,
              error: t.error,
            })),
          });
        }
        
        // GET /v1/runs - List runs
        if (url.pathname === '/v1/runs' && method === 'GET') {
          const runs = await db.prepare(`
            SELECT * FROM runs ORDER BY created_at DESC
          `).all();
          
          return json({
            runs: runs.map(r => ({
              id: r.id,
              projectId: r.project_id,
              objective: r.objective,
              status: r.status,
              createdAt: r.created_at,
              startedAt: r.started_at,
              completedAt: r.completed_at,
              result: r.result ? JSON.parse(r.result) : null,
              error: r.error,
            })),
          });
        }
        
        // POST /v1/server/config - Configure provider keys
        if (url.pathname === '/v1/server/config' && method === 'POST' && isService) {
          const body = await request.json();
          const config = await getConfig(db);
          const newConfig = { ...config, ...body };
          await saveConfig(db, newConfig);
          return json({ ok: true, config: newConfig });
        }
        
        // GET /v1/server/config - Get config
        if (url.pathname === '/v1/server/config' && method === 'GET' && isService) {
          const config = await getConfig(db);
          return json({ config });
        }
        
        return json({ error: 'Not found' }, 404);
      }
      
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error('Handler error:', err);
      return json({ error: err.message || 'Internal server error' }, 500);
    }
  },
  
  // Queue handler for processing runs
  async queue(batch, env, ctx) {
    globalThis.ENV = env;
    
    for (const message of batch.messages) {
      try {
        const { type, runId } = message.body;
        
        if (type === 'run') {
          await processRun(runId);
        }
      } catch (err) {
        console.error('Queue processing error:', err);
        message.retry();
      }
    }
  },
};

/**
 * Cloudflare Worker bindings declaration
 * This is used by wrangler.toml
 */
export const jsv = {
  bindings: {
    // D1 database
    'aroman-backend-db': {
      type: 'd1',
      database_name: 'aroman-backend-db',
      database_id: '', // Set in wrangler.toml
    },
    // Queues
    'agent-run-queue': {
      type: 'queue',
      queue_name: 'agent-run-queue',
    },
    'agent-task-queue': {
      type: 'queue',
      queue_name: 'agent-task-queue',
    },
    // Environment variables
    'AROMAN_BACKEND_TOKEN': '',
  },
};
