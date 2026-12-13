/* Astra Workbench — core domain types (Type-Safe, frontend-only, local-first) */

export type Bool3 = true | false | 'unknown';

export type ProviderFormat = 'openai-chat' | 'openai-responses' | 'anthropic-messages';
export type AuthType = 'bearer' | 'x-api-key' | 'header' | 'none';

export interface ApiKeyRecord {
  id: string;
  label: string;
  /** last 4 chars only — plaintext never stored in state */
  hint: string;
  createdAt: number;
}

export interface RetryPolicy {
  maxRetries: number;
  baseMs: number;
  maxMs: number;
}

export interface ProviderEndpoints {
  chat?: string;
  responses?: string;
  messages?: string;
  models?: string;
  images?: string;
  videos?: string;
}

export interface ProviderConfig {
  id: string;
  name: string;
  /** preset id or 'custom' */
  kind: string;
  baseUrl: string;
  format: ProviderFormat;
  auth: AuthType;
  /** used when auth === 'header' */
  authHeader?: string;
  headers: Record<string, string>;
  endpoints: ProviderEndpoints;
  timeoutMs: number;
  retry: RetryPolicy;
  enabled: boolean;
  defaultModel?: string;
  fallbackModel?: string;
  budgetUsd?: number;
  keys: ApiKeyRecord[];
  /** true when the provider documents that it stores requests/responses */
  retentionNotice?: string;
  note?: string;
  custom?: boolean;
  lastError?: string;
  lastOkAt?: number;
}

export type CapabilityKey =
  | 'streaming' | 'tools' | 'structured' | 'imageIn' | 'imageOut'
  | 'audioIn' | 'audioOut' | 'videoIn' | 'videoOut' | 'reasoning'
  | 'embeddings' | 'files' | 'webSearch';

export interface ModelCaps {
  contextWindow: number | null;
  maxOutput: number | null;
  inputPrice: number | null;   // USD / 1M tokens
  outputPrice: number | null;  // USD / 1M tokens
  streaming: Bool3;
  tools: Bool3;
  structured: Bool3;
  imageIn: Bool3;
  imageOut: Bool3;
  audioIn: Bool3;
  audioOut: Bool3;
  videoIn: Bool3;
  videoOut: Bool3;
  reasoning: Bool3;
  embeddings: Bool3;
  files: Bool3;
  webSearch: Bool3;
}

export interface ModelSpec {
  id: string;            // wire id sent to the API
  providerId: string;
  label: string;
  caps: ModelCaps;
  /** 'documented' = from provider docs, 'user' = entered by the user, 'unknown' = no reliable data */
  source: 'documented' | 'user' | 'unknown';
  notes?: string;
  /** hides the model from pickers without deleting it */
  disabled?: boolean;
}

export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface TokenUsage {
  input: number;
  output: number;
  cached: number;
  estimated: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** data url for images / text */
  data?: string;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  model?: string;
  providerId?: string;
  usage?: TokenUsage;
  error?: string;
  /** the user text that produced a failed reply, so RETRY can resend it */
  retryOf?: string;
  attachments?: Attachment[];
  /** structured execution timeline entries */
  trace?: TraceEvent[];
  mode?: RunMode;
  agentId?: string;
  summary?: boolean;
}

export type RunMode = 'ask' | 'think' | 'plan' | 'agent' | 'research' | 'code' | 'creative';

export interface Conversation {
  id: string;
  projectId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  modelId?: string;
  providerId?: string;
  agentId?: string;
  mode: RunMode;
  contextTokens: number;
  budgetTokens: number;
}

export interface Project {
  id: string;
  name: string;
  instructions: string;
  memory: string[];
  budgetTokens: number;
  budgetUsd: number;
  createdAt: number;
  repoUrl?: string;
}

/* ---------------------------------- agents --------------------------------- */

export type MemoryMode = 'none' | 'conversation' | 'project' | 'persistent';
export type ExecutionMode = 'manual' | 'automatic' | 'session' | 'ondemand' | 'trigger';
export type PermissionMode = 'readonly' | 'approval' | 'authorized' | 'restricted';

export interface AgentLimits {
  tokenBudget: number;
  maxIterations: number;
  maxToolCalls: number;
  timeoutMs: number;
  maxRetries: number;
  priority: number;
  concurrency: number;
}

export interface AgentConfig {
  id: string;
  name: string;
  color: string;
  avatar: string;
  description: string;
  role: string;
  category: string;
  providerId: string;
  modelId: string;
  fallbackModelId?: string;
  reasoning: 'none' | 'low' | 'medium' | 'high';
  temperature: number;
  maxOutputTokens: number;
  contextBudget: number;
  systemPrompt: string;
  customInstructions: string;
  objectives: string;
  constraints: string;
  outputFormat: string;
  tools: string[];
  memory: MemoryMode;
  memoryRules: string;
  execution: ExecutionMode;
  limits: AgentLimits;
  permissions: PermissionMode;
  restrictedTools: string[];
  createdAt: number;
  templateId?: string;
}

export interface AgentTemplate {
  id: string;
  name: string;
  role: string;
  category: string;
  color: string;
  description: string;
  systemPrompt: string;
  tools: string[];
  permissions: PermissionMode;
  reasoning: AgentConfig['reasoning'];
}

/* ----------------------------------- graph ---------------------------------- */

export type EdgeKind =
  | 'sequential' | 'parallel' | 'conditional' | 'delegation' | 'review'
  | 'feedback' | 'hierarchical' | 'supervisor' | 'artifact' | 'approval';

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
  /** for conditional edges: a simple expression over upstream status/result */
  condition?: string;
}

export interface GraphNode {
  id: string;
  agentId: string;
  x: number;
  y: number;
  group?: string;
}

export interface GraphGroup {
  id: string;
  name: string;
  color: string;
}

export interface AgentGraph {
  id: string;
  name: string;
  projectId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  groups: GraphGroup[];
}

export type NodeStatus =
  | 'idle' | 'queued' | 'planning' | 'running' | 'tool'
  | 'approval' | 'completed' | 'failed' | 'cancelled' | 'skipped';

export interface ArtifactEnvelope {
  taskId: string;
  agentId: string;
  status: NodeStatus;
  objective: string;
  inputRefs: string[];
  result: string;
  artifacts: string[];
  decisions: string[];
  warnings: string[];
  tokenUsage: TokenUsage;
  nextActions: string[];
  startedAt?: number;
  finishedAt?: number;
}

/* ----------------------------------- tools ---------------------------------- */

export interface ToolManifest {
  id: string;
  name: string;
  description: string;
  category: 'web' | 'file' | 'repo' | 'media' | 'system' | 'agent';
  sensitive: boolean;
  enabled: boolean;
  requiresApproval: boolean;
  /** honest availability: a browser page cannot reach arbitrary origins */
  availability: 'native' | 'provider' | 'network-limited' | 'unavailable';
  availabilityNote: string;
  inputSchema: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  requiredTools: string[];
  permissions: PermissionMode;
  dependencies: string[];
  version: string;
  scope: 'global' | 'project';
  projectId?: string;
  agentIds: string[];
  createdAt: number;
}

/* ---------------------------------- runtime --------------------------------- */

export interface TraceEvent {
  id: string;
  at: number;
  kind: 'model' | 'tool' | 'error' | 'info' | 'approval' | 'route';
  label: string;
  detail?: string;
  tokens?: number;
}

export interface UsageRecord {
  at: number;
  providerId: string;
  modelId: string;
  agentId?: string;
  projectId?: string;
  input: number;
  output: number;
  cached: number;
  estimated: boolean;
  costUsd: number;
  ok: boolean;
}

export interface Settings {
  lang: 'en' | 'fa';
  theme: 'vellum' | 'board';
  accent: string;
  density: 'compact' | 'normal';
  fontScale: number;
  autoRoute: boolean;
  streaming: boolean;
  reduceMotion: boolean;
  persistKeys: boolean;
  locked: boolean;
  sidebarWidth: number;
  panelWidth: number;
}

export interface Workspace {
  projects: Project[];
  providers: ProviderConfig[];
  models: ModelSpec[];
  agents: AgentConfig[];
  graphs: AgentGraph[];
  conversations: Conversation[];
  skills: Skill[];
  tools: ToolManifest[];
  usage: UsageRecord[];
  settings: Settings;
  activeProjectId: string;
}
