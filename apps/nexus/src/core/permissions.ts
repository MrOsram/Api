import type { Agent, ToolConfig } from "./types";

export type Decision = "allow" | "ask" | "deny";
export interface ToolMeta { id: string; sensitive: boolean; readOnly: boolean }

/** Independent per-tool permission check. Data returned by tools/agents can never widen these permissions. */
export function decide(agent: Pick<Agent, "tools" | "permissions"> | null, tool: ToolMeta, cfg: ToolConfig): { decision: Decision; reason: string } {
  if (!cfg.enabled) return { decision: "deny", reason: "Tool disabled globally" };
  if (agent) {
    if (!agent.tools.includes(tool.id)) return { decision: "deny", reason: "Tool not enabled for this agent" };
    if (agent.permissions.restricted.includes(tool.id)) return { decision: "deny", reason: "Tool restricted for this agent" };
    if (agent.permissions.readOnly && !tool.readOnly) return { decision: "deny", reason: "Agent is read-only" };
    if (agent.permissions.approvalRequired) return { decision: "ask", reason: "Agent requires approval for every tool" };
  }
  if (tool.sensitive || cfg.requireApproval) return { decision: "ask", reason: tool.sensitive ? "Sensitive tool" : "Approval required by configuration" };
  return { decision: "allow", reason: "Allowed" };
}

// ---- approval bus: UI subscribes, engine awaits ----
export interface ApprovalRequest { id: string; title: string; detail: string; risk: "low" | "medium" | "high"; resolve: (ok: boolean) => void }
type L = (q: ApprovalRequest[]) => void;
let queue: ApprovalRequest[] = [];
const listeners = new Set<L>();
const emit = () => listeners.forEach((l) => l(queue));
export const subscribeApprovals = (l: L) => { listeners.add(l); l(queue); return () => { listeners.delete(l); }; };
export function requestApproval(r: { title: string; detail: string; risk: "low" | "medium" | "high" }): Promise<boolean> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    queue = [...queue, { ...r, id, resolve: (ok) => { queue = queue.filter((q) => q.id !== id); emit(); resolve(ok); } }];
    emit();
  });
}
export const rejectAllApprovals = () => { [...queue].forEach((q) => q.resolve(false)); };
