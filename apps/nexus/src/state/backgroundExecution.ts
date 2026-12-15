import type { AgentResult, Run, TaskState, TraceEvent } from "../core/types";
import { normalizeBackendRoot, serverRequest } from "../core/backgroundRuns";
import { flushNow, getState, update } from "./store";
import { readAccountSessionToken } from "./session";

const BACKEND_KEY = "aroman.backend.url";
const REGISTRY_KEY = "aroman.background.runs";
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
export type BackgroundSubmitResult =
  | { ok: true; id: string; status: string }
  | { ok: false; reason: string };

export async function submitBackgroundRun(
  payload: Record<string, unknown>,
  providerIds: string[],
): Promise<BackgroundSubmitResult> {
  const connection = backgroundConnection();
  const required = [...new Set(providerIds.filter(Boolean))];
  if (!connection) return { ok: false, reason: "Sign in to a personal Aroman account and configure the backend to run this task in the cloud." };
  if (!required.length) return { ok: false, reason: "No server-compatible AI provider was selected." };
  try {
    const vault = await serverRequest<{ providers: { id: string }[] }>(
      connection.backend, connection.token, "/v1/account/providers",
    );
    const available = new Set((vault.providers || []).map((provider) => provider.id));
    const missing = required.filter((providerId) => !available.has(providerId));
    if (missing.length) {
      return { ok: false, reason: "The selected provider API key is not in your encrypted account vault. Open Settings → Personal account & workspace and upload the provider key to the vault." };
    }
    const created = await serverRequest<{ id: string; status: string }>(
      connection.backend, connection.token, "/v1/runs",
      { method: "POST", body: JSON.stringify(payload) },
    );
    if (!created.id || created.status !== "queued") {
      return { ok: false, reason: "The backend did not confirm that the task was queued." };
    }
    return { ok: true, id: created.id, status: created.status };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "The cloud backend could not accept this task." };
  }
}

interface RegisteredBackgroundRun {
  remoteRunId: string;
  localRunId?: string;
  conversationId?: string;
  messageId?: string;
  cursor?: number;
  createdAt: number;
}

function readRegistry(): RegisteredBackgroundRun[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(REGISTRY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) =>
      item && typeof item.remoteRunId === "string" &&
      (typeof item.localRunId === "string" || (typeof item.conversationId === "string" && typeof item.messageId === "string")),
    ) : [];
  } catch { return []; }
}

function writeRegistry(items: RegisteredBackgroundRun[]): void {
  try { localStorage.setItem(REGISTRY_KEY, JSON.stringify(items.slice(-200))); }
  catch { /* IndexedDB conversation/run records remain the secondary recovery source. */ }
}

/** Save a run-to-message link synchronously, before relying on debounced workspace persistence. */
export function registerBackgroundRun(input: Omit<RegisteredBackgroundRun, "createdAt">): void {
  const items = readRegistry();
  const existing = items.find((item) => item.remoteRunId === input.remoteRunId);
  const merged: RegisteredBackgroundRun = {
    ...existing,
    ...input,
    // Preserve the Activity link when the chat layer adds its conversation link,
    // and vice versa. A single remote run must update both projections.
    localRunId: input.localRunId ?? existing?.localRunId,
    conversationId: input.conversationId ?? existing?.conversationId,
    messageId: input.messageId ?? existing?.messageId,
    cursor: input.cursor ?? existing?.cursor,
    createdAt: existing?.createdAt ?? Date.now(),
  };
  writeRegistry([...items.filter((item) => item.remoteRunId !== input.remoteRunId), merged]);
}

/** Persist the event cursor so reconnecting does not depend on the last UI flush. */
function updateRegistryCursor(remoteRunId: string, cursor: number): void {
  writeRegistry(readRegistry().map((item) => item.remoteRunId === remoteRunId ? { ...item, cursor } : item));
}

function forgetBackgroundRun(remoteRunId: string): void {
  writeRegistry(readRegistry().filter((item) => item.remoteRunId !== remoteRunId));
}

export async function flushBackgroundLink(): Promise<void> {
  try { await flushNow(); } catch { /* The localStorage registry still restores the remote run. */ }
}

function eventType(type: string): TraceEvent["type"] {
  if (type.startsWith("tool_")) return "tool";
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
      executionMode: "server",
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
    const registryCursor = readRegistry().find((item) => item.remoteRunId === remoteRunId)?.cursor ?? 0;
    const cursor = conversationId && messageId
      ? getState().conversations[conversationId]?.messages.find((message) => message.id === messageId)?.serverEventCursor ?? registryCursor
      : localRunId ? getState().runs[localRunId]?.serverEventCursor ?? registryCursor : registryCursor;
    let events: RemoteEventsResponse | undefined;
    try {
      events = await serverRequest<RemoteEventsResponse>(
        connection.backend, connection.token,
        `/v1/runs/${encodeURIComponent(remoteRunId)}/events?after=${cursor}`,
      );
    } catch { /* status/result remains authoritative if event history is unavailable */ }
    if (events?.nextCursor !== undefined) updateRegistryCursor(remoteRunId, events.nextCursor);
    if (localRunId) applyRemoteRun(localRunId, remote, events);
    if (conversationId && messageId) applyRemoteMessage(conversationId, messageId, remote, events);
    if (TERMINAL.has(remote.status)) {
      forgetBackgroundRun(remoteRunId);
      pollers.delete(key);
      return;
    }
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
      if (status === 404) forgetBackgroundRun(remoteRunId);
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
  const registered = readRegistry();
  const seen = new Set<string>();

  // localStorage is written synchronously at enqueue time. This registry is the
  // primary recovery path; IndexedDB workspace records are a second source.
  for (const item of registered) {
    // Upgrade registry rows written by the previous release, which may contain
    // only the Activity run ID and not the chat message that displays its result.
    const linkedRun = item.localRunId
      ? state.runs[item.localRunId]
      : Object.values(state.runs).find((run) => run.serverRunId === item.remoteRunId);
    const linkedMessage = item.conversationId && item.messageId
      ? { conversationId: item.conversationId, messageId: item.messageId }
      : Object.values(state.conversations).flatMap((conversation) =>
          conversation.messages
            .filter((message) => message.serverRunId === item.remoteRunId)
            .map((message) => ({ conversationId: conversation.id, messageId: message.id })),
        )[0];
    const connection = {
      remoteRunId: item.remoteRunId,
      localRunId: item.localRunId ?? linkedRun?.id,
      conversationId: item.conversationId ?? linkedMessage?.conversationId,
      messageId: item.messageId ?? linkedMessage?.messageId,
      cursor: item.cursor,
    };
    if (connection.localRunId || (connection.conversationId && connection.messageId)) {
      registerBackgroundRun(connection);
    }
    seen.add(item.remoteRunId);
    const key = connection.localRunId
      ? `run:${connection.localRunId}`
      : connection.conversationId && connection.messageId
        ? `message:${connection.conversationId}:${connection.messageId}`
        : `remote:${item.remoteRunId}`;
    watch(key, item.remoteRunId, connection.localRunId, connection.conversationId, connection.messageId);
  }

  for (const run of Object.values(state.runs)) {
    if (run.serverRunId && !TERMINAL.has(run.status) && !seen.has(run.serverRunId)) {
      registerBackgroundRun({ remoteRunId: run.serverRunId, localRunId: run.id, cursor: run.serverEventCursor });
      watch(`run:${run.id}`, run.serverRunId, run.id);
      seen.add(run.serverRunId);
    }
  }
  for (const conversation of Object.values(state.conversations)) {
    for (const message of conversation.messages) {
      if (message.serverRunId && message.serverRunStatus && !TERMINAL.has(message.serverRunStatus) && message.serverRunStatus !== "error" && !seen.has(message.serverRunId)) {
        registerBackgroundRun({ remoteRunId: message.serverRunId, conversationId: conversation.id, messageId: message.id, cursor: message.serverEventCursor });
        watch(`message:${conversation.id}:${message.id}`, message.serverRunId, undefined, conversation.id, message.id);
        seen.add(message.serverRunId);
      }
    }
  }
}
