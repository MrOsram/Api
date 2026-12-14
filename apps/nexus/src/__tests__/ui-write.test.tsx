// @vitest-environment jsdom
// The dialog and panel as a user sees them: the permission table must name the
// real permissions, the read-only state must be actionable, and the grant button
// must open GitHub's form — not a dead end.
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import App from "../App";
import { boot, connectGithub, disconnectGithub, getState, patchSettings } from "../state/store";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
});

const tick = (ms = 25) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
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

function mockGithub(login = "octocat", scopes = "repo, workflow, gist") {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ login, name: "Octo", avatar_url: "" }), {
    status: 200,
    headers: { "Content-Type": "application/json", "X-OAuth-Scopes": scopes, "X-RateLimit-Limit": "5000", "X-RateLimit-Remaining": "4990", "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 3600) },
  })));
}

async function openConnections(el: HTMLElement) {
  await act(async () => { patchSettings({ view: "connections" }); });
  await tick(40);
  const btn = [...el.querySelectorAll("button")].find((b) => /grant access|grant full access|add write access/i.test(b.textContent ?? ""));
  return btn as HTMLButtonElement | undefined;
}

const roots: Root[] = [];
afterEach(async () => {
  for (const c of Object.values(getState().connections)) await act(async () => { await disconnectGithub(c.projectId); });
  vi.unstubAllGlobals();
});

describe("the grant dialog", () => {
  it("shows the real permission table and defaults to full access, not read-only", async () => {
    await ensureBooted();
    mockGithub();
    const { el, root } = await mount(); roots.push(root);
    const btn = await openConnections(el);
    expect(btn, "a grant button is reachable").toBeTruthy();
    await act(async () => { btn!.click(); });
    await tick(40);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Permissions GitHub will ask for");
    // the parameters GitHub will actually receive
    for (const perm of ["contents", "pull_requests", "issues", "workflows", "actions"]) expect(text).toContain(perm);
    // and the one it cannot pre-fill is named as a manual click, not hidden
    expect(text).toContain("tick by hand");
    expect(text).toContain("Gists");
  });

  it("opens the pre-filled GitHub form, with the write permissions in the URL", async () => {
    await ensureBooted();
    mockGithub();
    const opened: string[] = [];
    vi.stubGlobal("open", (url: string) => { opened.push(url); return null; });
    const { el, root } = await mount(); roots.push(root);
    const btn = await openConnections(el);
    await act(async () => { btn!.click(); });
    await tick(40);
    const grant = [...document.querySelectorAll("button")].find((b) => b.textContent === "Grant access on GitHub") as HTMLButtonElement;
    await act(async () => { grant.click(); });
    const url = new URL(opened[0]);
    expect(url.host).toBe("github.com");
    expect(url.searchParams.get("contents")).toBe("write");
    expect(url.searchParams.get("issues")).toBe("write");
    expect(url.searchParams.get("pull_requests")).toBe("write");
    // step two, where the token is pasted
    expect(document.body.textContent).toContain("Paste the token GitHub shows you");
  });

  it("offers the classic token path, which carries the scopes a fine-grained token cannot", async () => {
    await ensureBooted();
    mockGithub();
    const opened: string[] = [];
    vi.stubGlobal("open", (url: string) => { opened.push(url); return null; });
    const { el, root } = await mount(); roots.push(root);
    const btn = await openConnections(el);
    await act(async () => { btn!.click(); });
    await tick(40);
    const classic = [...document.querySelectorAll("button")].find((b) => b.textContent === "classic PAT") as HTMLButtonElement;
    await act(async () => { classic.click(); });
    const grant = [...document.querySelectorAll("button")].find((b) => b.textContent === "Grant access on GitHub") as HTMLButtonElement;
    await act(async () => { grant.click(); });
    expect(new URL(opened[0]).searchParams.get("scopes")).toBe("repo,workflow,gist");
  });
});

describe("the connection panel", () => {
  it("says full write access after granting, not “read + pull requests”", async () => {
    await ensureBooted();
    mockGithub();
    const pid = getState().settings.activeProjectId;
    const { el, root } = await mount(); roots.push(root);
    await act(async () => { await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", { access: "write", mode: "classic" }); });
    await act(async () => { patchSettings({ view: "connections" }); });
    await tick(60);
    const text = el.textContent ?? "";
    expect(text).toContain("full write access");
    expect(text).not.toContain("read + pull requests");
    // the connected card says what the connection actually unlocked
    expect(text).toContain("Write tools on this project's agents");
  });

  it("turns a read-only connection into an actionable prompt, with the reason it cannot write", async () => {
    await ensureBooted();
    mockGithub("octocat", "");
    const pid = getState().settings.activeProjectId;
    const { el, root } = await mount(); roots.push(root);
    await act(async () => { await connectGithub(pid, "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "read"); });
    await act(async () => { patchSettings({ view: "connections" }); });
    await tick(60);
    const text = el.textContent ?? "";
    expect(text).toContain("read-only");
    expect(text).toContain("Add write access");
    expect(text).toContain("every write is refused before a request leaves the page");
  });
});
