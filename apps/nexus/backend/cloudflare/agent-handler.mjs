/**
 * Agent execution handler module for Cloudflare Worker
 * Import this into worker.mjs to add agent execution capabilities
 */

const nowIso = () => new Date().toISOString();
const randomUUID = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
};

const readBoundedPrefix = async (response, maxBytes) => {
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
  return new TextDecoder().decode(bytes);
};

/**
 * Get D1 database
 */
async function getDb(ENV) {
  return await ENV.DB.bind();
}

/**
 * Get server config
 */
async function getConfig(db) {
  const result = await db.prepare("SELECT data FROM server_config LIMIT 1").first();
  if (result?.data) {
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
    INSERT INTO runs (id, owner_id, project_id, objective, description, instructions, constraints, output_format, webhook_url, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)
  `).bind(
    runId,
    runData.ownerId || 'user-1',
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
  for (const task of runData.tasks || []) {
    await db.prepare(`
      INSERT INTO tasks (id, run_id, agent_id, objective, description, instructions, constraints, output_format, depends_on, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)
    `).bind(
      task.id,
      runId,
      task.agentId || 'agent-1',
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
 * Get run by ID with tasks and agents
 */
async function getRun(db, runId) {
  const run = await db.prepare(`
    SELECT * FROM runs WHERE id = ?
  `).bind(runId).first();
  
  if (!run) return null;
  
  const tasks = await db.prepare(`
    SELECT * FROM tasks WHERE run_id = ?
    ORDER BY CASE status
      WHEN 'running' THEN 1
      WHEN 'queued' THEN 2
      ELSE 3
    END, created_at
  `).bind(runId).all();
  
  const agents = await db.prepare(`
    SELECT * FROM agents WHERE run_id = ?
  `).bind(runId).all();
  
  const events = await db.prepare(`
    SELECT * FROM run_events WHERE run_id = ? ORDER BY created_at DESC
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
    events: events.map(e => ({
      ...e,
      created_at: e.created_at,
    })),
  };
}

/**
 * Update task status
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
 * Update run status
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
 * Call provider API
 */
async function callProvider(providerId, apiKey, model, messages, maxOutput) {
  const endpoints = {
    miarouter: 'https://miarouter.online/v1/chat/completions',
    coarena: 'https://coarena.ai/api/v1/chat/completions',
    pirouter: 'https://api.pirouter.ai/v1/chat/completions',
    openai: 'https://api.openai.com/v1/chat/completions',
    anthropic: 'https://api.anthropic.com/v1/messages',
  };
  
  const url = endpoints[providerId];
  if (!url) throw new Error(`Unknown provider: ${providerId}`);
  
  const headers = {
    'content-type': 'application/json',
  };
  
  if (providerId === 'anthropic') {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else {
    headers['authorization'] = `Bearer ${apiKey}`;
  }
  
  const payload = providerId === 'anthropic' ? {
    max_tokens: maxOutput > 0 ? maxOutput : 4096,
    model,
    messages: messages.map(m => ({
      role: m.role,
      content: Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]
    })),
  } : {
    model,
    messages,
    ...(maxOutput > 0 ? { max_tokens: maxOutput } : {}),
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
  
  if (providerId === 'anthropic') {
    return {
      text: data.content?.[0]?.text || '',
      usage: {
        input: data.usage?.input_tokens || 0,
        output: data.usage?.output_tokens || 0,
      },
    };
  }
  
  return {
    text: data.choices?.[0]?.message?.content || '',
    usage: {
      input: data.usage?.prompt_tokens || 0,
      output: data.usage?.completion_tokens || 0,
    },
  };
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
  
  // Call provider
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
 * Process a run - main execution logic
 */
async function processRun(runId, env) {
  const db = await getDb(env);
  const run = await getRun(db, runId);
  
  if (!run) {
    console.error('Run not found:', runId);
    return;
  }
  
  if (run.status !== 'queued') {
    console.log('Run already processed:', runId, run.status);
    return;
  }
  
  // Mark as running
  await db.prepare("UPDATE runs SET status = 'running', started_at = ? WHERE id = ?").bind(nowIso(), runId);
  await addEvent(db, runId, 'run_started', 'Execution started');
  
  const config = await getConfig(db);
  
  const providerKeys = {
    miarouter: config.miarouterApiKey || env.MIAROUTER_API_KEY || '',
    coarena: config.coarenaApiKey || env.COARENA_API_KEY || '',
    pirouter: config.pirouterApiKey || env.PIROUTER_API_KEY || '',
    openai: config.openaiApiKey || env.OPENAI_API_KEY || '',
    anthropic: config.anthropicApiKey || env.ANTHROPIC_API_KEY || '',
  };
  
  if (!providerKeys.miarouter && !providerKeys.coarena && !providerKeys.pirouter && !providerKeys.openai && !providerKeys.anthropic) {
    await updateRun(db, runId, 'failed', null, 'No provider API keys configured');
    await addEvent(db, runId, 'run_failed', 'No provider API keys configured');
    return;
  }
  
  // Process tasks in order (simple sequential for now)
  const tasks = [...run.tasks];
  const completedTasks = [];
  const failedTasks = [];
  
  for (const task of tasks) {
    // Check if dependencies are met
    const deps = task.depends_on || [];
    const depsMet = deps.every(depId => {
      const depTask = tasks.find(t => t.id === depId);
      return depTask && (depTask.status === 'completed' || depTask.status === 'skipped');
    });
    
    if (!depsMet) {
      await updateTask(db, task.id, 'skipped', null, 'Dependencies not met');
      await addEvent(db, runId, 'task_skipped', `Task ${task.id} skipped: dependencies not met`, task.id);
      failedTasks.push(task);
      continue;
    }
    
    // Skip if already processed
    if (task.status !== 'queued') continue;
    
    try {
      await db.prepare("UPDATE tasks SET status = 'running' WHERE id = ?").bind(task.id);
      await addEvent(db, runId, 'task_start', `Starting task: ${task.id}`, task.id);
      
      const result = await processTask(db, runId, task, run.agents, providerKeys);
      completedTasks.push(result);
    } catch (err) {
      console.error('Task failed:', task.id, err.message);
      await updateTask(db, task.id, 'failed', null, err.message);
      await addEvent(db, runId, 'task_failed', `Task ${task.id} failed: ${err.message}`, task.id);
      failedTasks.push(task);
    }
  }
  
  // Calculate final result
  const finalStatus = failedTasks.length > 0 && completedTasks.length === 0 ? 'failed' :
                      failedTasks.length > 0 || run.tasks.length > completedTasks.length ? 'partial' : 'completed';
  
  const finalResult = {
    ok: completedTasks.length > 0,
    summary: completedTasks.map(t => t.summary).join('\n\n'),
    stats: {
      total: run.tasks.length,
      completed: completedTasks.length,
      failed: failedTasks.length,
    },
    taskResults: completedTasks.map(t => ({
      taskId: t.taskId,
      agentId: t.agentId,
      result: t.result,
      summary: t.summary,
    })),
  };
  
  await updateRun(db, runId, finalStatus, finalResult);
  await addEvent(db, runId, 'run_complete', `Run completed: ${completedTasks.length}/${run.tasks.length} tasks succeeded`);
  
  // Send webhook if configured
  if (run.webhook_url) {
    try {
      await fetch(run.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId: run.id,
          status: finalStatus,
          result: finalResult,
          completedAt: nowIso(),
        }),
      }).catch(() => {});
    } catch (err) {
      console.error('Webhook error:', err.message);
    }
  }
}

/**
 * HTTP handler for agent endpoints
 */
async function handleAgentRequest(request, env, url, method, token, isService) {
  const db = await getDb(env);
  
  // POST /v1/runs - Submit a new run
  if (url.pathname === '/v1/runs' && method === 'POST') {
    if (!isService && !token) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    }
    
    const body = await request.json();
    
    if (!body.projectId || !body.objective) {
      return new Response(JSON.stringify({ error: 'projectId and objective are required' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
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
    const agents = { ...(body.agents || {}) };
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
    
    // Create run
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
    await env.AGENT_RUN_QUEUE.push({ type: 'run', runId });
    
    return new Response(JSON.stringify({ id: runId, status: 'queued' }), {
      status: 202,
      headers: { 'content-type': 'application/json' },
    });
  }
  
  // GET /v1/runs/:id - Get run status
  const runMatch = url.pathname.match(/^\/v1\/runs\/([a-f0-9-]+)$/i);
  if (runMatch) {
    const run = await getRun(db, runMatch[1]);
    if (!run) {
      return new Response(JSON.stringify({ error: 'Run not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }
    
    return new Response(JSON.stringify({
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
      events: run.events?.map(e => ({
        id: e.id,
        type: e.type,
        text: e.text,
        taskId: e.task_id,
        createdAt: e.created_at,
      })) || [],
      tasks: run.tasks?.map(t => ({
        id: t.id,
        agentId: t.agent_id,
        objective: t.objective,
        status: t.status,
        result: t.result ? JSON.parse(t.result) : null,
        error: t.error,
      })) || [],
    }), {
      headers: { 'content-type': 'application/json' },
    });
  }
  
  // GET /v1/runs - List runs
  if (url.pathname === '/v1/runs' && method === 'GET') {
    const runs = await db.prepare(`
      SELECT * FROM runs ORDER BY created_at DESC
    `).all();
    
    return new Response(JSON.stringify({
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
    }), {
      headers: { 'content-type': 'application/json' },
    });
  }
  
  // Server config endpoints
  if (url.pathname === '/v1/server/config' && isService) {
    if (method === 'POST') {
      const body = await request.json();
      const config = await getConfig(db);
      const newConfig = { ...config, ...body };
      await saveConfig(db, newConfig);
      return new Response(JSON.stringify({ ok: true, config: newConfig }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    
    if (method === 'GET') {
      const config = await getConfig(db);
      return new Response(JSON.stringify({ config }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    
    if (method === 'DELETE') {
      const body = await request.json();
      const config = await getConfig(db);
      for (const key of Object.keys(body || {})) {
        delete config[key];
      }
      await saveConfig(db, config);
      return new Response(JSON.stringify({ ok: true, config }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
  }
  
  return null; // Not handled
}

/**
 * Queue handler for processing runs
 */
async function handleAgentQueue(batch, env, ctx) {
  for (const message of batch.messages) {
    try {
      const { type, runId } = message.body;
      
      if (type === 'run') {
        await processRun(runId, env);
      }
    } catch (err) {
      console.error('Queue processing error:', err);
      message.retry();
    }
  }
}

export { handleAgentRequest, handleAgentQueue, getConfig };
