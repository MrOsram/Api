// The write surface, proven rather than asserted.
//
// These tests run the real tool functions against a mock `api.github.com` and
// check three properties that matter as much as the happy path:
//   1. a write on a read-only connection never reaches the network;
//   2. every mutating tool is marked sensitive + not read-only, so the runtime
//      routes it through the approval card;
//   3. every write tool the preset promises is actually implemented and
//      installed at connect time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FULL_ACCESS_TOOLS, LEGACY_ALIASES } from "../githubWriteTools";
import { setAccessResolver } from "../githubClient";
import { PRESETS, FULL_ACCESS_TOOLS as PRESET_TOOLS, prefillUrl, presetOf } from "../githubPermissions";
import { setDeps, type EngineDeps } from "../deps";
import type { ToolCtx } from "../tools";
import { allTools } from "../tools";

const ctx = (projectId = "p"): ToolCtx => ({ projectId, agent: null, depth: 0, attachments: [] });

const repo = { id: "r", owner: "acme", name: "widgets", branch: "main", defaultBranch: "main", projectId: "p" } as never;

const deps = (over: Partial<EngineDeps> = {}): EngineDeps => ({
  models: () => [], conns: () => [], secret: (n) => (n === "github" ? "github_pat_test" : undefined),
  usageRecords: () => [], recordUsage: () => {}, connectionAccess: () => ({ access: "write" }),
  settings: () => ({ search: { provider: "wikipedia", readerOptIn: false } } as never),
  toolConfig: () => ({ enabled: true, requireApproval: false, maxCallsPerRun: 20 }),
  customTools: () => [], confirm: async () => true, skills: () => [], agents: () => [], project: () => undefined,
  repo: () => repo, saveMemory: () => {}, logTool: () => {}, toolLogs: () => [], saveMedia: () => {},
  updateAgent: () => {}, setMemory: () => {}, ...over,
});

const calls: { method: string; url: string; body?: unknown }[] = [];
function mockGitHub(handler: (method: string, url: string, body?: unknown) => { status?: number; json: unknown }) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const r = handler(method, url, body);
    const status = r.status ?? 200;
    return new Response(JSON.stringify(r.json), { status, headers: { "Content-Type": "application/json" } });
  }));
}

const tool = (id: string) => [...FULL_ACCESS_TOOLS, ...LEGACY_ALIASES].find((t) => t.id === id)!;

beforeEach(() => {
  calls.length = 0;
  setDeps(deps());
  setAccessResolver(() => ({ access: "write", account: "acme" }));
});
afterEach(() => { vi.unstubAllGlobals(); setAccessResolver(() => ({ access: "read" })); });

describe("the write gate", () => {
  it("refuses a write on a read-only connection before any request is sent", async () => {
    setAccessResolver(() => ({ access: "read" }));
    mockGitHub(() => ({ json: { object: { sha: "abc1234" } } })); // the branch lookup is a read and may happen
    await expect(tool("repo_create_branch").run({ name: "feat/x" }, ctx())).rejects.toThrow(/read-only/i);
    // the POST that would create the branch was never sent
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("calls the tool out in the error so the fix is obvious", async () => {
    setAccessResolver(() => ({ access: "read" }));
    mockGitHub(() => ({ json: {} }));
    await expect(tool("issue_create").run({ title: "hi" }, ctx())).rejects.toThrow(/Connections/);
  });

  it("still allows reads on a read-only connection", async () => {
    setAccessResolver(() => ({ access: "read" }));
    mockGitHub(() => ({ json: [] }));
    await expect(tool("pr_list").run({}, ctx())).resolves.toContain("No pull requests");
  });

  it("refuses a mutating method that forgot to declare write intent", async () => {
    mockGitHub(() => ({ json: {} }));
    const { ghCall } = await import("../githubClient");
    await expect(ghCall("p", "/x", { method: "POST" })).rejects.toThrow(/write intent/);
    expect(calls).toHaveLength(0);
  });
});

describe("branch and commit", () => {
  it("creates a branch from the resolved head SHA", async () => {
    mockGitHub((method, url) => url.includes("/git/ref/heads/main")
      ? { json: { object: { sha: "abc1234def" } } }
      : { status: method === "POST" ? 201 : 200, json: {} });
    const out = await tool("repo_create_branch").run({ name: "feat/login" }, ctx());
    expect(out).toContain("feat/login");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ ref: "refs/heads/feat/login", sha: "abc1234def" });
  });

  it("rejects a branch name git would refuse", async () => {
    mockGitHub(() => ({ json: {} }));
    await expect(tool("repo_create_branch").run({ name: "bad name!" }, ctx())).rejects.toThrow(/Branch names/);
  });

  it("commits an update with the existing blob SHA, and creates without one", async () => {
    mockGitHub((method) => {
      if (method === "GET") return { json: { sha: "old-sha" } };
      return { json: { commit: { sha: "newsha99" } } };
    });
    const out = await tool("repo_commit_file").run({ path: "src/a.ts", content: "export const a = 1;", message: "add a" }, ctx());
    expect(out).toContain("Updated src/a.ts");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({ message: "add a", sha: "old-sha", branch: "main" });
    expect(Buffer.from((put.body as { content: string }).content, "base64").toString()).toBe("export const a = 1;");
  });

  it("creates a file that does not exist yet", async () => {
    mockGitHub((method) => method === "GET"
      ? { status: 404, json: { message: "Not Found" } }
      : { json: { commit: { sha: "s" } } });
    const out = await tool("repo_commit_file").run({ path: "docs/new.md", content: "# hi" }, ctx());
    expect(out).toContain("Created docs/new.md");
    expect((calls.find((c) => c.method === "PUT")!.body as { sha?: string }).sha).toBeUndefined();
  });

  it("deletes through repo_delete_file and refuses a missing path", async () => {
    mockGitHub((method) => (method === "GET" ? { json: { sha: "s1" } } : { json: { commit: { sha: "s2" } } }));
    await expect(tool("repo_delete_file").run({ path: "old.txt" }, ctx())).resolves.toContain("Deleted old.txt");
    mockGitHub(() => ({ status: 404, json: { message: "Not Found" } }));
    await expect(tool("repo_delete_file").run({ path: "gone.txt" }, ctx())).rejects.toThrow(/does not exist/);
  });

  it("never deletes the default branch", async () => {
    mockGitHub(() => ({ json: {} }));
    await expect(tool("branch_delete").run({ name: "main" }, ctx())).rejects.toThrow(/default branch/);
    expect(calls).toHaveLength(0);
  });
});

describe("pull requests and issues", () => {
  it("opens a PR and reports its URL", async () => {
    mockGitHub(() => ({ status: 201, json: { number: 42, html_url: "https://github.com/acme/widgets/pull/42" } }));
    const out = await tool("repo_open_pr").run({ title: "Add login", head: "feat/login", body: "why" }, ctx());
    expect(out).toContain("#42");
    expect(calls[0].body).toMatchObject({ title: "Add login", head: "feat/login", base: "main" });
  });

  it("merges squash by default and turns a refusal into an error", async () => {
    mockGitHub(() => ({ json: { merged: true, sha: "deadbeef" } }));
    await expect(tool("pr_merge").run({ number: "7" }, ctx())).resolves.toContain("Merged PR #7 (squash)");
    mockGitHub(() => ({ json: { merged: false, message: "Pull Request is not mergeable" } }));
    await expect(tool("pr_merge").run({ number: 7 }, ctx())).rejects.toThrow(/not mergeable/);
  });

  it("opens an issue with labels and a comment", async () => {
    mockGitHub(() => ({ status: 201, json: { number: 3, html_url: "u" } }));
    await tool("issue_create").run({ title: "Bug", labels: "bug, ui", assignee: "acme" }, ctx());
    expect(calls[0].body).toMatchObject({ labels: ["bug", "ui"], assignees: ["acme"] });
    calls.length = 0;
    await tool("issue_comment").run({ number: 3, body: "Looks good" }, ctx());
    expect(calls[0].url).toContain("/issues/3/comments");
  });

  it("closes an issue with a state reason", async () => {
    mockGitHub(() => ({ json: {} }));
    await tool("issue_close").run({ number: 9, comment: "done", reason: "completed" }, ctx());
    expect(calls.at(-1)!.method).toBe("PATCH");
    expect(calls.at(-1)!.body).toMatchObject({ state: "closed", state_reason: "completed" });
  });
});

describe("releases, tags, actions, gists", () => {
  it("creates a release on a tag", async () => {
    mockGitHub(() => ({ status: 201, json: { html_url: "https://github.com/acme/widgets/releases/tag/v1.0.0" } }));
    const out = await tool("release_create").run({ tag: "v1.0.0", name: "First" }, ctx());
    expect(out).toContain("v1.0.0");
    expect(calls[0].body).toMatchObject({ tag_name: "v1.0.0", draft: false, prerelease: false });
  });

  it("creates an annotated tag and points a ref at it", async () => {
    mockGitHub((_method, url) => {
      if (url.includes("/git/ref/heads/")) return { json: { object: { sha: "commit1" } } };
      if (url.endsWith("/git/tags")) return { json: { sha: "tagobj1" } };
      return { status: 201, json: {} };
    });
    const out = await tool("tag_create").run({ tag: "v2.0.0", message: "two" }, ctx());
    expect(out).toContain("v2.0.0");
    const ref = calls.find((c) => c.url.endsWith("/git/refs"))!;
    expect(ref.body).toEqual({ ref: "refs/tags/v2.0.0", sha: "tagobj1" });
  });

  it("dispatches a workflow with JSON inputs and rejects broken JSON", async () => {
    // 204 has no body: mirror that, since ghCall parses the text itself
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ method: (init.method ?? "GET").toUpperCase(), url, body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(null, { status: 204 });
    }));
    await tool("action_dispatch").run({ workflow: "ci.yml", inputs: '{"env":"prod"}' }, ctx());
    expect(calls[0].url).toContain("/actions/workflows/ci.yml/dispatches");
    expect(calls[0].body).toMatchObject({ inputs: { env: "prod" } });
    await expect(tool("action_dispatch").run({ workflow: "ci.yml", inputs: "{oops" }, ctx())).rejects.toThrow(/JSON/);
  });

  it("makes a secret gist and never a public one", async () => {
    mockGitHub(() => ({ status: 201, json: { html_url: "https://gist.github.com/x" } }));
    await tool("gist_create").run({ filename: "notes.md", content: "# n" }, ctx());
    expect(calls[0].body).toMatchObject({ public: false, files: { "notes.md": { content: "# n" } } });
  });
});

describe("contract with the registry and the preset", () => {
  it("marks every mutating tool sensitive and not read-only", () => {
    for (const t of [...FULL_ACCESS_TOOLS, ...LEGACY_ALIASES]) {
      if (!t.readOnly) expect(t.sensitive, `${t.id} must ask for approval`).toBe(true);
    }
  });

  it("has a real implementation for every tool the full preset promises", () => {
    const implemented = new Set(allTools().map((t) => t.id));
    for (const id of PRESET_TOOLS) expect(implemented.has(id), id).toBe(true);
  });

  it("keeps the read preset free of write tools", () => {
    const read = presetOf("read");
    expect(read.tools).not.toContain("pr_merge");
    expect(read.tools).not.toContain("issue_create");
    // Every tool the read preset lists must be one a read-only connection lets
    // run — repo_create_branch used to sit here while ghCall refused it.
    const defs = new Map(allTools().map((t) => [t.id, t]));
    for (const id of read.tools) expect(defs.get(id)?.readOnly, `${id} must be read-only`).toBe(true);
    expect(PRESETS[1].tools.length).toBeGreaterThan(PRESETS[0].tools.length);
  });

  it("pre-fills every write permission in the grant URL, with a 90-day expiry", () => {
    const url = new URL(prefillUrl("write"));
    const q = url.searchParams;
    expect(url.origin + url.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(q.get("contents")).toBe("write");
    expect(q.get("pull_requests")).toBe("write");
    expect(q.get("issues")).toBe("write");
    expect(q.get("workflows")).toBe("write");
    expect(q.get("actions")).toBe("write");
    expect(q.get("expires_in")).toBe("90");
    expect(q.get("name")).toBe("Aroman (full access)");
  });

  it("pre-fills the classic scope URL with repo, workflow and gist", () => {
    const q = new URL(prefillUrl("write", "classic")).searchParams;
    expect(q.get("scopes")).toBe("repo,workflow,gist");
    expect(new URL(prefillUrl("read", "classic")).searchParams.get("scopes")).toBe("public_repo,read:user");
  });

  it("sends the account name when one is known, so the token lands on the right owner", () => {
    expect(new URL(prefillUrl("write", "fine", "acme")).searchParams.get("target_name")).toBe("acme");
  });
});

describe("error reporting", () => {
  it("keeps GitHub's own message and adds the permission hint", async () => {
    mockGitHub(() => ({ status: 403, json: { message: "Resource not accessible by personal access token" } }));
    await expect(tool("repo_open_pr").run({ title: "x", head: "y" }, ctx())).rejects.toThrow(/permission for this repository/);
  });

  it("explains a rate limit instead of a bare 403", async () => {
    mockGitHub(() => ({ status: 403, json: { message: "API rate limit exceeded for 1.2.3.4" } }));
    await expect(tool("pr_list").run({}, ctx())).rejects.toThrow(/Connect an account/);
  });

  it("distinguishes no connection from no access", async () => {
    setDeps(deps({ secret: () => undefined }));
    mockGitHub(() => ({ json: {} }));
    await expect(tool("repo_commit_file").run({ path: "a", content: "b" }, ctx())).rejects.toThrow(/No GitHub account is connected/);
  });
});
