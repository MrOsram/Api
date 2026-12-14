// @vitest-environment jsdom
// End-to-end smoke test against a MOCKED provider (this is not a real API connection).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import App from "../App";
import { getState, patchSettings, setSecret } from "../state/store";
import { addProvider, createAgent, createConversation, saveGraph, graphOf, startRun, exportData, importData, createFromTemplate } from "../state/actions";
import { sendMessage } from "../state/chat";
import { PRESETS } from "../core/providers/catalog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
Element.prototype.scrollTo = () => {};

const sse = (lines: object[]) => {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { lines.forEach((l) => c.enqueue(enc.encode(`data: ${JSON.stringify(l)}\n\n`))); c.close(); } }), { status: 200 });
};
const requests: { url: string; body: any }[] = [];
let root: Root, el: HTMLElement;
const tick = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const waitFor = async (fn: () => boolean, tries = 60) => { for (let i = 0; i < tries && !fn(); i++) await tick(20); expect(fn()).toBe(true); };

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : null;
    requests.push({ url, body });
    if (url.endsWith("/responses")) {
      const sys = String(body.instructions ?? "");
      const isAgentCreation = JSON.stringify(body.input ?? body.messages ?? "").includes("Creation-only request: yes");
      const text = sys.includes("automatic agent-team designer")
        ? isAgentCreation
          ? JSON.stringify({ execute: false, agents: [
            { name: "Security Analyst", role: "Security specialist", category: "Quality", description: "Finds security risks", objectives: "Review the requested scope", systemPrompt: "Be careful", constraints: "Never write", outputFormat: "Prioritized risks", tools: ["repo_search"], dependsOn: [], final: true },
          ] })
          : JSON.stringify({ execute: true, rationale: "parallel research and architecture with a final synthesis", agents: [
          { name: "Research Analyst", role: "Research specialist", category: "Research", description: "Finds evidence", objectives: "Research the request", systemPrompt: "Use evidence", constraints: "Cite sources", outputFormat: "Notes", tools: ["web_search"], dependsOn: [], final: false },
          { name: "Solution Architect", role: "Architecture specialist", category: "Engineering", description: "Designs solutions", objectives: "Develop the architecture", systemPrompt: "Reason carefully", constraints: "State assumptions", outputFormat: "Design", tools: ["repo_tree"], dependsOn: [], final: false },
          { name: "Delivery Lead", role: "Synthesis lead", category: "Management", description: "Integrates results", objectives: "Deliver the answer", systemPrompt: "Synthesize evidence", constraints: "Do not invent", outputFormat: "Markdown", tools: [], dependsOn: ["Research Analyst", "Solution Architect"], final: true },
        ] })
        : sys.includes("handoff") ? `Agent says hi.\n<handoff>{"summary":"done","decisions":["d1"],"verdict":"approve"}</handoff>` : "Hello from gpt-6.3-astra";
      if (!body.stream) return new Response(JSON.stringify({ model: body.model, status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 30, output_tokens: 10 } }), { status: 200 });
      return sse([{ type: "response.output_text.delta", delta: text }, { type: "response.completed", response: { model: body.model, usage: { input_tokens: 12, output_tokens: 6 } } }]);
    }
    return new Response("{}", { status: 404 });
  }));
  el = document.createElement("div"); el.style.height = "800px"; document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => { root.render(createElement(App)); });
  await waitFor(() => getState().ready);
});
afterAll(() => act(() => root.unmount()));

describe("app smoke + mocked end-to-end", () => {
  it("renders every view without crashing (empty workspace)", async () => {
    for (const v of ["chat", "agents", "graph", "skills", "repo", "research", "media", "providers", "usage", "settings"]) {
      await act(async () => patchSettings({ view: v }));
      await tick();
      expect(el.textContent!.length).toBeGreaterThan(20);
    }
  });

  let providerId = "", modelKey = "";
  it("adds a provider, stores the key in memory only, and chats with gpt-6.3-astra (Responses API)", async () => {
    providerId = addProvider("openai", {}, "sk-test-123");
    modelKey = `${providerId}::gpt-6.3-astra`;
    expect(getState().models[modelKey]).toBeTruthy();
    expect(getState().secrets["provider:" + providerId]).toBe("sk-test-123");
    expect(JSON.stringify(exportData())).not.toContain("sk-test-123");
    const cid = createConversation(undefined, { modelKey, mode: "think" });
    await act(async () => { await sendMessage(cid, { text: "Say hello" }); });
    const msgs = getState().conversations[cid].messages;
    expect(msgs).toHaveLength(2);
    expect(msgs[1].content).toBe("Hello from gpt-6.3-astra");
    expect(msgs[1].usage).toMatchObject({ input: 12, output: 6, estimated: false });
    expect(msgs[1].cost).toBeCloseTo((12 * 8 + 6 * 40) / 1e6, 8);
    const req = requests.find((r) => r.url === "https://api.openai.com/v1/responses")!;
    expect(req.body.model).toBe("gpt-6.3-astra");
    expect(req.body.reasoning).toEqual({ effort: "high" }); // Think mode -> high effort
    expect(Object.values(getState().usage)).toHaveLength(1);
    await act(async () => patchSettings({ view: "chat", activeConversationId: cid }));
    await tick();
    expect(el.textContent).toContain("Hello from gpt-6.3-astra");
  });

  it("sends a message through the actual chat composer and renders the reply", async () => {
    const cid = createConversation(undefined, { modelKey, mode: "ask" });
    await act(async () => { patchSettings({ view: "chat", activeConversationId: cid }); });
    await tick();
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
    expect(textarea).toBeTruthy();
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(textarea, "Send from the mobile composer");
      textarea!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(textarea!.value).toBe("Send from the mobile composer");
    const send = el.querySelector<HTMLButtonElement>('button[aria-label="Send"]');
    expect(send).toBeTruthy();
    await act(async () => { send!.click(); });
    await waitFor(() => getState().conversations[cid].messages.some((m) => m.role === "assistant" && !m.streaming));
    const messages = getState().conversations[cid].messages;
    expect(messages[0]).toMatchObject({ role: "user", content: "Send from the mobile composer" });
    expect(messages[1]).toMatchObject({ role: "assistant", content: "Hello from gpt-6.3-astra" });
  });

  it("opens the model chooser with searchable provider groups, selected state and correct RTL/LTR alignment", async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 375, writable: true, configurable: true });
    const trigger = el.querySelector<HTMLButtonElement>('button[aria-label="Select model"]');
    expect(trigger).toBeTruthy();
    const anchor = trigger!.parentElement!;
    const rect = { left: 290, right: 360, top: 200, bottom: 240, width: 70, height: 40, x: 290, y: 200, toJSON: () => ({}) } as DOMRect;
    const rectSpy = vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue(rect);

    await act(async () => { trigger!.click(); });
    // The popover is portaled to <body>, so it is not a descendant of the app root.
    let dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-label="Select model"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.dataset.align).toBe("end"); // LTR aligns to the right edge near the viewport boundary.
    expect(dialog?.querySelector('input[aria-label="Search models…"]')).toBeTruthy();
    expect(dialog?.querySelector('[role="group"][aria-label="OpenAI"]')).toBeTruthy();
    expect(dialog?.querySelector('[role="option"][aria-selected="true"]')).toBeTruthy();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });

    document.documentElement.dir = "rtl";
    await act(async () => { trigger!.click(); });
    dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-label="Select model"]');
    expect(dialog).toBeTruthy();
    expect(dialog!.dataset.align).toBe("start"); // RTL start is physically right; the menu opens leftward and stays in view.
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.body.querySelector('[role="dialog"][aria-label="Select model"]')).toBeNull();

    rectSpy.mockRestore();
    document.documentElement.dir = "ltr";
    Object.defineProperty(window, "innerWidth", { value: originalWidth, writable: true, configurable: true });
  });

  it("switches models per conversation and honours the chosen model", async () => {
    const other = `${providerId}::gpt-6.1-terra`;
    const cid = createConversation(undefined, { modelKey: other, mode: "ask" });
    await act(async () => { await sendMessage(cid, { text: "again" }); });
    expect(requests[requests.length - 1].body.model).toBe("gpt-6.1-terra");
    expect(requests[requests.length - 1].body.reasoning).toBeUndefined();
  });

  it("automatically creates, saves and runs a specialist team from a complex chat prompt", async () => {
    const pid = getState().settings.activeProjectId;
    const savedGraph = JSON.stringify(graphOf(pid));
    const cid = createConversation(undefined, { modelKey, mode: "ask" });
    await act(async () => { await sendMessage(cid, { text: "Please assemble an agent team to research the market, design an architecture, and review key risks." }); });

    const reply = getState().conversations[cid].messages.at(-1)!;
    const team = Object.values(getState().agents).filter((item) => item.projectId === pid && item.templateId === "auto-generated");
    const run = reply.runId ? getState().runs[reply.runId] : undefined;
    expect(team.map((item) => item.name)).toEqual(["Research Analyst", "Solution Architect", "Delivery Lead"]);
    expect(team.every((item) => !item.permissions.readOnly && item.templateId === "auto-generated" && item.autoCapabilityVersion === 2)).toBe(true);
    expect(team.every((item) => item.tools.includes("repo_commit_file") && item.tools.includes("memory_save"))).toBe(true);
    expect(team.every((item) => item.permissions.caps?.["repo.write"] === "auto" && item.permissions.caps?.["file.write"] === "auto")).toBe(true);
    expect(JSON.stringify(graphOf(pid))).toBe(savedGraph); // ephemeral orchestration preserves the user's graph
    expect(run?.status).toBe("completed");
    expect(reply.agentId).toBe(team[2].id);
    expect(reply.content).toContain("Agent says hi");
    expect(reply.notice).toContain("saved in Agents");
  });

  it("creates a requested reusable agent directly from chat without asking the user to configure it", async () => {
    const pid = getState().settings.activeProjectId;
    const cid = createConversation(undefined, { modelKey, mode: "ask" });
    await act(async () => { await sendMessage(cid, { text: "Create a reusable security reviewer agent for this project." }); });
    const reply = getState().conversations[cid].messages.at(-1)!;
    const created = Object.values(getState().agents).find((item) => item.projectId === pid && item.name === "Security Analyst" && item.templateId === "auto-generated");
    expect(created).toBeTruthy();
    expect(created?.systemPrompt).toBe("Be careful");
    expect(created?.tools).toContain("repo_search");
    expect(created?.tools).toContain("repo_commit_file");
    expect(created?.permissions.readOnly).toBe(false);
    expect(reply.content).toContain("saved in Agents");
    expect(reply.runId).toBeUndefined(); // creation-only request, no surprise work
  });

  it("runs a multi-agent graph with real orchestration (mocked model)", async () => {
    const pid = getState().settings.activeProjectId;
    const a = createAgent(pid, { name: "Planner", modelKey, tools: [] });
    const b = createAgent(pid, { name: "Worker", modelKey, tools: [] });
    const c = createAgent(pid, { name: "Reviewer", modelKey, tools: [] });
    const g = graphOf(pid);
    saveGraph({ ...g, nodes: { [a]: { x: 0, y: 0 }, [b]: { x: 200, y: 0 }, [c]: { x: 400, y: 0 } }, edges: [{ id: "1", from: a, to: b, type: "sequential" }, { id: "2", from: b, to: c, type: "review" }, { id: "3", from: c, to: b, type: "feedback" }] });
    const runId = startRun(pid, "Build a thing");
    await waitFor(() => getState().runs[runId]?.status !== "running", 200);
    const run = getState().runs[runId];
    expect(run.status).toBe("completed");
    expect(Object.values(run.tasks).every((t) => t.status === "completed")).toBe(true);
    expect(run.tasks[c].result?.verdict).toBe("approve");
    expect(run.finalText).toContain("Agent says hi");
    await act(async () => patchSettings({ view: "graph" }));
    await tick(80);
    expect(el.textContent).toContain("Planner");
  });

  it("handles 120 agents in the graph view", async () => {
    const pid = getState().settings.activeProjectId;
    const ids: string[] = [];
    for (let i = 0; i < 120; i++) ids.push(createFromTemplate(pid, i % 18));
    const g = graphOf(pid);
    saveGraph({ ...g, nodes: { ...g.nodes, ...Object.fromEntries(ids.map((id, i) => [id, { x: (i % 12) * 220, y: Math.floor(i / 12) * 80 }])) } });
    await act(async () => patchSettings({ view: "agents" }));
    await tick(60);
    await act(async () => patchSettings({ view: "graph" }));
    await tick(60);
    expect(Object.values(getState().agents).length).toBeGreaterThanOrEqual(123);
  });

  it("reports provider errors cleanly and exports/imports without secrets", async () => {
    const bad = addProvider("custom", { baseUrl: "https://example.invalid/v1", name: "Broken" }, "k");
    setSecret("provider:" + bad, "k");
    const mk = `${bad}::foo`;
    const { addCustomModel } = await import("../state/actions");
    addCustomModel(bad, "foo");
    const cid = createConversation(undefined, { modelKey: mk });
    await act(async () => { await sendMessage(cid, { text: "hi" }); });
    const m = getState().conversations[cid].messages[1];
    expect(m.error).toBeTruthy();
    const dump = exportData();
    expect(importData(JSON.parse(JSON.stringify(dump)))).toBeGreaterThan(5);
    expect(PRESETS.length).toBeGreaterThan(10);
  });
});
