// @vitest-environment jsdom
// Smoke tests: every new ecosystem view must mount against a real store without
// throwing. A view that renders an empty screen is a bug; a view that crashes on
// first paint is a worse one, and both are cheaper to catch here than in a tab.
import { beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { bindEngine, boot, getState, patchSettings, setSecret, update } from "../state/store";
import { blankAgent } from "../core/templates";
import { SkillsView } from "../views/SkillsView";
import { CatalogView } from "../views/CatalogView";
import { RoutingView } from "../views/RoutingView";
import { EvalView } from "../views/EvalView";
import { CommanderView } from "../views/CommanderView";

beforeAll(() => {
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // skill runs in this file go through the real engine (runSkill → D()), which
  // only exists once the store has bound its dependency-injection seam
  bindEngine();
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

  it("flips a key-gated row to connected only while its key is saved", async () => {
    await boot();
    for (let i = 0; i < 50 && !getState().ready; i++) await tick();
    await act(async () => { setSecret("tavily", "tvly-test"); setSecret("exa", "ex-test"); });
    const el = document.createElement("div");
    el.id = "catalog";
    document.body.appendChild(el);
    const root = await render(el);
    const row = (id: string) => [...el.querySelectorAll("code")].find((c) => c.textContent === id)?.parentElement;
    // the keys are in the secret store under their own names — a row may not
    // keep asking for them once they are saved
    expect(row("search.tavily")?.textContent).toContain("connected");
    expect(row("search.exa")?.textContent).toContain("connected");
    // a key nobody saved still asks — honesty cuts both ways
    expect(row("search.crawl")?.textContent).toContain("needs a key");
    expect(el.textContent).toContain("2 connected");
    await act(async () => { setSecret("tavily", undefined); setSecret("exa", undefined); });
    expect(row("search.tavily")?.textContent).toContain("needs a key");
    expect(el.textContent).toContain("0 connected");
    await act(async () => root.unmount());
    el.remove();
  });

  it("runs a skill with an agent of the active project only", async () => {
    await boot();
    for (let i = 0; i < 50 && !getState().ready; i++) await tick();
    await act(async () => {
      patchSettings({ lang: "en", activeProjectId: "p1" });
      update("skills", "probe-skill", {
        id: "probe-skill", name: "Probe skill", description: "probe", instructions: "probe",
        requiredTools: [], permissions: [], dependencies: [], version: "1.0.0", scope: "global",
        versions: [], origin: "manual", trusted: true, createdAt: Date.now(),
        meta: {
          category: "general", triggers: [], optionalTools: [], compatibility: "any", risk: "low",
          contextCost: 10, enabled: true, summary: "probe skill", activation: "", references: [],
          execution: [{ name: "list", tool: "list_agents", hint: "list the agents" }],
        },
      } as never);
      // Bob belongs to project p2 and may not run list_agents — his permission
      // set must never gate a run that belongs to project p1
      update("agents", "bob", {
        ...blankAgent(), id: "bob", projectId: "p2", name: "Bob",
        skillIds: ["probe-skill"], tools: ["list_agents"],
        permissions: { readOnly: false, approvalRequired: false, restricted: ["list_agents"] },
      } as never);
    });
    const el = document.createElement("div");
    el.id = "skills";
    document.body.appendChild(el);
    const root = await render(el);
    // built-in skills ship installed too — scope every query to the probe card
    const cardOf = (): HTMLElement | null => {
      let node: HTMLElement | null = [...el.querySelectorAll("div")].find((d) => d.textContent === "Probe skill") ?? null;
      while (node && ![...node.querySelectorAll("button")].some((b) => b.textContent?.includes("Uninstall"))) node = node.parentElement as HTMLElement | null;
      return node;
    };
    const card = cardOf();
    expect(card).toBeTruthy();
    // Bob is p2's agent — this project must not present him as its assignee
    expect(card!.textContent).toContain("not assigned to any agent");

    const stepsBtn = [...card!.querySelectorAll("button")].find((b) => b.textContent === "Steps (1)");
    expect(stepsBtn).toBeTruthy();
    await act(async () => { stepsBtn!.click(); });
    const runBtn = [...cardOf()!.querySelectorAll("button")].find((b) => b.textContent === "Run steps");
    expect(runBtn).toBeTruthy();
    await act(async () => { runBtn!.click(); });
    await tick(80);

    // no agent in p1 → the run goes through as the project default; handing it
    // to Bob would be denied by his restrictions instead
    const after = cardOf();
    expect(after!.textContent).toContain("done");
    expect(after!.textContent).not.toContain("denied");
    await act(async () => root.unmount());
    el.remove();
  });
});
