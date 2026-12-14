// Full-access GitHub tools.
//
// Separate from `toolImpls.ts` so the write surface is readable in one file and
// every entry is visibly a `sensitive: true, readOnly: false` tool that the
// runtime routes through the approval gate. Nothing here constructs its own
// fetch: all calls go through `ghCall`, which refuses writes on a read-only
// connection and keeps GitHub's original error text.
//
// These tools are installed at connect time (see `grantGithubAccess`): a
// read-only account gets none, "full access" gets all of them on the project's
// agents. A tool that is not installed cannot be called even if a model asks.
import { ApiError } from "./providers/adapters";
import { D } from "./deps";
import type { ToolDef, ToolCtx } from "./tools";
import { b64decode, b64encode, encodePath, ghCall } from "./githubClient";

const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown, d: number, max = 100) => Math.max(1, Math.min(max, Number(v) || d));

function repoOf(c: ToolCtx) {
  const r = D().repo(c.projectId);
  if (!r) throw new ApiError("invalid_config", "No repository is attached to this project. Attach one in Connections → Add repository.");
  return r;
}

/** Fine-grained tokens cannot touch workflows without this permission; say so only when it applies. */
function guardWorkflowPath(path: string): string {
  return /^\.github\/workflows\//.test(path)
    ? "This file lives in .github/workflows, which needs the “Workflows” permission. If the commit is refused, widen the connection in Connections."
    : "";
}

export const FULL_ACCESS_TOOLS: ToolDef[] = [
  /* --------------------------------------------------------------- branches -- */
  {
    id: "repo_create_branch", name: "repo_create_branch", category: "repo", readOnly: false, sensitive: true,
    description: "Create a branch from an existing branch (defaults to the current one).",
    params: { name: "new branch name", from: "existing branch (optional)" },
    async run(a, c) {
      const r = repoOf(c);
      const name = s(a.name).trim().replace(/^refs\/heads\//, "");
      if (!/^[A-Za-z0-9._/-]{1,100}$/.test(name)) throw new ApiError("invalid_config", "Branch names may only contain letters, digits, dot, dash, slash and underscore.");
      const from = s(a.from) || r.branch;
      const head = await ghCall<{ object?: { sha?: string } }>(c.projectId, `/repos/${r.owner}/${r.name}/git/ref/heads/${encodePath(from)}`, { signal: c.signal });
      const sha = head.object?.sha;
      if (!sha) throw new ApiError("not_found", `Branch “${from}” was not found.`);
      await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/git/refs`, { method: "POST", write: true, signal: c.signal, body: { ref: `refs/heads/${name}`, sha } });
      return `Created branch “${name}” from “${from}” (${sha.slice(0, 7)}).`;
    },
  },
  {
    id: "branch_delete", name: "branch_delete", category: "repo", readOnly: false, sensitive: true,
    description: "Delete a branch (never the default branch).",
    params: { name: "branch name" },
    async run(a, c) {
      const r = repoOf(c);
      const name = s(a.name).trim();
      if (!name) throw new ApiError("invalid_config", "Which branch should be deleted?");
      if (name === r.defaultBranch) throw new ApiError("invalid_config", "The default branch cannot be deleted from here; that needs a repository setting and is deliberately not automated.");
      await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/git/refs/heads/${encodePath(name)}`, { method: "DELETE", write: true, signal: c.signal });
      return `Deleted branch “${name}”.`;
    },
  },

  /* ------------------------------------------------------------------ files -- */
  {
    id: "repo_commit_file", name: "repo_commit_file", category: "repo", readOnly: false, sensitive: true,
    description: "Create, update or delete a file with a commit on a branch. Deleting is expressed by an empty `delete` flag.",
    params: { path: "file path", content: "new content (ignored when delete=true)", message: "commit message", branch: "branch (defaults to current)", delete: "true to delete the file" },
    async run(a, c) {
      const r = repoOf(c);
      const path = s(a.path).replace(/^\/+/, "");
      const branch = s(a.branch) || r.branch;
      const deleting = s(a.delete) === "true";
      const meta = await ghCall<{ sha?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`, { signal: c.signal }).catch(() => ({ sha: undefined }));
      if (s(a.delete) !== "" && s(a.delete) !== "false" && !deleting) throw new ApiError("invalid_config", "`delete` is either true or false.");
      const body = deleting
        ? { message: s(a.message) || `Delete ${path}`, branch, sha: meta.sha }
        : { message: s(a.message) || `Update ${path}`, content: b64encode(s(a.content)), branch, ...(meta.sha ? { sha: meta.sha } : {}) };
      if (deleting && !meta.sha) throw new ApiError("not_found", `“${path}” does not exist on “${branch}”, so there is nothing to delete.`);
      const res = await ghCall<{ commit?: { sha?: string; html_url?: string } }>(c.projectId, `/repos/${r.owner}/${r.name}/contents/${encodePath(path)}`, {
        method: "PUT", write: true, signal: c.signal, body,
      });
      const verb = deleting ? "Deleted" : meta.sha ? "Updated" : "Created";
      const notice = deleting ? "" : guardWorkflowPath(path);
      return `${verb} ${path} on ${branch} (commit ${res.commit?.sha?.slice(0, 7) ?? "?"}).${notice ? `\n${notice}` : ""}`;
    },
  },
  {
    id: "repo_read_with_sha", name: "repo_read_with_sha", category: "repo", readOnly: true, sensitive: false,
    description: "Read a file and return its blob SHA and text, so a follow-up edit can be precise.",
    params: { path: "file path", ref: "branch or commit (optional)" },
    async run(a, c) {
      const r = repoOf(c);
      const ref = s(a.ref) || r.branch;
      const res = await ghCall<{ sha: string; content?: string; size: number }>(c.projectId, `/repos/${r.owner}/${r.name}/contents/${encodePath(s(a.path))}?ref=${encodeURIComponent(ref)}`, { signal: c.signal });
      return `sha: ${res.sha}\nsize: ${res.size} bytes\n\n${res.content ? b64decode(res.content).slice(0, 20_000) : "(binary or too large)"}`;
    },
  },

  {
    id: "repo_delete_file", name: "repo_delete_file", category: "repo", readOnly: false, sensitive: true,
    description: "Delete one file with a commit (the commit message is kept in history).",
    params: { path: "file path", message: "commit message", branch: "branch (defaults to current)" },
    async run(a, c) {
      const r = repoOf(c);
      const path = s(a.path).replace(/^\/+/, "");
      const branch = s(a.branch) || r.branch;
      const meta = await ghCall<{ sha?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`, { signal: c.signal }).catch(() => ({ sha: undefined }));
      if (!meta.sha) throw new ApiError("not_found", `“${path}” does not exist on “${branch}”.`);
      const res = await ghCall<{ commit?: { sha?: string } }>(c.projectId, `/repos/${r.owner}/${r.name}/contents/${encodePath(path)}`, {
        method: "PUT", write: true, signal: c.signal, body: { message: s(a.message) || `Delete ${path}`, branch, sha: meta.sha },
      });
      return `Deleted ${path} on ${branch} (commit ${res.commit?.sha?.slice(0, 7) ?? "?"}).`;
    },
  },

  /* -------------------------------------------------------------- pull reqs -- */
  {
    id: "repo_open_pr", name: "repo_open_pr", category: "repo", readOnly: false, sensitive: true,
    description: "Open a pull request from a branch into another branch.",
    params: { title: "PR title", head: "source branch", base: "target branch (defaults to default branch)", body: "description" },
    async run(a, c) {
      const r = repoOf(c);
      if (!s(a.title)) throw new ApiError("invalid_config", "A pull request needs a title.");
      const res = await ghCall<{ number?: number; html_url?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/pulls`, {
        method: "POST", write: true, signal: c.signal,
        body: { title: s(a.title), head: s(a.head) || r.branch, base: s(a.base) || r.defaultBranch, body: s(a.body) },
      });
      return `Opened PR #${res.number ?? "?"}: ${res.html_url ?? ""}`;
    },
  },
  {
    id: "pr_list", name: "pr_list", category: "repo", readOnly: true, sensitive: false,
    description: "List open pull requests with their branch, checks and merge state.",
    params: { state: "open, closed or all (default open)", limit: "max results (default 15)" },
    async run(a, c) {
      const r = repoOf(c);
      const state = ["open", "closed", "all"].includes(s(a.state)) ? s(a.state) : "open";
      const res = await ghCall<{ number: number; title: string; head: { ref: string }; base: { ref: string }; user?: { login?: string }; mergeable_state?: string }[]>(
        c.projectId, `/repos/${r.owner}/${r.name}/pulls?state=${state}&per_page=${num(a.limit, 15, 50)}`, { signal: c.signal });
      return res.map((p) => `#${p.number} ${p.title}\n  ${p.head.ref} → ${p.base.ref} · @${p.user?.login ?? "?"} · ${p.mergeable_state ?? "state unknown"}`).join("\n") || "No pull requests.";
    },
  },
  {
    id: "pr_merge", name: "pr_merge", category: "repo", readOnly: false, sensitive: true,
    description: "Merge a pull request. Squash by default; ask first — this changes the default branch.",
    params: { number: "PR number", method: "merge, squash or rebase (default squash)", message: "optional commit message" },
    async run(a, c) {
      const r = repoOf(c);
      const n = Number(a.number);
      if (!Number.isInteger(n) || n <= 0) throw new ApiError("invalid_config", "Which pull request number should be merged?");
      const method = ["merge", "squash", "rebase"].includes(s(a.method)) ? s(a.method) : "squash";
      const res = await ghCall<{ merged?: boolean; message?: string; sha?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/pulls/${n}/merge`, {
        method: "PUT", write: true, signal: c.signal, body: { merge_method: method, ...(s(a.message) ? { commit_title: s(a.message) } : {}) },
      });
      if (!res.merged) throw new ApiError("bad_request", `GitHub did not merge #${n}: ${res.message ?? "merge blocked (conflicts, reviews or checks)."}`);
      return `Merged PR #${n} (${method}) at ${res.sha?.slice(0, 7) ?? "?"}.`;
    },
  },
  {
    id: "pr_review", name: "pr_review", category: "repo", readOnly: false, sensitive: true,
    description: "Leave a review verdict on a pull request: approve, request changes, or comment.",
    params: { number: "PR number", event: "APPROVE, REQUEST_CHANGES or COMMENT", body: "review text" },
    async run(a, c) {
      const r = repoOf(c);
      const n = Number(a.number);
      const event = ["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(s(a.event).toUpperCase()) ? s(a.event).toUpperCase() : "COMMENT";
      if (!Number.isInteger(n) || n <= 0) throw new ApiError("invalid_config", "Which pull request number should be reviewed?");
      await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/pulls/${n}/reviews`, {
        method: "POST", write: true, signal: c.signal, body: { event, body: s(a.body) },
      });
      return `Review (${event}) submitted on PR #${n}.`;
    },
  },

  /* ----------------------------------------------------------------- issues -- */
  {
    id: "issue_create", name: "issue_create", category: "repo", readOnly: false, sensitive: true,
    description: "Open an issue with an optional title, body and labels.",
    params: { title: "issue title", body: "issue body", labels: "comma separated labels", assignee: "optional login" },
    async run(a, c) {
      const r = repoOf(c);
      if (!s(a.title)) throw new ApiError("invalid_config", "An issue needs a title.");
      const res = await ghCall<{ number?: number; html_url?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/issues`, {
        method: "POST", write: true, signal: c.signal,
        body: {
          title: s(a.title), body: s(a.body),
          ...(s(a.labels) ? { labels: s(a.labels).split(",").map((x) => x.trim()).filter(Boolean) } : {}),
          ...(s(a.assignee) ? { assignees: [s(a.assignee)] } : {}),
        },
      });
      return `Opened issue #${res.number ?? "?"}: ${res.html_url ?? ""}`;
    },
  },
  {
    id: "issue_comment", name: "issue_comment", category: "repo", readOnly: false, sensitive: true,
    description: "Comment on an issue or pull request (they share numbering).",
    params: { number: "issue or PR number", body: "comment text" },
    async run(a, c) {
      const r = repoOf(c);
      const n = Number(a.number);
      if (!Number.isInteger(n) || n <= 0 || !s(a.body)) throw new ApiError("invalid_config", "A comment needs an issue number and a body.");
      const res = await ghCall<{ html_url?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/issues/${n}/comments`, {
        method: "POST", write: true, signal: c.signal, body: { body: s(a.body) },
      });
      return `Commented on #${n}: ${res.html_url ?? ""}`;
    },
  },
  {
    id: "issue_close", name: "issue_close", category: "repo", readOnly: false, sensitive: true,
    description: "Close an issue (optionally with a comment and a reason).",
    params: { number: "issue number", comment: "closing comment (optional)", reason: "completed or not_planned" },
    async run(a, c) {
      const r = repoOf(c);
      const n = Number(a.number);
      if (!Number.isInteger(n) || n <= 0) throw new ApiError("invalid_config", "Which issue number should be closed?");
      const reason = s(a.reason) === "not_planned" ? "not_planned" : "completed";
      if (s(a.comment)) await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/issues/${n}/comments`, { method: "POST", write: true, signal: c.signal, body: { body: s(a.comment) } });
      await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/issues/${n}`, { method: "PATCH", write: true, signal: c.signal, body: { state: "closed", state_reason: reason } });
      return `Closed issue #${n} (${reason}).`;
    },
  },

  /* ---------------------------------------------------------------- actions -- */
  {
    id: "action_status", name: "action_status", category: "repo", readOnly: true, sensitive: false,
    description: "Recent workflow runs with conclusion and branch, plus the statuses of one commit.",
    params: { limit: "max runs (default 10)", ref: "optional commit or branch for statuses" },
    async run(a, c) {
      const r = repoOf(c);
      const runs = await ghCall<{ workflow_runs?: { id: number; name: string; head_branch?: string; status: string; conclusion: string | null; html_url: string }[] }>(
        c.projectId, `/repos/${r.owner}/${r.name}/actions/runs?per_page=${num(a.limit, 10, 30)}`, { signal: c.signal });
      const lines = (runs.workflow_runs ?? []).map((w) => `#${w.id} ${w.name} · ${w.status}${w.conclusion ? ` (${w.conclusion})` : ""} · ${w.head_branch ?? ""}`);
      let statuses = "";
      if (s(a.ref)) {
        const st = await ghCall<{ state: string; context: string }[]>(c.projectId, `/repos/${r.owner}/${r.name}/commits/${encodePath(s(a.ref))}/status`, { signal: c.signal });
        statuses = "\n\nCommit statuses:\n" + st.map((x) => `${x.state} ${x.context}`).join("\n");
      }
      return (lines.join("\n") || "No workflow runs.") + statuses;
    },
  },
  {
    id: "action_dispatch", name: "action_dispatch", category: "repo", readOnly: false, sensitive: true,
    description: "Trigger a workflow_dispatch run with JSON inputs.",
    params: { workflow: "workflow file name (ci.yml) or id", ref: "branch to run on", inputs: "JSON object of inputs" },
    async run(a, c) {
      const r = repoOf(c);
      const wf = encodePath(s(a.workflow));
      if (!wf) throw new ApiError("invalid_config", "Which workflow should run?");
      let inputs: Record<string, unknown> | undefined;
      if (s(a.inputs)) { try { inputs = JSON.parse(s(a.inputs)); } catch { throw new ApiError("invalid_config", "`inputs` must be a JSON object."); } }
      await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/actions/workflows/${wf}/dispatches`, {
        method: "POST", write: true, signal: c.signal, body: { ref: s(a.ref) || r.branch, ...(inputs ? { inputs } : {}) },
      });
      return `Dispatched ${s(a.workflow)} on ${s(a.ref) || r.branch}. Watch it with action_status.`;
    },
  },

  /* --------------------------------------------------------------- releases -- */
  {
    id: "release_create", name: "release_create", category: "repo", readOnly: false, sensitive: true,
    description: "Create a GitHub release on a tag (the tag is created when missing).",
    params: { tag: "tag name (v1.2.0)", name: "release title", body: "release notes", draft: "true/false", prerelease: "true/false", target: "commitish (optional)" },
    async run(a, c) {
      const r = repoOf(c);
      const tag = s(a.tag).trim();
      if (!/^[A-Za-z0-9._/-]{1,100}$/.test(tag)) throw new ApiError("invalid_config", "A release needs a valid tag name, e.g. v1.2.0.");
      const res = await ghCall<{ html_url?: string }>(c.projectId, `/repos/${r.owner}/${r.name}/releases`, {
        method: "POST", write: true, signal: c.signal,
        body: { tag_name: tag, name: s(a.name) || tag, body: s(a.body), draft: s(a.draft) === "true", prerelease: s(a.prerelease) === "true", ...(s(a.target) ? { target_commitish: s(a.target) } : {}) },
      });
      return `Created release ${tag}: ${res.html_url ?? ""}`;
    },
  },
  {
    id: "tag_create", name: "tag_create", category: "repo", readOnly: false, sensitive: true,
    description: "Create an annotated tag on a commit or branch.",
    params: { tag: "tag name", message: "tag message", ref: "branch or commit (defaults to current branch)" },
    async run(a, c) {
      const r = repoOf(c);
      const tag = s(a.tag).trim();
      if (!tag) throw new ApiError("invalid_config", "A tag needs a name.");
      const ref = s(a.ref) || r.branch;
      const commit = await ghCall<{ object?: { sha?: string } }>(c.projectId, `/repos/${r.owner}/${r.name}/git/ref/heads/${encodePath(ref)}`, { signal: c.signal }).catch(async () =>
        ghCall<{ object?: { sha?: string } }>(c.projectId, `/repos/${r.owner}/${r.name}/git/commits/${encodePath(ref)}`, { signal: c.signal }));
      const sha = commit.object?.sha;
      if (!sha) throw new ApiError("not_found", `“${ref}” was not found.`);
      await ghCall(c.projectId, `/repos/${r.owner}/${r.name}/git/tags`, {
        method: "POST", write: true, signal: c.signal,
        body: { tag, message: s(a.message) || tag, object: sha, type: "commit" },
      }).then((t) => ghCall(c.projectId, `/repos/${r.owner}/${r.name}/git/refs`, { method: "POST", write: true, signal: c.signal, body: { ref: `refs/tags/${tag}`, sha: (t as { sha?: string }).sha } }));
      return `Created tag ${tag} on ${ref} (${sha.slice(0, 7)}).`;
    },
  },

  /* ------------------------------------------------------------------ gists -- */
  {
    id: "gist_create", name: "gist_create", category: "repo", readOnly: false, sensitive: true,
    description: "Create a secret (unlisted) GitHub gist from one or more files.",
    params: { files: "JSON object of {filename: content}, or just `content` with `filename`", filename: "file name (when passing content)", content: "file content", description: "what it is" },
    async run(a, c) {
      const files: Record<string, { content: string }> = {};
      if (s(a.files)) {
        let parsed: unknown;
        try { parsed = JSON.parse(s(a.files)); } catch { throw new ApiError("invalid_config", "`files` must be a JSON object of filename → content."); }
        if (parsed && typeof parsed === "object") for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) files[name.replace(/[/\\]/g, "-")] = { content: typeof value === "string" ? value : JSON.stringify(value) };
      }
      if (!Object.keys(files).length) {
        const name = (s(a.filename) || "note.md").replace(/[/\\]/g, "-");
        if (!s(a.content)) throw new ApiError("invalid_config", "Pass `files` as JSON, or `filename` + `content`.");
        files[name] = { content: s(a.content) };
      }
      const res = await ghCall<{ html_url?: string; id?: string }>(c.projectId, "/gists", {
        method: "POST", write: true, signal: c.signal, body: { description: s(a.description), public: false, files },
      });
      return `Gist created (secret/unlisted, not private): ${res.html_url ?? ""}\nIf GitHub refused it, the token needs the account permission “Gists: read and write” — GitHub has no URL parameter for it, so Connections names the exact click.`;
    },
  },
];

/**
 * `repo_write_file` was PR #12's name for committing a file. Agent configs,
 * prompts and saved runs still use it, so it stays callable and forwards to the
 * implementation — an alias, not a second implementation to keep in sync.
 */
export const LEGACY_ALIASES: ToolDef[] = FULL_ACCESS_TOOLS.filter((t) => t.id === "repo_commit_file").map((t) => ({
  ...t,
  id: "repo_write_file",
  name: "repo_write_file",
  description: "Alias of repo_commit_file (create or update one file with a commit).",
}));

export const fullAccessToolIds = () => [...FULL_ACCESS_TOOLS.map((t) => t.id), "repo_write_file"];
