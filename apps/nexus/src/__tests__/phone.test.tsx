// @vitest-environment jsdom
// Responsive-layout regression suite for phone, tablet and compact desktop widths.
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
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

describe("Aroman responsive layout", () => {
  it("renders every view from narrow phones through compact desktop widths without horizontal scrollers", async () => {
    const el = document.createElement("div");
    el.style.height = "812px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(App)); });
    for (let i = 0; i < 80 && !getState().ready; i++) await tick();

    const widths = [320, 375, 414, 768, 1024];
    for (const width of widths) {
      Object.defineProperty(window, "innerWidth", { value: width, writable: true, configurable: true });
      await act(async () => {
        patchSettings({ lang: width === 375 ? "fa" : "en" });
        window.dispatchEvent(new Event("resize"));
      });
      expect(document.documentElement.dir).toBe(width === 375 ? "rtl" : "ltr");
      for (const view of ["chat", "agents", "graph", "skills", "repo", "research", "media", "providers", "usage", "commander", "settings"]) {
        await act(async () => { patchSettings({ view }); });
        await tick();
        expect((el.textContent ?? "").length, `${view} at ${width}px`).toBeGreaterThan(20);
        expect(el.querySelector('[class~="overflow-x-auto"], [class~="overflow-x-scroll"]'), `${view} at ${width}px`).toBeNull();
      }
    }
    await act(async () => root.unmount());
  });

  it("clips root-level horizontal overflow instead of allowing the page to pan sideways", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../index.css"), "utf8");
    expect(css).toContain("overflow-x: clip");
    expect(css).not.toMatch(/overflow-x:\\s*(auto|scroll)/);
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

    const menu = el.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]');
    expect(menu).toBeTruthy();

    const before = el.querySelectorAll("aside").length;
    await act(async () => { menu!.click(); });
    await tick();
    // opening the drawer mounts one more sidebar panel and a dismiss backdrop
    expect(el.querySelectorAll("aside").length).toBe(before + 1);
    const backdrop = el.querySelector<HTMLElement>("div.fixed.inset-0.z-40 > div.absolute.inset-0");
    expect(backdrop).toBeTruthy();

    // dismissing it returns to a single sidebar
    await act(async () => { backdrop!.click(); });
    await tick();
    expect(el.querySelectorAll("aside").length).toBe(before);

    // a new chat docks the composer: this is what a phone user types into
    await act(async () => { createConversation(); });
    await tick(40);
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
    expect(textarea).toBeTruthy();
    expect(el.querySelector('button[aria-label="Send"], button[aria-label="Stop"]')).toBeTruthy();

    await act(async () => root.unmount());
  });
});
