import type { Agent, CustomTool, MediaItem, ModelInfo, Project, ProviderConn, RepoRef, Settings, Skill, ToolConfig, ToolLog, UsageRecord } from "./types";

/** Dependency-injection seam: the engine never imports the UI store. */
export interface EngineDeps {
  models(): ModelInfo[];
  conns(): ProviderConn[];
  /** A credential by name; `projectId` scopes per-project connections (GitHub). */
  secret(name: string, projectId?: string): string | undefined;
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
  saveMedia(m: MediaItem): void;
}

let current: EngineDeps | null = null;
export const setDeps = (d: EngineDeps) => { current = d; };
export const D = (): EngineDeps => { if (!current) throw new Error("Engine dependencies not initialised"); return current; };
