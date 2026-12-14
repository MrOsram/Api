import { useEffect, useState } from "react";
import { COLLS, defaultSettings, getState, setState, type State } from "../state/store";
import { Btn, Card, Field, Input, useT } from "./kit";

type Account = { id: string; email: string };
type WorkspaceSnapshot = { collections: Record<string, unknown>; settings: State["settings"] };
const URL_KEY = "aroman.backend.url";
const TOKEN_KEY = "aroman.account.token";

async function callApi<T>(base: string, token: string | undefined, route: string, init: RequestInit = {}): Promise<T> {
  const endpoint = new URL(base);
  if ((endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) || endpoint.username || endpoint.password) {
    throw new Error("Backend URL must use HTTPS and must not contain credentials.");
  }
  const response = await fetch(`${base.replace(/\/+$/, "")}${route}`, {
    ...init,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Backend returned HTTP ${response.status}`);
  return data as T;
}

export function PersonalAccountCard() {
  const t = useT();
  const [base, setBase] = useState(() => { try { return localStorage.getItem(URL_KEY) || ""; } catch { return ""; } });
  useEffect(() => {
    // A combined Cloudflare Worker serves both this UI and /health. Discover it
    // automatically so a freshly deployed site works without a second URL
    // setup step, including when the Worker uses a custom domain. Static hosts
    // (for example GitHub Pages) return something other than this health shape
    // and keep the explicit backend URL field available.
    if (base || typeof window === "undefined") return;
    let active = true;
    fetch(`${window.location.origin}/health`, { headers: { accept: "application/json" } })
      .then(async (response) => response.ok ? response.json() as Promise<{ service?: string }> : null)
      .then((health) => {
        if (!active || health?.service !== "aroman-cloudflare-backend") return;
        setBase(window.location.origin);
        try { localStorage.setItem(URL_KEY, window.location.origin); } catch { /* best effort */ }
      })
      .catch(() => { /* no colocated backend; user can enter its URL */ });
    return () => { active = false; };
  }, [base]);
  const [token, setToken] = useState(() => { try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; } });
  const [account, setAccount] = useState<Account | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [register, setRegister] = useState(false);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!base || !token) return;
    callApi<Account>(base, token, "/v1/auth/session").then(async (current) => {
      setAccount(current);
      const remote = await callApi<{ version: number }>(base, token, "/v1/workspace");
      setVersion(remote.version);
    }).catch(() => {
      setAccount(null); setToken("");
      try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* best effort */ }
    });
  }, [base]); // restore after the backend URL is loaded or auto-discovered

  const rememberBase = (value: string) => {
    const normalized = value.trim().replace(/\/+$/, "");
    setBase(normalized);
    try { localStorage.setItem(URL_KEY, normalized); } catch { /* best effort */ }
  };
  const authenticate = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await callApi<{ account: Account; token: string }>(base, undefined, `/v1/auth/${register ? "register" : "login"}`, {
        method: "POST", body: JSON.stringify({ email, password }),
      });
      setToken(result.token); setAccount(result.account); setPassword("");
      try { sessionStorage.setItem(TOKEN_KEY, result.token); } catch { /* session can still be used in memory */ }
      const remote = await callApi<{ version: number }>(base, result.token, "/v1/workspace");
      setVersion(remote.version);
      setMessage(t("Signed in to your personal workspace."));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not connect to the backend.")); }
    finally { setBusy(false); }
  };
  const signOut = async () => {
    setBusy(true);
    try { await callApi(base, token, "/v1/auth/session", { method: "DELETE" }); } catch { /* local sign-out still clears this session */ }
    setToken(""); setAccount(null); setVersion(0);
    try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* best effort */ }
    setBusy(false);
  };
  const saveWorkspace = async () => {
    setBusy(true); setMessage("");
    try {
      const state = getState();
      const snapshot: WorkspaceSnapshot = {
        collections: Object.fromEntries(COLLS.map((collection) => [collection, state[collection]])),
        settings: state.settings,
      };
      const saved = await callApi<{ version: number }>(base, token, "/v1/workspace", {
        method: "PUT", body: JSON.stringify({ workspace: snapshot, version }),
      });
      setVersion(saved.version); setMessage(t("Personal workspace saved to your account."));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not save the workspace.")); }
    finally { setBusy(false); }
  };
  const loadWorkspace = async () => {
    setBusy(true); setMessage("");
    try {
      const remote = await callApi<{ workspace: WorkspaceSnapshot | null; version: number }>(base, token, "/v1/workspace");
      if (!remote.workspace || !remote.workspace.collections || !remote.workspace.settings) throw new Error(t("This account has no saved workspace yet."));
      const collections = Object.fromEntries(COLLS.map((collection) => [collection, remote.workspace!.collections[collection] || {}]));
      // API credentials stay local in the browser's session or encrypted vault; they are never included in workspace sync.
      setState({ ...collections, settings: { ...defaultSettings, ...remote.workspace.settings } } as unknown as Partial<State>);
      setVersion(remote.version); setMessage(t("Personal workspace loaded from your account."));
    } catch (error) { setMessage(error instanceof Error ? error.message : t("Could not load the workspace.")); }
    finally { setBusy(false); }
  };

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("Personal account & workspace")}</h2>
        <p className="mt-1 text-xs text-muted">{t("Each person has a private account and workspace. API keys are added manually in Providers and stay in this browser's encrypted vault or session.")}</p>
      </div>
      <Field label={t("Backend URL")}><Input dir="ltr" value={base} placeholder="https://api.example.com" onChange={(event) => rememberBase(event.target.value)} /></Field>
      {account ? (
        <div className="space-y-3">
          <div className="text-sm">{t("Signed in as")} <span className="font-medium">{account.email}</span></div>
          <div className="flex flex-wrap gap-2">
            <Btn v="primary" disabled={busy || !base} onClick={saveWorkspace}>{t("Save workspace to account")}</Btn>
            <Btn disabled={busy || !base} onClick={loadWorkspace}>{t("Load workspace from account")}</Btn>
            <Btn v="ghost" disabled={busy} onClick={signOut}>{t("Sign out")}</Btn>
          </div>
          <p className="text-[11px] text-muted">{t("Workspace sync excludes API keys. Saving uses a version check to avoid overwriting changes from another device.")}</p>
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
      {message && <p role="status" className="break-words rounded-lg border border-line bg-bg/50 p-2 text-xs text-muted">{message}</p>}
    </Card>
  );
}
