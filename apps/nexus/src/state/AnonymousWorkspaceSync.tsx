import { useEffect, useState } from "react";
import { COLLS, getState, setState, useStore } from "./store";
import { applyWorkspace, beginWorkspaceSync, normalizedWorkspace, sameWorkspace, stopWorkspaceSync, workspaceSnapshot } from "./backendSync";
import { translate } from "../core/i18n";
import { setProviderProxyVolatileToken } from "../core/providers/adapters";

const URL_KEY = "aroman.backend.url";
const TOKEN_KEY = "aroman.anonymous.workspace.tokens";
const URL_EVENT = "aroman-backend-url-changed";
const AUTH_EVENT = "aroman-account-session-changed";
let volatileToken: { backend: string; token: string } | undefined;
const backendKey = (base: string) => base.replace(/\/+$/, "");
export function anonymousTokenForBackend(base: string) {
  const backend = backendKey(base);
  try {
    const tokens = JSON.parse(localStorage.getItem(TOKEN_KEY) || "{}") as Record<string, string>;
    if (typeof tokens[backend] === "string") return tokens[backend];
  } catch { /* use an in-memory session */ }
  return volatileToken?.backend === backend ? volatileToken.token : "";
}
function rememberAnonymousToken(base: string, token: string) {
  const backend = backendKey(base);
  volatileToken = { backend, token };
  // Keep the backend provider-proxy bridge in step with the volatile token so
  // the chat layer can forward requests when the provider blocks browser calls.
  setProviderProxyVolatileToken({ baseUrl: backend, token });
  try {
    const tokens = JSON.parse(localStorage.getItem(TOKEN_KEY) || "{}") as Record<string, string>;
    tokens[backend] = token;
    localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
  } catch { /* in-memory session can still be used */ }
}

async function request<T>(base: string, token?: string, init: RequestInit = {}): Promise<T> {
  const endpoint = new URL(base);
  if ((endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) || endpoint.username || endpoint.password) {
    throw new Error(translate(getState().settings.lang, "Backend URL must use HTTPS and must not contain credentials."));
  }
  const response = await fetch(`${base.replace(/\/+$/, "")}${init.method === "POST" && !token ? "/v1/anonymous/workspace" : "/v1/workspace"}`, {
    ...init,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({})) as { error?: string; token?: string };
  if (!response.ok) throw Object.assign(new Error(body.error || `Backend returned HTTP ${response.status}`), { status: response.status });
  return body as T;
}

function hasLocalUserData(workspace: ReturnType<typeof workspaceSnapshot>) {
  const collections = workspace.collections;
  const contentCollections = COLLS.filter((name) => name !== "skills" && name !== "projects");
  if (contentCollections.some((name) => Object.keys((collections[name] || {}) as object).length > 0)) return true;
  const skills = (collections.skills || {}) as Record<string, { origin?: string }>;
  if (Object.entries(skills).some(([id, skill]) => !id.startsWith("builtin-") && skill.origin !== "built-in")) return true;
  const projects = Object.values((collections.projects || {}) as Record<string, { name?: string; instructions?: string; memory?: unknown[] }>);
  return projects.length > 1 || projects.some((project) => project.name !== "Personal" || !!project.instructions || !!project.memory?.length);
}

/** Starts anonymous backend workspace persistence independently of the Settings view. */
export function AnonymousWorkspaceSync() {
  const ready = useStore((state) => state.ready);
  const [base, setBase] = useState(() => { try { return localStorage.getItem(URL_KEY) || ""; } catch { return ""; } });
  const [authEpoch, setAuthEpoch] = useState(0);

  useEffect(() => {
    const onUrl = () => { try { setBase(localStorage.getItem(URL_KEY) || ""); } catch { setBase(""); } };
    const onAuth = () => setAuthEpoch((value) => value + 1);
    window.addEventListener(URL_EVENT, onUrl);
    window.addEventListener(AUTH_EVENT, onAuth);
    return () => { window.removeEventListener(URL_EVENT, onUrl); window.removeEventListener(AUTH_EVENT, onAuth); };
  }, []);

  useEffect(() => {
    if (!ready || base) return;
    let active = true;
    fetch(`${window.location.origin}/health`, { headers: { accept: "application/json" } })
      .then(async (response) => response.ok ? response.json() as Promise<{ service?: string }> : null)
      .then((health) => {
        if (!active || !["aroman-cloudflare-backend", "aroman-job-backend"].includes(health?.service ?? "")) return;
        try { localStorage.setItem(URL_KEY, window.location.origin); } catch { /* setting can still be used for this tab */ }
        window.dispatchEvent(new Event(URL_EVENT));
      })
      .catch(() => { /* separate static hosts configure the backend in Settings */ });
    return () => { active = false; };
  }, [ready, base]);

  useEffect(() => {
    if (!ready || !base) return;
    let active = true;
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("aroman.account.token")) return () => { active = false; };
    stopWorkspaceSync();

    (async () => {
      try {
        let anonymousToken = anonymousTokenForBackend(base);
        if (!anonymousToken) {
          const created = await request<{ token: string }>(base, undefined, { method: "POST", body: "{}" });
          if (!created.token) throw new Error(translate(getState().settings.lang, "The backend did not create a workspace session."));
          // Another tab may have completed bootstrap while this request was in flight.
          anonymousToken = anonymousTokenForBackend(base) || created.token;
          if (!anonymousTokenForBackend(base)) rememberAnonymousToken(base, anonymousToken);
        }
        const remote = await request<{ workspace: ReturnType<typeof workspaceSnapshot> | null; version: number }>(base, anonymousToken);
        if (!active) return;
        const local = workspaceSnapshot();
        if (!remote.workspace) {
          const saved = await request<{ version: number }>(base, anonymousToken, { method: "PUT", body: JSON.stringify({ workspace: local, version: remote.version }) });
          if (!active) return;
          beginWorkspaceSync(base, anonymousToken, saved.version);
        } else if (sameWorkspace(local, normalizedWorkspace(remote.workspace))) {
          beginWorkspaceSync(base, anonymousToken, remote.version);
        } else if (!hasLocalUserData(local)) {
          applyWorkspace(remote.workspace);
          beginWorkspaceSync(base, anonymousToken, remote.version);
        } else {
          setState({ backendSync: { status: "conflict", version: remote.version, error: translate(getState().settings.lang, "This browser and the backend have different workspace data. Choose which copy to use before syncing.") } });
        }
      } catch (error) {
        if (!active) return;
        const status = (error as { status?: number }).status;
        setState({ backendSync: {
          status: status && status < 500 ? "error" : "offline",
          version: getState().backendSync?.version || 0,
          error: error instanceof Error ? error.message : translate(getState().settings.lang, "Could not connect to the backend."),
        } });
      }
    })();
    return () => {
      active = false;
      if (typeof sessionStorage === "undefined" || !sessionStorage.getItem("aroman.account.token")) stopWorkspaceSync();
    };
  }, [ready, base, authEpoch]);

  return null;
}

export const backendUrlEventName = URL_EVENT;
export const accountSessionEventName = AUTH_EVENT;
