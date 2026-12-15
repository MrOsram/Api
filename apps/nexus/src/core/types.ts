// Central domain types. Pure types only: no runtime imports.
export type Lang = "en" | "fa";
export type Protocol = "openai-chat" | "openai-responses" | "anthropic-messages";
export type AuthType = "bearer" | "x-api-key" | "custom-header" | "none";
export type Effort = "none" | "low" | "medium" | "high" | "xhigh" | "max";
export type ReasoningLevel = "default" | Effort;
export type ModelKind = "chat" | "image" | "video" | "stt" | "tts" | "embedding";

/** undefined = Unknown (never presented as supported). */
export interface ModelCaps {
  streaming?: boolean; tools?: boolean; structured?: boolean; imageInput?: boolean; imageGen?: boolean;
  audioIn?: boolean; audioOut?: boolean; videoIn?: boolean; videoGen?: boolean; reasoning?: boolean;
  embeddings?: boolean; files?: boolean;
}

export interface ModelInfo {
  key: string; // `${providerId}::${id}`
  providerId: string;
  id: string;
  name: string;
  kind: ModelKind;
  contextWindow?: number;
  maxOutput?: number;
  priceIn?: number; // USD per 1M tokens
  priceOut?: number;
  priceCached?: number;
  caps: ModelCaps;
  efforts?: Effort[];
  tier?: 1 | 2 | 3 | 4;
  source: "seed" | "live" | "custom";
  protocol?: Protocol;
  note?: string;
}

export interface Endpoints { chat: string; responses: string; messages: string; models: string }
export interface VideoAdapter { kind: "openai-videos" | "none"; submit: string; status: string; content: string }

export interface ProviderConn {
  id: string;
  presetId: string;
  name: string;
  baseUrl: string;
  protocol: Protocol;
  auth: AuthType;
  authHeader?: string;
  headers: Record<string, string>;
  endpoints: Endpoints;
  maxTokensParam: "max_tokens" | "max_completion_tokens";
  streamUsage: boolean;
  idStyle?: "dash";
  timeoutMs: number;
  retries: number;
  maxConcurrency: number;
  enabled: boolean;
  defaultModel?: string;
  fallbackModel?: string; // model key
  budgetUsd?: number;
  policyNotice?: string;
  policyAck?: boolean;
  status: "unknown" | "ok" | "error";
  lastError?: string;
  lastCheck?: number;
  modelsFetchedAt?: number;
  video?: VideoAdapter;
  createdAt: number;
}

export interface Usage { input: number; output: number; cached: number; reasoning?: number; estimated: boolean }
export interface UsageRecord extends Usage {
  id: string; ts: number; providerId: string; modelKey: string; agentId?: string; projectId?: string;
  conversationId?: string; cost: number; kind: string;
}

export interface Attachment { id: string; name: string; mime: string; size: number; kind: "image" | "text" | "other"; dataUrl?: string; text?: string }
export interface Citation { n: number; title: string; url: string }
export interface ToolEvent { id: string; tool: string; args: unknown; result?: string; error?: string; status: "pending" | "running" | "done" | "error" | "denied"; ms?: number; agentId?: string }
export interface MediaRef { type: "image" | "video" | "audio"; url: string; prompt?: string }
export interface Message {
  id: string; role: "user" | "assistant" | "system"; content: string; ts: number;
  attachments?: Attachment[]; modelKey?: string; agentId?: string; usage?: Usage; cost?: number; toolEvents?: ToolEvent[];
  citations?: Citation[]; error?: string; streaming?: boolean; media?: MediaRef[]; mode?: string; runId?: string; notice?: string;
  /** Durable Cloudflare execution; survives a reload and is reattached on workspace boot. */
  serverRunId?: string; serverRunStatus?: "queued" | "running" | "completed" | "partial" | "failed" | "cancelled" | "error"; serverEventCursor?: number;
  executionMode?: "browser" | "server";
  /** Persisted execution trace: routing, model, tool, error and info steps. */
  trace?: TraceEvent[];
  /** Verification verdict recorded by the runtime after the run. */
  verification?: { checks: { name: string; status: "pass" | "warn" | "fail" | "skipped"; detail: string }[]; ok: boolean; unverified: boolean; score: number };
}

export type ModeId = "ask" | "think" | "plan" | "agent" | "research" | "code" | "creative" | "custom";
export interface Conversation {
  id: string; projectId: string; title: string; messages: Message[]; modelKey?: string; agentId?: string;
  mode: ModeId; reasoning: ReasoningLevel; summary?: { text: string; upTo: number }; tokenBudget?: number;
  auto: boolean; pinned?: boolean; createdAt: number; updatedAt: number;
}

export interface Project {
  id: string; name: string; instructions: string; memory: string[]; tokenBudget?: number; skillIds: string[];
  repoId?: string; preferredProviders: string[]; createdAt: number; color: string;
}

export type MemoryMode = "none" | "conversation" | "project" | "persistent" | "custom";
export type ExecMode = "manual" | "automatic" | "scheduled" | "on-demand" | "trigger";
export interface Agent {
  id: string; projectId: string; name: string; avatar: string; color: string; description: string; role: string; category: string;
  modelKey?: string; fallbackModelKey?: string; reasoning: ReasoningLevel; temperature: number; maxOutput: number; contextBudget: number;
  systemPrompt: string; customInstructions: string; objectives: string; constraints: string; outputFormat: string;
  tools: string[]; memory: MemoryMode; memoryRules: string; execution: ExecMode; skillIds: string[];
  limits: { tokenBudget: number; maxIterations: number; maxToolCalls: number; timeoutSec: number; maxRetries: number; priority: number; concurrency: number };
  permissions: AgentPermissions;
  templateId?: string; createdAt: number;
  /** Capability profile version for generated agents; permits safe one-time defaults migration. */
  autoCapabilityVersion?: number;
}

/**
 * Capability-based permissions. Each capability is independent and is evaluated in
 * runtime code (never in a prompt). "ask" pauses the run for a human; "deny" fails
 * the call honestly instead of pretending.
 */
export type PermitMode = "auto" | "ask" | "deny";
export type Capability =
  | "tool.discover" | "tool.execute" | "file.read" | "file.write"
  | "browser.read" | "browser.interact" | "repo.read" | "repo.write"
  | "search" | "media" | "delegate" | "external_api" | "local_storage";
export const CAPABILITIES: Capability[] = [
  "tool.discover", "tool.execute", "file.read", "file.write", "browser.read", "browser.interact",
  "repo.read", "repo.write", "search", "media", "delegate", "external_api", "local_storage",
];
export const PERMIT_DEFAULT: PermitMode = "auto";

export interface AgentPermissions {
  /** Legacy flags, still honoured so existing agents keep working. */
  readOnly?: boolean; approvalRequired?: boolean; restricted: string[];
  caps?: Partial<Record<Capability, PermitMode>>;
}

/** Permission modes are ordered: a delegated run may only narrow, never widen. */
export const PERMIT_RANK: Record<PermitMode, number> = { deny: 0, ask: 1, auto: 2 };
export function narrower(a: PermitMode, b: PermitMode): PermitMode {
  return PERMIT_RANK[a] <= PERMIT_RANK[b] ? a : b;
}

export type EdgeType = "sequential" | "parallel" | "conditional" | "delegation" | "review" | "feedback" | "hierarchical" | "supervisor" | "artifact" | "approval";
export interface GraphEdge { id: string; from: string; to: string; type: EdgeType; condition?: string; /** Let synthesis consume available results when this upstream task fails. */ tolerateFailure?: boolean }
export interface GraphGroup { id: string; name: string; color: string; collapsed: boolean; members: string[] }
export interface Graph { projectId: string; nodes: Record<string, { x: number; y: number }>; edges: GraphEdge[]; groups: GraphGroup[]; maxLoops: number; maxParallel: number }

export interface Artifact { id: string; name: string; mime: string; content: string }
export interface AgentResult {
  taskId: string; agentId: string; status: "completed" | "failed" | "needs_input"; objective: string; inputRefs: string[];
  result: string; artifacts: Artifact[]; decisions: string[]; warnings: string[]; usage: Usage; cost: number; nextActions: string[];
  decision?: string; verdict?: "approve" | "revise"; modelKey?: string; summary: string;
  /** Post-run verification: proves the run worked, rather than trusting a 200. */
  verification?: { checks: { name: string; status: "pass" | "warn" | "fail" | "skipped"; detail: string }[]; ok: boolean; unverified: boolean; score: number };
}
export type TaskStatus = "queued" | "planning" | "running" | "tool" | "waiting_approval" | "completed" | "failed" | "cancelled" | "skipped";
export interface TaskState {
  id: string; agentId: string; phase: "main" | "synth"; deps: string[]; status: TaskStatus; result?: AgentResult; error?: string;
  startedAt?: number; endedAt?: number; attempts: number; loop: number; feedback?: string; modelKey?: string;
}
export interface TraceEvent {
  ts: number; taskId?: string; agentId?: string;
  type: "status" | "tool" | "model" | "route" | "info" | "error" | "approval" | "plan" | "verify" | "skill";
  text: string; detail?: string; tokens?: number;
}
export interface Run {
  id: string; projectId: string; title: string; objective: string; status: "queued" | "running" | "completed" | "failed" | "cancelled" | "partial";
  tasks: Record<string, TaskState>; events: TraceEvent[]; startedAt: number; endedAt?: number; finalText?: string; conversationId?: string;
  /** Remote run ID; local UI state is a projection of the durable server execution. */
  serverRunId?: string; serverEventCursor?: number;
}

export interface Skill {
  id: string; name: string; description: string; instructions: string; requiredTools: string[]; permissions: string[];
  /** Progressive-disclosure payload; absent on skills created before SKILL.md support. */
  meta?: SkillMeta; dependencies: string[];
  version: string; scope: "global" | "project" | "agent"; versions: { version: string; instructions: string; ts: number }[];
  origin: string; trusted: boolean; createdAt: number;
}

/** SKILL.md front-matter, as specified by the skills system. */
export interface SkillMeta {
  category: string; triggers: string[]; optionalTools: string[]; compatibility: string;
  risk: "low" | "medium" | "high"; contextCost: number; enabled: boolean;
  /** Summary shown at the discovery level; `instructions` is level 3. */
  summary: string;
  /** Level-2 activation playbook — short, always loaded once the skill activates. */
  activation: string;
  /** Level-3 reference files (loaded only when the agent asks for them). */
  references: { name: string; body: string }[];
  /** Level-4 executable steps; each one requires permission approval first. */
  execution: { name: string; tool: string; hint: string }[];
}

export interface CustomTool { id: string; name: string; description: string; method: "GET" | "POST"; url: string; headers: Record<string, string>; params: string[]; bodyTemplate?: string }
export interface ToolConfig { enabled: boolean; requireApproval: boolean; maxCallsPerRun: number }
export interface ToolLog { id: string; ts: number; tool: string; agentId?: string; args: string; output: string; error?: string; ms: number }

export interface RepoRef { id: string; owner: string; name: string; branch: string; defaultBranch: string; addedAt: number; /** Project that attached it — decides which account's token is used. */ projectId?: string; tree?: { path: string; type: string; size?: number; sha?: string }[]; indexedAt?: number; truncated?: boolean }

export type ConnectionService = "github" | "gitlab" | "bitbucket" | "notion" | "slack" | "linear" | "vercel";
export type ConnectionAccess = "read" | "write";
/** Public half of a verified external account; the credential stays in `secrets`. */
export interface Connection {
  id: string; // `${service}:${projectId}`
  service: ConnectionService;
  projectId: string;
  account: string; // login / handle
  displayName?: string;
  avatar?: string;
  tokenKind: "classic" | "fine-grained" | "oauth" | "unknown";
  access: ConnectionAccess;
  scopes: string[];
  /**
   * The credential mode the user chose. `fine` = fine-grained token with the
   * preset permissions; `classic` = a classic PAT whose scopes could not be
   * proven read-only at connect time (kept explicitly, never assumed).
   */
  mode?: "fine" | "classic";
  /** Preset whose permissions the token was created with, when known. */
  preset?: ConnectionAccess;
  rateLimit?: { limit: number; remaining: number; resetAt: number };
  /** Can the connected account see this repository? undefined = not known yet. */
  canRead?: boolean;
  canWrite?: boolean;
  connectedAt: number;
  lastVerifiedAt: number;
}
export interface MediaItem { id: string; kind: "image" | "video" | "audio" | "transcript"; prompt: string; modelKey: string; url?: string; text?: string; ts: number; projectId?: string; status: "pending" | "done" | "failed"; progress?: number; error?: string }
export interface ResearchSource { n: number; title: string; url: string; snippet: string; credibility: "high" | "medium" | "low"; note?: string; year?: number }
export interface Report { id: string; query: string; mode: string; markdown: string; sources: ResearchSource[]; ts: number; log: string[] }
export interface MemoryItem { id: string; scope: string; text: string; ts: number }

export interface Settings {
  theme: "dark" | "light"; accent: string; density: "compact" | "comfortable"; fontSize: number; lang: Lang;
  leftOpen: boolean; rightOpen: boolean; leftW: number; rightW: number;
  activeProjectId: string; activeConversationId?: string; view: string;
  router: { enabled: boolean; preferCheap: boolean };
  /** When the chosen model's provider fails, try another configured provider automatically (default on). */
  autoFallback?: boolean;
  /** Default on: never pause for approval and never stop at tool, iteration, token or time caps. */
  fullAutonomy?: boolean;
  llmSummaries: boolean; cacheResults: boolean; maxParallelAgents: number;
  customMode: { name: string; prompt: string; temperature: number };
  search: { provider: "wikipedia" | "tavily"; readerOptIn: boolean };
  persistSecrets: boolean; reducedMotion: boolean; dailyBudgetUsd?: number;
  /** Local event-driven activity indicators; these never trigger model calls. */
  commanderEnabled?: boolean; spiderEnabled?: boolean;
  /** Routing policy preset; the weight profile lives in core/rules.ts. */
  routingPolicy?: "economy" | "balanced" | "quality" | "private";
  /** How many tool schemas the model may see per request (default 4). */
  maxToolsPerRequest?: number;
  /** User-edited ranking weights; overrides the preset when set. */
  selectionWeights?: Partial<Record<"suitability" | "quality" | "reliability" | "cost" | "latency" | "privacy", number>>;
}
