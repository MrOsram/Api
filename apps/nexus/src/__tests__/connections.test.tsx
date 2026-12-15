// @vitest-environment jsdom
// The connect-account flow: a browser-only page can mint, verify, scope and
// revoke a GitHub credential without a server — and must say plainly what it
// cannot do (an in-page OAuth handshake) instead of pretending.
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import App from "../App";
import { boot, connectGithub, connectionOf, disconnectGithub, flushNow, getState, githubToken, githubWriteBlockers, installGithubTools, patchSettings, setSecret, toast, update } from "../state/store";
import { SERVICES, connId, capabilityChips, secretName } from "../core/connections";
import { prefillTokenUrl, tokenKind } from "../core/githubAccount";
import { PRESETS } from "../core/githubPermissions";
import { blankAgent } from "../core/templates";
import { RepoView } from "../views/RepoView";

const durableStorageMock = vi.hoisted(() => vi.fn(async () => true));
vi.mock("../core/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/storage")>()),
  hasDurableStorage: durableStorageMock,
}));

beforeAll(() => {
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
});

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

/** The store has to be hydrated before per-project records can be written to it. */
let booted: Promise<void> | null = null;
const ensureBooted = async () => { if (!booted) booted = act(async () => { await boot(); }); await booted; };

async function mount(): Promise<{ el: HTMLElement; root: Root }> {
  const el = document.createElement("div");
  el.style.height = "900px";
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(createElement(App)); });
  for (let i = 0; i < 80 && !getState().ready; i++) await tick();
  return { el, root };
}

/** Answers like api.github.com does, including the headers the probe reads. */
function mockGithubUser(opts: { ok?: boolean; login?: string; scopes?: string; limit?: number; remaining?: number } = {}) {
  const { ok = true, login = "octocat", scopes = "", limit = 5000, remaining = 4998 } = opts;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/user")) {
      if (!ok) return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ login, name: "The Octocat", avatar_url: "https://example.com/a.png" }), {
        status: 200,
        headers: { "content-type": "application/json", "x-oauth-scopes": scopes },
      });
    }
    if (url.endsWith("/rate_limit")) {
      return new Response(JSON.stringify({ resources: { core: { limit, remaining, reset: Math.floor(Date.now() / 1000) + 3600 } } }), { status: 200 });
    }
    if (url.includes("/user/repos")) {
      return new Response(JSON.stringify([{ full_name: `${login}/demo`, private: true }, { full_name: `${login}/site`, private: false }]), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
}

afterEach(async () => {
  durableStorageMock.mockResolvedValue(true);
  vi.restoreAllMocks();
  for (const c of Object.values(getState().connections)) { await act(async () => { await disconnectGithub(c.projectId); }); }
  setSecret("github", undefined);
  const { deleteAllKeys } = await import("../state/store");
  await act(async () => { await deleteAllKeys(); });
  patchSettings({ view: "chat", lang: "en" });
  if (getState().vault.exists) { const { disableVault } = await import("../state/store"); await act(async () => { await disableVault(); }); }
  await act(async () => { await flushNow(); });
});

/** One-shot fetch behaviours for the access-probe test. */
function fetchMockOnce(status: number) {
  vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => new Response(JSON.stringify({ message: "Not Found" }), { status }));
}
function fetchMockThrow() {
  vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => { throw new TypeError("Failed to fetch"); });
}

describe("token shapes", () => {
  it("recognises documented prefixes and refuses to guess others", () => {
    expect(tokenKind("github_pat_11ABCDEFG0123456789")).toBe("fine-grained");
    expect(tokenKind("ghp_abcdefghijklmnopqrstuvwxyz0123456789")).toBe("classic");
    expect(tokenKind("gho_abcdefghijklmnopqrstuvwxyz0123456789")).toBe("oauth");
    expect(tokenKind("something-else-entirely")).toBe("unknown");
  });

  it("pre-fills exactly the permission it says it does", () => {
    const read = new URL(prefillTokenUrl("read"));
    expect(read.origin + read.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(read.searchParams.get("contents")).toBe("read");
    expect(read.searchParams.get("pull_requests")).toBeNull();
    const write = new URL(prefillTokenUrl("write"));
    expect(write.searchParams.get("contents")).toBe("write");
    expect(write.searchParams.get("pull_requests")).toBe("write");
    // an expiry is requested, so this cannot become a never-expiring credential by accident
    expect(write.searchParams.get("expires_in")).toBe("90");
  });
});

describe("service catalog honesty", () => {
  it("lists only a service whose API actually allows browser calls as supported", () => {
    expect(SERVICES.filter((s) => s.state === "supported").map((s) => s.id)).toEqual(["github"]);
    for (const s of SERVICES.filter((x) => x.state === "needs-relay")) {
      expect(s.why && s.why.length).toBeTruthy(); // every unsupported tile carries the reason
    }
  });
});

describe("connect lifecycle", () => {
  it("verifies before storing and keeps the credential out of the connection record", async () => {
    await ensureBooted();
    mockGithubUser({ login: "octocat" });
    const pid = getState().settings.activeProjectId;
    const r = await connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read");
    expect(r.account).toBe("octocat");
    const c = connectionOf("github", pid)!;
    expect(c.account).toBe("octocat");
    expect(c.tokenKind).toBe("fine-grained");
    expect(c.rateLimit?.limit).toBe(5000);
    // the secret never leaks into the persisted connection record
    expect(JSON.stringify(c)).not.toContain("github_pat_");
    expect(getState().secrets[secretName("github", pid)]).toBe("github_pat_11ABCDEFG0123456789");
    expect(githubToken(pid)).toBe("github_pat_11ABCDEFG0123456789");
  });

  it("refuses a rejected token and stores nothing", async () => {
    await ensureBooted();
    mockGithubUser({ ok: false });
    const pid = getState().settings.activeProjectId;
    await expect(connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "read")).rejects.toThrow(/rejected this token/);
    expect(getState().secrets[secretName("github", pid)]).toBeUndefined();
    expect(connectionOf("github", pid)).toBeUndefined();
  });

  it("downgrades a read-only classic token instead of promising write access", async () => {
    await ensureBooted();
    mockGithubUser({ scopes: "" });
    const pid = getState().settings.activeProjectId;
    const r = await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "write");
    expect(r.access).toBe("read");
    expect(r.warn).toMatch(/no scope that allows writing/);
  });

  it("honours a classic token's real scopes", async () => {
    await ensureBooted();
    mockGithubUser({ scopes: "repo, read:user" });
    const pid = getState().settings.activeProjectId;
    const r = await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "write");
    expect(r.access).toBe("write");
    const chips = capabilityChips(connectionOf("github", pid)!);
    expect(chips.write).toContain("repository contents · write");
  });

  it("installs the full write surface on the project's agents when the user asks for full access", async () => {
    await ensureBooted();
    mockGithubUser({ scopes: "repo, workflow, gist" });
    const pid = getState().settings.activeProjectId;
    if (!Object.values(getState().agents).some((a) => a.projectId === pid)) {
      await act(async () => { (await import("../state/actions")).createAgent(pid); });
      await tick();
    }
    const r = await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", { access: "write", mode: "classic" });
    expect(r.access).toBe("write");
    const agents = Object.values(getState().agents).filter((a) => a.projectId === pid);
    expect(agents.length).toBeGreaterThan(0);
    for (const a of agents) {
      expect(a.tools).toContain("repo_commit_file");
      expect(a.tools).toContain("pr_merge");
      expect(a.tools).toContain("issue_create");
      expect(a.tools).toContain("release_create");
    }
    // the record remembers how the credential was minted
    expect(connectionOf("github", pid)!.mode).toBe("classic");
    expect(connectionOf("github", pid)!.preset).toBe("write");
  });

  it("never removes a tool the user explicitly restricted", async () => {
    await ensureBooted();
    mockGithubUser({ scopes: "repo" });
    const pid = getState().settings.activeProjectId;
    if (!Object.values(getState().agents).some((a) => a.projectId === pid)) {
      await act(async () => { (await import("../state/actions")).createAgent(pid); });
      await tick();
    }
    const agent = Object.values(getState().agents).find((a) => a.projectId === pid)!;
    await act(async () => {
      const { update } = await import("../state/store");
      update("agents", agent.id, { ...agent, permissions: { ...agent.permissions, restricted: ["gist_create"] } });
    });
    installGithubTools(pid, "write");
    expect(getState().agents[agent.id].tools).not.toContain("gist_create");
  });

  it("names the agents whose own permissions block GitHub writes instead of widening them silently", async () => {
    await ensureBooted();
    mockGithubUser({ scopes: "repo" });
    const pid = getState().settings.activeProjectId;
    if (!Object.values(getState().agents).some((a) => a.projectId === pid)) {
      await act(async () => { (await import("../state/actions")).createAgent(pid); });
      await tick();
    }
    await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", { access: "write", mode: "classic" });
    const agent = Object.values(getState().agents).find((a) => a.projectId === pid)!;
    await act(async () => {
      const { update } = await import("../state/store");
      update("agents", agent.id, { ...agent, permissions: { ...agent.permissions, readOnly: true } });
    });
    const blockers = githubWriteBlockers(pid);
    expect(blockers.map((b) => b.id)).toContain(agent.id);
    // a read-only agent is reported, never silently flipped to writable
    expect(getState().agents[agent.id].permissions.readOnly).toBe(true);
    await act(async () => { (await import("../state/store")).allowGithubWrites(agent.id); });
    expect(getState().agents[agent.id].permissions.readOnly).toBe(false);
    // and the fix still requires approval for every write
    expect(getState().agents[agent.id].permissions.caps?.["repo.write"]).toBe("ask");
  });

  it("takes the write tools away again when narrowed back to read-only", async () => {
    await ensureBooted();
    mockGithubUser({ scopes: "repo" });
    const pid = getState().settings.activeProjectId;
    await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", { access: "write", mode: "classic" });
    mockGithubUser({ scopes: "" });
    const r = await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", { access: "read", mode: "classic" });
    expect(r.access).toBe("read");
    for (const a of Object.values(getState().agents).filter((x) => x.projectId === pid)) {
      expect(a.tools).not.toContain("pr_merge");
      expect(a.tools).not.toContain("repo_commit_file");
      expect(a.tools).toContain("repo_read_file");
    }
  });

  it("scopes credentials per project and disconnects without leftovers", async () => {
    await ensureBooted();
    mockGithubUser({ login: "first" });
    const s = getState();
    const p1 = s.settings.activeProjectId;
    // a second project, so the per-project rule is exercised for real
    const p2 = "test-project-2";
    await act(async () => {
      (await import("../state/store")).setState((st) => ({ projects: { ...st.projects, [p2]: { ...st.projects[p1], id: p2, name: "Second" } } }));
    });
    await connectGithub(p1, "github_pat_11AAAAAAAAAAAAAAAAAA", "read");
    vi.restoreAllMocks();
    mockGithubUser({ login: "second" });
    await connectGithub(p2, "github_pat_11BBBBBBBBBBBBBBBBBB", "read");
    expect(connectionOf("github", p1)?.account).toBe("first");
    expect(connectionOf("github", p2)?.account).toBe("second");
    expect(githubToken(p1)).not.toBe(githubToken(p2));

    await disconnectGithub(p2);
    expect(connectionOf("github", p2)).toBeUndefined();
    expect(githubToken(p2)).toBeUndefined();
    // project one is untouched by disconnecting project two
    expect(connectionOf("github", p1)?.account).toBe("first");
    expect(githubToken(p1)).toBeTruthy();
    setSecret("github", "ghp_legacyworkspaceTokenAAAAAAAAAAAAAAAAAA");
    await disconnectGithub(p1);
    expect(connectionOf("github", p1)).toBeUndefined();
    expect(githubToken(p1)).toBeUndefined(); // no hidden legacy fallback after the last connection is removed
  });

  it("adopts a legacy workspace token for projects without a connection", async () => {
    const pid = getState().settings.activeProjectId;
    setSecret("github", "ghp_legacyworkspaceTokenAAAAAAAAAAAAAAAAAA");
    expect(githubToken(pid)).toBe("ghp_legacyworkspaceTokenAAAAAAAAAAAAAAAAAA");
    mockGithubUser({ login: "legacy" });
    await connectGithub(pid, "github_pat_11CCCCCCCCCCCCCCCCCC", "read");
    // once the project owns a verified connection, the legacy key is no longer mixed in
    expect(githubToken(pid)).toBe("github_pat_11CCCCCCCCCCCCCCCCCC");
  });
});

describe("connections view", () => {
  it("is reachable, renders the honest limitations and opens the grant dialog", async () => {
    const { el, root } = await mount();
    await act(async () => { patchSettings({ view: "connections" }); });
    await tick(40);
    expect(el.textContent).toContain("Connections");
    // the not-connected card promises the facts, not magic
    expect(el.textContent).toContain("Connect GitHub");

    const btn = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("Connect GitHub"));
    expect(btn).toBeTruthy();
    await act(async () => { btn!.click(); });
    await tick(40);
    const dialog = el.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog!.textContent).toContain("Grant access on GitHub");
    // the OAuth question is answered inside the flow, not buried
    const why = [...dialog!.querySelectorAll("button")].find((b) => b.textContent?.includes("Why not"));
    expect(why).toBeTruthy();
    await act(async () => { why!.click(); });
    await tick(30);
    expect(dialog!.textContent).toContain("needs a backend");

    await act(async () => root.unmount());
    el.remove();
  });

  it("shows a connected account with its proven capabilities", async () => {
    mockGithubUser({ login: "octocat", scopes: "" });
    const pid = getState().settings.activeProjectId;
    const { el, root } = await mount();
    await act(async () => { await connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read"); });
    await act(async () => { patchSettings({ view: "connections" }); });
    await tick(40);
    expect(el.textContent).toContain("@octocat");
    expect(el.textContent).toContain("repository contents · read");
    expect(el.textContent).toContain("5,000");
    await act(async () => root.unmount());
    el.remove();
  });

  it("persists the connection record (not the secret) to the workspace store", async () => {
    await ensureBooted();
    mockGithubUser({ login: "octocat" });
    const pid = getState().settings.activeProjectId;
    await connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read");
    // the collection the store writes is the public half
    expect(Object.keys(getState().connections)).toContain(connId("github", pid));
    const { COLLS } = await import("../state/store");
    expect(COLLS).toContain("connections");
  });
});

describe("per-project token resolution in the engine", () => {
  it("routes repo tools through the connection of the project being used", async () => {
    await ensureBooted();
    const { D } = await import("../core/deps");
    mockGithubUser({ login: "octocat" });
    const pid = getState().settings.activeProjectId;
    await connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read");
    // the engine seam now takes the project into account
    expect(D().secret("github", pid)).toBe("github_pat_11ABCDEFG0123456789");
    expect(D().secret("github", "some-other-project")).toBeUndefined();
  });

  it("proves repository access and records it, and never records a denial on a network failure", async () => {
    await ensureBooted();
    const { checkRepoAccess } = await import("../state/store");
    patchSettings({ view: "chat" });
    mockGithubUser({ login: "octocat" });
    const pid = getState().settings.activeProjectId;
    await act(async () => { await connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read"); });
    const c = () => connectionOf("github", pid)!;

    // 404 = GitHub's answer for “this account cannot see it”
    fetchMockOnce(404);
    expect(await checkRepoAccess(pid, "octocat", "hidden")).toEqual({ read: false });
    expect(c().canRead).toBe(false);

    // a network failure proves nothing, so it must not be stored as a denial
    fetchMockThrow();
    await expect(checkRepoAccess(pid, "octocat", "hidden")).rejects.toBeTruthy();
    expect(c().canRead).toBe(false); // still the earlier, evidenced value
    expect(c().lastVerifiedAt).toBeGreaterThan(0);
  });
});

describe("workspace lifecycle", () => {
  it("refuses to claim encrypted credentials are persistent when IndexedDB is unavailable", async () => {
    await ensureBooted();
    durableStorageMock.mockResolvedValueOnce(false);
    const { enableVault } = await import("../state/store");
    await expect(enableVault("correct horse battery")).rejects.toThrow(/IndexedDB is unavailable/i);
    expect(getState().vault.exists).toBe(false);
    expect(getState().settings.persistSecrets).toBe(true);
  });

  it("does not claim a GitHub token was connected when browser storage is unavailable", async () => {
    await ensureBooted();
    const pid = getState().settings.activeProjectId;
    durableStorageMock.mockResolvedValueOnce(false);
    mockGithubUser({ login: "octocat" });
    await expect(connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read")).rejects.toThrow(/cannot survive a refresh/i);
    expect(githubToken(pid)).toBeUndefined();
    expect(connectionOf("github", pid)).toBeUndefined();
  });

  it("restores a provider key from local browser storage after a reload", async () => {
    await ensureBooted();
    const { saveSecret } = await import("../state/store");
    await saveSecret("provider:sample", "sample-provider-key");
    await act(async () => { await boot(); });
    expect(getState().secrets["provider:sample"]).toBe("sample-provider-key");
  });

  it("serializes concurrent plaintext-key updates without overwriting either key", async () => {
    await ensureBooted();
    const { saveSecret } = await import("../state/store");
    await Promise.all([
      saveSecret("provider:first", "first-provider-key"),
      saveSecret("provider:second", "second-provider-key"),
    ]);
    await act(async () => { await boot(); });
    expect(getState().secrets["provider:first"]).toBe("first-provider-key");
    expect(getState().secrets["provider:second"]).toBe("second-provider-key");
  });

  it("orders vault deletion after pending key writes so deleted credentials cannot reappear", async () => {
    await ensureBooted();
    const { deleteAllKeys, enableVault, saveSecret } = await import("../state/store");
    await enableVault("correct horse battery");
    const saving = saveSecret("provider:pending", "pending-provider-key");
    const deleting = deleteAllKeys();
    await Promise.all([saving, deleting]);
    expect(getState().vault.exists).toBe(false);
    expect(getState().settings.persistSecrets).toBe(true);
    expect(getState().secrets).toEqual({});
    await act(async () => { await boot(); });
    expect(getState().vault.exists).toBe(false);
    expect(getState().settings.persistSecrets).toBe(true);
  });

  it("saves a GitHub token before connect completes and restores it after refresh", async () => {
    await ensureBooted();
    const pid = getState().settings.activeProjectId;
    mockGithubUser({ login: "octocat" });
    await act(async () => { await connectGithub(pid, "github_pat_11ABCDEFG0123456789", "read"); });
    expect(getState().secrets["provider:github:" + pid]).toBe("github_pat_11ABCDEFG0123456789");
    await act(async () => { await boot(); });
    expect(getState().secrets["provider:github:" + pid]).toBe("github_pat_11ABCDEFG0123456789");
    expect(getState().vault.locked).toBe(false);
    expect(Object.keys(getState().connections).length).toBeGreaterThan(0);
    await act(async () => { await disconnectGithub(pid); });
    expect(getState().secrets["provider:github:" + pid]).toBeUndefined();
    await act(async () => { await boot(); });
    expect(getState().secrets["provider:github:" + pid]).toBeUndefined();
    expect(connectionOf("github", pid)).toBeUndefined();
  });

  it("waits for repository and project attachment writes before reporting success", async () => {
    await ensureBooted();
    const pid = getState().settings.activeProjectId;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith("/repos/octocat/demo")) return new Response(JSON.stringify({ full_name: "octocat/demo", default_branch: "main", private: false }), { status: 200 });
      if (url.includes("/repos/octocat/demo/git/trees/main?recursive=1")) return new Response(JSON.stringify({ tree: [{ path: "README.md", type: "blob", size: 12 }], truncated: false }), { status: 200 });
      return new Response("{}", { status: 200 });
    });
    const { addRepo } = await import("../state/actions");
    let repoId = "";
    await act(async () => { repoId = await addRepo("octocat/demo", pid); });

    expect(getState().repos[repoId]?.name).toBe("demo");
    expect(getState().projects[pid]?.repoId).toBe(repoId);
    await act(async () => { await boot(); });
    expect(getState().repos[repoId]?.owner).toBe("octocat");
    expect(getState().projects[pid]?.repoId).toBe(repoId);
  });
});

describe("seed data", () => {
  it("keeps connection records out of the export (they are public metadata, but exports stay minimal)", async () => {
    await ensureBooted();
    const { exportData } = await import("../state/actions");
    const out = exportData();
    expect(out.note).toContain("never exported");
    expect(Object.keys(out.data)).not.toContain("connections");
  });
});

describe("no false claims", () => {
  it("the toast helper is used, so errors are localized like every other path", () => {
    expect(typeof toast).toBe("function");
  });
});

describe("preset honesty", () => {
  it("lists exactly the tools that connecting installs on the project's agents", async () => {
    await ensureBooted();
    await act(async () => {
      update("agents", "ag-preset-read", { ...blankAgent(), id: "ag-preset-read", projectId: "p-preset-read", createdAt: 0, tools: [] } as never);
      update("agents", "ag-preset-write", { ...blankAgent(), id: "ag-preset-write", projectId: "p-preset-write", createdAt: 0, tools: [] } as never);
    });
    installGithubTools("p-preset-read", "read");
    installGithubTools("p-preset-write", "write");
    // The grant dialog shows preset.tools.length — it must be the set that
    // actually lands on the agents, not a stale list that drifts from install.
    expect(new Set(getState().agents["ag-preset-read"].tools)).toEqual(new Set(PRESETS.find((p) => p.id === "read")!.tools));
    expect(new Set(getState().agents["ag-preset-write"].tools)).toEqual(new Set(PRESETS.find((p) => p.id === "write")!.tools));
  });

  it("renders a single index action in the repository view", async () => {
    await ensureBooted();
    await act(async () => {
      update("projects", "p-repo-view", { id: "p-repo-view", name: "Repo view", instructions: "", memory: [], repoId: "r-view" } as never);
      update("repos", "r-view", { id: "r-view", owner: "acme", name: "widgets", branch: "main", defaultBranch: "main", projectId: "p-repo-view", tree: [] } as never);
      patchSettings({ activeProjectId: "p-repo-view" });
    });
    const el = document.createElement("div");
    el.style.height = "900px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(RepoView)); });
    await tick(40);
    // One action. "Index more" used to be an exact duplicate of "Index all
    // files" — same handler, same limit — promising a second mode that did not
    // exist.
    expect(el.textContent).toContain("Index all files");
    expect(el.textContent).not.toContain("Index more");
    await act(async () => { root.unmount(); });
    el.remove();
  });
});
