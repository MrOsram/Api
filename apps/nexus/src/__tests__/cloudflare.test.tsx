// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PersonalAccountCard } from "../ui/PersonalAccountCard";
import { stopWorkspaceSync } from "../state/backendSync";
import { setState } from "../state/store";
import { AnonymousWorkspaceSync } from "../state/AnonymousWorkspaceSync";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  stopWorkspaceSync();
  setState({ ready: false });
  root = undefined;
  host?.remove();
  host = undefined;
  vi.unstubAllGlobals();
  localStorage.removeItem("aroman.backend.url");
  localStorage.removeItem("aroman.anonymous.workspace.tokens");
  localStorage.removeItem("aroman.account.token");
  sessionStorage.removeItem("aroman.account.token");
});

describe("Cloudflare same-origin setup", () => {
  it("makes local use the default and keeps account creation optional", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not found", { status: 404 })));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(PersonalAccountCard));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.textContent).toContain("No account is needed.");
    expect(host.textContent).toContain("Configure backend or optional account");
    expect(host.querySelector('input[type="email"]')).toBeNull();
    expect(host.textContent).not.toContain("Create personal account");
  });

  it("explains a stale backend URL and keeps the session token on a 404", async () => {
    const backend = "https://wrong.example/not-the-api";
    const token = "personal-session-token";
    localStorage.setItem("aroman.backend.url", backend);
    sessionStorage.setItem("aroman.account.token", token);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", {
      status: 404,
      headers: { "content-type": "text/plain" },
    })));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(PersonalAccountCard));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain("/v1/auth/session");
    expect(host.textContent).toContain("/health");
    expect(localStorage.getItem("aroman.backend.url")).toBe(backend);
    expect(sessionStorage.getItem("aroman.account.token")).toBe(token);
  });

  it("creates an anonymous backend workspace and uploads the existing browser workspace once", async () => {
    const backend = "https://api.example.test";
    localStorage.setItem("aroman.backend.url", backend);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/anonymous/workspace")) return new Response(JSON.stringify({ token: "guest-capability" }), { status: 201, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/workspace") && init?.method === "PUT") return new Response(JSON.stringify({ version: 1 }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/workspace")) return new Response(JSON.stringify({ workspace: null, version: 0 }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    setState({ ready: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(Fragment, null, createElement(PersonalAccountCard), createElement(AnonymousWorkspaceSync)));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(JSON.parse(localStorage.getItem("aroman.anonymous.workspace.tokens") || "{}")[backend]).toBe("guest-capability");
    expect(fetchMock).toHaveBeenCalledWith(`${backend}/v1/anonymous/workspace`, expect.objectContaining({ method: "POST" }));
    const workspaceCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/v1/workspace"));
    expect(workspaceCalls.map(([, init]) => init?.method || "GET")).toEqual(["GET", "PUT"]);
    expect((workspaceCalls[1]?.[1]?.headers as Record<string, string>).authorization).toBe("Bearer guest-capability");
    expect(host.textContent).toContain("Backend workspace sync is active.");
    expect(host.querySelector('input[type="email"]')).toBeNull();
  });

  it("discovers the colocated Worker API and remembers its origin", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health")) return new Response(JSON.stringify({ ok: true, service: "aroman-cloudflare-backend" }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/anonymous/workspace")) return new Response(JSON.stringify({ token: "guest-token" }), { status: 201, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/workspace") && init?.method === "PUT") return new Response(JSON.stringify({ version: 1 }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/workspace")) return new Response(JSON.stringify({ workspace: null, version: 0 }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    localStorage.removeItem("aroman.backend.url");
    setState({ ready: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(Fragment, null, createElement(PersonalAccountCard), createElement(AnonymousWorkspaceSync)));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      [...host!.querySelectorAll("button")].find((button) => button.textContent?.includes("Configure backend or optional account"))?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const backendInput = host.querySelector<HTMLInputElement>('input[dir="ltr"]');
    expect(fetchMock).toHaveBeenCalledWith(`${window.location.origin}/health`, { headers: { accept: "application/json" } });
    expect(backendInput?.value).toBe(window.location.origin);
    expect(localStorage.getItem("aroman.backend.url")).toBe(window.location.origin);
  });
});

describe("backend URL edits", () => {
  it("settles before re-validating the session instead of one request per keystroke", async () => {
    const backend = "https://api.example.test";
    localStorage.setItem("aroman.backend.url", backend);
    sessionStorage.setItem("aroman.account.token", "personal-session-token");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/v1/auth/session")) return new Response(JSON.stringify({ id: "user-1", email: "u@example.test" }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/workspace") && init?.method === "PUT") return new Response(JSON.stringify({ version: 2 }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.endsWith("/v1/workspace")) return new Response(JSON.stringify({ workspace: null, version: 1 }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const sessionCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/v1/auth/session")).length;

    await act(async () => {
      root!.render(createElement(PersonalAccountCard));
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(sessionCalls()).toBe(1); // the first restore after load is immediate

    const input = host!.querySelector<HTMLInputElement>('input[placeholder="https://api.example.com"]');
    expect(input).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      for (let i = 1; i <= 5; i++) {
        setter.call(input!, `${backend}/v1${"x".repeat(i)}`);
        input!.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await new Promise((r) => setTimeout(r, 50));
    });
    // the field still commits per keystroke, but typing must not re-check the
    // session (and stop the workspace sync) for every character
    expect(sessionCalls()).toBe(1);

    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    // exactly one settled check after the edit
    expect(sessionCalls()).toBe(2);
  });
});
