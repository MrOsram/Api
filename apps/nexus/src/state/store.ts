import { useSyncExternalStore } from "react";
import type { Agent, Conversation, CustomTool, Graph, MediaItem, ModelInfo, Project, ProviderConn, RepoRef, Report, Run, Settings, Skill, ToolConfig, ToolLog, UsageRecord } from "../core/types";
import { LIBRARY_SKILLS } from "../core/library";
import { delDoc, getAll, getDoc, putMany, setDoc } from "../core/storage";
import { decryptSecrets, encryptSecrets, type VaultBlob } from "../core/crypto";
import { setDeps } from "../core/deps";
import { requestApproval } from "../core/permissions";
import { tp, translate } from "../core/i18n";

export const COLLS = ["projects", "conversations", "agents", "graphs", "providers", "models", "skills", "customTools", "toolConfigs", "toolLogs", "usage", "media", "runs", "repos", "reports"] as const;
type Coll = (typeof COLLS)[number];
type M<T> = Record<string, T>;

export interface State {
  ready: boolean;
  settings: Settings;
  projects: M<Project>; conversations: M<Conversation>; agents: M<Agent>; graphs: M<Graph>; providers: M<ProviderConn>; models: M<ModelInfo>;
  skills: M<Skill>; customTools: M<CustomTool>; toolConfigs: M<ToolConfig>; toolLogs: M<ToolLog>; usage: M<UsageRecord>; media: M<MediaItem>;
  runs: M<Run>; repos: M<RepoRef>; reports: M<Report>;
  secrets: Record<string, string>;
  vault: { exists: boolean; locked: boolean };
  busy: Record<string, boolean>;
  /** Set when the workspace could not be read from IndexedDB at all. */
  bootError?: string;
  /** Last successful IndexedDB write — drives the "saved" indicator. */
  savedAt?: number;
  /** True while a write is queued or in flight. */
  saving?: boolean;
  toast?: { id: number; text: string; kind: "info" | "error" | "ok" };
}

export const defaultSettings: Settings = {
  theme: "dark", accent: "#8b5cf6", density: "comfortable", fontSize: 15, lang: "en", leftOpen: true, rightOpen: true, leftW: 268, rightW: 320,
  activeProjectId: "", view: "chat", router: { enabled: false, preferCheap: true }, llmSummaries: false, cacheResults: true, maxParallelAgents: 3,
  customMode: { name: "My mode", prompt: "", temperature: 0.7 }, search: { provider: "wikipedia", readerOptIn: false }, persistSecrets: false, reducedMotion: false,
};

let state: State = {
  ready: false, settings: defaultSettings, projects: {}, conversations: {}, agents: {}, graphs: {}, providers: {}, models: {}, skills: {}, customTools: {}, toolConfigs: {}, toolLogs: {}, usage: {},
  media: {}, runs: {}, repos: {}, reports: {}, secrets: {}, vault: { exists: false, locked: false }, busy: {},
};
const listeners = new Set<() => void>();
export const getState = () => state;
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useStore<T>(sel: (s: State) => T): T { return useSyncExternalStore(subscribe, () => sel(state)); }

// ---- persistence (diff by reference per collection, debounced) ----
const dirty = new Map<Coll, { put: Set<string>; del: Set<string> }>();
let timer: ReturnType<typeof setTimeout> | undefined;
let settingsTimer: ReturnType<typeof setTimeout> | undefined;
let vaultPass: string | null = null;
let vaultTimer: ReturnType<typeof setTimeout> | undefined;

function track(prev: State, next: State) {
  for (const c of COLLS) {
    const a = prev[c] as M<unknown>, b = next[c] as M<unknown>;
    if (a === b) continue;
    const d = dirty.get(c) ?? { put: new Set<string>(), del: new Set<string>() };
    for (const k in b) if (a[k] !== b[k]) { d.put.add(k); d.del.delete(k); }
    for (const k in a) if (!(k in b)) { d.del.add(k); d.put.delete(k); }
    dirty.set(c, d);
  }
  if (dirty.size && !timer) timer = setTimeout(flush, 500);
}
async function flush() {
  timer = undefined;
  const jobs = [...dirty.entries()];
  dirty.clear();
  setState({ saving: true });
  for (const [c, d] of jobs) {
    const cur = state[c] as M<unknown>;
    try { await putMany(c, [...d.put].filter((k) => k in cur).map((id) => ({ id, value: cur[id] })), [...d.del]); } catch { /* quota: keep running in-memory */ }
  }
  // a queue that refilled while we were writing keeps the indicator honest
  setState({ saving: dirty.size > 0, savedAt: Date.now() });
}
export const flushNow = () => flush();

export function setState(p: Partial<State> | ((s: State) => Partial<State>)) {
  const prev = state;
  state = { ...state, ...(typeof p === "function" ? p(state) : p) };
  if (state.ready) {
    track(prev, state);
    if (prev.settings !== state.settings) { clearTimeout(settingsTimer); settingsTimer = setTimeout(() => setDoc("meta/settings", state.settings), 300); }
    if (prev.secrets !== state.secrets && state.settings.persistSecrets && vaultPass && !state.vault.locked) { clearTimeout(vaultTimer); vaultTimer = setTimeout(saveVault, 400); }
  }
  listeners.forEach((l) => l());
}
export const update = <K extends Coll>(c: K, id: string, v: State[K][string] | ((old: State[K][string] | undefined) => State[K][string])) =>
  setState((s) => ({ [c]: { ...(s[c] as M<unknown>), [id]: typeof v === "function" ? (v as (o: unknown) => unknown)((s[c] as M<unknown>)[id]) : v } }) as Partial<State>);
export const remove = <K extends Coll>(c: K, id: string) =>
  setState((s) => { const n = { ...(s[c] as M<unknown>) }; delete n[id]; return { [c]: n } as Partial<State>; });
export const patchSettings = (p: Partial<Settings>) => setState((s) => ({ settings: { ...s.settings, ...p } }));

let toastId = 0;
export function toast(text: string, kind: "info" | "error" | "ok" = "info") {
  const id = ++toastId;
  setState({ toast: { id, text: translate(state.settings.lang, text), kind } });
  setTimeout(() => { if (state.toast?.id === id) setState({ toast: undefined }); }, kind === "error" ? 7000 : 3500);
}
export function toastT(template: string, values: Record<string, string | number>, kind: "info" | "error" | "ok" = "info") {
  toast(tp(state.settings.lang, template, values), kind);
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

// ---- vault (encrypted secrets) ----
async function saveVault() {
  if (!vaultPass) return;
  const prev = await getDoc<VaultBlob>("meta/vault");
  await setDoc("meta/vault", await encryptSecrets(state.secrets, vaultPass, prev?.salt));
}
export async function enableVault(pass: string) {
  vaultPass = pass;
  await setDoc("meta/vault", await encryptSecrets(state.secrets, pass));
  patchSettings({ persistSecrets: true });
  setState({ vault: { exists: true, locked: false } });
}
export async function disableVault() { vaultPass = null; await delDoc("meta/vault"); patchSettings({ persistSecrets: false }); setState({ vault: { exists: false, locked: false } }); }
export function lockVault() { if (!state.vault.exists) return; vaultPass = null; setState({ secrets: {}, vault: { exists: true, locked: true } }); }
export async function unlockVault(pass: string) {
  const blob = await getDoc<VaultBlob>("meta/vault");
  if (!blob) throw new Error("No vault");
  const secrets = await decryptSecrets(blob, pass);
  vaultPass = pass;
  setState({ secrets, vault: { exists: true, locked: false } });
}
export function setSecret(name: string, value: string | undefined) {
  setState((s) => { const n = { ...s.secrets }; if (value) n[name] = value; else delete n[name]; return { secrets: n }; });
}
export async function deleteAllKeys() { setState({ secrets: {} }); if (state.vault.exists) await disableVault(); }

// ---- boot ----
/**
 * Read the whole workspace. A storage failure (private mode, a corrupted or
 * blocked database) used to leave `ready` false forever, so the app sat on the
 * splash with no explanation; it is now surfaced to the caller instead.
 */
async function loadWorkspace() {
  const loaded: Partial<State> = {};
  await Promise.all(COLLS.map(async (c) => { (loaded as Record<string, unknown>)[c] = await getAll(c); }));
  const settings = { ...defaultSettings, ...(await getDoc<Settings>("meta/settings")) };
  const vault = await getDoc<VaultBlob>("meta/vault");
  let projects = (loaded.projects ?? {}) as M<Project>;
  if (!Object.keys(projects).length) {
    const id = uid();
    projects = { [id]: { id, name: "Personal", instructions: "", memory: [], skillIds: [], preferredProviders: [], createdAt: Date.now(), color: "#8b5cf6" } };
    settings.activeProjectId = id;
  }
  if (!projects[settings.activeProjectId]) settings.activeProjectId = Object.keys(projects)[0];
  // recover from an interrupted session: nothing can still be running or streaming
  const runs = (loaded.runs ?? {}) as M<Run>;
  for (const r of Object.values(runs)) if (r.status === "running") {
    runs[r.id] = { ...r, status: "cancelled", endedAt: Date.now(), tasks: Object.fromEntries(Object.entries(r.tasks).map(([k, t]) => [k, ["completed", "failed", "skipped", "cancelled"].includes(t.status) ? t : { ...t, status: "cancelled" as const }])) };
    dirty.set("runs", { put: (dirty.get("runs")?.put ?? new Set()).add(r.id), del: new Set() });
  }
  for (const c of Object.values((loaded.conversations ?? {}) as M<Conversation>)) if (c.messages.some((m) => m.streaming)) {
    (loaded.conversations as M<Conversation>)[c.id] = { ...c, messages: c.messages.map((m) => (m.streaming ? { ...m, streaming: false, notice: "Interrupted" } : m)) };
    dirty.set("conversations", { put: (dirty.get("conversations")?.put ?? new Set()).add(c.id), del: new Set() });
  }
  // Built-in skills ship installed: they are the app's own knowledge, written here,
  // reviewed here. Imported skills are the ones that need inspecting first.
  const skills = { ...((loaded.skills ?? {}) as M<Skill>) };
  for (const s of seedLibrarySkills()) if (!Object.values(skills).some((x) => x.name === s.name)) skills[s.id] = s;
  state = { ...state, ...loaded, skills, runs, projects, settings, ready: true, vault: { exists: !!vault, locked: !!vault } } as State;
  dirty.set("projects", { put: new Set(Object.keys(projects)), del: new Set() });
  timer = setTimeout(flush, 100);
  listeners.forEach((l) => l());
}

/** Instantiates the built-in library skills exactly once per browser. */
function seedLibrarySkills(): Skill[] {
  return LIBRARY_SKILLS.map((s) => ({
    id: `builtin-${s.name}`,
    name: s.name, description: s.description, instructions: s.instructions || s.activation,
    requiredTools: s.requiredTools, permissions: [], dependencies: [],
    version: "1.0.0", scope: "global" as const,
    versions: [{ version: "1.0.0", instructions: s.instructions || s.activation, ts: 0 }],
    origin: "built-in", trusted: true, createdAt: 0,
    meta: {
      category: s.category, triggers: s.triggers, optionalTools: s.optionalTools, compatibility: s.compatibility,
      risk: s.risk, contextCost: s.contextCost, enabled: true, summary: s.summary, activation: s.activation,
      references: s.references, execution: s.execution,
    },
  }));
}

export async function boot() {
  try {
    await loadWorkspace();
  } catch (e) {
    // keep the workspace untouched: nothing was hydrated, so nothing can be
    // written back over the user's data by the recovery screen
    setState({ bootError: e instanceof Error ? e.message : String(e), ready: false });
  }
}

// ---- engine bridge ----
export function bindEngine() {
  setDeps({
    models: () => Object.values(state.models), conns: () => Object.values(state.providers), secret: (n) => state.secrets[n],
    usageRecords: () => Object.values(state.usage), settings: () => state.settings,
    recordUsage: (r) => {
      setState((s) => {
        const usage = { ...s.usage, [r.id]: r };
        const ids = Object.keys(usage);
        if (ids.length > 4000) ids.sort((a, b) => usage[a].ts - usage[b].ts).slice(0, ids.length - 4000).forEach((k) => delete usage[k]);
        return { usage };
      });
    },
    toolConfig: (id) => state.toolConfigs[id] ?? { enabled: true, requireApproval: false, maxCallsPerRun: 20 },
    customTools: () => Object.values(state.customTools), confirm: requestApproval, skills: () => Object.values(state.skills), agents: () => Object.values(state.agents),
    project: (id) => state.projects[id], repo: (pid) => { const r = state.projects[pid]?.repoId; return r ? state.repos[r] : undefined; },
    saveMemory: (pid, text) => update("projects", pid, (p) => ({ ...p!, memory: [...p!.memory, text].slice(-100) })),
    toolLogs: () => Object.values(state.toolLogs),
    logTool: (l) => setState((s) => { const t = { ...s.toolLogs, [l.id]: l }; const ids = Object.keys(t); if (ids.length > 300) ids.sort((a, b) => t[a].ts - t[b].ts).slice(0, ids.length - 300).forEach((k) => delete t[k]); return { toolLogs: t }; }),
    saveMedia: (m) => update("media", m.id, m),
    updateAgent: (id, patch) => update("agents", id, (a) => ({ ...a!, ...patch })),
    setMemory: (pid, memory) => update("projects", pid, (p) => ({ ...p!, memory })),
    recentTrace: (pid) => {
      const convs = Object.values(state.conversations).filter((c) => c.projectId === pid);
      const last = convs.sort((a, b) => (b.messages.at(-1)?.ts ?? 0) - (a.messages.at(-1)?.ts ?? 0))[0];
      return last?.messages.at(-1)?.trace;
    },
    saveScratch: (name, code) => {
      const file = { name, code, ts: Date.now() };
      localStorage.setItem(`nexus.scratch.${name}`, JSON.stringify(file));
    },
    scheduleRun: (job) => {
      const at = Number(localStorage.getItem("nexus.scheduled.count") ?? 0);
      localStorage.setItem(`nexus.scheduled.${job.id}`, JSON.stringify(job));
      localStorage.setItem("nexus.scheduled.count", String(at + 1));
    },
  });
}
