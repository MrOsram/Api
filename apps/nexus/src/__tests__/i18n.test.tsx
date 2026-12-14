// @vitest-environment jsdom
// Localization guards: the Persian dictionary must cover every string the UI
// looks up, and switching to Persian must flip the document direction, the
// language attribute and the rendered copy — not just a stray word here or there.
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import App from "../App";
import { getState, patchSettings } from "../state/store";
import { dirOf, localeOf, tp, translate } from "../core/i18n";

const SRC = path.resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : sourceFiles(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

function usedKeys(): string[] {
  const keys = new Set<string>();
  for (const file of sourceFiles(SRC)) {
    if (file.endsWith(path.join("core", "i18n.ts"))) continue;
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/\bt\(\s*("(?:[^"\\]|\\.)*")\s*\)/g)) keys.add(JSON.parse(m[1]));
  }
  return [...keys];
}

const tick = (ms = 25) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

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

async function mount(lang: "en" | "fa"): Promise<{ el: HTMLElement; root: Root }> {
  const el = document.createElement("div");
  el.style.height = "900px";
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(createElement(App)); });
  for (let i = 0; i < 80 && !getState().ready; i++) await tick();
  // boot() hydrates the persisted settings, so the language must be applied after
  await act(async () => patchSettings({ lang }));
  await tick();
  return { el, root };
}

/**
 * Strings that stay exactly as written in Persian, because translating them
 * would be wrong: brands, protocol names, wire formats, code samples, keycaps.
 */
const LATIN_OK = new Set([
  "ESC", "Tavily", "CORS:", "sk-…", "src/index.ts", "model-id",
  "OpenAI Chat Completions", "OpenAI Responses", "Anthropic Messages",
  "Authorization: Bearer", "GET", "POST", "JSON", "Aroman", "Nexus", "GitHub",
]);

describe("persian dictionary", () => {
  it("translates every key the interface asks for", () => {
    const keys = usedKeys();
    expect(keys.length).toBeGreaterThan(300);
    const missing = keys.filter((k) => translate("fa", k) === k && !LATIN_OK.has(k));
    expect(missing).toEqual([]);
  });

  it("keeps Persian values free of stray English wording", () => {
    // English function words never belong in a Persian sentence; if one shows
    // up, a translation was pasted over without being finished.
    const STOP = /\b(the|and|with|from|your|this|that|are|will|when|then|into|only|each|before|after|always|never|would|could|should)\b/i;
    const offenders = usedKeys()
      .filter((k) => !LATIN_OK.has(k))
      .filter((k) => STOP.test(translate("fa", k)));
    expect(offenders).toEqual([]);
  });

  it("substitutes named placeholders in Persian order", () => {
    expect(tp("fa", "“{title}” deleted", { title: "گفتگو" })).toContain("گفتگو");
    expect(tp("fa", "Summarised {n} earlier messages", { n: 12 })).toContain("12");
    // unknown placeholders survive untouched so a typo degrades to readable text
    expect(tp("fa", "Summarised {n} earlier messages", {})).toContain("{n}");
  });

  it("maps language to direction and locale", () => {
    expect(dirOf("fa")).toBe("rtl");
    expect(dirOf("en")).toBe("ltr");
    expect(localeOf("fa")).toBe("fa-IR");
  });
});

describe("persian shell", () => {
  it("flips the document to RTL and renders Persian navigation", async () => {
    const { el, root } = await mount("fa");
    expect(document.documentElement.lang).toBe("fa");
    expect(document.documentElement.dir).toBe("rtl");
    const text = el.textContent ?? "";
    // navigation is Persian …
    expect(text).toContain("گفتگو");
    expect(text).toContain("تنظیمات");
    // … including the sidebar's group headers
    expect(text).toContain("فضای کار");
    expect(text).toContain("سیستم");
    // … and the raw English labels are gone
    expect(text).not.toMatch(/\bSettings\b/);
    await act(async () => root.unmount());
    el.remove();
  });

  it("switches back to English cleanly", async () => {
    const { el, root } = await mount("en");
    expect(document.documentElement.dir).toBe("ltr");
    expect(el.textContent).toContain("Settings");
    await act(async () => patchSettings({ lang: "fa" }));
    await tick();
    expect(document.documentElement.dir).toBe("rtl");
    await act(async () => root.unmount());
    el.remove();
  });
});
