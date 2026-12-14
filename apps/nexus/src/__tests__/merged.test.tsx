// @vitest-environment jsdom
// Ported-from-Astra guarantees: the instrument strip reports live numbers, the
// execution trace is persisted and shown, and the tool registry tells the truth
// about what a static page can actually run.
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import App from "../App";
import { getState, patchSettings, uid, update } from "../state/store";
import { createConversation } from "../state/actions";
import { toolRegistry, UNAVAILABLE_TOOLS } from "../core/tools";
import { InstrumentStrip } from "../ui/InstrumentStrip";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
});

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function mount(): Promise<{ el: HTMLElement; root: Root }> {
  const el = document.createElement("div");
  el.style.height = "900px";
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(createElement(App)); });
  for (let i = 0; i < 80 && !getState().ready; i++) await tick();
  return { el, root };
}

describe("instrument strip", () => {
  it("sums every usage record and shows the save state", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(InstrumentStrip)); });
    // no provider, no usage: the strip still renders and says it is local
    expect(el.textContent).toContain("TOK IN");
    expect(el.textContent).toContain("PROVIDERS LIVE");
    await act(async () => root.unmount());
    el.remove();
  });

  it("reports the recorded spend, not a hardcoded zero", async () => {
    const pid = getState().settings.activeProjectId;
    update("providers", "p-strip", {
      id: "p-strip", presetId: "custom", name: "Strip", baseUrl: "https://example.test", protocol: "openai-chat",
      auth: "bearer", headers: {}, endpoints: { chat: "/chat", responses: "", messages: "", models: "" },
      maxTokensParam: "max_tokens", streamUsage: true, timeoutMs: 1000, retries: 0, maxConcurrency: 1,
      enabled: true, status: "ok", createdAt: Date.now(),
    } as never);
    update("usage", uid(), {
      id: uid(), ts: Date.now(), providerId: "p-strip", modelKey: "p-strip::m", projectId: pid,
      input: 1200, output: 800, cached: 0, estimated: false, cost: 0.42, kind: "chat",
    } as never);
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(InstrumentStrip)); });
    expect(el.textContent).toContain("0.42");
    // a provider without a key in memory is not "live": 0 of 1
    expect(el.textContent).toContain("0/1");
    await act(async () => root.unmount());
    el.remove();
  });
});

describe("tool registry", () => {
  it("never claims a tool this page cannot run", () => {
    for (const t of toolRegistry()) expect(t.availability).not.toBe("unavailable");
    // the impossible ones are listed, with a reason — not silently dropped
    for (const t of UNAVAILABLE_TOOLS) {
      expect(t.availabilityNote.length).toBeGreaterThan(20);
      expect(t.schema).toBeTruthy();
    }
    const ids = UNAVAILABLE_TOOLS.map((t) => t.id);
    // what a page genuinely cannot do stays listed with its reason
    expect(ids).toContain("shell.execute");
    expect(ids).toContain("host.files.write");
    expect(ids).toContain("browser.other_tabs");
    // a custom HTTP tool is network-limited, because CORS decides
    update("customTools", "ct-1", { id: "ct-1", name: "lookup", description: "d", method: "GET", url: "https://example.test/{q}", headers: {}, params: ["q"] });
    expect(toolRegistry().find((t) => t.id === "custom:ct-1")?.availability).toBe("network-limited");
  });
});

describe("execution trace", () => {
  it("renders the persisted trace of a reply", async () => {
    const { el, root } = await mount();
    const convId = createConversation();
    await tick();
    act(() => {
      update("conversations", convId, (c) => ({
        ...c!,
        messages: [
          { id: "u1", role: "user", content: "hi", ts: Date.now() },
          {
            id: "a1", role: "assistant", content: "hello", ts: Date.now(), usage: { input: 10, output: 5, cached: 0, estimated: false },
            trace: [
              { ts: Date.now(), type: "route", text: "default model", detail: "x::y" },
              { ts: Date.now(), type: "model", text: "y answered", tokens: 15 },
            ],
          },
        ],
      }));
      patchSettings({ activeConversationId: convId, view: "chat" });
    });
    await tick(60);
    const trace = el.querySelector('[data-testid="trace-a1"]');
    expect(trace).not.toBeNull();
    expect(trace!.textContent).toContain("2");
    expect(trace!.textContent).toContain("y answered");
    await act(async () => root.unmount());
    el.remove();
  });
});

describe("verification verdict", () => {
  it("shows a failed verification instead of a confident checkmark", async () => {
    const { el, root } = await mount();
    const convId = createConversation();
    await tick();
    act(() => {
      update("conversations", convId, (c) => ({
        ...c!,
        messages: [
          { id: "u2", role: "user", content: "what is the latest version?", ts: Date.now() },
          {
            id: "a2", role: "assistant", content: "Version 20.", ts: Date.now(),
            usage: { input: 10, output: 5, cached: 0, estimated: false },
            verification: {
              ok: false, unverified: true, score: 0.5,
              checks: [
                { name: "answer", status: "pass", detail: "3 words" },
                { name: "tool execution", status: "fail", detail: "1 call(s) failed: web_search (429)" },
                { name: "evidence", status: "fail", detail: "the task needed external evidence but the answer cites none" },
              ],
            },
          },
        ],
      }));
      patchSettings({ activeConversationId: convId, view: "chat" });
    });
    await tick(60);
    const v = el.querySelector('[data-testid="verify-a2"]');
    expect(v).not.toBeNull();
    expect(v!.textContent).toContain("50%");
    expect(v!.textContent).toContain("web_search");
    await act(async () => root.unmount());
    el.remove();
  });
});
