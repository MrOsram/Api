// @vitest-environment jsdom
// Phone-layout regression suite (Astra half).
// `npm run test:phone` copies ../astra/src to src/_astra for the duration of the
// run, so both projects share one React instance. Running this file directly
// without the harness will fail fast with a clear message.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

const hasMirror = await import("../_astra/App")
  .then((m) => Boolean(m.default))
  .catch(() => false);

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 375, writable: true, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: 812, writable: true, configurable: true });
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {} disconnect() {} unobserve() {}
  };
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("Astra @ 375 × 812", () => {
  it("needs the harness: tries to load src/_astra/App", () => {
    expect(hasMirror, "run `npm run test:phone`, not vitest directly").toBe(true);
  });

  it("exposes a six-tab bottom nav and every tab renders", async () => {
    if (!hasMirror) return;
    const AstraApp = (await import("../_astra/App")).default;

    const el = document.createElement("div");
    el.style.height = "812px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(AstraApp)); });
    for (let i = 0; i < 80 && !(el.textContent ?? "").includes("CHAT"); i++) await tick();

    const navs = el.querySelectorAll<HTMLElement>('nav[aria-label="Primary"]');
    const nav = navs[navs.length - 1]; // the desktop rail renders one too
    expect(nav).toBeTruthy();

    // the top bar must render above the workspace, and the tab bar below it
    const bar = el.querySelector<HTMLElement>('header');
    expect(bar).toBeTruthy();
    const pane = el.querySelector<HTMLElement>("div.relative.z-10");
    expect(pane).toBeTruthy();
    expect(bar!.compareDocumentPosition(pane!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pane!.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const tabs = [...nav.querySelectorAll("button")];
    expect(tabs).toHaveLength(6);

    for (const tab of tabs) {
      await act(async () => { tab.click(); });
      await tick();
      expect((el.textContent ?? "").length).toBeGreaterThan(300);
    }
    await act(async () => root.unmount());
  });

  it("opens and closes the context sheet from the mobile bar", async () => {
    if (!hasMirror) return;
    const AstraApp = (await import("../_astra/App")).default;

    const el = document.createElement("div");
    el.style.height = "812px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(AstraApp)); });
    for (let i = 0; i < 80 && !(el.textContent ?? "").includes("CHAT"); i++) await tick();

    const open = el.querySelector<HTMLButtonElement>('button[aria-label="Open context column"]');
    expect(open).toBeTruthy();
    await act(async () => { open!.click(); });
    await tick();
    expect(el.querySelector('[role="dialog"]')).toBeTruthy();

    const close = el.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]');
    expect(close).toBeTruthy();
    await act(async () => { close!.click(); });
    await tick();
    expect(el.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => root.unmount());
  });

  it("opens the command palette with Ctrl+K and offers views + sessions", async () => {
    if (!hasMirror) return;
    const AstraApp = (await import("../_astra/App")).default;

    const el = document.createElement("div");
    el.style.height = "812px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(AstraApp)); });
    for (let i = 0; i < 80 && !(el.textContent ?? "").includes("CHAT"); i++) await tick();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
    });
    await tick(80);

    const dialog = el.querySelector('[aria-label="Command palette"]');
    expect(dialog).toBeTruthy();
    const options = [...dialog!.querySelectorAll('[role="option"]')];
    expect(options.length).toBeGreaterThan(4);
    // groups are labelled: View entries come from the translated nav keys
    expect(dialog!.textContent).toContain("Action");
    expect(dialog!.textContent).toContain("View");

    await act(async () => root.unmount());
  });

  it("renders a toast that carries an undo action", async () => {
    if (!hasMirror) return;
    const AstraApp = (await import("../_astra/App")).default;
    const { notify } = await import("../_astra/ui/feedback");

    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(AstraApp)); });
    await tick(60);

    let undone = false;
    await act(async () => { notify("Session deleted", "info", () => { undone = true; }); });
    await tick(40);

    const undoBtn = [...el.querySelectorAll("button")].find((b) => b.textContent?.trim().toLowerCase() === "undo");
    expect(undoBtn).toBeTruthy();
    await act(async () => { undoBtn!.click(); });
    expect(undone).toBe(true);

    await act(async () => root.unmount());
  });
});
