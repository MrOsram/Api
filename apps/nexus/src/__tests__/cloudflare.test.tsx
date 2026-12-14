// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PersonalAccountCard } from "../ui/PersonalAccountCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  vi.unstubAllGlobals();
  localStorage.removeItem("aroman.backend.url");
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

    expect(host.textContent).toContain("No account is needed to use the site.");
    expect(host.textContent).toContain("Set up optional cloud sync");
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

  it("discovers the colocated Worker API and remembers its origin", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, service: "aroman-cloudflare-backend" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    localStorage.removeItem("aroman.backend.url");
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(PersonalAccountCard));
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      [...host!.querySelectorAll("button")].find((button) => button.textContent?.includes("Set up optional cloud sync"))?.click();
    });

    const backendInput = host.querySelector<HTMLInputElement>('input[dir="ltr"]');
    expect(fetchMock).toHaveBeenCalledWith(`${window.location.origin}/health`, { headers: { accept: "application/json" } });
    expect(backendInput?.value).toBe(window.location.origin);
    expect(localStorage.getItem("aroman.backend.url")).toBe(window.location.origin);
  });
});
