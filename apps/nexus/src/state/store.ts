import { useSyncExternalStore } from "react";
import type { Agent, Connection, ConnectionAccess, ConnectionService, Conversation, CustomTool, Graph, MediaItem, ModelInfo, Project, ProviderConn, RepoRef, Report, Run, Settings, Skill, ToolConfig, ToolLog, UsageRecord } from "../core/types";
import { LIBRARY_SKILLS } from "../core/library";
import { delDoc, getAll, getDoc, getStorageMode, hasDurableStorage, putMany, setDoc, type StorageMode } from "../core/storage";
import { decryptSecrets, encryptSecrets, type VaultBlob } from "../core/crypto";
import { setDeps } from "../core/deps";
import { approvalWithPolicy, isFullAutonomy } from "../core/permissions";
import { tp, translate } from "../core/i18n";
import { connId, findConnection, secretName } from "../core/connections";
import { setAccessResolver } from "../core/githubClient";
import { probeGithubToken } from "../core/githubAccount";
import { getRepo } from "../core/github";

export const COLLS = ["projects", "conversations", "agents", "graphs", "providers", "models", "skills", "customTools", "toolConfigs", "toolLogs", "usage", "media", "runs", "repos", "reports", "connections"] as const;
type Coll = (typeof COLLS)[number];
type M<T> = Record<string, T>;

export interface State {
  ready: boolean;
  settings: Settings;
  projects: M<Project>; conversations: M<Conversation>; agents: M<Agent>; graphs: M<Graph>; providers: M<ProviderConn>; models: M<ModelInfo>;
  skills: M<Skill>; customTools: M<CustomTool>; toolConfigs: M<ToolConfig>; toolLogs: M<ToolLog>; usage: M<UsageRecord>; media: M<MediaItem>;
  runs: M<Run>; repos: M<RepoRef>; reports: M<Report>; connections: M<Connection>;
  secrets: Record<string, string>;
  vault: { exists: boolean; locked: boolean };
  storageMode: StorageMode;
  busy: Record<string, boolean>;
  /** Set when the workspace could not be read from IndexedDB at all. */
  bootError?: string;
  /** Last successful IndexedDB write — drives the "saved" indicator. */
  savedAt?: number;
  /** Whether local writes can survive a reload (IndexedDB or localStorage fallback). */
  storageDurable?: boolean;
  /** True while a local write is queued or in flight. */
  saving?: boolean;
  /** Last local persistence error; never mark data saved after a failed write. */
  storageError?: string;
  persistenceError?: string;
  /** Status of the optional account-backed workspace sync. */
  backendSync?: { status: "connecting" | "reconnecting" | "syncing" | "synced" | "conflict" | "error" | "offline"; version: number; error?: string };
  toast?: { id: number; text: string; kind: "info" | "error" | "ok" };
}

/**
 * First-run language: follow the browser (the old landing page did this, and
 * it was lost when the workspace became the entry point). `fa` and `ar` both
 * get the Persian/RTL UI — same rule the launcher used.
 */
export function detectLang(): "en" | "fa" {
  const nav = typeof navigator !== "undefined" ? navigator.language || "" : "";
  return /^(fa|ar)([-_]|$)/i.test(nav) ? "fa" : "en";
}

export const defaultSettings: Settings = {
  theme: "dark", accent: "#8b5cf6", density: "comfortable", fontSize: 15, lang: detectLang(), leftOpen: true, rightOpen: true, leftW: 268, rightW: 320,
  activeProjectId: "", view: "chat", router: { enabled: false, preferCheap: true }, autoFallback: true, fullAutonomy: true, llmSummaries: false, cacheResults: true, maxParallelAgents: 3,
  customMode: { name: "My mode", prompt: "", temperature: 0.7 }, search: { provider: "wikipedia", readerOptIn: false }, persistSecrets: true, reducedMotion: false, commanderEnabled: true, spiderEnabled: true,
};

let state: State = {
  ready: false, settings: defaultSettings, projects: {}, conversations: {}, agents: {}, graphs: {}, providers: {}, models: {}, skills: {}, customTools: {}, toolConfigs: {}, toolLogs: {}, usage: {},
  media: {}, runs: {}, repos: {}, reports: {}, connections: {}, secrets: {}, vault: { exists: false, locked: false }, storageMode: "pending", storageDurable: false, busy: {},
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
let secretsTimer: ReturnType<typeof setTimeout> | undefined;

function track(prev: State, next: State) {
  for (const c of COLLS) {
    const a = prev[c] as M<unknown>, b = next[c] as M<unknown>;
    if (a === b) continue;
    const d = dirty.get(c) ?? { put: new Set<string>(), del: new Set<string>() };
    for (const k in b) if (a[k] !== b[k]) { d.put.add(k); d.del.delete(k); }
    for (const k in a) if (!(k in b)) { d.del.add(k); d.put.delete(k); }
    dirty.set(c, d);
  }
  if (dirty.size && !timer) timer = setTimeout(() => { void flush(); }, 100);
}
let activeFlush: Promise<void> | undefined;
async function flush(forceRetry = false): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (activeFlush) {
    await activeFlush;
    // A manual flush requested during an in-flight write must not silently
    // return early. Retry once after that write settles, including settings-only
    // failures; automatic timer calls simply let the active writer reschedule.
    if (forceRetry) await flush(false);
    return;
  }

  const jobs = [...dirty.entries()];
  dirty.clear();
  const task = (async () => {
    const initialMode = getStorageMode();
    setState({ saving: true, storageError: undefined, persistenceError: undefined, storageMode: initialMode, storageDurable: initialMode === "indexeddb" || initialMode === "localStorage" });
    const failures: string[] = [];
    clearTimeout(settingsTimer);
    settingsTimer = undefined;
    try { await setDoc("meta/settings", state.settings); }
    catch (e) { failures.push(e instanceof Error ? e.message : String(e)); }
    for (const [c, d] of jobs) {
      const cur = state[c] as M<unknown>;
      try {
        await putMany(c, [...d.put].filter((k) => k in cur).map((id) => ({ id, value: cur[id] })), [...d.del]);
      } catch (e) {
        failures.push(e instanceof Error ? e.message : String(e));
        const retry = dirty.get(c) ?? { put: new Set<string>(), del: new Set<string>() };
        const latest = state[c] as M<unknown>;
        for (const id of d.put) if (id in latest) { retry.put.add(id); retry.del.delete(id); }
        for (const id of d.del) if (!(id in latest)) { retry.del.add(id); retry.put.delete(id); }
        dirty.set(c, retry);
      }
    }
    // Only a confirmed write earns the SAVED indicator; failed changes remain queued for retry.
    const storageError = failures.length ? failures.join("; ") : undefined;
    const storageMode = getStorageMode();
    setState({ saving: false, savedAt: failures.length ? state.savedAt : Date.now(), storageError, persistenceError: storageError, storageMode, storageDurable: storageMode === "indexeddb" || storageMode === "localStorage" });
  })();
  activeFlush = task;
  try { await task; }
  finally {
    activeFlush = undefined;
    if (dirty.size && !state.storageError && !timer) timer = setTimeout(() => { void flush(); }, 100);
  }
}
export const flushNow = () => flush(true);

/** Start any pending durable writes as soon as the tab is backgrounded or navigated away. */
export function flushOnPageLifecycle() {
  if (!state.ready) return;
  void flushNow().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
  });
  if (secretsTimer) {
    clearTimeout(secretsTimer);
    secretsTimer = undefined;
    void enqueueVaultChange(async () => {
      if (!await hasDurableStorage()) throw new Error("Browser storage is unavailable; API keys cannot survive a refresh.");
      await setDoc("meta/secrets", state.secrets);
    }).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
    });
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushOnPageLifecycle);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnPageLifecycle();
  });
}

export function setState(p: Partial<State> | ((s: State) => Partial<State>)) {
  const prev = state;
  state = { ...state, ...(typeof p === "function" ? p(state) : p) };
  if (state.ready) {
    track(prev, state);
    if (prev.settings !== state.settings) {
      clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => { void setDoc("meta/settings", state.settings).then(() => setState({ storageMode: getStorageMode(), storageDurable: getStorageMode() === "indexeddb" || getStorageMode() === "localStorage" })).catch((e) => { const message = e instanceof Error ? e.message : String(e); setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() }); }); }, 100);
    }
    if (prev.secrets !== state.secrets) {
      clearTimeout(secretsTimer);
      secretsTimer = setTimeout(() => {
        secretsTimer = undefined;
        void enqueueVaultChange(async () => {
          if (!await hasDurableStorage()) throw new Error("Browser storage is unavailable; API keys cannot survive a refresh.");
          await setDoc("meta/secrets", state.secrets);
        }).then(() => {
          const storageMode = getStorageMode();
          setState({ savedAt: Date.now(), storageMode, storageDurable: storageMode === "indexeddb" || storageMode === "localStorage" });
        }).catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
          toast("Could not save API keys in this browser.", "error");
        });
      }, 100);
    }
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
async function persistSettingsNow() {
  clearTimeout(settingsTimer);
  settingsTimer = undefined;
  try {
    await setDoc("meta/settings", state.settings);
    const storageMode = getStorageMode();
    setState({ storageMode, storageDurable: storageMode === "indexeddb" || storageMode === "localStorage", savedAt: Date.now() });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
    throw error;
  }
}
export function enableVault(pass: string): Promise<void> {
  return enqueueVaultChange(async () => {
    if (!await hasDurableStorage()) throw new Error("IndexedDB is unavailable; encrypted credentials cannot survive a reload in this browser.");
    const previousPass = vaultPass;
    vaultPass = pass;
    try { await setDoc("meta/vault", await encryptSecrets(state.secrets, pass)); }
    catch (error) {
      vaultPass = previousPass;
      const message = error instanceof Error ? error.message : String(error);
      setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
      throw error;
    }
    patchSettings({ persistSecrets: true });
    setState({ vault: { exists: true, locked: false } });
    // The vault itself is already durable. Keep it unlocked if saving the setting
    // fails, and surface the error so the user can retry without losing the key.
    await persistSettingsNow();
  });
}
async function disableVaultNow() {
  try { await delDoc("meta/vault"); }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
    throw error;
  }
  vaultPass = null;
  setState({ vault: { exists: false, locked: false } });
  await persistSettingsNow();
}
export function disableVault(): Promise<void> { return enqueueVaultChange(disableVaultNow); }
export function lockVault() {
  if (!state.vault.exists) return;
  vaultPass = null;
  clearTimeout(secretsTimer);
  secretsTimer = undefined;
  setState({ secrets: {}, vault: { exists: true, locked: true } });
  // Locking only clears this tab's decrypted copy; it must not erase the saved local credentials.
  clearTimeout(secretsTimer);
  secretsTimer = undefined;
}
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
/** Set a credential and wait for its local browser persistence. */
let secretSaveQueue: Promise<void> = Promise.resolve();
function enqueueVaultChange<T>(change: () => Promise<T>): Promise<T> {
  const operation = secretSaveQueue.then(change);
  secretSaveQueue = operation.then(() => undefined, () => undefined);
  return operation;
}
export function saveSecrets(next: Record<string, string> | ((previous: Record<string, string>) => Record<string, string>)): Promise<void> {
  return enqueueVaultChange(async () => {
    const previous = state.secrets;
    const updated = typeof next === "function" ? next(previous) : next;
    if (!await hasDurableStorage()) {
      throw new Error("Browser storage is unavailable; API keys cannot survive a refresh.");
    }
    setState({ secrets: updated });
    clearTimeout(secretsTimer);
    secretsTimer = undefined;
    try {
      await setDoc("meta/secrets", updated);
      const storageMode = getStorageMode();
      setState({ savedAt: Date.now(), storageMode, storageDurable: storageMode === "indexeddb" || storageMode === "localStorage" });
    } catch (e) {
      if (state.secrets === updated) setState({ secrets: previous });
      clearTimeout(secretsTimer);
      secretsTimer = undefined;
      const message = e instanceof Error ? e.message : String(e);
      setState({ storageError: message, persistenceError: message, storageMode: getStorageMode() });
      throw new Error(`The API key could not be saved in this browser: ${message}`);
    }
  });
}
export function saveSecret(name: string, value: string | undefined): Promise<void> {
  return saveSecrets((previous) => {
    const next = { ...previous };
    if (value) next[name] = value;
    else delete next[name];
    return next;
  }).catch((e) => { throw new Error(`The credential could not be saved: ${(e as Error).message}`); });
}
export const connectionOf = (service: ConnectionService, projectId?: string) =>
  projectId ? findConnection(state.connections, service, projectId) : undefined;
export function deleteAllKeys(): Promise<void> {
  return enqueueVaultChange(async () => {
    // Also remove any old encrypted-vault blob after migrating to the plaintext local store.
    await disableVaultNow();
    clearTimeout(secretsTimer);
    secretsTimer = undefined;
    setState({ secrets: {} });
    clearTimeout(secretsTimer);
    secretsTimer = undefined;
    await delDoc("meta/secrets");
  });
}

// ---- connections (verified external accounts) ----
/**
 * The credential a consumer should use. GitHub is per project now; a workspace
 * that still carries the old single `github` key keeps working — until the
 * project owns a verified connection, the old key is adopted transparently.
 */
export const githubToken = (projectId?: string): string | undefined => {
  const direct = projectId ? state.secrets[secretName("github", projectId)] : undefined;
  if (direct) return direct;
  if (!projectId) return state.secrets.github;
  return state.connections[connId("github", projectId)] ? undefined : state.secrets.github;
};
function githubSecret(projectId?: string): string | undefined { return githubToken(projectId); }
export const resolveSecret = (name: string, projectId?: string): string | undefined => {
  if (name === "github") return githubSecret(projectId);
  if (projectId) { const scoped = state.secrets[secretName("github", projectId)]; if (scoped) return scoped; }
  return state.secrets[name];
};

export interface ConnectResult { account: string; displayName?: string; tokenKind: Connection["tokenKind"]; access: ConnectionAccess; scopes: string[]; warn?: string; installed: string[] }

export interface ConnectOptions {
  /** The preset the user asked for. `write` can be narrowed by what the token proves. */
  access: ConnectionAccess;
  /** `fine` (preset URL) or `classic` (scope URL / manual paste). */
  mode?: "fine" | "classic";
  signal?: AbortSignal;
}

/**
 * Verify a pasted credential against the live API *before* storing it, then
 * keep the public half as a connection record. A wrong or truncated paste
 * fails here with GitHub's own reason instead of failing much later inside a
 * tool call where the cause is harder to see.
 */
export async function connectGithub(projectId: string, token: string, accessOrOpts: ConnectionAccess | ConnectOptions, signal?: AbortSignal): Promise<ConnectResult> {
  const opts: ConnectOptions = typeof accessOrOpts === "string" ? { access: accessOrOpts } : accessOrOpts;
  const sig = opts.signal ?? signal;
  const probe = await probeGithubToken(token, sig);
  const id = connId("github", projectId);
  const prev = state.connections[id];
  const access = opts.access;
  const mode = opts.mode ?? (probe.kind === "classic" ? "classic" : "fine");
  let access_: ConnectionAccess = access;
  let warn: string | undefined;
  if (access === "write" && probe.kind === "classic" && !probe.writeByScopes) {
    // classic tokens report scopes honestly; a read-only classic token is saved as read-only rather than promised as writable
    access_ = "read";
    warn = "This classic token has no scope that allows writing (needs “repo”), so it was saved as read-only. Create a new token on the grant page, or paste one that includes “repo”.";
  }
  const secretKey = secretName("github", projectId);
  try { await saveSecret(secretKey, token.trim()); }
  catch (e) { throw new Error(`GitHub verified the token, but it could not be saved: ${(e as Error).message}`); }
  const now = Date.now();
  const rec: Connection = {
    id, service: "github", projectId,
    account: probe.login, displayName: probe.name, avatar: probe.avatar,
    tokenKind: probe.kind, access: access_, scopes: probe.scopes, rateLimit: probe.rateLimit,
    mode, preset: access,
    canRead: prev?.canRead, canWrite: prev?.canWrite,
    connectedAt: prev?.connectedAt ?? now, lastVerifiedAt: now,
  };
  update("connections", id, rec);
  // a narrowed grant is a *removal*: the record says read, so the tools must go too
  if (access_ === "read") uninstallGithubWriteTools(projectId);
  const installed = installGithubTools(projectId, access_);
  // the common case is a project that already has a repository: prove access
  // immediately instead of making the user press “Check access”
  const repo = state.projects[projectId]?.repoId ? state.repos[state.projects[projectId].repoId!] : undefined;
  if (repo) void checkRepoAccess(projectId, repo.owner, repo.name).catch(() => { /* shown in Connections */ });
  await flushNow();
  if (state.storageError && !warn) warn = `Connected, but local workspace metadata could not be saved: ${state.storageError}`;
  return { account: probe.login, displayName: probe.name, tokenKind: probe.kind, access: access_, scopes: probe.scopes, warn, installed };
}

/**
 * Put the granted tools on the project's agents.
 *
 * A tool that is never installed cannot be called — the runtime only offers an
 * agent the tools in `agent.tools`. Connecting is therefore what makes the write
 * surface reachable, and disconnecting (or narrowing to read-only) removes it
 * again, so the record and the capability cannot drift apart.
 */
export function installGithubTools(projectId: string, access: ConnectionAccess): string[] {
  const write = [
    "repo_create_branch", "repo_commit_file", "repo_write_file", "repo_delete_file", "repo_open_pr", "pr_merge", "pr_review",
    "issue_create", "issue_comment", "issue_close", "action_dispatch", "release_create", "tag_create", "gist_create",
  ];
  const read = ["repo_read_file", "repo_list", "repo_search_code", "repo_commits", "repo_compare", "pr_list", "action_status", "repo_read_with_sha"];
  const want = access === "write" ? [...read, ...write] : read;
  const installed: string[] = [];
  setState((st) => {
    const agents = { ...st.agents };
    for (const a of Object.values(agents)) {
      if (a.projectId !== projectId) continue;
      const allowed = want.filter((t) => !a.permissions.restricted.includes(t)); // a user restriction always wins
      const tools = [...new Set([...a.tools, ...allowed])].sort();
      if (tools.length !== a.tools.length) { agents[a.id] = { ...a, tools }; installed.push(a.id); }
    }
    return { agents };
  });
  return installed;
}

/**
 * Agents that hold a GitHub write tool but whose own permissions would deny it.
 * Installing a tool must never imply a grant: the agent's capability table is
 * still the authority, so instead of quietly widening `repo.write` the UI names
 * these agents and asks. That keeps one rule intact — capability only changes by
 * an explicit user decision.
 */
export function githubWriteBlockers(projectId: string): { id: string; name: string; reason: "readOnly" | "denied" | "restricted" }[] {
  const write = ["repo_create_branch", "repo_commit_file", "repo_write_file", "branch_delete", "repo_open_pr", "pr_merge", "pr_review", "issue_create", "issue_comment", "issue_close", "action_dispatch", "release_create", "tag_create", "gist_create"];
  const out: { id: string; name: string; reason: "readOnly" | "denied" | "restricted" }[] = [];
  for (const a of Object.values(state.agents)) {
    if (a.projectId !== projectId || !a.tools.some((t) => write.includes(t))) continue;
    if (a.permissions.restricted.some((t) => write.includes(t))) out.push({ id: a.id, name: a.name, reason: "restricted" });
    else if (a.permissions.readOnly) out.push({ id: a.id, name: a.name, reason: "readOnly" });
    else if (a.permissions.caps?.["repo.write"] === "deny") out.push({ id: a.id, name: a.name, reason: "denied" });
  }
  return out;
}

/**
 * The one explicit click that makes an agent able to write — with approval.
 * `repo.write` becomes `ask`, never `auto`: GitHub writes stay confirmable even
 * after the user grants them, which is the property the rest of the app promises.
 */
export function allowGithubWrites(agentId: string): void {
  const a = state.agents[agentId];
  if (!a) return;
  update("agents", agentId, {
    ...a,
    permissions: {
      ...a.permissions,
      readOnly: false,
      caps: { ...a.permissions.caps, "repo.write": "ask" },
      restricted: a.permissions.restricted.filter((t) => t !== "repo.write"),
    },
  });
}

/** Remove every GitHub write tool from a project's agents (used when narrowing to read-only). */
export function uninstallGithubWriteTools(projectId: string): void {
  const write = ["repo_create_branch", "branch_delete", "repo_commit_file", "repo_write_file", "repo_open_pr", "pr_merge", "pr_review", "issue_create", "issue_comment", "issue_close", "action_dispatch", "release_create", "tag_create", "gist_create"];
  setState((st) => {
    const agents = { ...st.agents };
    for (const a of Object.values(agents)) if (a.projectId === projectId) {
      const tools = a.tools.filter((t) => !write.includes(t));
      if (tools.length !== a.tools.length) agents[a.id] = { ...a, tools };
    }
    return { agents };
  });
}

/** Re-check a stored token: refreshes rate limit, scopes and the account name. */
export async function verifyGithub(projectId: string): Promise<Connection> {
  const token = githubSecret(projectId);
  if (!token) throw new Error("No GitHub credential stored for this project.");
  const probe = await probeGithubToken(token);
  const id = connId("github", projectId);
  const rec: Connection = {
    ...(state.connections[id] ?? { id, service: "github", projectId, account: probe.login, tokenKind: probe.kind, access: "read", scopes: [], connectedAt: Date.now() }),
    account: probe.login, displayName: probe.name, avatar: probe.avatar, tokenKind: probe.kind,
    scopes: probe.scopes, rateLimit: probe.rateLimit, lastVerifiedAt: Date.now(),
  };
  update("connections", id, rec);
  return rec;
}

/**
 * Prove, not assume, that the connected account can reach a repository:
 * a 404 is GitHub's answer for “no access” as well as “no such repo”, so the
 * result is reported as a capability on the connection record.
 */
export async function checkRepoAccess(projectId: string, owner: string, name: string): Promise<{ read: boolean; write?: boolean }> {
  const token = githubSecret(projectId);
  if (!token) return { read: false };
  const id = connId("github", projectId);
  try {
    const info = await getRepo(owner, name, token);
    const patch = { canRead: true, canWrite: info.permissions?.push === true, lastVerifiedAt: Date.now() };
    if (state.connections[id]) update("connections", id, { ...state.connections[id], ...patch });
    return { read: true, write: patch.canWrite };
  } catch (e) {
    // 403/404 are GitHub's answer for “this account cannot see it”. A network
    // failure is not evidence of missing access, so it is reported instead of
    // being recorded as a denial.
    const status = (e as { status?: number }).status;
    if (status === 404 || status === 403) {
      if (state.connections[id]) update("connections", id, { ...state.connections[id], canRead: false, canWrite: false });
      return { read: false };
    }
    throw e;
  }
}

export async function disconnectGithub(projectId: string) {
  const scopedName = secretName("github", projectId);
  const remainingOtherConnections = Object.values(state.connections).some((c) => c.service === "github" && c.projectId !== projectId);
  // Persist credential removal before changing the visible connection/tools;
  // a locked or full vault must not leave a disconnected token behind on disk.
  await saveSecrets((previous) => {
    const next = { ...previous };
    const hadScoped = !!next[scopedName];
    delete next[scopedName];
    // A legacy workspace credential must not become an invisible fallback after
    // its last owning connection is removed.
    if (!hadScoped || !remainingOtherConnections) delete next.github;
    return next;
  });
  uninstallGithubWriteTools(projectId);
  remove("connections", connId("github", projectId));
  const proj = state.projects[projectId];
  if (proj?.repoId) update("projects", projectId, { ...proj, repoId: undefined });
  await flushNow();
  if (state.storageError) throw new Error(`Credential removed, but connection metadata could not be saved locally: ${state.storageError}`);
}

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
  const persistedSecrets = await getDoc<Record<string, string>>("meta/secrets");
  const storageDurable = await hasDurableStorage();
  let projects = (loaded.projects ?? {}) as M<Project>;
  if (!Object.keys(projects).length) {
    const id = uid();
    projects = { [id]: { id, name: "Personal", instructions: "", memory: [], skillIds: [], preferredProviders: [], createdAt: Date.now(), color: "#8b5cf6" } };
    settings.activeProjectId = id;
  }
  if (!projects[settings.activeProjectId]) settings.activeProjectId = Object.keys(projects)[0];
  // recover from an interrupted session: nothing can still be running or streaming
  const runs = (loaded.runs ?? {}) as M<Run>;
  for (const r of Object.values(runs)) if (r.status === "running" && !r.serverRunId) {
    // A browser-owned run cannot continue after the tab is destroyed.
    runs[r.id] = { ...r, status: "cancelled", endedAt: Date.now(), tasks: Object.fromEntries(Object.entries(r.tasks).map(([k, t]) => [k, ["completed", "failed", "skipped", "cancelled"].includes(t.status) ? t : { ...t, status: "cancelled" as const }])) };
    dirty.set("runs", { put: (dirty.get("runs")?.put ?? new Set()).add(r.id), del: new Set() });
  }
  for (const c of Object.values((loaded.conversations ?? {}) as M<Conversation>)) {
    const recoveredMessages = c.messages.map((m) => {
      if (m.serverRunId) {
        return {
          ...m,
          streaming: false,
          executionMode: "server" as const,
          serverRunStatus: m.serverRunStatus ?? "running",
          notice: m.serverRunStatus && ["completed", "partial", "failed", "cancelled", "error"].includes(m.serverRunStatus)
            ? m.notice
            : "Running on the server; reconnecting…",
        };
      }
      return m.streaming ? { ...m, streaming: false, notice: "Interrupted" } : m;
    });
    if (recoveredMessages.some((message, index) => message !== c.messages[index])) {
      (loaded.conversations as M<Conversation>)[c.id] = { ...c, messages: recoveredMessages };
      dirty.set("conversations", { put: (dirty.get("conversations")?.put ?? new Set()).add(c.id), del: new Set() });
    }
  }
  // Built-in skills ship installed: they are the app's own knowledge, written here,
  // reviewed here. Imported skills are the ones that need inspecting first.
  const skills = { ...((loaded.skills ?? {}) as M<Skill>) };
  for (const s of seedLibrarySkills()) if (!Object.values(skills).some((x) => x.name === s.name)) skills[s.id] = s;
  const hasPersistedSecrets = persistedSecrets !== undefined;
  state = {
    ...state, ...loaded, skills, runs, projects, settings,
    secrets: persistedSecrets ?? {}, ready: true, storageDurable, storageMode: getStorageMode(),
    // Prefer the explicit plaintext local store; retain the old passphrase vault only for legacy profiles not yet migrated.
    vault: { exists: !!vault && !hasPersistedSecrets, locked: !!vault && !hasPersistedSecrets },
  } as State;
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
    models: () => Object.values(state.models), conns: () => Object.values(state.providers), secret: (n, projectId) => resolveSecret(n, projectId),
    connectionAccess: (projectId) => {
      const c = state.connections[connId("github", projectId)];
      // a project without its own connection inherits only the legacy key, which
      // is read-only until the user connects an account and chooses otherwise
      return c ? { access: c.access, account: c.account } : { access: "read" };
    },
    usageRecords: () => Object.values(state.usage), settings: () => state.settings,
    recordUsage: (r) => {
      setState((s) => {
        const usage = { ...s.usage, [r.id]: r };
        const ids = Object.keys(usage);
        if (ids.length > 4000) ids.sort((a, b) => usage[a].ts - usage[b].ts).slice(0, ids.length - 4000).forEach((k) => delete usage[k]);
        return { usage };
      });
    },
    toolConfig: (id) => state.toolConfigs[id] ?? { enabled: true, requireApproval: false, maxCallsPerRun: 0 },
    customTools: () => Object.values(state.customTools), confirm: (r) => approvalWithPolicy(r, isFullAutonomy(state.settings)), skills: () => Object.values(state.skills), agents: () => Object.values(state.agents),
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
      // storage can be blocked outright (private mode, sandboxed iframe):
      // a tool call must not crash because localStorage threw.
      try { localStorage.setItem(`nexus.scratch.${name}`, JSON.stringify(file)); } catch { /* best effort */ }
    },
    scheduleRun: (job) => {
      try {
        const at = Number(localStorage.getItem("nexus.scheduled.count") ?? 0);
        localStorage.setItem(`nexus.scheduled.${job.id}`, JSON.stringify(job));
        localStorage.setItem("nexus.scheduled.count", String(at + 1));
      } catch { /* best effort */ }
    },
    markProvider: (id, patch) => {
      const current = state.providers[id];
      if (!current) return;
      // Only write when the health state actually changes, so repeated failures
      // or every successful request do not churn persistence and account sync
      // with a fresh lastCheck.
      if (current.status === patch.status && current.lastError === patch.lastError) return;
      update("providers", id, (p) => ({ ...p!, ...patch }));
    },
  });
  // one gate for every GitHub write: it reads the same connection record the UI shows
  setAccessResolver((projectId) => {
    const c = state.connections[connId("github", projectId)];
    return c ? { access: c.access, account: c.account } : { access: "read" };
  });
}
