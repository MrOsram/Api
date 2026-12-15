import { COLLS, defaultSettings, getState, setState, subscribe, type State } from "./store";
import { translate } from "../core/i18n";
import { backendRetryDelay, isTransientBackendError } from "./backendRetry";

type Workspace = { collections: Record<string, unknown>; settings: State["settings"] };
type RemoteWorkspace = { workspace: Workspace | null; version: number };
type SyncStatus = NonNullable<State["backendSync"]>;

let stopCurrent: (() => void) | undefined;
let remoteVersion: number | undefined;

export function workspaceSnapshot(): Workspace {
  const state = getState();
  return {
    collections: Object.fromEntries(COLLS.map((collection) => [collection, state[collection]])),
    settings: state.settings,
  };
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${Array.from(value, (item) => item === undefined ? "null" : stable(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined && typeof item !== "function" && typeof item !== "symbol");
    return `{${entries.sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export const sameWorkspace = (a: Workspace, b: Workspace) => stable(a) === stable(b);

export function normalizedWorkspace(input: Workspace): Workspace {
  const collections = input?.collections && typeof input.collections === "object" && !Array.isArray(input.collections)
    ? input.collections as Record<string, unknown>
    : {};
  const safeCollections = Object.fromEntries(COLLS.map((name) => {
    const value = collections[name];
    return [name, value && typeof value === "object" && !Array.isArray(value) ? value : {}];
  }));
  const settings = input?.settings && typeof input.settings === "object" && !Array.isArray(input.settings)
    ? input.settings as Partial<State["settings"]>
    : {};
  return { collections: safeCollections, settings: { ...defaultSettings, ...settings } };
}

export function applyWorkspace(input: Workspace) {
  const workspace = normalizedWorkspace(input);
  setState({
    ...workspace.collections,
    settings: workspace.settings,
  } as unknown as Partial<State>);
}

function refs() {
  const state = getState();
  return [state.settings, ...COLLS.map((collection) => state[collection])];
}
function changedRefs(a: unknown[], b: unknown[]) {
  return a.length !== b.length || a.some((value, index) => value !== b[index]);
}

async function api<T>(base: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base.replace(/\/+$/, "")}/v1/workspace`, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...init?.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) {
    const message = response.status === 404
      ? `${translate(getState().settings.lang, "The backend route was not found. Set Backend URL to the backend root only (not /health or /v1/...), and verify this host serves the Aroman API.")} (/v1/workspace)`
      : body.error || `Backend returned HTTP ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return body as T;
}

export function beginWorkspaceSync(base: string, token: string, version: number) {
  stopCurrent?.();
  let active = true;
  let saving = false;
  let polling = false;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryAttempt = 0;
  let lastRefs = refs();
  let lastSynced = stable(workspaceSnapshot());
  remoteVersion = version;

  const status = (value: SyncStatus["status"], error?: string) => {
    if (active) setState({ backendSync: { status: value, version: remoteVersion ?? version, error } });
  };
  const clearPending = () => { clearTimeout(pendingTimer); pendingTimer = undefined; };

  const queueSave = (delay = 700) => {
    if (!active) return;
    clearPending();
    pendingTimer = setTimeout(() => { pendingTimer = undefined; void saveLatest(); }, delay);
  };

  const saveLatest = async () => {
    if (!active || saving) return;
    const workspace = workspaceSnapshot();
    const serialized = stable(workspace);
    if (serialized === lastSynced) { status("synced"); return; }
    saving = true;
    status("syncing");
    try {
      const result = await api<{ version: number }>(base, token, {
        method: "PUT",
        body: JSON.stringify({ workspace, version: remoteVersion }),
      });
      remoteVersion = result.version;
      lastSynced = serialized;
      retryAttempt = 0;
      status("synced");
      if (stable(workspaceSnapshot()) !== lastSynced) queueSave(50);
    } catch (error) {
      const statusCode = (error as { status?: number }).status;
      if (statusCode === 409) {
        clearPending();
        status("conflict", error instanceof Error ? error.message : String(error));
      } else if (statusCode === 401) {
        status("error", "Your backend workspace session is no longer valid. Reconnect the backend to continue syncing.");
        stop();
      } else if (isTransientBackendError(error)) {
        status("reconnecting", error instanceof Error ? error.message : String(error));
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => queueSave(0), backendRetryDelay(retryAttempt++));
      } else {
        status("error", error instanceof Error ? error.message : String(error));
      }
    } finally { saving = false; }
  };

  const onStoreChange = () => {
    const nextRefs = refs();
    if (!changedRefs(lastRefs, nextRefs)) return;
    lastRefs = nextRefs;
    if (getState().backendSync?.status !== "conflict") queueSave();
  };
  const unsubscribe = subscribe(onStoreChange);

  const poll = async () => {
    if (!active || saving || polling || getState().backendSync?.status === "conflict") return;
    polling = true;
    try {
      const remote = await api<RemoteWorkspace>(base, token);
      retryAttempt = 0;
      if (!remote.workspace || remote.version <= (remoteVersion ?? version)) { status("synced"); return; }
      const local = workspaceSnapshot();
      if (stable(local) !== lastSynced) {
        status("conflict", "Workspace changed on another device while local changes are pending.");
        return;
      }
      const incoming = normalizedWorkspace(remote.workspace);
      lastSynced = stable(incoming);
      remoteVersion = remote.version;
      lastRefs = refs();
      applyWorkspace(incoming);
      status("synced");
    } catch (error) {
      if ((error as { status?: number }).status === 401) {
        status("error", "Your backend workspace session is no longer valid. Reconnect the backend to continue syncing.");
        stop();
      } else if ((error as { status?: number }).status === 409) {
        status("conflict", error instanceof Error ? error.message : String(error));
      } else if (isTransientBackendError(error)) {
        status("reconnecting", error instanceof Error ? error.message : String(error));
      } else status("error", error instanceof Error ? error.message : String(error));
    } finally { polling = false; }
  };
  const browserWindow = typeof window !== "undefined" ? window : undefined;
  const browserDocument = typeof document !== "undefined" ? document : undefined;
  const wake = () => { if (active && !saving && !polling) void poll(); };
  const onVisibility = () => { if (browserDocument?.visibilityState === "visible") wake(); };
  browserWindow?.addEventListener("online", wake);
  browserDocument?.addEventListener("visibilitychange", onVisibility);
  const pollTimer = setInterval(() => { void poll(); }, 20_000);

  function stop() {
    if (!active) return;
    active = false;
    clearPending();
    clearTimeout(retryTimer);
    clearInterval(pollTimer);
    browserWindow?.removeEventListener("online", wake);
    browserDocument?.removeEventListener("visibilitychange", onVisibility);
    unsubscribe();
    if (stopCurrent === stop) stopCurrent = undefined;
    remoteVersion = undefined;
  }
  stopCurrent = stop;
  status("synced");
  return stop;
}

export function stopWorkspaceSync() {
  stopCurrent?.();
  setState({ backendSync: undefined });
}
