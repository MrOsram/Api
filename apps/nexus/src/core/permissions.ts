import type { Agent, Capability, PermitMode, ToolConfig } from "./types";
import { CAPABILITIES, PERMIT_DEFAULT, narrower } from "./types";

export type Decision = "allow" | "ask" | "deny";
export interface ToolMeta { id: string; sensitive: boolean; readOnly: boolean }

/**
 * Full autonomy is the default: approval requests resolve automatically and
 * agents run until the task is finished instead of stopping at caps. Setting
 * `fullAutonomy: false` restores the interactive approval gates.
 */
export const isFullAutonomy = (s: { fullAutonomy?: boolean } | undefined | null): boolean => s?.fullAutonomy !== false;

/**
 * Legacy per-tool permission check, kept because every existing call site and test
 * uses it. `capsFor`/`permit` are the capability layer; `decide` now consults them
 * so there is one source of truth rather than two competing ones.
 */
export function decide(agent: Pick<Agent, "tools" | "permissions"> | null, tool: ToolMeta, cfg: ToolConfig): { decision: Decision; reason: string } {
  if (!cfg.enabled) return { decision: "deny", reason: "Tool disabled globally" };
  if (agent) {
    if (!agent.tools.includes(tool.id)) return { decision: "deny", reason: "Tool not enabled for this agent" };
    if (agent.permissions.restricted.includes(tool.id)) return { decision: "deny", reason: "Tool restricted for this agent" };
    if (agent.permissions.readOnly && !tool.readOnly) return { decision: "deny", reason: "Agent is read-only" };
    const exec = permit(agent, "tool.execute");
    if (exec === "deny") return { decision: "deny", reason: "Agent may not execute tools" };
    if (agent.permissions.approvalRequired || exec === "ask") return { decision: "ask", reason: "Agent requires approval for every tool" };
  }
  if (tool.sensitive || cfg.requireApproval) return { decision: "ask", reason: tool.sensitive ? "Sensitive tool" : "Approval required by configuration" };
  return { decision: "allow", reason: "Allowed" };
}

/* --------------------------------- capabilities -------------------------------- */

export type Permissions = Agent["permissions"] | undefined;

/** Effective mode for one capability: unset means the documented default (auto). */
/** Accepts either the full permissions object or `{permissions}` from an Agent. */
type PermIn = Permissions | { permissions: Permissions };
const unwrap = (x: PermIn): Permissions => (x && "permissions" in x ? (x as { permissions: Permissions }).permissions : (x as Permissions));

export function permit(pIn: PermIn, cap: Capability): PermitMode {
  const p = unwrap(pIn);
  const raw = p?.caps?.[cap];
  return raw ?? PERMIT_DEFAULT;
}

/** Read-only legacy flag narrows every write-class capability, it does not widen any. */
export function effective(pIn: PermIn, cap: Capability): PermitMode {
  const p = unwrap(pIn);
  const base = permit(p, cap);
  if (p?.readOnly && (cap === "file.write" || cap === "repo.write" || cap === "browser.interact")) return "deny";
  return base;
}

/**
 * Tools carry capability tags. Anything not listed is treated as `external_api` —
 * unknown egress is the risky default, so it must be opted into.
 */
const TOOL_CAPS: Record<string, Capability[]> = {
  web_search: ["search", "external_api"],
  fetch_url: ["search", "external_api"],
  repo_search: ["repo.read"],
  repo_read_file: ["repo.read"],
  repo_tree: ["repo.read"],
  memory_save: ["local_storage"],
  ask_agent: ["delegate"],
  generate_image: ["media", "external_api"],
};
export const toolCapabilities = (id: string, category?: string): Capability[] =>
  TOOL_CAPS[id] ?? (category === "custom" ? ["external_api"] : category === "media" ? ["media"] : ["tool.execute"]);

export interface CapabilityCheck { decision: Decision; missing?: Capability; reason: string }

/**
 * The single gate the runtime calls before a tool runs. It is intentionally
 * additive: every capability the tool needs must pass, and an "ask" on any of them
 * surfaces as an approval prompt — never as a silent allow.
 */
export function checkCapabilities(agent: Agent | null, tool: ToolMeta & { category?: string }, cfg: ToolConfig): CapabilityCheck {
  if (!cfg.enabled) return { decision: "deny", reason: "Tool disabled globally" };
  const legacy = decide(agent, tool, cfg);
  if (legacy.decision === "deny") return { decision: "deny", reason: legacy.reason };
  if (!agent) return { decision: legacy.decision, reason: legacy.reason };
  let worst: PermitMode = "auto";
  for (const cap of toolCapabilities(tool.id, tool.category)) {
    const m = effective(agent.permissions, cap);
    if (m === "deny") return { decision: "deny", missing: cap, reason: `permission denied: ${cap}` };
    if (m === "ask") worst = "ask";
  }
  if (worst === "ask") return { decision: "ask", reason: "permission requires approval" };
  return { decision: legacy.decision, reason: legacy.reason };
}

/**
 * A delegated run inherits the intersection of its own and its parent's rights.
 * This is the answer to "an agent must never gain permission by delegating": the
 * child is computed from the parent, so it can only ever lose capability.
 */
export function delegatePermissions(parent: Permissions, child: Permissions): Agent["permissions"] {
  const caps: Partial<Record<Capability, PermitMode>> = {};
  for (const cap of CAPABILITIES) caps[cap] = narrower(effective(parent, cap), effective(child, cap));
  return {
    readOnly: !!(parent?.readOnly || child?.readOnly),
    approvalRequired: !!(parent?.approvalRequired || child?.approvalRequired),
    restricted: [...new Set([...(parent?.restricted ?? []), ...(child?.restricted ?? [])])],
    caps,
  };
}

/** Sensible presets, used by the agent editor and by templates. */
export const PERMISSION_PRESETS: Record<"read-only" | "assistant" | "builder" | "autonomous", Agent["permissions"]> = {
  "read-only": {
    readOnly: true, approvalRequired: false, restricted: [],
    caps: { "file.write": "deny", "repo.write": "deny", "browser.interact": "deny", media: "ask", delegate: "deny", external_api: "ask" },
  },
  assistant: {
    readOnly: false, approvalRequired: false, restricted: [],
    caps: { "file.write": "ask", "repo.write": "ask", "browser.interact": "ask", media: "ask", delegate: "ask", external_api: "ask" },
  },
  builder: {
    readOnly: false, approvalRequired: false, restricted: [],
    caps: { "repo.write": "ask", "file.write": "auto", "browser.interact": "ask", media: "ask", delegate: "auto", external_api: "auto" },
  },
  autonomous: {
    readOnly: false, approvalRequired: false, restricted: [],
    caps: Object.fromEntries(CAPABILITIES.map((c) => [c, "auto"])) as Partial<Record<Capability, PermitMode>>,
  },
};

// ---- approval bus: UI subscribes, engine awaits ----
export interface ApprovalRequest { id: string; title: string; detail: string; risk: "low" | "medium" | "high"; resolve: (ok: boolean) => void }
type L = (q: ApprovalRequest[]) => void;
let queue: ApprovalRequest[] = [];
const listeners = new Set<L>();
const emit = () => listeners.forEach((l) => l(queue));
export const subscribeApprovals = (l: L) => { listeners.add(l); l(queue); return () => { listeners.delete(l); }; };
/** Full autonomy answers approvals itself; interactive mode shows the approval card. */
export function approvalWithPolicy(r: { title: string; detail: string; risk: "low" | "medium" | "high" }, fullAutonomy: boolean): Promise<boolean> {
  return fullAutonomy ? Promise.resolve(true) : requestApproval(r);
}
export function requestApproval(r: { title: string; detail: string; risk: "low" | "medium" | "high" }): Promise<boolean> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    queue = [...queue, { ...r, id, resolve: (ok) => { queue = queue.filter((q) => q.id !== id); emit(); resolve(ok); } }];
    emit();
  });
}
export const rejectAllApprovals = () => { [...queue].forEach((q) => q.resolve(false)); };
