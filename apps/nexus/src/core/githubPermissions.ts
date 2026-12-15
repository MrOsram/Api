// GitHub permission matrix — the *real* one.
//
// GitHub's fine-grained token form has no scope/gist parameter, so a link can
// only pre-fill repository permissions. The rest (account and organisation
// permissions, classic scopes, gists) are named here exactly as GitHub names
// them, so the UI can tell the user the two clicks that remain instead of
// pretending a link did everything.
//
// Presets are described by the tools they unlock and by what GitHub will ask
// for, never by a vague promise: `write` presets only list permissions that a
// tool in `FULL_ACCESS_TOOLS` actually uses.
import type { ConnectionAccess } from "./types";

export type PermissionLevel = "read" | "write";
export interface Permission {
  /** Parameter name GitHub accepts on the fine-grained token form. */
  id: string;
  label: string;
  scope: "repo" | "account" | "org" | "classic" | "gist";
  level: PermissionLevel;
  /** The Aroman tools that need it, by id. Empty = part of a broader permission. */
  tools: string[];
  note?: string;
}

/**
 * Repository permissions, in GitHub's parameter names. `contents` implies
 * `metadata`; asking for both is harmless and keeps the table readable.
 */
export const REPO_PERMISSIONS: Permission[] = [
  { id: "metadata", label: "Metadata", scope: "repo", level: "read", tools: [], note: "implied by every other repository permission" },
  { id: "contents", label: "Contents", scope: "repo", level: "read", tools: ["repo_read_file", "repo_list", "repo_commit_file", "repo_delete_file"] },
  { id: "workflows", label: "Workflows", scope: "repo", level: "write", tools: ["repo_commit_file"], note: "only for edits to .github/workflows/*" },
  { id: "pull_requests", label: "Pull requests", scope: "repo", level: "write", tools: ["repo_open_pr"] },
  { id: "issues", label: "Issues", scope: "repo", level: "write", tools: ["issue_create", "issue_comment", "issue_close"] },
  { id: "actions", label: "Actions", scope: "repo", level: "write", tools: ["action_dispatch", "action_status"] },
  { id: "commit_statuses", label: "Commit statuses", scope: "repo", level: "read", tools: ["action_status"] },
  { id: "administration", label: "Administration", scope: "repo", level: "write", tools: ["branch_delete"], note: "needed only to delete a protected branch" },
  { id: "merges", label: "Merge pull requests", scope: "repo", level: "write", tools: [], note: "Aroman never merges; this stays off on purpose" },
];

/** Permissions GitHub cannot pre-fill from a URL — the UI states the exact click. */
export const MANUAL_PERMISSIONS: Permission[] = [
  { id: "gists", label: "Gists", scope: "gist", level: "write", tools: ["gist_create"], note: "Account permission · GitHub has no URL parameter for it" },
  { id: "notifications", label: "Notifications", scope: "account", level: "read", tools: [], note: "never requested: no tool needs it" },
];

export interface Preset {
  id: ConnectionAccess;
  name: string;
  sentence: string;
  /** Fine-grained repository permissions (the ones a link can pre-fill). */
  permissions: { id: string; level: PermissionLevel }[];
  /** Permissions the user has to tick by hand, with why. */
  manual: Permission[];
  /** Tools this preset unlocks across the whole app. */
  tools: string[];
}

/**
 * Two presets. `tools` is not decoration: the grant dialog shows its length,
 * and connecting installs exactly that set on the project's agents
 * (`installGithubTools` in state/store.ts) — a test pins the two together, so
 * the list the user reads cannot drift from what actually lands on the agents.
 * `branch_delete` ships in the registry but is not part of connect-time
 * installation, so it is deliberately absent from both presets. The classic
 * scopes a fine-grained token does not even have (`repo`) stay offered
 * explicitly, never silently.
 */
export const PRESETS: Preset[] = [
  {
    id: "read",
    name: "Read-only",
    sentence: "Browse, search, read and compare. Nothing on GitHub can change.",
    permissions: [
      { id: "metadata", level: "read" },
      { id: "contents", level: "read" },
      { id: "pull_requests", level: "read" },
      { id: "issues", level: "read" },
      { id: "actions", level: "read" },
    ],
    manual: [],
    // Exactly what installGithubTools(projectId, "read") puts on agents.
    // repo_create_branch used to sit here, but it is a write: a read-only
    // connection refuses it before any request leaves the page, and connect
    // never installs it for read.
    tools: [
      "repo_read_file", "repo_list", "repo_search_code", "repo_commits", "repo_compare",
      "pr_list", "action_status", "repo_read_with_sha",
    ],
  },
  {
    id: "write",
    name: "Full access",
    sentence: "Everything read-only does, plus branches, commits, pull requests, issues, Actions, releases and gists — each one behind an approval.",
    permissions: [
      { id: "metadata", level: "read" },
      { id: "contents", level: "write" },
      { id: "workflows", level: "write" },
      { id: "pull_requests", level: "write" },
      { id: "issues", level: "write" },
      { id: "actions", level: "write" },
      { id: "commit_statuses", level: "read" },
    ],
    manual: [MANUAL_PERMISSIONS[0]],
    // Exactly what installGithubTools(projectId, "write") puts on agents: the
    // eight reads plus every write it installs (pr_review included — it used to
    // be missing here while connect installed it). repo_write_file is the
    // legacy alias of repo_commit_file and ships as its own id.
    tools: [
      "repo_read_file", "repo_list", "repo_search_code", "repo_commits", "repo_compare",
      "pr_list", "action_status", "repo_read_with_sha",
      "repo_create_branch", "repo_commit_file", "repo_write_file", "repo_delete_file", "repo_open_pr",
      "pr_merge", "pr_review", "issue_create", "issue_comment", "issue_close",
      "action_dispatch", "release_create", "tag_create", "gist_create",
    ],
  },
];

export const presetOf = (id: ConnectionAccess) => PRESETS.find((p) => p.id === id) ?? PRESETS[0];

/** Every tool id the write preset grants (reads and writes), so the guidance and tests share one list. */
export const FULL_ACCESS_TOOLS = PRESETS.find((p) => p.id === "write")!.tools;

/**
 * The token page, fully pre-filled: every repository permission of the preset,
 * the name, the expiry. `classic` links can never carry these parameters, so a
 * classic path is explicit about that instead of producing a broken URL.
 */
export function prefillUrl(presetId: ConnectionAccess, kind: "fine" | "fine-grained" | "classic" = "fine-grained", userName?: string): string {
  const preset = presetOf(presetId);
  if (kind === "classic") {
    const scopes = presetId === "write" ? "repo,workflow,gist" : "public_repo,read:user";
    return `https://github.com/settings/tokens/new?scopes=${encodeURIComponent(scopes)}&description=${encodeURIComponent(`Aroman (${preset.name.toLowerCase()})`)}`;
  }
  const p = new URLSearchParams();
  p.set("name", `Aroman (${preset.name.toLowerCase()})`);
  p.set("description", preset.sentence);
  p.set("expires_in", "90");
  if (userName) p.set("target_name", userName);
  for (const perm of preset.permissions) p.set(perm.id, perm.level);
  return `https://github.com/settings/personal-access-tokens/new?${p.toString()}`;
}
