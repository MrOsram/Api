import { useEffect, useMemo, useState } from "react";
import type { ServerRun } from "../core/backgroundRuns";
import { buildBackgroundRunPayload, isServerRunnableProvider, serverRequest } from "../core/backgroundRuns";
import { translate } from "../core/i18n";
import { accountSessionEventName, backendUrlEventName } from "../state/AnonymousWorkspaceSync";
import { patchSettings, useStore } from "../state/store";
import { Badge, Btn, Card, Field, Select, Textarea, useT } from "../ui/kit";

const BACKEND_KEY = "aroman.backend.url";
const ACCOUNT_TOKEN_KEY = "aroman.account.token";

function readConnection() {
  try {
    return {
      backend: localStorage.getItem(BACKEND_KEY) || "",
      token: sessionStorage.getItem(ACCOUNT_TOKEN_KEY) || "",
    };
  } catch {
    return { backend: "", token: "" };
  }
}

function resultSummary(run: ServerRun): string {
  if (typeof run.result === "string") {
    try {
      const parsed = JSON.parse(run.result) as { summary?: unknown };
      if (typeof parsed.summary === "string") return parsed.summary;
    } catch { /* legacy/plain-text result */ }
    return run.result;
  }
  if (run.result && typeof run.result === "object" && "summary" in run.result) {
    const summary = (run.result as { summary?: unknown }).summary;
    return typeof summary === "string" ? summary : "";
  }
  return "";
}

export function BackgroundRunsPanel() {
  const t = useT();
  const settings = useStore((state) => state.settings);
  const lang = useStore((state) => state.settings.lang);
  const agents = useStore((state) => state.agents);
  const models = useStore((state) => state.models);
  const providers = useStore((state) => state.providers);
  const [connection, setConnection] = useState(readConnection);
  const [serverRuns, setServerRuns] = useState<ServerRun[]>([]);
  const [vaultProviderIds, setVaultProviderIds] = useState<string[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [objective, setObjective] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refreshEpoch, setRefreshEpoch] = useState(0);

  const projectAgents = useMemo(
    () => Object.values(agents)
      .filter((agent) => agent.projectId === settings.activeProjectId)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [agents, settings.activeProjectId],
  );
  useEffect(() => {
    if (!projectAgents.some((agent) => agent.id === selectedAgentId)) {
      setSelectedAgentId(projectAgents[0]?.id || "");
    }
  }, [projectAgents, selectedAgentId]);

  const selectedAgent = projectAgents.find((agent) => agent.id === selectedAgentId);
  const selectedModel = selectedAgent?.modelKey ? models[selectedAgent.modelKey] : undefined;
  const selectedProvider = selectedModel ? providers[selectedModel.providerId] : undefined;
  const providerKeyUploaded = !!selectedProvider && vaultProviderIds.includes(selectedProvider.id);
  const modelReady = !!selectedAgent && !!selectedModel && selectedModel.kind === "chat"
    && !!selectedProvider && isServerRunnableProvider(selectedProvider)
    && (!selectedModel.protocol || selectedModel.protocol === selectedProvider.protocol);

  useEffect(() => {
    const refresh = () => setConnection(readConnection());
    window.addEventListener(accountSessionEventName, refresh);
    window.addEventListener(backendUrlEventName, refresh);
    return () => {
      window.removeEventListener(accountSessionEventName, refresh);
      window.removeEventListener(backendUrlEventName, refresh);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    if (!connection.backend || !connection.token) {
      setLoaded(true);
      setServerRuns([]);
      setVaultProviderIds([]);
      setError("");
      return () => { active = false; };
    }

    const load = async () => {
      let nextDelay = 30_000;
      try {
        const [runData, providerData] = await Promise.all([
          serverRequest<{ runs: ServerRun[] }>(connection.backend, connection.token, "/v1/runs"),
          serverRequest<{ providers: { id: string }[] }>(connection.backend, connection.token, "/v1/account/providers"),
        ]);
        if (!active) return;
        const rows = Array.isArray(runData.runs) ? runData.runs : [];
        setServerRuns(rows);
        setVaultProviderIds(Array.isArray(providerData.providers) ? providerData.providers.map((item) => item.id) : []);
        setError("");
        if (rows.some((run) => run.status === "queued" || run.status === "running")) nextDelay = 5_000;
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : translate(lang, "Could not load server runs."));
      } finally {
        if (active) {
          setLoaded(true);
          timer = window.setTimeout(() => { void load(); }, nextDelay);
        }
      }
    };
    void load();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [connection.backend, connection.token, refreshEpoch, lang]);

  const openSettings = () => patchSettings({ view: "settings" });
  const submit = async () => {
    if (!selectedAgent || !selectedModel || !selectedProvider || !modelReady || !providerKeyUploaded || !objective.trim()) return;
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const payload = buildBackgroundRunPayload(selectedAgent, selectedModel, selectedProvider, objective);
      const created = await serverRequest<{ id: string; status: string }>(
        connection.backend,
        connection.token,
        "/v1/runs",
        { method: "POST", body: JSON.stringify(payload) },
      );
      if (!created.id || created.status !== "queued") throw new Error(t("The backend did not confirm that the run was queued."));
      setObjective("");
      setNotice(t("Queued on the server. You can close this page; check back to see the result."));
      setRefreshEpoch((value) => value + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("Could not start the server run."));
    } finally {
      setSubmitting(false);
    }
  };

  const statusLabel = (status: string) => t(({
    queued: "Queued", running: "Working", completed: "Completed", partial: "Partially completed",
    failed: "Failed", cancelled: "Cancelled",
  } as Record<string, string>)[status] || "Unknown");
  const statusTone = (status: string): "ok" | "warn" | "err" | "neutral" =>
    status === "completed" ? "ok" : status === "failed" ? "err" : status === "partial" || status === "queued" || status === "running" ? "warn" : "neutral";

  let blocker = "";
  if (!connection.token) blocker = t("Sign in to enable background runs.");
  else if (!connection.backend) blocker = t("Connect the backend in Settings before starting a server run.");
  else if (!selectedAgent) blocker = t("Create an agent in this project first.");
  else if (!modelReady) blocker = t("Selected agent needs a supported remote text model. Choose a configured chat provider.");
  else if (!providerKeyUploaded) blocker = t("Server provider key missing. Upload this provider's key to your encrypted account vault in Settings.");
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{t("Remote background runs")}</h2><Badge tone="info">{t("Cloudflare queue")}</Badge></div>
          <p className="mt-1 text-xs leading-relaxed text-muted">{t("Queue a text task on Cloudflare. It continues after this browser or phone closes.")}</p>
        </div>
        <Btn s="sm" v="ghost" icon="refresh" disabled={!connection.backend || !connection.token} onClick={() => setRefreshEpoch((value) => value + 1)}>{t("Refresh runs")}</Btn>
      </div>

      <div className="rounded-lg border border-line bg-bg/50 p-3 text-xs leading-relaxed text-muted">
        {t("Only text generation runs on the server. Browser tools, local files, skills, approvals, and device resources stay on this device.")}
      </div>

      {!connection.token || !connection.backend ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3">
          <p className="min-w-0 flex-1 text-xs text-muted">{blocker}</p>
          <Btn s="sm" onClick={openSettings}>{t("Open account settings")}</Btn>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(12rem,0.8fr)_minmax(0,1.8fr)]">
            <Field label={t("Select an agent")}>
              <Select value={selectedAgentId} onChange={(event) => setSelectedAgentId(event.target.value)} disabled={!projectAgents.length}>
                {projectAgents.length
                  ? projectAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)
                  : <option value="">{t("No agents configured yet")}</option>}
              </Select>
            </Field>
            <Field label={t("Task objective")} hint={t("The selected agent's system prompt and instructions are included. Local tools and memory are not.")}>
              <Textarea rows={3} value={objective} onChange={(event) => setObjective(event.target.value)} placeholder={t("Describe the task for the server agent…")} dir="auto" />
            </Field>
          </div>
          {blocker && <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-xs text-amber-300" role="status">{blocker}</p>
            <Btn s="sm" v="ghost" onClick={openSettings}>{t("Open account settings")}</Btn>
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {selectedProvider && <span className="text-[11px] text-muted">{selectedProvider.name} · {selectedModel?.id || t("Model not selected")}</span>}
            <Btn v="primary" icon="play" disabled={submitting || !modelReady || !providerKeyUploaded || !objective.trim()} onClick={() => void submit()}>
              {submitting ? t("Submitting…") : t("Start server run")}
            </Btn>
          </div>
        </>
      )}

      {notice && <p role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2 text-xs text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="break-words rounded-lg border border-red-500/25 bg-red-500/5 p-2 text-xs text-red-300">{error}</p>}

      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">{t("Recent server runs")}</h3>
          <span className="text-[11px] text-muted">{serverRuns.length}</span>
        </div>
        {!loaded ? <p className="text-xs text-muted">{t("Loading server runs…")}</p> : serverRuns.length === 0
          ? <p className="text-xs text-muted">{t("No server runs yet.")}</p>
          : <div className="divide-y divide-line">
            {serverRuns.slice(0, 8).map((run) => {
              const summary = resultSummary(run);
              return <article key={run.id} className="space-y-1.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{run.objective}</span>
                  <Badge tone={statusTone(run.status)}>{statusLabel(run.status)}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted">
                  <span dir="ltr">{run.id.slice(0, 8)}</span>
                  <time>{run.createdAt ? new Date(run.createdAt).toLocaleString() : "—"}</time>
                </div>
                {summary && <p className="whitespace-pre-wrap break-words text-xs text-muted">{summary.slice(0, 1200)}</p>}
                {run.error && <p className="break-words text-xs text-red-300">{run.error.slice(0, 500)}</p>}
              </article>;
            })}
          </div>}
      </div>
    </Card>
  );
}
