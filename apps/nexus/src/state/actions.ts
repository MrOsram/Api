import type { Agent, Conversation, Graph, ModelCaps, ModelInfo, Project, ProviderConn, RepoRef, Run, Skill } from "../core/types";
import { parseSkillMd } from "../core/skills";
import { flushNow, getState, githubToken, patchSettings, remove, saveSecret, setSecret, setState, toast, toastT, uid, update } from "./store";
import { clearAll } from "../core/storage";
import { newConn, mergeLive, modelKey, seedModels, inferKind, knownRef } from "../core/providers/catalog";
import { ApiError, describeError, listModels, validateEndpoint } from "../core/providers/adapters";
import { callModel, pickModel } from "../core/runtime";
import { blankAgent, TEMPLATES } from "../core/templates";
import { createRun, executeRun, prepareResume, prepareRetry } from "../core/orchestrator";
import { getRepo, getTree, parseRepo } from "../core/github";
import { buildPlan } from "../core/graph";
import { isServerRunnableProvider, isServerRunnableTool } from "../core/backgroundRuns";
import { backgroundConnection, flushBackgroundLink, registerBackgroundRun, resumeBackgroundRuns, submitBackgroundRun } from "./backgroundExecution";
import { serverRequest } from "../core/backgroundRuns";

// ---------- projects ----------
export function createProject(name: string): string {
  const id = uid();
  const colors = ["#8b5cf6", "#38bdf8", "#22c55e", "#f59e0b", "#f472b6", "#14b8a6"];
  update("projects", id, { id, name: name || "Untitled", instructions: "", memory: [], skillIds: [], preferredProviders: [], createdAt: Date.now(), color: colors[Object.keys(getState().projects).length % colors.length] });
  patchSettings({ activeProjectId: id, activeConversationId: undefined });
  return id;
}
export const updateProject = (id: string, p: Partial<Project>) => update("projects", id, (o) => ({ ...o!, ...p }));
export function deleteProject(id: string) {
  const s = getState();
  if (Object.keys(s.projects).length <= 1) return toast("Keep at least one project", "error");
  Object.values(s.conversations).filter((c) => c.projectId === id).forEach((c) => remove("conversations", c.id));
  Object.values(s.agents).filter((a) => a.projectId === id).forEach((a) => remove("agents", a.id));
  remove("graphs", id); remove("projects", id);
  if (s.settings.activeProjectId === id) patchSettings({ activeProjectId: Object.keys(s.projects).find((k) => k !== id)!, activeConversationId: undefined });
}

// ---------- conversations ----------
export function createConversation(projectId?: string, over: Partial<Conversation> = {}): string {
  const s = getState(), id = uid();
  const pid = projectId ?? s.settings.activeProjectId;
  update("conversations", id, { id, projectId: pid, title: "New chat", messages: [], mode: "ask", reasoning: "default", auto: false, createdAt: Date.now(), updatedAt: Date.now(), ...over });
  patchSettings({ activeConversationId: id, view: "chat", activeProjectId: pid });
  return id;
}
export const updateConversation = (id: string, p: Partial<Conversation>) => update("conversations", id, (o) => ({ ...o!, ...p }));
export function deleteConversation(id: string) {
  // capture first so the destructive action can be undone from a toast instead
  // of being gated behind a blocking confirm() dialog
  const snapshot = getState().conversations[id];
  const wasActive = getState().settings.activeConversationId === id;
  remove("conversations", id);
  if (wasActive) patchSettings({ activeConversationId: undefined });
  if (snapshot) {
    toastT("“{title}” deleted", { title: snapshot.title }, "info");
    lastUndo = () => {
      setState((s) => ({ conversations: { ...s.conversations, [id]: snapshot } }));
      if (wasActive) patchSettings({ activeConversationId: id });
    };
  }
}

/* A single-slot undo, wired to Ctrl/⌘+Z by the app shell. Only the most recent
   destructive action is recoverable, which matches what a toast can offer. */
let lastUndo: (() => void) | null = null;
export function undoLast() {
  const fn = lastUndo;
  lastUndo = null;
  if (!fn) return false;
  fn();
  toast("Restored", "ok");
  return true;
}

// ---------- agents ----------
export function createAgent(projectId: string, p: Partial<Agent> = {}): string {
  const id = uid();
  update("agents", id, { ...blankAgent(), ...p, id, projectId, createdAt: Date.now() } as Agent);
  return id;
}
export const updateAgent = (id: string, p: Partial<Agent>) => update("agents", id, (o) => ({ ...o!, ...p }));
export function deleteAgent(id: string) {
  const a = getState().agents[id];
  remove("agents", id);
  if (a) { const g = getState().graphs[a.projectId]; if (g) saveGraph(removeNodes(g, [id])); }
}
export const duplicateAgent = (id: string) => { const a = getState().agents[id]; return createAgent(a.projectId, { ...a, name: a.name + " (copy)" }); };
export const createFromTemplate = (projectId: string, idx: number) => createAgent(projectId, { ...TEMPLATES[idx] });
export const emptyGraph = (projectId: string): Graph => ({ projectId, nodes: {}, edges: [], groups: [], maxLoops: 2, maxParallel: getState().settings.maxParallelAgents });
export const graphOf = (projectId: string) => getState().graphs[projectId] ?? emptyGraph(projectId);
export const saveGraph = (g: Graph) => update("graphs", g.projectId, g);
export function removeNodes(g: Graph, ids: string[]): Graph {
  const set = new Set(ids), nodes = { ...g.nodes };
  ids.forEach((i) => delete nodes[i]);
  return { ...g, nodes, edges: g.edges.filter((e) => !set.has(e.from) && !set.has(e.to)), groups: g.groups.map((gr) => ({ ...gr, members: gr.members.filter((m) => !set.has(m)) })).filter((gr) => gr.members.length) };
}

// ---------- providers & models ----------
export function addProvider(presetId: string, over: Partial<ProviderConn> = {}, apiKey?: string): string {
  const id = uid();
  const conn = newConn(presetId, id, over);
  update("providers", id, conn);
  seedModels(presetId, id).forEach((m) => update("models", m.key, m));
  if (apiKey) {
    setSecret("provider:" + id, apiKey);
    void saveSecret("provider:" + id, apiKey).catch((e) => toast((e as Error).message, "error"));
  }
  return id;
}
export const updateProvider = (id: string, p: Partial<ProviderConn>) => update("providers", id, (o) => ({ ...o!, ...p }));
export async function removeProvider(id: string) {
  await saveSecret("provider:" + id, undefined);
  remove("providers", id);
  Object.values(getState().models).filter((m) => m.providerId === id).forEach((m) => remove("models", m.key));
  await flushNow();
  if (getState().storageError) throw new Error(`Provider removed in this session, but local changes could not be saved: ${getState().storageError}`);
}

export async function refreshModels(id: string): Promise<number> {
  const s = getState(), conn = s.providers[id];
  const bad = validateEndpoint(conn.baseUrl);
  if (bad) throw new ApiError("invalid_config", bad);
  const live = await listModels(conn, s.secrets["provider:" + id] ?? "");
  const existing = Object.values(getState().models).filter((m) => m.providerId === id);
  const merged = mergeLive(id, existing, live);
  setState((st) => { const models = { ...st.models }; existing.forEach((m) => delete models[m.key]); merged.forEach((m) => (models[m.key] = m)); return { models }; });
  updateProvider(id, { modelsFetchedAt: Date.now(), status: "ok", lastError: undefined, lastCheck: Date.now() });
  return merged.length;
}
export async function testProvider(id: string): Promise<string> {
  try { const n = await refreshModels(id); return `Connected · ${n} models`; } catch (e) {
    const d = describeError(e);
    updateProvider(id, { status: "error", lastError: d.message, lastCheck: Date.now() });
    // Some providers expose no /models: report honestly
    throw e;
  }
}
export async function testModel(key: string): Promise<{ ok: boolean; text: string; ms: number; tokens: number; reported?: string }> {
  const t0 = performance.now();
  const r = await callModel({ modelKey: key, messages: [{ role: "user", content: "Reply with the single word: OK" }], maxOutput: 64, temperature: 0, meta: { kind: "test" }, retries: 0, noFallback: true });
  return { ok: true, text: r.text.trim(), ms: Math.round(performance.now() - t0), tokens: r.usage.input + r.usage.output, reported: r.modelReported };
}
export function addCustomModel(providerId: string, id: string, caps: ModelCaps = {}, extra: Partial<ModelInfo> = {}): string {
  const clean = id.trim();
  const key = modelKey(providerId, clean);
  const ref = knownRef(clean);
  update("models", key, { key, providerId, id: clean, name: clean, kind: ref?.kind ?? inferKind(clean), contextWindow: ref?.contextWindow, maxOutput: ref?.maxOutput, efforts: ref?.efforts, tier: ref?.tier, note: ref?.note, caps: { ...(ref?.caps ?? {}), ...caps }, source: "custom", ...extra });
  return key;
}
export const updateModel = (key: string, p: Partial<ModelInfo>) => update("models", key, (o) => ({ ...o!, ...p }));

// ---------- skills ----------
/**
 * SKILL.md is the canonical format. A skill directory (SKILL.md + references/)
 * is passed as `files`; a single file is passed as `text`. HTML is stripped
 * before anything reaches the prompt — an imported skill is text, never markup.
 */
export function parseSkill(text: string, origin: string, files: { path: string; text: string }[] = []): Omit<Skill, "id" | "createdAt"> {
  const clean = (s: string) => s.replace(/<\/?(script|style|iframe)[^>]*>/gi, "");
  if (!files.length && text.trim().startsWith("{")) {
    try {
      const j = JSON.parse(text);
      return { name: String(j.name ?? origin), description: String(j.description ?? ""), instructions: clean(String(j.instructions ?? "")).trim(), requiredTools: j.requiredTools ?? [], permissions: j.permissions ?? [], dependencies: j.dependencies ?? [], version: String(j.version ?? "1.0.0"), scope: "global", versions: [{ version: String(j.version ?? "1.0.0"), instructions: clean(String(j.instructions ?? "")).trim(), ts: Date.now() }], origin, trusted: false };
    } catch { /* fall through to SKILL.md parsing */ }
  }
  const parsed = parseSkillMd(clean(text), files.map((f) => ({ path: f.path, text: clean(f.text) })));
  return {
    name: parsed.name, description: parsed.description, instructions: parsed.instructions,
    requiredTools: parsed.requiredTools, permissions: parsed.permissions, dependencies: parsed.dependencies,
    version: parsed.version, meta: { ...parsed.meta, enabled: false },
    scope: "global", versions: [{ version: parsed.version, instructions: parsed.instructions, ts: Date.now() }], origin, trusted: false,
  };
}
export function saveSkill(s: Omit<Skill, "id" | "createdAt"> & { id?: string }): string {
  const id = s.id ?? uid();
  update("skills", id, (old) => {
    const versions = old && old.instructions !== s.instructions ? [{ version: s.version, instructions: s.instructions, ts: Date.now() }, ...old.versions] : old?.versions ?? s.versions;
    return { ...s, id, versions, createdAt: old?.createdAt ?? Date.now() };
  });
  return id;
}

// ---------- repositories ----------
async function persistRepositoryChange(): Promise<void> {
  await flushNow();
  const { storageDurable, storageError } = getState();
  if (!storageDurable) throw new Error("This browser has no persistent storage; repository changes cannot survive a refresh.");
  if (storageError) throw new Error(`Repository changes could not be saved locally: ${storageError}`);
}

export async function setProjectRepository(projectId: string, repoId?: string): Promise<void> {
  updateProject(projectId, { repoId });
  await persistRepositoryChange();
}

export async function addRepo(input: string, projectId: string): Promise<string> {
  const p = parseRepo(input);
  if (!p) throw new ApiError("invalid_config", "Use owner/name or a GitHub URL.");
  const token = githubToken(projectId);
  const info = await getRepo(p.owner, p.name, token);
  const { tree, truncated } = await getTree(p.owner, p.name, info.default_branch, token);
  const id = uid();
  const repo: RepoRef = { id, owner: p.owner, name: p.name, branch: info.default_branch, defaultBranch: info.default_branch, addedAt: Date.now(), projectId, tree, truncated };
  update("repos", id, repo);
  updateProject(projectId, { repoId: id });
  await persistRepositoryChange();
  return id;
}
export async function loadBranch(repoId: string, branch: string) {
  const r = getState().repos[repoId];
  if (!r) throw new Error("Repository not found in this workspace.");
  const { tree, truncated } = await getTree(r.owner, r.name, branch, githubToken(r.projectId));
  update("repos", repoId, { ...r, branch, tree, truncated, indexedAt: undefined });
  await persistRepositoryChange();
}

// ---------- runs ----------
const controllers = new Map<string, AbortController>();

/**
 * Serialize a server-compatible graph into a durable cloud run. Only explicitly
 * allowlisted web research/page-reading tools can cross this boundary. Browser,
 * device, local files, write-capable tools and approval flows stay local.
 */
async function enqueueRemoteGraph(run: Run, graph: Graph): Promise<Run | null> {
  const snapshot = getState();
  const project = snapshot.projects[run.projectId];
  const agentIds = Object.keys(graph.nodes);
  const browserOnly = (reason: string): null => { toast(reason, "info"); return null; };
  if (!agentIds.length || agentIds.length > 20) return browserOnly("This graph cannot be queued in the cloud because it has no supported task nodes or exceeds the 20-task limit.");
  if (graph.edges.some((edge) => ["approval", "feedback", "conditional"].includes(edge.type))) return browserOnly("This graph requires local approval or feedback-loop behavior and will run only while this page stays open.");
  const agents: Record<string, Agent> = {};
  const remoteAgents: Record<string, { name: string; role: string; description: string; model: string; providerId: string; tools: string[] }> = {};
  const selectedModels = new Map<string, ModelInfo>();
  for (const agentId of agentIds) {
    const agent = snapshot.agents[agentId];
    if (!agent || agent.projectId !== run.projectId) return browserOnly("An agent in this graph is missing or belongs to another project; cloud execution was not started.");
    if (!agent.tools.every(isServerRunnableTool)) return browserOnly(`Agent "${agent.name}" uses local tools. This graph will run in the browser and stop if the page is refreshed or closed.`);
    let model = agent.modelKey ? snapshot.models[agent.modelKey] : undefined;
    if (!model || model.kind !== "chat") {
      try { model = pickModel(undefined, run.objective, { auto: true, providerIds: project?.preferredProviders }).model; }
      catch { return browserOnly("No supported chat model is available for this graph's cloud execution."); }
    }
    const provider = snapshot.providers[model.providerId];
    if (!isServerRunnableProvider(provider)) return browserOnly(`Provider for "${agent.name}" is not supported by the cloud runtime. This graph will run in the browser.`);
    agents[agentId] = agent;
    selectedModels.set(agentId, model);
    remoteAgents[agentId] = {
      name: agent.name,
      role: agent.role || "assistant",
      description: agent.description || "",
      model: model.id,
      providerId: provider.id,
      tools: agent.tools,
    };
  }

  const plan = buildPlan(graph);
  if (!plan.length || plan.length > 20) return browserOnly("The graph could not be converted into a valid cloud execution plan.");
  const tasks = plan.map((task) => {
    const agent = agents[task.agentId];
    const model = selectedModels.get(task.agentId)!;
    const projectContext = [
      project?.instructions ? `Project instructions:\n${project.instructions}` : "",
      project?.memory?.length ? `Project memory:\n${project.memory.map((item) => `- ${item}`).join("\n")}` : "",
    ].filter(Boolean).join("\n\n");
    const agentInstructions = [
      agent.systemPrompt, agent.customInstructions, agent.objectives,
      projectContext,
      task.phase === "synth" ? "This is the synthesis stage. Reconcile all prerequisite-agent outputs and return the final integrated answer." : "",
      "Cloud execution boundary: only explicitly granted web_search and fetch_url server tools are available. No browser interaction, device access, local filesystem, repository writes, shell, or approval UI exists in this worker. Do not claim to have used unavailable capabilities.",
    ].map((part) => String(part || "").trim()).filter(Boolean).join("\n\n");
    return {
      id: task.id,
      agentId: task.agentId,
      objective: [run.objective, `Stage: ${task.phase}`, agent.objectives || agent.description || agent.role].filter(Boolean).join("\n\n"),
      description: agent.description || "",
      instructions: agentInstructions,
      constraints: agent.constraints || "",
      outputFormat: agent.outputFormat || "Provide a clear, concise response.",
      dependsOn: task.deps,
      model: model.id,
    };
  });

  const providerIds = [...new Set([...selectedModels.values()].map((model) => model.providerId))];
  const created = await submitBackgroundRun({
    projectId: run.projectId,
    objective: run.objective,
    description: "Durable multi-agent graph execution",
    tasks,
    agents: remoteAgents,
  }, providerIds);
  if (!created.ok) {
    toast(created.reason, "info");
    return null;
  }

  registerBackgroundRun({ remoteRunId: created.id, localRunId: run.id });
  const queued: Run = {
    ...run,
    status: "queued",
    serverRunId: created.id,
    tasks: Object.fromEntries(Object.entries(run.tasks).map(([id, task]) => [id, { ...task, status: "queued" as const }])),
    events: [...run.events, { ts: Date.now(), type: "info", text: "Queued for durable server execution; it continues after this page closes." }],
  };
  update("runs", run.id, queued);
  await flushBackgroundLink();
  // The caller attaches any conversation message before starting the poller.
  return queued;
}

async function drive(run: Run, graph: Graph, externalSignal?: AbortSignal): Promise<Run> {
  const snapshot = getState();
  const ac = new AbortController();
  const abort = () => ac.abort();
  if (externalSignal?.aborted) ac.abort();
  else externalSignal?.addEventListener("abort", abort, { once: true });
  controllers.set(run.id, ac);
  const agents = Object.fromEntries(Object.values(snapshot.agents).filter((agent) => agent.projectId === run.projectId).map((agent) => [agent.id, agent]));
  setState((state) => ({ busy: { ...state.busy, ["run:" + run.id]: true } }));
  try {
    return await executeRun(run, { graph, agents, signal: ac.signal, maxParallel: graph.maxParallel || snapshot.settings.maxParallelAgents, onChange: (next) => update("runs", next.id, next) });
  } finally {
    externalSignal?.removeEventListener("abort", abort);
    controllers.delete(run.id);
    setState((state) => ({ busy: { ...state.busy, ["run:" + run.id]: false } }));
  }
}

async function dispatchRun(run: Run, graph: Graph, signal?: AbortSignal): Promise<Run> {
  if (!signal?.aborted) {
    try {
      const queued = await enqueueRemoteGraph(run, graph);
      if (queued) return queued;
    } catch (error) {
      // Preserve the existing local runtime as a fallback; the run remains visible in Activity.
      toastT("Cloud execution unavailable; running in this browser: {reason}", { reason: error instanceof Error ? error.message : String(error) }, "info");
    }
  }
  return drive(run, graph, signal);
}

export function startRun(projectId: string, objective: string): string {
  const graph = graphOf(projectId);
  const run = createRun(projectId, objective, graph);
  update("runs", run.id, run);
  void dispatchRun(run, graph)
    .then(() => resumeBackgroundRuns())
    .catch((error) => toast(error instanceof Error ? error.message : "Could not start run", "error"));
  return run.id;
}

/** Execute an ephemeral graph (used by automatic teams) without overwriting the user's saved graph. */
export async function startRunWithGraph(projectId: string, objective: string, graph: Graph, signal?: AbortSignal): Promise<Run> {
  const run = createRun(projectId, objective, graph);
  update("runs", run.id, run);
  return dispatchRun(run, graph, signal);
}

export const cancelRun = (id: string) => {
  const run = getState().runs[id];
  if (run?.serverRunId) {
    const connection = backgroundConnection();
    if (connection) void serverRequest<{ ok: boolean; status: string }>(
      connection.backend, connection.token, `/v1/runs/${encodeURIComponent(run.serverRunId)}`, { method: "DELETE" },
    ).then(() => resumeBackgroundRuns()).catch((error) => toast(error instanceof Error ? error.message : "Could not cancel cloud run", "error"));
    return;
  }
  controllers.get(id)?.abort();
};
export const resumeRun = (id: string) => {
  const run = getState().runs[id];
  if (run?.serverRunId) { resumeBackgroundRuns(); return; }
  if (run && !controllers.has(id)) { const next = prepareResume(run); update("runs", id, next); void drive(next, graphOf(run.projectId)); }
};
export const retryTask = (id: string, taskId: string) => {
  const run = getState().runs[id];
  if (run?.serverRunId) {
    toast("Retrying a cloud task is not available yet. Start a new run to preserve server-side execution.", "info");
    return;
  }
  if (run && !controllers.has(id)) { const next = prepareRetry(run, taskId); update("runs", id, next); void drive(next, graphOf(run.projectId)); }
};

// ---------- data ----------
const DATA_COLLS = ["projects", "conversations", "agents", "graphs", "providers", "models", "skills", "customTools", "toolConfigs", "media", "runs", "reports", "usage"] as const;
export function exportData(projectId?: string) {
  const s = getState();
  const out: Record<string, unknown> = {};
  for (const c of DATA_COLLS) {
    let items = Object.values(s[c] as Record<string, { id?: string; projectId?: string }>);
    if (projectId) items = items.filter((x) => (c === "projects" ? x.id === projectId : "projectId" in x ? x.projectId === projectId : c === "skills" || c === "customTools"));
    if (c === "providers" && projectId) continue;
    out[c] = c === "graphs" ? items : items;
  }
  return { format: "nexus-workspace", version: 1, exportedAt: new Date().toISOString(), scope: projectId ? "project" : "workspace", note: "API keys, GitHub and search tokens are never exported.", settings: projectId ? undefined : s.settings, data: out };
}
export function importData(json: unknown): number {
  const j = json as { format?: string; data?: Record<string, unknown[]>; settings?: object };
  if (!j || j.format !== "nexus-workspace" || !j.data) throw new Error("Not an Aroman workspace export.");
  let n = 0;
  for (const c of DATA_COLLS) {
    const items = j.data[c];
    if (!Array.isArray(items)) continue;
    for (const it of items as { id?: string; projectId?: string; key?: string }[]) {
      const id = c === "graphs" ? it.projectId : c === "models" ? it.key : it.id;
      if (!id || typeof id !== "string") continue;
      update(c, id, it as never); n++;
    }
  }
  return n;
}
export async function wipeEverything() { await clearAll(); location.reload(); }
