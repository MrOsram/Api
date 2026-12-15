import type { AgentResult, Run, TaskState, TraceEvent } from "../core/types";
import { normalizeBackendRoot, serverRequest } from "../core/backgroundRuns";
import { getState, update } from "./store";
import { readAccountSessionToken } from "./session";

const BACKEND_KEY = "aroman.backend.url";
const TERMINAL = new Set(["completed", "partial", "failed", "cancelled"]);
const pollers = new Map<string, number>();

export interface RemoteRunTask {
  id: string;
  agentId: string;
  objective: string;
  status: string;
  result?: unknown;
  error?: string | null;
  attempts?: number;
  completedAt?: string | null;
}

export interface RemoteRunDetails {
  id: string;
  projectId: string;
  objective: string;
  status: string;
  createdAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  heartbeatAt?: string | null;
  result?: unknown;
  error?: string | null;
  tasks?: RemoteRunTask[];
}

interface RemoteEvent {
  id: number;
  type: string;
  text: string;
  taskId?: string;
  createdAt: string;
}

interface RemoteEventsResponse {
  events: RemoteEvent[];
  nextCursor: number;
}

export interface BackgroundConnection {
  backend: string;
  token: string;
}

/** Account-backed cloud execution is deliberately separate from anonymous local workspaces. */
export function backgroundConnection(): BackgroundConnection | null {
  const token = readAccountSessionToken();
  if (!token || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(BACKEND_KEY) || "";
    if (!raw) return null;
    return { backend: normalizeBackendRoot(raw), token };
  } catch {
    return null;
  }
}

/** Submit only when every required provider key is already in the encrypted account vault. */
export async function submitBackgroundRun(
  payload: Record<string, unknown>,
  providerIds: string[],
): Promise<{ id: string; status: string } | null> {
  const connection = backgroundConnection();
  const required = [...new Set(providerIds.filter(Boolean))];
  if (!connection || !required.length) return null;
  try {
    const vault = await serverRequest<{ providers: { id: string }[] }>(
      connection.backend, connection.token, "/v1/account/providers",
    );
    const available = new Set((vault.providers || []).map((provider) => provider.id));
    if (required.some((providerId) => !available.has(providerId))) return null;
    const created = await serverRequest<{ id: string; status: string }>(
      connection.backend, connection.token, "/v1/runs",
      { method: "POST", body: JSON.stringify(payload) },
    );
    return created.id && created.status === "queued" ? created : null;
  } catch {
    // The local runtime remains available when the account vault or cloud endpoint is not ready.
    return null;
  }
}

function eventType(type: string): TraceEvent["type"] {
  if (type.includes("failed") || type.includes("error")) return "error";
  if (type.includes("started") || type.includes("running")) return "status";
  if (type.includes("complete") || type.includes("recovered")) return "info";
  if (type.includes("cancel")) return "info";
  return "info";
}

function remoteAgentResult(task: RemoteRunTask): AgentResult | undefined {
  if (task.status !== "completed" || !task.result || typeof task.result !== "object") return undefined;
  const stored = task.result as { result?: unknown; summary?: unknown };
  const result = String(stored.result ?? stored.summary ?? "");
  if (!result) return undefined;
  return {
    taskId: task.id, agentId: task.agentId, status: "completed", objective: task.objective,
    inputRefs: [], result, artifacts: [], decisions: [], warnings: [],
    usage: { input: 0, output: 0, cached: 0, estimated: true }, cost: 0, nextActions: [], summary: String(stored.summary ?? result),
  };
}

function applyRemoteRun(localRunId: string, remote: RemoteRunDetails, events: RemoteEventsResponse | undefined) {
  const local = getState().runs[localRunId];
  if (local) {
    const tasks: Record<string, TaskState> = { ...local.tasks };
    for (const remoteTask of remote.tasks || []) {
      const current = tasks[remoteTask.id];
      if (!current) continue;
      const status = (["queued", "running", "completed", "failed", "skipped", "cancelled"].includes(remoteTask.status)
        ? remoteTask.status : "failed") as TaskState["status"];
      tasks[remoteTask.id] = {
        ...current,
        status,
        attempts: remoteTask.attempts ?? current.attempts,
        error: remoteTask.error || undefined,
        endedAt: remoteTask.completedAt ? Date.parse(remoteTask.completedAt) || Date.now() : current.endedAt,
        result: remoteAgentResult(remoteTask) ?? current.result,
      };
    }
    const result = remote.result && typeof remote.result === "object"
      ? remote.result as { summary?: unknown }
      : undefined;
    const terminal = TERMINAL.has(remote.status);
    const trace = (events?.events || []).map((event): TraceEvent => ({
      ts: Date.parse(event.createdAt) || Date.now(),
      taskId: event.taskId,
      type: eventType(event.type),
      text: event.text,
    }));
    update("runs", localRunId, {
      ...local,
      status: (remote.status === "queued" || remote.status === "running" || TERMINAL.has(remote.status)
        ? remote.status : "failed") as Run["status"],
      tasks,
      finalText: typeof result?.summary === "string" ? result.summary : local.finalText,
      endedAt: terminal ? (remote.completedAt ? Date.parse(remote.completedAt) || Date.now() : Date.now()) : undefined,
      events: trace.length ? [...local.events.filter((event) => !event.detail?.startsWith("server-event:")), ...trace.map((event) => ({ ...event, detail: "server-event:" + (event.taskId || "") }))] : local.events,
      serverEventCursor: events?.nextCursor ?? local.serverEventCursor,
    });
  }
}

function applyRemoteMessage(conversationId: string, messageId: string, remote: RemoteRunDetails, events?: RemoteEventsResponse) {
  const conversation = getState().conversations[conversationId];
  if (!conversation) return;
  const result = remote.result && typeof remote.result === "object"
    ? remote.result as { summary?: unknown }
    : undefined;
  const terminal = TERMINAL.has(remote.status);
  const eventTrace = (events?.events || []).map((event): TraceEvent => ({
    ts: Date.parse(event.createdAt) || Date.now(),
    taskId: event.taskId,
    type: eventType(event.type),
    text: event.text,
  }));
  update("conversations", conversationId, (current) => ({
    ...current!,
    messages: current!.messages.map((message) => message.id !== messageId ? message : {
      ...message,
      streaming: false,
      serverRunStatus: (["queued", "running", "completed", "partial", "failed", "cancelled"].includes(remote.status)
        ? remote.status : "error") as NonNullable<typeof message.serverRunStatus>,
      serverEventCursor: events?.nextCursor ?? message.serverEventCursor,
      content: terminal
        ? (typeof result?.summary === "string" && result.summary ? result.summary
          : remote.error || (remote.status === "cancelled" ? "Cloud execution cancelled." : "Cloud execution ended without a result."))
        : message.content,
      error: remote.status === "failed" ? remote.error || "Cloud execution failed." : terminal ? undefined : message.error,
      notice: terminal
        ? (remote.status === "completed" ? "Cloud execution completed." : `Cloud execution ${remote.status}.`)
        : (remote.status === "running" ? "Running on the server. You can close this page." : "Queued on the server. You can close this page."),
      trace: eventTrace.length ? [...(message.trace || []), ...eventTrace] : message.trace,
    }),
  }));
}

async function pollOnce(key: string, remoteRunId: string, localRunId?: string, conversationId?: string, messageId?: string) {
  const connection = backgroundConnection();
  if (!connection) { pollers.delete(key); return; }
  try {
    const remote = await serverRequest<RemoteRunDetails>(
      connection.backend, connection.token, `/v1/runs/${encodeURIComponent(remoteRunId)}`,
    );
    const cursor = conversationId && messageId
      ? getState().conversations[conversationId]?.messages.find((message) => message.id === messageId)?.serverEventCursor ?? 0
      : localRunId ? getState().runs[localRunId]?.serverEventCursor ?? 0 : 0;
    let events: RemoteEventsResponse | undefined;
    try {
      events = await serverRequest<RemoteEventsResponse>(
        connection.backend, connection.token,
        `/v1/runs/${encodeURIComponent(remoteRunId)}/events?after=${cursor}`,
      );
    } catch { /* status/result remains authoritative if event history is unavailable */ }
    if (localRunId) applyRemoteRun(localRunId, remote, events);
    if (conversationId && messageId) applyRemoteMessage(conversationId, messageId, remote, events);
    if (TERMINAL.has(remote.status)) { pollers.delete(key); return; }
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 401 || status === 404) {
      if (conversationId && messageId) {
        const conversation = getState().conversations[conversationId];
        if (conversation) update("conversations", conversationId, (current) => ({
          ...current!,
          messages: current!.messages.map((message) => message.id === messageId
            ? { ...message, serverRunStatus: "error", error: error instanceof Error ? error.message : "Cloud run could not be restored." }
            : message),
        }));
      }
      pollers.delete(key);
      return;
    }
  }
  if (pollers.has(key)) {
    const timer = window.setTimeout(() => { void pollOnce(key, remoteRunId, localRunId, conversationId, messageId); }, 3_000);
    pollers.set(key, timer);
  }
}

function watch(key: string, remoteRunId: string, localRunId?: string, conversationId?: string, messageId?: string) {
  if (pollers.has(key)) return;
  pollers.set(key, -1);
  void pollOnce(key, remoteRunId, localRunId, conversationId, messageId);
}

/** Reattach persisted conversations and graph runs after every app boot or refresh. */
export function resumeBackgroundRuns(): void {
  if (typeof window === "undefined" || !backgroundConnection()) return;
  const state = getState();
  for (const run of Object.values(state.runs)) {
    if (run.serverRunId && !TERMINAL.has(run.status)) {
      watch(`run:${run.id}`, run.serverRunId, run.id);
    }
  }
  for (const conversation of Object.values(state.conversations)) {
    for (const message of conversation.messages) {
      if (message.serverRunId && message.serverRunStatus && !TERMINAL.has(message.serverRunStatus) && message.serverRunStatus !== "error") {
        watch(`message:${conversation.id}:${message.id}`, message.serverRunId, undefined, conversation.id, message.id);
      }
    }
  }
}
