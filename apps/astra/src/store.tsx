import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgentConfig, AgentGraph, Attachment, Conversation, Message, ModelSpec, Project, ProviderConfig,
  RunMode, Settings, ToolManifest, UsageRecord, Workspace,
} from './lib/types';
import { PROVIDER_PRESETS, presetToProvider, seedModels } from './lib/catalog';
import { TEMPLATES, agentFromTemplate } from './lib/agents';
import { idbGet, idbSet, KeyVault, download } from './lib/storage';
import { ProviderError, listModels, streamChat, type WireMessage } from './lib/api';
import { classifyTask, costOf, messagesOf, planContext, routeModel, summaryInstruction } from './lib/tokens';

export type ViewId = 'chat' | 'agents' | 'graph' | 'providers' | 'ops' | 'connect' | 'settings';

interface UIState {
  view: ViewId;
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  activeConversationId: string | null;
  activeGraphId: string | null;
  editingAgentId: string | null;
  selectedProviderId: string | null;
  selectedModelProviderId: string | null;
}

export interface AppState extends Workspace {
  ui: UIState;
  ready: boolean;
}

const now = Date.now();

function defaultSettings(): Settings {
  return {
    lang: 'en', theme: 'vellum', accent: '#D2451E', density: 'normal', fontScale: 1,
    autoRoute: true, streaming: true, reduceMotion: false, persistKeys: false, locked: false,
    sidebarWidth: 264, panelWidth: 304,
  };
}

function seedTools(): ToolManifest[] {
  const t = (
    id: string, name: string, description: string, category: ToolManifest['category'],
    availability: ToolManifest['availability'], availabilityNote: string, sensitive = false,
  ): ToolManifest => ({ id, name, description, category, sensitive, enabled: true, requiresApproval: sensitive, availability, availabilityNote, inputSchema: '{}' });
  return [
    t('web.search', 'Web search', 'Search the open web through a search API you configure, or through a model with a native web-search tool.', 'web', 'provider', 'A plain browser page cannot scrape arbitrary origins (CORS). Requires either a provider-native web tool or your own search API key.'),
    t('web.fetch', 'Fetch URL', 'Retrieve a URL as text.', 'web', 'network-limited', 'Only works for endpoints that allow cross-origin reads from this page.'),
    t('browser.read', 'Read page', 'Read the current tab contents.', 'web', 'unavailable', 'A web page has no access to Chromium tabs, CDP or the OS. Requires the optional extension or a browser-automation provider API.'),
    t('browser.screenshot', 'Screenshot', 'Capture the visible tab.', 'web', 'unavailable', 'Same limitation as Read page — not reachable from a normal web app.'),
    t('repo.read', 'Read repository', 'GitHub REST: tree, file contents, branches.', 'repo', 'provider', 'Uses your personal access token against api.github.com. Requires a token with read access.'),
    t('repo.diff', 'Compare revisions', 'GitHub compare API for two refs.', 'repo', 'provider', 'Read-only compare.'),
    t('repo.write', 'Write repository', 'Create commits, branches or pull requests.', 'repo', 'provider', 'Gated behind explicit operator approval. Never runs unattended.'),
    t('files.read', 'Read local file', 'Read a file you attached or dropped into the workspace.', 'file', 'native', 'Runs entirely in the browser.'),
    t('files.write', 'Write local file', 'Emit a file download or store metadata in OPFS.', 'file', 'native', 'Runs entirely in the browser.'),
    t('image.generate', 'Generate image', 'POST to a provider image endpoint.', 'media', 'provider', 'Only available when the connected provider exposes an image endpoint.'),
    t('video.generate', 'Generate video', 'Submit and poll a video job.', 'media', 'provider', 'Only available when the connected provider exposes a video endpoint.'),
    t('audio.transcribe', 'Transcribe audio', 'Send audio to a speech-to-text endpoint.', 'media', 'provider', 'Requires a provider with an audio endpoint.'),
    t('agent.delegate', 'Delegate to agent', 'Hand a subtask to another agent in the graph.', 'agent', 'native', 'Runs in the local scheduler.'),
    t('agent.review', 'Request review', 'Ask a reviewer agent to sign off.', 'agent', 'native', 'Runs in the local scheduler.'),
    t('shell.execute', 'Execute command', 'Run a command in a sandbox.', 'system', 'unavailable', 'No backend exists in this product — a browser page cannot execute shell commands. Never claimed as available.'),
  ];
}

function seedWorkspace(): AppState {
  const providers = PROVIDER_PRESETS.map((p, i) => presetToProvider(p, i));
  const conversations: Conversation[] = [];
  const project: Project = {
    id: 'prj-default', name: 'Default workspace', instructions: '', memory: [],
    budgetTokens: 200_000, budgetUsd: 20, createdAt: now,
  };
  const agents: AgentConfig[] = TEMPLATES.slice(0, 8).map((t, i) => agentFromTemplate(t, 'openai', 'gpt-6.3-astra', i));
  const graph: AgentGraph = {
    id: 'grf-default', name: 'Delivery pipeline', projectId: project.id,
    nodes: [
      { id: 'n1', agentId: agents[0].id, x: 90, y: 120 },
      { id: 'n2', agentId: agents[2].id, x: 380, y: 60 },
      { id: 'n3', agentId: agents[6].id, x: 380, y: 220 },
      { id: 'n4', agentId: agents[7].id, x: 670, y: 140 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', kind: 'delegation' },
      { id: 'e2', from: 'n1', to: 'n3', kind: 'parallel' },
      { id: 'e3', from: 'n2', to: 'n4', kind: 'review' },
      { id: 'e4', from: 'n3', to: 'n4', kind: 'sequential' },
    ],
    groups: [],
  };
  return {
    projects: [project], providers, models: seedModels(), agents, graphs: [graph],
    conversations, skills: [], tools: seedTools(), usage: [],
    settings: defaultSettings(), activeProjectId: project.id,
    ui: {
      view: 'chat', leftOpen: true, rightOpen: true, leftWidth: 264, rightWidth: 304,
      activeConversationId: null, activeGraphId: graph.id, editingAgentId: null,
      selectedProviderId: null, selectedModelProviderId: null,
    },
    ready: false,
  };
}

interface Ctx {
  s: AppState;
  set: (fn: (prev: AppState) => AppState) => void;
  ready: boolean;
  /* conversations */
  newConversation: (mode?: RunMode) => string;
  send: (text: string, opts?: { mode?: RunMode; editId?: string; attachments?: Attachment[] }) => Promise<void>;
  stop: () => void;
  regenerate: () => Promise<void>;
  removeConversation: (id: string) => void;
  /* providers & models */
  upsertProvider: (p: ProviderConfig) => void;
  removeProvider: (id: string) => void;
  addKey: (providerId: string, label: string, secret: string) => Promise<void>;
  removeKey: (providerId: string, keyId: string) => void;
  testProvider: (id: string) => Promise<{ ok: boolean; detail: string }>;
  syncModels: (id: string) => Promise<void>;
  upsertModel: (m: ModelSpec) => void;
  removeModel: (providerId: string, modelId: string) => void;
  /* agents */
  upsertAgent: (a: AgentConfig) => void;
  removeAgent: (id: string) => void;
  addFromTemplate: (templateId: string) => void;
  /* graph */
  patchGraph: (fn: (g: AgentGraph) => AgentGraph, history?: boolean) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean; canRedo: boolean;
  /* misc */
  pushUsage: (u: UsageRecord) => void;
  updateSettings: (p: Partial<Settings>) => void;
  exportWorkspace: (withKeys: boolean) => void;
  importWorkspace: (json: string) => Promise<boolean>;
}

const WorkspaceCtx = createContext<Ctx | null>(null);
export const useWorkspace = () => {
  const c = useContext(WorkspaceCtx);
  if (!c) throw new Error('useWorkspace outside provider');
  return c;
};

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [s, setS] = useState<AppState>(() => seedWorkspace());
  const [ready, setReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const histRef = useRef<{ past: AgentGraph[]; future: AgentGraph[] }>({ past: [], future: [] });
  const [, force] = useState(0);

  const set = useCallback((fn: (prev: AppState) => AppState) => setS(fn), []);

  /* ------------------------------- hydration ------------------------------ */
  useEffect(() => {
    let alive = true;
    (async () => {
      const saved = await idbGet<AppState>('workspace');
      if (alive && saved) {
        setS((prev) => ({
          ...prev, ...saved,
          settings: { ...prev.settings, ...saved.settings },
          ui: { ...prev.ui, ...saved.ui, view: saved.ui?.view ?? 'chat' },
          ready: true,
        }));
      } else if (alive) {
        setS((p) => ({ ...p, ready: true }));
      }
      if (alive) setReady(true);
    })();
    return () => { alive = false; };
  }, []);

  /* persist (workspace contains no plaintext keys — those live in KeyVault) */
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const { ready: _r, ...rest } = s;
      void idbSet('workspace', rest);
    }, 500);
    return () => clearTimeout(t);
  }, [s, ready]);

  useEffect(() => {
    const unsub = KeyVault.subscribe(() => force((n) => n + 1));
    return () => { unsub(); };
  }, []);

  /* ------------------------------ conversations --------------------------- */
  const ensureConversation = useCallback((mode?: RunMode): string => {
    let id = s.ui.activeConversationId;
    if (!id) {
      const c: Conversation = {
        id: `cnv-${Date.now().toString(36)}`, projectId: s.activeProjectId,
        title: 'New session', createdAt: Date.now(), updatedAt: Date.now(), messages: [],
        mode: mode || 'ask', contextTokens: 0, budgetTokens: 200_000,
      };
      set((p) => ({ ...p, conversations: [c, ...p.conversations], ui: { ...p.ui, activeConversationId: c.id } }));
      id = c.id;
    }
    return id;
  }, [s.ui.activeConversationId, s.activeProjectId, set]);

  const newConversation = useCallback((mode: RunMode = 'ask') => {
    const c: Conversation = {
      id: `cnv-${Date.now().toString(36)}`, projectId: s.activeProjectId,
      title: 'New session', createdAt: Date.now(), updatedAt: Date.now(), messages: [],
      mode, contextTokens: 0, budgetTokens: 200_000,
    };
    set((p) => ({ ...p, conversations: [c, ...p.conversations], ui: { ...p.ui, activeConversationId: c.id } }));
    return c.id;
  }, [s.activeProjectId, set]);

  const removeConversation = useCallback((id: string) => {
    set((p) => ({
      ...p, conversations: p.conversations.filter((c) => c.id !== id),
      ui: { ...p.ui, activeConversationId: p.ui.activeConversationId === id ? (p.conversations.find((c) => c.id !== id)?.id ?? null) : p.ui.activeConversationId },
    }));
  }, [set]);

  const patchConversation = useCallback((id: string, fn: (c: Conversation) => Conversation) => {
    set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === id ? fn(c) : c)) }));
  }, [set]);

  const stop = useCallback(() => { abortRef.current?.abort(); }, []);

  const runCompletion = useCallback(async (convArg: Conversation, history: Message[], mode: RunMode) => {
    const state = s;
    const convId = convArg.id;
    const conv = state.conversations.find((c) => c.id === convId) || convArg;
    const providerId = conv.providerId || state.providers.find((p) => p.enabled && p.keys.length)?.id;
    const provider = state.providers.find((p) => p.id === providerId);
    const retryOf = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';
    if (!provider) {
      patchConversation(convId, (c) => ({ ...c, messages: [...c.messages, err('No provider selected. Add a key under Providers.', 'config', retryOf)] }));
      return;
    }
    const key = KeyVault.get(provider.id, provider.keys[0]?.id) || KeyVault.get(provider.id);
    if (!key) {
      patchConversation(convId, (c) => ({ ...c, messages: [...c.messages, err('No API key in memory for this provider. Add one under Providers — keys stay session-only.', 'auth', retryOf)] }));
      return;
    }
    const models = state.models.filter((m) => m.providerId === provider.id && !m.disabled);
    let modelId = conv.modelId || provider.defaultModel || models[0]?.id;
    const model = models.find((m) => m.id === modelId) || models[0];
    if (!model) {
      patchConversation(convId, (c) => ({ ...c, messages: [...c.messages, err(`Provider ${provider.name} has no enabled model. Add one in Models or run “Sync models”.`, 'models', retryOf)] }));
      return;
    }
    modelId = model.id;

    const agent = conv.agentId ? state.agents.find((a) => a.id === conv.agentId) : undefined;
    const system = buildSystem(state, conv, mode, agent);

    const wire: WireMessage[] = messagesOf(history);
    const reserve = agent?.maxOutputTokens ?? 2048;
    const plan = planContext(wire, system, {
      budgetTokens: conv.budgetTokens, contextWindow: model.caps.contextWindow, reserveOutput: reserve,
    });

    let routed: string | null = null;
    let routeReason = '';
    if (state.settings.autoRoute) {
      const task = classifyTask(history[history.length - 1]?.content || '', mode);
      // routing stays inside the connected provider — a model id from another
      // provider would be rejected by this endpoint
      const r = routeModel(task, models, modelId, plan.estimated, reserve);
      if (r.modelId !== modelId && models.some((m) => m.id === r.modelId)) {
        routed = r.modelId; routeReason = r.reason;
      }
    }
    const useModel = routed || modelId;
    const usedSpec = state.models.find((m) => m.id === useModel && m.providerId === provider.id) || model;

    const assistant: Message = {
      id: `msg-${Date.now().toString(36)}`, role: 'assistant', content: '', createdAt: Date.now(),
      model: useModel, providerId: provider.id, mode,
      trace: [
        { id: 't0', at: Date.now(), kind: 'route', label: routed ? `Routed to ${useModel}` : `Pinned ${useModel}`, detail: routeReason || undefined },
        { id: 't1', at: Date.now(), kind: 'info', label: `Context ${plan.estimated.toLocaleString()} est. tokens`, detail: plan.warnings.join(' · ') || undefined },
      ],
    };
    patchConversation(convId, (c) => ({ ...c, messages: [...c.messages, assistant] }));

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    streamingRef.current = true;
    const started = Date.now();
    let acc = '';

    const update = (fn: (m: Message) => Message) =>
      patchConversation(convId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === assistant.id ? fn(m) : m)) }));

    try {
      const res = await streamChat({
        provider, apiKey: key, model: useModel,
        messages: plan.kept.length ? plan.kept : wire,
        system: [system, plan.dropped ? summaryInstruction(plan.dropped) : ''].filter(Boolean).join('\n\n'),
        signal: ctrl.signal,
        temperature: agent?.temperature ?? 0.7,
        maxTokens: agent?.maxOutputTokens ?? 4096,
        reasoning: agent?.reasoning ?? (mode === 'think' || mode === 'plan' ? 'high' : undefined),
        onDelta: state.settings.streaming
          ? (t) => { if (!t) return; acc += t; update((m) => ({ ...m, content: acc })); }
          : undefined,
      });
      acc = res.text || acc;
      const est = res.usage.estimated;
      update((m) => ({
        ...m, content: acc || '_(empty response)_', usage: res.usage,
        trace: [...(m.trace || []), {
          id: 't2', at: Date.now(), kind: 'model',
          label: `${est ? '~' : ''}${(res.usage.input + res.usage.output).toLocaleString()} tokens in ${((Date.now() - started) / 1000).toFixed(1)}s`,
          detail: est ? 'Provider returned no usage block — figures are local estimates.' : 'Usage reported by the provider.',
          tokens: res.usage.input + res.usage.output,
        }],
      }));
      patchConversation(convId, (c) => ({
        ...c, updatedAt: Date.now(),
        title: c.title === 'New session' ? (history.find((m) => m.role === 'user')?.content || 'New session').slice(0, 48) : c.title,
        contextTokens: plan.estimated + res.usage.output,
        modelId: useModel, providerId: provider.id,
      }));
      pushUsage({
        at: Date.now(), providerId: provider.id, modelId: useModel, projectId: state.activeProjectId,
        input: res.usage.input, output: res.usage.output, cached: res.usage.cached,
        estimated: res.usage.estimated, costUsd: costOf(usedSpec, res.usage.input, res.usage.output, res.usage.cached), ok: true,
      });
    } catch (e) {
      const err = e as ProviderError;
      if (err.kind === 'aborted') {
        update((m) => ({ ...m, content: acc || '⏹ stopped', trace: [...(m.trace || []), { id: 'tx', at: Date.now(), kind: 'info', label: 'Cancelled by operator' }] }));
      } else {
        update((m) => ({
          ...m, error: `${err.message}`, retryOf,
          trace: [...(m.trace || []), { id: 'te', at: Date.now(), kind: 'error', label: `${err.kind.toUpperCase()} · ${err.message}`, detail: err.hint }],
          content: acc || '',
        }));
        pushUsage({ at: Date.now(), providerId: provider.id, modelId: useModel, input: plan.estimated, output: 0, cached: 0, estimated: true, costUsd: 0, ok: false });
      }
    } finally {
      streamingRef.current = false;
      abortRef.current = null;
    }
  }, [s, patchConversation]);

  const send = useCallback(async (text: string, opts?: { mode?: RunMode; editId?: string; attachments?: Attachment[] }) => {
    const body = text.trim();
    if (!body || streamingRef.current) return;
    const convId = ensureConversation(opts?.mode);
    // the conversation may have just been created in this same tick, so it is
    // rebuilt locally instead of being read back from stale render state
    const conv: Conversation = s.conversations.find((c) => c.id === convId) || {
      id: convId, projectId: s.activeProjectId, title: 'New session',
      createdAt: Date.now(), updatedAt: Date.now(), messages: [], mode: opts?.mode || 'ask',
      contextTokens: 0, budgetTokens: 200_000,
    };
    const mode = opts?.mode || conv.mode || 'ask';

    let history: Message[] = [...conv.messages];
    if (opts?.editId) {
      history = history.filter((m) => m.id !== opts.editId && m.id !== history[history.length - 1]?.id);
    }
    const userMsg: Message = { id: `msg-${Date.now().toString(36)}-u`, role: 'user', content: body, createdAt: Date.now(), mode, attachments: opts?.attachments };
    history.push(userMsg);
    patchConversation(convId, (c) => ({ ...c, messages: [...c.messages.filter((m) => !(opts?.editId && m.id === opts.editId)), userMsg], mode, updatedAt: Date.now() }));
    await runCompletion({ ...conv, mode, messages: history }, history, mode);
  }, [ensureConversation, s.conversations, s.activeProjectId, patchConversation, runCompletion]);

  const regenerate = useCallback(async () => {
    const conv = s.conversations.find((c) => c.id === s.ui.activeConversationId);
    if (!conv || streamingRef.current) return;
    const msgs = [...conv.messages];
    let lastUser: Message | undefined;
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') { lastUser = msgs[i]; break; }
    if (!lastUser) return;
    const trimmed = msgs.slice(0, msgs.lastIndexOf(lastUser) + 1);
    patchConversation(conv.id, (c) => ({ ...c, messages: trimmed }));
    await runCompletion(conv, trimmed, conv.mode);
  }, [s.conversations, s.ui.activeConversationId, patchConversation, runCompletion]);

  /* -------------------------------- providers ----------------------------- */
  const upsertProvider = useCallback((p: ProviderConfig) => {
    set((st) => {
      const exists = st.providers.some((x) => x.id === p.id);
      return { ...st, providers: exists ? st.providers.map((x) => (x.id === p.id ? p : x)) : [...st.providers, p] };
    });
  }, [set]);

  const removeProvider = useCallback((id: string) => {
    set((st) => ({ ...st, providers: st.providers.filter((p) => p.id !== id) }));
  }, [set]);

  const addKey = useCallback(async (providerId: string, label: string, secret: string) => {
    const id = `key-${Date.now().toString(36)}`;
    KeyVault.set(providerId, id, secret);
    set((st) => ({
      ...st, providers: st.providers.map((p) => p.id === providerId
        ? { ...p, keys: [...p.keys, { id, label: label || 'default', hint: `…${secret.slice(-4)}`, createdAt: Date.now() }] } : p),
    }));
    if (s.settings.persistKeys) await KeyVault.persist(providerId, id, secret);
  }, [set, s.settings.persistKeys]);

  const removeKey = useCallback((providerId: string, keyId: string) => {
    KeyVault.delete(providerId, keyId);
    set((st) => ({ ...st, providers: st.providers.map((p) => p.id === providerId ? { ...p, keys: p.keys.filter((k) => k.id !== keyId) } : p) }));
  }, [set]);

  const testProvider = useCallback(async (id: string) => {
    const p = s.providers.find((x) => x.id === id);
    if (!p) return { ok: false, detail: 'not found' };
    const key = KeyVault.get(p.id, p.keys[0]?.id) || KeyVault.get(p.id);
    if (!key) return { ok: false, detail: 'No key in memory — add one first.' };
    const { testConnection } = await import('./lib/api');
    const r = await testConnection(p, key);
    set((st) => ({ ...st, providers: st.providers.map((x) => (x.id === id ? { ...x, lastError: r.ok ? undefined : r.detail, lastOkAt: r.ok ? Date.now() : x.lastOkAt } : x)) }));
    return r;
  }, [s.providers, set]);

  const syncModels = useCallback(async (id: string) => {
    const p = s.providers.find((x) => x.id === id);
    if (!p) return;
    const key = KeyVault.get(p.id, p.keys[0]?.id) || KeyVault.get(p.id);
    if (!key) return;
    const ids = await listModels(p, key);
    set((st) => {
      const existing = new Set(st.models.filter((m) => m.providerId === id).map((m) => m.id));
      const add: ModelSpec[] = ids.filter((i) => !existing.has(i)).map((i) => ({
        id: i, providerId: id, label: i, source: 'unknown',
        caps: {
          contextWindow: null, maxOutput: null, inputPrice: null, outputPrice: null,
          streaming: 'unknown', tools: 'unknown', structured: 'unknown', imageIn: 'unknown', imageOut: 'unknown',
          audioIn: 'unknown', audioOut: 'unknown', videoIn: 'unknown', videoOut: 'unknown',
          reasoning: 'unknown', embeddings: 'unknown', files: 'unknown', webSearch: 'unknown',
        },
        notes: 'Discovered from the provider’s /models endpoint — capability fields are unknown until you fill them in.',
      }));
      return { ...st, models: [...st.models, ...add] };
    });
  }, [s.providers, set]);

  const upsertModel = useCallback((m: ModelSpec) => {
    set((st) => {
      const i = st.models.findIndex((x) => x.id === m.id && x.providerId === m.providerId);
      const next = [...st.models];
      if (i >= 0) next[i] = m; else next.push(m);
      return { ...st, models: next };
    });
  }, [set]);

  const removeModel = useCallback((providerId: string, modelId: string) => {
    set((st) => ({ ...st, models: st.models.filter((m) => !(m.providerId === providerId && m.id === modelId)) }));
  }, [set]);

  /* --------------------------------- agents ------------------------------- */
  const upsertAgent = useCallback((a: AgentConfig) => {
    set((st) => {
      const i = st.agents.findIndex((x) => x.id === a.id);
      const next = [...st.agents];
      if (i >= 0) next[i] = a; else next.push(a);
      return { ...st, agents: next };
    });
  }, [set]);

  const removeAgent = useCallback((id: string) => {
    set((st) => ({
      ...st, agents: st.agents.filter((a) => a.id !== id),
      graphs: st.graphs.map((g) => ({ ...g, nodes: g.nodes.filter((n) => n.agentId !== id) })),
    }));
  }, [set]);

  const addFromTemplate = useCallback((templateId: string) => {
    const t = TEMPLATES.find((x) => x.id === templateId);
    if (!t) return;
    set((st) => {
      const provider = st.providers.find((p) => p.enabled) || st.providers[0];
      const model = st.models.find((m) => m.providerId === provider?.id) || st.models[0];
      const a = agentFromTemplate(t, provider?.id || 'openai', model?.id || 'gpt-6.3-astra', st.agents.length);
      a.name = `${t.name} ${st.agents.filter((x) => x.templateId === t.id).length + 1}`;
      return { ...st, agents: [...st.agents, a], ui: { ...st.ui, view: 'agents', editingAgentId: a.id } };
    });
  }, [set]);

  /* ---------------------------------- graph ------------------------------- */
  const patchGraph = useCallback((fn: (g: AgentGraph) => AgentGraph, history = true) => {
    set((st) => {
      const gid = st.ui.activeGraphId || st.graphs[0]?.id;
      const g = st.graphs.find((x) => x.id === gid);
      if (!g) return st;
      if (history) {
        histRef.current.past = [...histRef.current.past.slice(-49), g];
        histRef.current.future = [];
        force((n) => n + 1);
      }
      return { ...st, graphs: st.graphs.map((x) => (x.id === gid ? fn(x) : x)) };
    });
  }, [set]);

  const undo = useCallback(() => {
    const h = histRef.current;
    if (!h.past.length) return;
    set((st) => {
      const gid = st.ui.activeGraphId || st.graphs[0]?.id;
      const prev = h.past.pop()!;
      const cur = st.graphs.find((x) => x.id === gid);
      if (cur) h.future.push(cur);
      force((n) => n + 1);
      return { ...st, graphs: st.graphs.map((x) => (x.id === gid ? prev : x)) };
    });
  }, [set]);

  const redo = useCallback(() => {
    const h = histRef.current;
    if (!h.future.length) return;
    set((st) => {
      const gid = st.ui.activeGraphId || st.graphs[0]?.id;
      const nxt = h.future.pop()!;
      const cur = st.graphs.find((x) => x.id === gid);
      if (cur) h.past.push(cur);
      force((n) => n + 1);
      return { ...st, graphs: st.graphs.map((x) => (x.id === gid ? nxt : x)) };
    });
  }, [set]);

  /* ---------------------------------- misc -------------------------------- */
  const pushUsage = useCallback((u: UsageRecord) => {
    set((st) => ({ ...st, usage: [...st.usage.slice(-1999), u] }));
  }, [set]);

  const updateSettings = useCallback((p: Partial<Settings>) => {
    set((st) => ({ ...st, settings: { ...st.settings, ...p } }));
  }, [set]);

  const exportWorkspace = useCallback((withKeys: boolean) => {
    const { ready: _r, ui: _ui, ...rest } = s;
    const payload: Record<string, unknown> = { app: 'astra-workbench', version: 1, exportedAt: new Date().toISOString(), data: rest };
    if (withKeys) payload.secrets = KeyVault.all();
    download(`astra-workspace-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2));
  }, [s]);

  const importWorkspace = useCallback(async (json: string) => {
    try {
      const p = JSON.parse(json);
      const data = (p.data || p) as AppState;
      if (p.secrets) for (const [k, v] of Object.entries(p.secrets as Record<string, string>)) {
        const [pid, kid] = k.split(/:(.+)/);
        KeyVault.set(pid, kid, v);
      }
      set((st) => ({ ...st, ...data, ready: true }));
      return true;
    } catch { return false; }
  }, [set]);

  const value = useMemo<Ctx>(() => ({
    s, set, ready, newConversation, send, stop, regenerate, removeConversation,
    upsertProvider, removeProvider, addKey, removeKey, testProvider, syncModels, upsertModel, removeModel,
    upsertAgent, removeAgent, addFromTemplate, patchGraph, undo, redo,
    canUndo: histRef.current.past.length > 0, canRedo: histRef.current.future.length > 0,
    pushUsage, updateSettings, exportWorkspace, importWorkspace,
  }), [s, set, ready, newConversation, send, stop, regenerate, removeConversation, upsertProvider, removeProvider,
    addKey, removeKey, testProvider, syncModels, upsertModel, removeModel, upsertAgent, removeAgent, addFromTemplate,
    patchGraph, undo, redo, pushUsage, updateSettings, exportWorkspace, importWorkspace]);

  return <WorkspaceCtx.Provider value={value}>{children}</WorkspaceCtx.Provider>;
}

function err(content: string, kind: string, retryOf = ''): Message {
  return {
    id: `msg-${Date.now().toString(36)}-e`, role: 'assistant', content: '', createdAt: Date.now(),
    error: content, retryOf,
    trace: [{ id: 'terr', at: Date.now(), kind: 'error', label: `${kind}: ${content}` }],
  };
}

export function buildSystem(state: AppState, conv: Conversation, mode: RunMode, agent?: AgentConfig): string {
  const project = state.projects.find((p) => p.id === conv.projectId);
  const modeRules: Record<RunMode, string> = {
    ask: 'Answer directly and concisely. Do not invent tools you do not have.',
    think: 'Think step by step before answering. Show the reasoning that changes the answer, then give a crisp final response.',
    plan: 'Produce a plan first: goal, steps, risks, unknowns, and what you need from the operator. Do not execute yet.',
    agent: 'You are running as an agent inside a multi-agent workspace. State your objective, act, then return a structured result with next actions.',
    research: 'Research mode: separate documented fact from inference, cite sources with URLs, and flag conflicting or stale claims.',
    code: 'Code mode: read before you write, keep edits minimal, output unified diffs, and never claim a test passed without running it.',
    creative: 'Creative mode: take real stylistic risks, but stay concrete and usable.',
  };
  const parts = [
    agent ? `You are “${agent.name}” — ${agent.role}. ${agent.description}` : 'You are Astra Workbench, a local-first multi-agent AI workspace running entirely in the user’s browser.',
    `Operating mode: ${mode.toUpperCase()}. ${modeRules[mode]}`,
    agent?.objectives ? `Objectives:\n${agent.objectives}` : '',
    agent?.constraints ? `Constraints:\n${agent.constraints}` : '',
    agent?.outputFormat ? `Preferred output format: ${agent.outputFormat}` : '',
    project?.instructions ? `Project instructions:\n${project.instructions}` : '',
    project?.memory?.length ? `Project memory:\n- ${project.memory.join('\n- ')}` : '',
    'You have no backend. Never claim to have run a shell command, opened a browser tab, or written to a repository unless the tool result in this conversation shows it.',
  ];
  return parts.filter(Boolean).join('\n\n');
}
