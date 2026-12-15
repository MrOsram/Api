// @vitest-environment jsdom
// A transcript saved from the Audio tab must be deletable from the Library:
// the record id and the store key used to be two separate uid() calls, so the
// Library's delete button — remove("media", m.id) — never found the entry.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MediaView } from "../views/MediaView";
import { bindEngine, getState, patchSettings, remove, setSecret, update } from "../state/store";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
  bindEngine();
});

describe("audio transcription in the Library", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("stores a transcript under its own id so the Library can delete it", async () => {
    patchSettings({ lang: "en" });
    update("providers", "p1", {
      id: "p1", presetId: "custom", name: "P1", baseUrl: "https://api.test/v1", protocol: "openai-chat",
      auth: "bearer", headers: {}, endpoints: { chat: "/chat/completions", responses: "/responses", messages: "/v1/messages", models: "/models" },
      maxTokensParam: "max_tokens", streamUsage: true, timeoutMs: 1000, retries: 0, maxConcurrency: 1,
      enabled: true, status: "ok", createdAt: Date.now(),
    } as never);
    setSecret("provider:p1", "sk-test");
    update("models", "p1::whisper-1", { key: "p1::whisper-1", providerId: "p1", id: "whisper-1", name: "whisper-1", kind: "stt", caps: {}, source: "seed" } as never);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ text: "hello transcript" }), { status: 200 }))));

    const el = document.createElement("div");
    document.body.appendChild(el);
    const root: Root = createRoot(el);
    await act(async () => { root.render(createElement(MediaView)); });

    // Audio tab → speech-to-text picker → the seeded whisper model
    const audioTab = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].find((b) => b.textContent === "Audio");
    expect(audioTab).toBeTruthy();
    await act(async () => { audioTab!.click(); });
    const trigger = document.querySelectorAll<HTMLButtonElement>('button[aria-label="Select model"]')[0];
    expect(trigger).toBeTruthy();
    await act(async () => { trigger.click(); });
    const option = document.body.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toContain("whisper-1");
    await act(async () => { option!.click(); });

    // pick an audio file — the handler transcribes and saves to the Library
    const input = el.querySelector('input[aria-label="Audio file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    Object.defineProperty(input, "files", { value: [new File(["fake"], "clip.mp3", { type: "audio/mpeg" })], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });

    const items = Object.values(getState().media);
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe("hello transcript");
    // the Library renders Object.values(media) and deletes by m.id — the store
    // key must be that same id, or the delete button is a silent no-op
    expect(getState().media[items[0].id]).toBeDefined();

    await act(async () => { remove("media", items[0].id); });
    expect(Object.keys(getState().media)).toHaveLength(0);

    await act(async () => root.unmount());
    el.remove();
  });
});
