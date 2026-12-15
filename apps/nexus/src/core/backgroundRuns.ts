import type { Agent, ModelInfo, ProviderConn } from "./types";

export const SERVER_AGENT_PROTOCOLS = ["openai-chat", "openai-responses", "anthropic-messages"] as const;
export type ServerAgentProtocol = (typeof SERVER_AGENT_PROTOCOLS)[number];

/** Server tools are intentionally a smaller allowlist than browser tools. */
export const SERVER_AGENT_TOOL_IDS = ["web_search", "fetch_url"] as const;
export type ServerAgentToolId = (typeof SERVER_AGENT_TOOL_IDS)[number];
export function isServerRunnableTool(toolId: string): toolId is ServerAgentToolId {
  return (SERVER_AGENT_TOOL_IDS as readonly string[]).includes(toolId);
}

export interface ServerRun {
  id: string;
  projectId: string;
  objective: string;
  status: "queued" | "running" | "completed" | "partial" | "failed" | "cancelled" | string;
  createdAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  result?: unknown;
  error?: string | null;
}

export function normalizeBackendRoot(value: string): string {
  const raw = value.trim();
  if (!raw) throw new Error("Backend URL is not configured.");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid backend root URL."); }
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password) {
    throw new Error("Backend URL must use HTTPS and must not contain credentials.");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Enter the backend root URL only, without a path, query, or fragment.");
  }
  return url.origin;
}

export function isServerRunnableProvider(provider: ProviderConn | undefined): provider is ProviderConn {
  if (!provider || !provider.enabled || !SERVER_AGENT_PROTOCOLS.includes(provider.protocol)) return false;
  const expectedAuth = provider.protocol === "anthropic-messages" ? "x-api-key" : "bearer";
  if (provider.auth !== expectedAuth) return false;
  try {
    const url = new URL(provider.baseUrl);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return url.protocol === "https:" && (!url.port || url.port === "443") && !local && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function buildBackgroundRunPayload(
  agent: Agent,
  model: ModelInfo,
  provider: ProviderConn,
  objective: string,
  projectId = agent.projectId,
) {
  const task = objective.trim();
  if (!task) throw new Error("Task objective cannot be empty.");
  if (task.length > 20_000) throw new Error("Task objective must be 20,000 characters or fewer.");
  if (!projectId || projectId !== agent.projectId) throw new Error("The selected agent does not belong to this project.");
  if (!agent.modelKey || agent.modelKey !== model.key || model.kind !== "chat" || model.providerId !== provider.id) {
    throw new Error("Choose a chat model that belongs to the selected provider.");
  }
  if (!isServerRunnableProvider(provider)) {
    throw new Error("The selected provider is not supported for server-side text runs.");
  }
  const serverTools = [...new Set(agent.tools)];
  const unsupportedTools = serverTools.filter((tool) => !isServerRunnableTool(tool));
  if (unsupportedTools.length) {
    throw new Error("These tools require the browser or a separate permissioned runtime and cannot run in the background: " + unsupportedTools.join(", "));
  }
  if (model.protocol && model.protocol !== provider.protocol) {
    throw new Error("The model protocol override differs from the provider protocol; remove the override before using a server run.");
  }

  const instructions = [agent.systemPrompt, agent.customInstructions, agent.objectives]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 40_000);

  return {
    projectId,
    objective: task,
    description: String(agent.description || "").slice(0, 2_000),
    instructions,
    constraints: String(agent.constraints || "").slice(0, 10_000),
    outputFormat: String(agent.outputFormat || "Provide a clear, concise response.").slice(0, 2_000),
    agent: {
      name: String(agent.name || "Server agent").slice(0, 120),
      role: String(agent.role || "assistant").slice(0, 300),
      description: String(agent.description || "").slice(0, 2_000),
      model: model.id,
      providerId: provider.id,
      tools: serverTools,
    },
  };
}

export async function serverRequest<T>(
  backendUrl: string,
  sessionToken: string,
  route: string,
  init: RequestInit = {},
): Promise<T> {
  const base = normalizeBackendRoot(backendUrl);
  if (!sessionToken) throw new Error("Sign in to your Aroman account to use server runs.");
  if (!route.startsWith("/v1/")) throw new Error("Invalid server API route.");
  const response = await fetch(`${base}${route}`, {
    ...init,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${sessionToken}`,
      ...init.headers,
    },
    signal: init.signal ?? AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) {
    const message = typeof body.error === "string" && body.error.trim()
      ? body.error.slice(0, 500)
      : `Backend returned HTTP ${response.status}.`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return body as T;
}
