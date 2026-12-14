import { afterEach, describe, expect, it, vi } from "vitest";
import * as runtime from "../runtime";
import { blankAgent } from "../templates";
import { graphForAgentTeam, type AgentSpec } from "../agentFactory";
import { createRun, executeRun } from "../orchestrator";
import type { AgentInput } from "../runtime";
import type { Agent, AgentResult } from "../types";

const spec = (name: string, final = false): AgentSpec => ({
  name, role: name, category: "Test", description: "", objectives: "", systemPrompt: "", constraints: "", outputFormat: "Markdown", tools: [], dependsOn: [], final,
});
const makeAgent = (id: string, name: string): Agent => ({ ...blankAgent(), id, projectId: "project", name, role: name, createdAt: 1 });
const result = (taskId: string, agentId: string, inputs: AgentInput[] = []): AgentResult => ({
  taskId, agentId, status: "completed", objective: "test", inputRefs: inputs.map((input) => input.taskId), result: "Synthesis includes available work.",
  artifacts: [], decisions: [], warnings: [], usage: { input: 0, output: 0, cached: 0, estimated: false }, cost: 0, nextActions: [], summary: "Completed",
});

describe("automatic team run resilience", () => {
  afterEach(() => vi.restoreAllMocks());

  it("runs final synthesis with successful work and failure details when a specialist fails", async () => {
    const specs = [spec("Researcher"), spec("Reviewer"), spec("Delivery Lead", true)];
    const agents = [makeAgent("research", "Researcher"), makeAgent("review", "Reviewer"), makeAgent("lead", "Delivery Lead")];
    const graph = graphForAgentTeam("project", agents, specs, 3);
    expect(graph.edges.filter((edge) => edge.to === "lead").every((edge) => edge.tolerateFailure)).toBe(true);
    const agentsById = Object.fromEntries(agents.map((agent) => [agent.id, agent]));
    let synthesisInputs: AgentInput[] = [];
    vi.spyOn(runtime, "runAgent").mockImplementation(async ({ agent, taskId, inputs }: { agent: Agent; taskId: string; inputs: AgentInput[] }) => {
      if (agent.id === "review") throw new Error("review service temporarily unavailable");
      if (agent.id === "lead") synthesisInputs = inputs;
      return result(taskId, agent.id, inputs);
    });

    const run = await executeRun(createRun("project", "Research and assess", graph), {
      graph, agents: agentsById, signal: new AbortController().signal, maxParallel: 3, onChange: () => {},
    });

    expect(run.status).toBe("partial");
    expect(run.tasks.review.status).toBe("failed");
    expect(run.tasks.lead.status).toBe("completed");
    expect(run.finalText).toContain("Synthesis includes available work.");
    expect(synthesisInputs).toHaveLength(2);
    expect(synthesisInputs.find((input) => input.from === "review")?.summary).toContain("temporarily unavailable");
  });
});

describe("empty-result handling", () => {
  afterEach(() => vi.restoreAllMocks());

  it("records a task that produces no text as failed and leaves the final answer empty", async () => {
    const specs = [spec("Researcher"), spec("Reviewer"), spec("Delivery Lead", true)];
    const agents = [makeAgent("research", "Researcher"), makeAgent("review", "Reviewer"), makeAgent("lead", "Delivery Lead")];
    const graph = graphForAgentTeam("project", agents, specs, 3);
    const agentsById = Object.fromEntries(agents.map((agent) => [agent.id, agent]));
    vi.spyOn(runtime, "runAgent").mockImplementation(async ({ agent, taskId, inputs }: { agent: Agent; taskId: string; inputs: AgentInput[] }) => {
      if (agent.id === "review") throw new Error("review service temporarily unavailable");
      if (agent.id === "lead") return { ...result(taskId, agent.id, inputs), result: "", summary: "" };
      return result(taskId, agent.id, inputs);
    });

    const run = await executeRun(createRun("project", "Research and assess", graph), {
      graph, agents: agentsById, signal: new AbortController().signal, maxParallel: 3, onChange: () => {},
    });

    expect(run.status).toBe("partial");
    expect(run.tasks.lead.status).toBe("failed");
    expect(run.tasks.lead.error).toContain("no text");
    expect(run.tasks.research.status).toBe("completed");
    // The team's final deliverable is the synthesis agent: an intermediate task's raw
    // output must not be presented as the final answer.
    expect(run.finalText).toBe("");
  });
});
