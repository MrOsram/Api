import type { Agent, CustomTool, MediaItem, ModelInfo, Project, ProviderConn, RepoRef, Settings, Skill, ToolConfig, ToolLog, TraceEvent, UsageRecord } from "./types";

/** Dependency-injection seam: the engine never imports the UI store. */
export interface EngineDeps {
  models(): ModelInfo[];
  conns(): ProviderConn[];
  /** A credential by name; `projectId` scopes per-project connections (GitHub). */
  secret(name: string, projectId?: string): string | undefined;
  /** What the project's GitHub connection may do. Drives the write gate in githubClient. */
  connectionAccess(projectId: string): { access: "read" | "write"; account?: string };
  usageRecords(): UsageRecord[];
  recordUsage(r: UsageRecord): void;
  settings(): Settings;
  toolConfig(id: string): ToolConfig;
  customTools(): CustomTool[];
  confirm(r: { title: string; detail: string; risk: "low" | "medium" | "high" }): Promise<boolean>;
  skills(): Skill[];
  agents(): Agent[];
  project(id: string): Project | undefined;
  repo(projectId: string): RepoRef | undefined;
  saveMemory(projectId: string, text: string): void;
  logTool(l: ToolLog): void;
  toolLogs(): ToolLog[];
  saveMedia(m: MediaItem): void;
  /** Patch another agent (used by the agent-management tools). */
  updateAgent(id: string, patch: Partial<Agent>): void;
  /** Replace project memory wholesale (used by memory_forget). */
  setMemory(projectId: string, memory: string[]): void;
  /** Most recent trace events of a project, for trace_last_run. */
  recentTrace?(projectId: string): TraceEvent[] | undefined;
  /** Queue a local scheduled run. */
  scheduleRun?(job: { id: string; projectId: string; prompt: string; dueAt: number }): void;
  /** Keep a generated file as an editable scratch document. */
  saveScratch?(name: string, code: string): void;
  /** Record provider health from real calls (status badge + FAILED cell). */
  markProvider?(id: string, patch: Pick<ProviderConn, "status" | "lastError" | "lastCheck">): void;
}

let current: EngineDeps | null = null;
export const setDeps = (d: EngineDeps) => { current = d; };
export const D = (): EngineDeps => { if (!current) throw new Error("Engine dependencies not initialised"); return current; };
