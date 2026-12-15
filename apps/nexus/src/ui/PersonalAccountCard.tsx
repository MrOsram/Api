import { useEffect, useState } from "react";
import { COLLS, getState, saveSecret, type State, useStore } from "../state/store";
import { translate } from "../core/i18n";
import { applyWorkspace, beginWorkspaceSync, normalizedWorkspace, sameWorkspace, stopWorkspaceSync, workspaceSnapshot } from "../state/backendSync";
import { Btn, Card, Field, Input, useT } from "./kit";
import { accountSessionEventName, anonymousTokenForBackend, backendUrlEventName } from "../state/AnonymousWorkspaceSync";
import { clearAccountSessionToken, readAccountSessionToken, writeAccountSessionToken } from "../state/session";

type Account = { id: string; email: string };
type WorkspaceSnapshot = { collections: Record<string, unknown>; settings: State["settings"] };
type RemoteProvider = { id: string; baseUrl: string; protocol: string };
const URL_KEY = "aroman.backend.url";

async function callApi<T>(base: string, token: string | undefined, route: string, init: RequestInit = {}): Promise<T> {
  const endpoint = new URL(base);
  if ((endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) || endpoint.username || endpoint.password) {
    throw new Error("Backend URL must use HTTPS and must not contain credentials.");
  }
  const response = await fetch(`${base.replace(/\/+$/, "")}${route}`, {
    ...init,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) {
    const message = response.status === 404
      ? `${translate(getState().settings.lang, "The backend route was not found. Set Backend URL to the backend root only (not /health or /v1/...), and verify this host serves the Aroman API.")} (${route})`
      : data.error || `Backend returned HTTP ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data as T;
}

function hasLocalUserData(workspace: WorkspaceSnapshot) {
  const collections = workspace.collections;
  const contentCollections = COLLS.filter((name) => name !== "skills" && name !== "projects");
  if (contentCollections.some((name) => Object.keys((collections[name] || {}) as object).length > 0)) return true;
  const skills = (collections.skills || {}) as Record<string, { origin?: string }>;
  if (Object.entries(skills).some(([id, skill]) => !id.startsWith("builtin-") && skill.origin !== "built-in")) return true;
  const projects = Object.values((collections.projects || {}) as Record<string, { name?: string; instructions?: string; memory?: unknown[] }>);
  return projects.length > 1 || projects.some((project) => project.name !== "Personal" || !!project.instructions || !!project.memory?.length);
}

export function PersonalAccountCard() {
  const t = useT();
  const [base, setBase] = useState(() => { try { return localStorage.getItem(URL_KEY) || ""; } catch { return ""; } });
  const [token, setToken] = useState(readAccountSessionToken);
  const [expanded, setExpanded] = useState(() => !!readAccountSessionToken());
  const [account, setAccount] = useState<Account | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const syncState = useStore((state) => state.backendSync);

  useEffect(() => {
    const onBackendUrl = () => { try { setBase(localStorage.getItem(URL_KEY) || ""); } catch { setBase(""); } };
    window.addEventListener(backendUrlEventName, onBackendUrl);
    return () => window.removeEventListener(backendUrlEventName, onBackendUrl);
  }, []);

  const bootstrapRemote = async (backend: string, personalToken: string) => {
    const remote = await callApi<{ workspace: WorkspaceSnapshot | null; version: number }>(backend, personalToken, "/v1/workspace");
    if (!remote.workspace) {
      const current = workspaceSnapshot();
      const saved = await callApi<{ version: number }>(backend, personalToken, "/v1/workspace", {
        method: "PUT", body: JSON.stringify({ workspace: current, version: remote.version }),
      });
      beginWorkspaceSync(backend, personalToken, saved.version);
      setMessage(t("Cloud backup created. Automatic workspace sync is active."));
      return;
    }
    const incoming = normalizedWorkspace(remote.workspace);
    const local = workspaceSnapshot();
    if (sameWorkspace(local, incoming)) {
      beginWorkspaceSync(backend, personalToken, remote.version);
      setMessage(t("Automatic workspace sync is active."));
      return;
    }
    if (!hasLocalUserData(local)) {
      applyWorkspace(incoming);
      beginWorkspaceSync(backend, personalToken, remote.version);
      setMessage(t("Cloud workspace restored. Automatic workspace sync is active."));
      return;
    }
    // Both sides have data: don't silently replace either copy. The user can
    // choose Load (cloud wins) or Save (this device wins) to start syncing.
    setMessage(t("This device and the cloud have different workspace data. Choose which copy to use to enable automatic sync."));
  };

  const chooseGuestWorkspace = async (useBackend: boolean) => {
    const guestToken = base ? anonymousTokenForBackend(base) : "";
    if (!base || !guestToken) return;
    setBusy(true); setMessage("");
    try {
      stopWorkspaceSync();
      if (useBackend) {
        const remote = await callApi<{ workspace: WorkspaceSnapshot | null; version: number }>(base, guestToken, "/v1/workspace");
        if (!remote.workspace) throw new Error(t("No backend workspace is saved yet."));
        applyWorkspace(remote.workspace);
        beginWorkspaceSync(base, guestToken, remote.version);
      } else {
        const current = workspaceSnapshot();
        const latest = await callApi<{ version: number }>(base, guestToken, "/v1/workspace");
        const saved = await callApi<{ version: number }>(base, guestToken, "/v1/workspace", {
          method: "PUT", body: JSON.stringify({ workspace: current, version: latest.version }),
        });
        beginWorkspaceSync(base, guestToken, saved.version);
      }
      setMessage(useBackend ? t("Backend workspace loaded and automatic sync is active.") : t("This browser's workspace was saved to the backend and automatic sync is active."));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not sync the workspace.")); }
    finally { setBusy(false); }
  };


  useEffect(() => {
    if (!base || !token) return;
    let active = true;
    stopWorkspaceSync();
    callApi<Account>(base, token, "/v1/auth/session").then(async (current) => {
      if (!active) return;
      setAccount(current);
      try { await bootstrapRemote(base, token); }
      catch (error) { if (active) setMessage(error instanceof Error ? error.message : t("Could not connect to the backend.")); }
    }).catch((error: unknown) => {
      if (!active) return;
      const status = (error as { status?: number })?.status;
      if (status === 401) {
        stopWorkspaceSync();
        setAccount(null); setToken("");
        clearAccountSessionToken();
        window.dispatchEvent(new Event(accountSessionEventName));
      } else {
        // A missing route or offline backend is not proof that the user's
        // credentials are invalid; keep the session so it can be retried.
        setMessage(error instanceof Error ? error.message : t("Could not connect to the backend."));
      }
    });
    return () => { active = false; };
  }, [base]); // restore the account and cloud workspace after the backend URL is loaded

  const rememberBase = (value: string) => {
    const normalized = value.trim().replace(/\/+$/, "");
    setBase(normalized);
    try { localStorage.setItem(URL_KEY, normalized); } catch { /* best effort */ }
    window.dispatchEvent(new Event(backendUrlEventName));
  };
  const authenticate = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await callApi<{ account: Account; token: string }>(base, undefined, `/v1/auth/${register ? "register" : "login"}`, {
        method: "POST", body: JSON.stringify({ email, password }),
      });
      stopWorkspaceSync();
      setToken(result.token); setAccount(result.account); setPassword("");
      writeAccountSessionToken(result.token);
      window.dispatchEvent(new Event(accountSessionEventName));
      await bootstrapRemote(base, result.token);
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not connect to the backend.")); }
    finally { setBusy(false); }
  };
  const signOut = async () => {
    setBusy(true);
    try { await callApi(base, token, "/v1/auth/session", { method: "DELETE" }); } catch { /* local sign-out still clears this session */ }
    stopWorkspaceSync();
    setToken(""); setAccount(null);
    clearAccountSessionToken();
    window.dispatchEvent(new Event(accountSessionEventName));
    setBusy(false);
  };
  const saveWorkspace = async () => {
    setBusy(true); setMessage("");
    try {
      stopWorkspaceSync();
      const current = workspaceSnapshot();
      // This button is an explicit choice to make this browser authoritative.
      // Read the latest version first, then keep the backend's optimistic lock.
      const latest = await callApi<{ version: number }>(base, token, "/v1/workspace");
      const saved = await callApi<{ version: number }>(base, token, "/v1/workspace", {
        method: "PUT", body: JSON.stringify({ workspace: current, version: latest.version }),
      });
      beginWorkspaceSync(base, token, saved.version);
      setMessage(t("Personal workspace saved. Automatic workspace sync is active."));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not save the workspace.")); }
    finally { setBusy(false); }
  };
  const loadWorkspace = async () => {
    setBusy(true); setMessage("");
    try {
      stopWorkspaceSync();
      const remote = await callApi<{ workspace: WorkspaceSnapshot | null; version: number }>(base, token, "/v1/workspace");
      if (!remote.workspace || !remote.workspace.collections || !remote.workspace.settings) throw new Error(t("This account has no saved workspace yet."));
      stopWorkspaceSync();
      applyWorkspace(remote.workspace);
      beginWorkspaceSync(base, token, remote.version);
      setMessage(t("Cloud workspace loaded. Automatic workspace sync is active."));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not load the workspace.")); }
    finally { setBusy(false); }
  };
  const uploadProviderKeys = async () => {
    setBusy(true); setMessage("");
    try {
      const current = getState();
      const providers = Object.values(current.providers).filter((provider) => current.secrets[`provider:${provider.id}`]);
      const tavilyKey = current.secrets.tavily || "";
      if (!providers.length && !tavilyKey) throw new Error(t("No provider API keys are available in this browser to upload."));
      for (const provider of providers) {
        await callApi(base, token, `/v1/account/providers/${encodeURIComponent(provider.id)}`, {
          method: "PUT", body: JSON.stringify({ apiKey: current.secrets[`provider:${provider.id}`], baseUrl: provider.baseUrl, protocol: provider.protocol }),
        });
      }
      if (tavilyKey) {
        await callApi(base, token, "/v1/account/providers/tavily", {
          method: "PUT", body: JSON.stringify({ apiKey: tavilyKey, baseUrl: "", protocol: "openai-chat" }),
        });
      }
      setMessage(t("Provider keys were encrypted and saved to your account vault.") + (tavilyKey ? " " + t("Tavily search key included.") : ""));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not sync provider keys.")); }
    finally { setBusy(false); }
  };
  const importProviderKeys = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await callApi<{ providers: RemoteProvider[] }>(base, token, "/v1/account/providers");
      if (!result.providers.length) throw new Error(t("No provider keys are saved in your account vault."));
      let imported = 0;
      for (const provider of result.providers) {
        const secret = await callApi<{ apiKey: string }>(base, token, `/v1/account/providers/${encodeURIComponent(provider.id)}/key`);
        await saveSecret(provider.id === "tavily" ? "tavily" : `provider:${provider.id}`, secret.apiKey);
        imported++;
      }
      setMessage(t("Imported {count} provider keys from the encrypted account vault.").replace("{count}", String(imported)));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not sync provider keys.")); }
    finally { setBusy(false); }
  };

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("Backend workspace")}</h2>
        <p className="mt-1 text-xs text-muted">{t("No account is needed. Your workspace is stored on the backend and linked to this browser by a private access token; create an account only for syncing across devices.")}</p>
      </div>
      {!account && syncState && <p className="text-xs text-muted" role="status">{t(syncState.status === "connecting" ? "Connecting to cloud workspace…" : syncState.status === "reconnecting" ? "Cloud workspace is reconnecting automatically." : syncState.status === "syncing" ? "Syncing workspace…" : syncState.status === "synced" ? "Backend workspace sync is active." : syncState.status === "conflict" ? "Sync paused because the workspace copies differ." : syncState.status === "offline" ? "Backend is offline; local changes will sync when it reconnects." : "Backend workspace sync needs attention.")}{syncState.error ? ` ${syncState.error}` : ""}</p>}
      {!account && syncState?.status === "conflict" && <div className="flex flex-wrap gap-2"><Btn v="primary" disabled={busy} onClick={() => void chooseGuestWorkspace(false)}>{t("Save this browser's workspace to backend")}</Btn><Btn disabled={busy} onClick={() => void chooseGuestWorkspace(true)}>{t("Load backend workspace")}</Btn></div>}
      {!account && !expanded ? (
        <Btn v="ghost" onClick={() => setExpanded(true)}>{t("Configure backend or optional account")}</Btn>
      ) : <>
      <Field label={t("Backend URL")} hint={t("Enter the backend root URL only; do not add /health or /v1 paths.")}><Input dir="ltr" value={base} placeholder="https://api.example.com" onChange={(event) => rememberBase(event.target.value)} /></Field>
      {account ? (
        <div className="space-y-3">
          <div className="text-sm">{t("Signed in as")} <span className="font-medium">{account.email}</span></div>
          <div className="flex flex-wrap gap-2">
            <Btn v="primary" disabled={busy || !base || ["connecting", "reconnecting", "syncing"].includes(syncState?.status ?? "")} onClick={saveWorkspace}>{t("Use this browser's workspace & enable sync")}</Btn>
            <Btn disabled={busy || !base || syncState?.status === "syncing"} onClick={loadWorkspace}>{t("Use cloud workspace & enable sync")}</Btn>
            <Btn v="ghost" disabled={busy} onClick={signOut}>{t("Sign out")}</Btn>
          </div>
          {syncState && <p className="text-xs text-muted" role="status">{t(syncState.status === "connecting" ? "Connecting to cloud workspace…" : syncState.status === "reconnecting" ? "Cloud workspace is reconnecting automatically." : syncState.status === "syncing" ? "Syncing workspace…" : syncState.status === "synced" ? "Automatic workspace sync is active." : syncState.status === "conflict" ? "Sync paused because this workspace changed on another device." : syncState.status === "offline" ? "Backend is offline; workspace sync will retry." : "Workspace sync needs attention.")}{syncState.error ? ` ${syncState.error}` : ""}</p>}
          <p className="text-[11px] text-muted">{t("All workspace collections and settings sync automatically. API credentials are excluded unless you explicitly store provider keys in the encrypted account vault.")}</p>
          <p className="text-[11px] text-muted">{t("The optional Tavily search key is also included in the encrypted vault, so web research can continue in background runs after this device is closed.")}</p>
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Btn disabled={busy} onClick={uploadProviderKeys}>{t("Upload provider keys to encrypted account vault")}</Btn>
            <Btn disabled={busy} onClick={importProviderKeys}>{t("Import provider keys from account vault")}</Btn>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Email")}><Input type="email" autoComplete="email" dir="ltr" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
            <Field label={t("Password (12 characters minimum)")}><Input type="password" autoComplete={register ? "new-password" : "current-password"} dir="ltr" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn v="primary" disabled={busy || !base || !email || !password} onClick={authenticate}>{register ? t("Create personal account") : t("Sign in")}</Btn>
            <Btn v="ghost" disabled={busy} onClick={() => { setRegister(!register); setMessage(""); }}>{register ? t("Already have an account? Sign in") : t("Create account")}</Btn>
          </div>
        </div>
      )}
      </>}
      {message && <p role="status" className="break-words rounded-lg border border-line bg-bg/50 p-2 text-xs text-muted">{message}</p>}
    </Card>
  );
}
