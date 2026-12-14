// @vitest-environment jsdom
// UX regression suite: the shortcuts, the palette, and undo instead of blocking
// confirms. These are the paths a user hits every session, so they get guards.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import App from "../App";
import { getState, patchSettings } from "../state/store";
import { createConversation, deleteConversation, undoLast } from "../state/actions";
import { Field, Input } from "../ui/kit";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 900, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {} disconnect() {} unobserve() {}
  };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = () => {};
});

const tick = (ms = 25) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function mount(): Promise<{ el: HTMLElement; root: Root }> {
  const el = document.createElement("div");
  el.style.height = "900px";
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(createElement(App)); });
  for (let i = 0; i < 80 && !getState().ready; i++) await tick();
  return { el, root };
}

const press = (key: string, mods: Partial<KeyboardEventInit> = {}) =>
  act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...mods })); });

describe("form field semantics", () => {
  it("associates the visible label and hint with its control", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(createElement(Field, { label: "Project name", hint: "Used in this workspace", children: createElement(Input) })));
    const input = el.querySelector("input")!;
    expect(input.id).toBeTruthy();
    expect(el.querySelector("label")?.htmlFor).toBe(input.id);
    expect(input.getAttribute("aria-describedby")).toBeTruthy();
    await act(async () => root.unmount());
    el.remove();
  });
});

describe("keyboard shortcuts", () => {
  it("Ctrl+K opens the command palette and Escape closes it", async () => {
    const { el, root } = await mount();
    await press("k", { ctrlKey: true });
    await tick(60);

    const dialog = el.querySelector('[aria-label="Command palette"]');
    expect(dialog).toBeTruthy();
    // it offers views, chats and actions, not an empty box
    expect(dialog!.querySelectorAll('[role="option"]').length).toBeGreaterThan(4);
    expect(dialog!.textContent).toContain("Agents");

    await act(async () => {
      (dialog!.querySelector("input") as HTMLInputElement).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await tick(40);
    expect(el.querySelector('[aria-label="Command palette"]')).toBeNull();
    await act(async () => root.unmount());
  });

  it("Ctrl+E toggles the context panel repeatedly using current state", async () => {
    const { root } = await mount();
    const before = getState().settings.rightOpen;
    await press("e", { ctrlKey: true });
    await tick(30);
    expect(getState().settings.rightOpen).toBe(!before);
    await press("e", { ctrlKey: true });
    await tick(30);
    expect(getState().settings.rightOpen).toBe(before);
    await act(async () => root.unmount());
  });

  it("Ctrl+B toggles the sidebar and / opens the palette when not typing", async () => {
    const { el, root } = await mount();
    const before = getState().settings.leftOpen;
    await press("b", { ctrlKey: true });
    await tick(30);
    expect(getState().settings.leftOpen).toBe(!before);

    await press("/");
    await tick(50);
    expect(el.querySelector('[aria-label="Command palette"]')).toBeTruthy();
    await act(async () => root.unmount());
  });
});

describe("destructive actions are undoable", () => {
  it("deleting a chat can be restored with undoLast()", async () => {
    patchSettings({ view: "chat" });
    const id = createConversation();
    await tick(40);
    expect(getState().conversations[id]).toBeTruthy();

    deleteConversation(id);
    await tick(20);
    expect(getState().conversations[id]).toBeUndefined();

    expect(undoLast()).toBe(true);
    await tick(20);
    expect(getState().conversations[id]).toBeTruthy();
    // nothing left to undo the second time
    expect(undoLast()).toBe(false);
  });
});

describe("failure recovery", () => {
  it("a failed assistant message renders Retry / Copy / Check providers", async () => {
    const { el, root } = await mount();
    patchSettings({ view: "chat" });
    const id = createConversation();
    await act(async () => {
      const { update } = await import("../state/store");
      update("conversations", id, (c) => ({
        ...c!,
        messages: [
          { id: "u1", role: "user", content: "hello", ts: Date.now() },
          { id: "a1", role: "assistant", content: "", ts: Date.now(), error: "401 unauthorized — check your key" },
        ],
      }));
    });
    await tick(60);

    const alert = el.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert!.textContent).toContain("401");
    for (const label of ["Retry", "Copy", "Check providers"]) {
      expect([...alert!.querySelectorAll("button")].some((b) => b.textContent?.includes(label))).toBe(true);
    }
    await act(async () => root.unmount());
  });
});
