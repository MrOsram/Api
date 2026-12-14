// @vitest-environment jsdom
// Phone-layout regression suite (Aroman).
// Run through `npm run test:phone`, which stages Astra next to this project first.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import App from "../App";
import { getState, patchSettings } from "../state/store";
import { createConversation } from "../state/actions";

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
  Element.prototype.scrollTo = () => {};
});

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("Aroman @ 375 × 812", () => {
  it("renders every view at phone width", async () => {
    const el = document.createElement("div");
    el.style.height = "812px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(App)); });
    for (let i = 0; i < 80 && !getState().ready; i++) await tick();

    for (const view of ["chat", "agents", "graph", "skills", "repo", "research", "media", "providers", "usage", "commander", "settings"]) {
      await act(async () => { patchSettings({ view }); });
      await tick();
      expect((el.textContent ?? "").length).toBeGreaterThan(20);
    }
    await act(async () => root.unmount());
  });

  it("has a touch top bar, a working drawer and a reachable composer", async () => {
    const el = document.createElement("div");
    el.style.height = "812px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(App)); });
    for (let i = 0; i < 80 && !getState().ready; i++) await tick();
    await act(async () => { patchSettings({ view: "chat" }); });
    await tick();
    expect(el.querySelector('[data-testid="app-header-title"]')?.textContent).toBe("Chat");
    const status = el.querySelector('footer[aria-label="Status"]');
    expect(status).toBeTruthy();
    expect(status?.querySelector('[role="group"][aria-label="TOK IN"]')?.className).toContain("max-sm:hidden");
    expect(status?.querySelector('[role="group"][aria-label="COST"]')).toBeTruthy();

    const menu = el.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]');
    expect(menu).toBeTruthy();

    const before = el.querySelectorAll("aside").length;
    menu!.focus();
    await act(async () => { menu!.click(); });
    await tick();
    // opening the drawer mounts one more sidebar panel as a modal dialog.
    expect(el.querySelectorAll("aside").length).toBe(before + 1);
    const drawer = el.querySelector<HTMLElement>('[data-mobile-drawer][role="dialog"]');
    expect(drawer?.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement?.closest("[data-mobile-drawer]")).toBe(drawer);

    // Escape dismisses it and restores focus to the control that opened it.
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await tick();
    expect(el.querySelectorAll("aside").length).toBe(before);
    expect(document.activeElement).toBe(menu);

    // a new chat docks the composer: this is what a phone user types into
    await act(async () => { createConversation(); });
    await tick(40);
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
    expect(textarea).toBeTruthy();
    expect(el.querySelector('button[aria-label="Send"], button[aria-label="Stop"]')).toBeTruthy();

    await act(async () => root.unmount());
  });
});
