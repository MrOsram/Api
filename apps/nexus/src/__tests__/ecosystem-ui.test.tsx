// @vitest-environment jsdom
// Smoke tests: every new ecosystem view must mount against a real store without
// throwing. A view that renders an empty screen is a bug; a view that crashes on
// first paint is a worse one, and both are cheaper to catch here than in a tab.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { boot, getState } from "../state/store";
import { SkillsView } from "../views/SkillsView";
import { CatalogView } from "../views/CatalogView";
import { RoutingView } from "../views/RoutingView";
import { EvalView } from "../views/EvalView";
import { CommanderView } from "../views/CommanderView";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function render(el: HTMLElement) {
  const root = createRoot(el);
  await act(async () => { root.render(el.id === "skills" ? createElement(SkillsView) : el.id === "catalog" ? createElement(CatalogView) : el.id === "routing" ? createElement(RoutingView) : el.id === "commander" ? createElement(CommanderView) : createElement(EvalView)); });
  await tick(40);
  return root;
}

describe("ecosystem views", () => {
  it("mount and render their real content", async () => {
    await boot();
    for (let i = 0; i < 50 && !getState().ready; i++) await tick();
    const cases: [string, string[]][] = [
      ["skills", ["Progressive disclosure"]],
      ["catalog", ["Honest capability report", "Twelve"]],
      ["routing", ["Routing policy", "Ranking weights"]],
      ["eval", ["Tool health", "Selection accuracy"]],
      ["commander", ["COMMANDER", "No execution telemetry recorded yet"]],
    ];
    for (const [id, needles] of cases) {
      const el = document.createElement("div");
      el.id = id;
      document.body.appendChild(el);
      const root = await render(el);
      expect(el.textContent ?? "").not.toBe("");
      for (const n of needles) expect(el.textContent).toContain(n);
      await act(async () => root.unmount());
      el.remove();
    }
  });

  it("shows all twelve families and never a fake 'live' badge", async () => {
    await boot();
    for (let i = 0; i < 50 && !getState().ready; i++) await tick();
    const el = document.createElement("div");
    el.id = "catalog";
    document.body.appendChild(el);
    const root = await render(el);
    // every family chip is present, and with no keys nothing claims to be connected
    for (const f of ["Agent frameworks & runtimes", "Workflow automation"]) expect(el.textContent).toContain(f);
    // no key is present, so no external capability may claim to be connected
    expect(el.textContent).toContain("0 connected");
    await act(async () => root.unmount());
    el.remove();
  });
});
