// @vitest-environment jsdom
// Persian/Astra localization suite. Runs under `npm run test:phone`, which
// mirrors ../astra/src to src/_astra so both projects share one React instance.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import fs from "node:fs";
import path from "node:path";

const hasMirror = await import("../_astra/App")
  .then((m) => Boolean(m.default))
  .catch(() => false);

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
});

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

/** English copy that is intentionally identical in Persian. */
const LATIN_OK = new Set([
  "ESC", "NO", "YES", "ALL", "Bear", "Astra Workbench", "PNL-01", "X-API-Key", "x-api-key",
  "Bearer", "Authorization: Bearer", "OpenAI Chat Completions", "OpenAI Responses",
  "Anthropic Messages", "sk-…", "facebook/react", "owner/repo[#branch]", "model-id",
  "ghp_… (session memory only)", "EN", "FA",
]);

describe("Astra · Persian coverage", () => {
  it("translates every literal the UI looks up", async () => {
    if (!hasMirror) throw new Error("run `npm run test:phone`, not vitest directly");
    const { tr } = await import("../_astra/lib/i18n");
    const src = path.resolve(__dirname, "../_astra");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "__tests__") walk(p); }
        else if (/\.tsx?$/.test(e.name)) files.push(p);
      }
    };
    walk(src);

    const used = new Set<string>();
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(/\bT\(\s*("(?:[^"\\]|\\.)*")\s*\)/g)) used.add(JSON.parse(m[1]));
      for (const m of text.matchAll(/notify\(\s*'((?:[^'\\]|\\.)*)'/g)) used.add(m[1]);
    }

    expect(used.size).toBeGreaterThan(200);
    const missing = [...used].filter((k) => tr("fa", k) === k && !LATIN_OK.has(k));
    expect(missing).toEqual([]);
  });

  it("renders Persian chrome and flips the document to RTL", async () => {
    if (!hasMirror) throw new Error("run `npm run test:phone`, not vitest directly");
    const AstraApp = (await import("../_astra/App")).default;
    const el = document.createElement("div");
    el.style.height = "900px";
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(AstraApp)); });
    for (let i = 0; i < 80 && !(el.textContent ?? "").includes("CHAT"); i++) await tick();

    // the rail's language switch is the same path a user takes
    const switcher = el.querySelector<HTMLButtonElement>('button[title="فارسی"]');
    expect(switcher).toBeTruthy();
    await act(async () => { switcher!.click(); });
    await tick(80);

    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("fa");
    const text = el.textContent ?? "";
    expect(text).toContain("گفتگو");
    // the English tab labels must be gone
    expect(text).not.toContain("PROVIDERS");

    await act(async () => root.unmount());
    el.remove();
  });

  it("keeps toast copy in the active language", async () => {
    if (!hasMirror) throw new Error("run `npm run test:phone`, not vitest directly");
    const { tp } = await import("../_astra/lib/i18n");
    expect(tp("fa", "Mode set to {mode}", { mode: "PLAN" })).toContain("PLAN");
    expect(tp("fa", "Mode set to {mode}", { mode: "PLAN" })).toContain("حالت");
  });
});
