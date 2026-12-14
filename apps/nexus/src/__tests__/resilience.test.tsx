// @vitest-environment jsdom
// Resilience guards: a render error must not blank the app, and a storage
// failure during boot must say so instead of leaving the splash on screen.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

vi.mock("../core/storage", () => ({
  getAll: vi.fn(async () => { throw new Error("IndexedDB blocked"); }),
  getDoc: vi.fn(async () => undefined),
  setDoc: vi.fn(async () => {}),
  delDoc: vi.fn(async () => {}),
  putMany: vi.fn(async () => {}),
}));

import { ErrorBoundary } from "../ui/ErrorBoundary";
import { boot, getState } from "../state/store";

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

function Boom(): never {
  throw new Error("render exploded");
}

describe("error boundary", () => {
  it("keeps the app usable and shows the localized fallback", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      root.render(createElement(ErrorBoundary, {
        labels: { title: "در این نما چیزی خراب شد", body: "چیزی از دست نرفت.", reload: "بارگذاری دوباره", details: "جزئیات خطا" },
        children: createElement(Boom),
      }));
    });
    const alert = el.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("در این نما چیزی خراب شد");
    expect(el.textContent).toContain("بارگذاری دوباره");
    // the message is reachable for a bug report, without overwhelming the page
    expect(alert?.querySelector("details pre")?.textContent).toContain("render exploded");
    spy.mockRestore();
    await act(async () => root.unmount());
    el.remove();
  });
});

describe("boot", () => {
  it("reports a storage failure instead of hanging on the splash", async () => {
    await act(async () => { await boot(); });
    expect(getState().ready).toBe(false);
    // the raw reason is kept (in English) so it can be pasted into a report
    expect(getState().bootError).toContain("IndexedDB blocked");
  });
});
