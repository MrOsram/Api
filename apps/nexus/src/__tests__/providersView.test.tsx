// @vitest-environment jsdom
// The Providers model list caps its render at 200 rows and says so — a
// registry with thousands of ids must not render them all while the footer
// claims only 200 are shown.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProvidersView } from "../views/ProvidersView";
import { patchSettings, update } from "../state/store";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
});

describe("providers model list", () => {
  it("renders at most 200 model rows and reports the cap", async () => {
    patchSettings({ lang: "en" });
    update("providers", "p-big", {
      id: "p-big", presetId: "custom", name: "Big", baseUrl: "https://example.test/v1", protocol: "openai-chat",
      auth: "bearer", headers: {}, endpoints: { chat: "/chat/completions", responses: "/responses", messages: "/v1/messages", models: "/models" },
      maxTokensParam: "max_tokens", streamUsage: true, timeoutMs: 1000, retries: 0, maxConcurrency: 1,
      enabled: true, status: "ok", createdAt: Date.now(),
    } as never);
    for (let i = 0; i < 250; i++) {
      update("models", `p-big::m${i}`, { key: `p-big::m${i}`, providerId: "p-big", id: `m${i}`, name: `Model ${i}`, kind: "chat", caps: {}, source: "seed" } as never);
    }
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root: Root = createRoot(el);
    await act(async () => { root.render(createElement(ProvidersView)); });
    // One <code> per rendered model row (Configure stays collapsed), so 250
    // registered models must yield exactly the documented 200-row cap.
    expect(el.querySelectorAll("code").length).toBe(200);
    expect(el.textContent).toContain("Showing 200 of 250");
    await act(async () => root.unmount());
    el.remove();
  });
});
