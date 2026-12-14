import { describe, expect, it } from "vitest";
import { blankAgent } from "../templates";
import { allowedAgentTools, fallbackAgentPlan, findReusableAutoAgent, graphForAgentTeam, hasLegacyAutoReadOnlyProfile, isAgentCreationRequest, parseAgentPlan, shouldAutoBuildTeam } from "../agentFactory";
import type { Agent } from "../types";

const spec = (name: string, final = false, dependsOn: string[] = []) => ({
  name, role: `${name} specialist`, category: "Quality", description: `${name} work`, objectives: "Do the work", systemPrompt: "Be precise",
  constraints: "Stay within permissions", outputFormat: "Markdown", tools: ["web_search", "generate_image"], dependsOn, final,
});

function agent(id: string, name: string): Agent {
  return { ...blankAgent(), id, projectId: "project", name, role: `${name} specialist`, createdAt: 1 };
}

describe("automatic agent teams", () => {
  it("detects complex work without forcing teams on greetings or attachments", () => {
    expect(shouldAutoBuildTeam("سلام، حالت چطوره؟")).toBe(false);
    expect(shouldAutoBuildTeam("Review this code and compare its security with current best practices, then write an implementation plan.")).toBe(true);
    expect(shouldAutoBuildTeam("Design a complete launch plan with research, marketing, budget, risks, and a final review.")).toBe(true);
    expect(shouldAutoBuildTeam("Build an agent team to research the question.")).toBe(true);
    expect(shouldAutoBuildTeam("Analyze this multi-step project and propose the right roles.", "ask", true)).toBe(false);
  });

  it("recognizes English and Persian reusable-agent creation requests", () => {
    expect(isAgentCreationRequest("Create a security reviewer agent for this project")).toBe(true);
    expect(isAgentCreationRequest("برای پروژه یک ایجنت پژوهشگر بساز")).toBe(true);
    expect(isAgentCreationRequest("What can an agent do?")).toBe(false);
  });

  it("parses fenced JSON, bounds agent count, and makes names unique", () => {
    const raw = JSON.stringify({ execute: true, agents: [
      spec("Researcher"), spec("Researcher"), spec("Builder"), spec("Reviewer"), spec("Analyst"), spec("Lead", true), spec("Extra"),
    ] });
    const parsed = parseAgentPlan(`\`\`\`json\n${raw}\n\`\`\``)!;
    expect(parsed.agents).toHaveLength(6);
    expect(parsed.agents[0].name).toBe("Researcher");
    expect(parsed.agents[1].name).toBe("Researcher 2");
    expect(parsed.agents.at(-1)?.name).toBe("Lead");
    expect(parseAgentPlan("not json")).toBeNull();
  });

  it("builds independent parallel specialists followed by a synthesis agent", () => {
    const specs = [spec("Researcher"), spec("Engineer"), spec("Lead", true, ["Researcher", "Engineer"])];
    const members = [agent("r", "Researcher"), agent("e", "Engineer"), agent("l", "Lead")];
    const graph = graphForAgentTeam("project", members, specs, 3);
    expect(graph.edges).toHaveLength(2);
    expect(graph.edges.every((edge) => edge.to === "l")).toBe(true);
    expect(graph.maxParallel).toBe(3);
    expect(graph.nodes).toHaveProperty("r");
  });

  it("drops unapproved tools and offers a deterministic offline fallback", () => {
    expect(allowedAgentTools(["web_search", "generate_image", "web_search"], new Set(["web_search"]))).toEqual(["web_search"]);
    expect(fallbackAgentPlan("Create a reviewer agent", true).agents).toHaveLength(1);
    const plan = fallbackAgentPlan("Research and implement this repository feature, then audit security.");
    expect(plan.execute).toBe(true);
    expect(plan.agents.length).toBeGreaterThanOrEqual(2);
    expect(plan.agents.at(-1)?.final).toBe(true);
  });

  it("reuses matching auto specialists in the same project without duplicating a team member", () => {
    const existing = { ...agent("saved", "Researcher"), templateId: "auto-generated", role: "Evidence & Research Specialist", category: "Research" };
    const otherProject = { ...existing, id: "other", projectId: "other-project" };
    const spec = { role: "evidence research specialist", category: "research" };
    expect(findReusableAutoAgent(spec, [otherProject, existing], "project")?.id).toBe("saved");
    expect(findReusableAutoAgent(spec, [existing], "project", new Set(["saved"]))).toBeUndefined();
    expect(findReusableAutoAgent(spec, [{ ...existing, templateId: undefined }], "project")).toBeUndefined();
  });

  it("recognizes only the untouched legacy auto read-only profile for safe migration", () => {
    const legacy = { ...agent("old", "Researcher"), templateId: "auto-generated", permissions: {
      readOnly: true, approvalRequired: false, restricted: [],
      caps: { "file.write": "deny" as const, "repo.write": "deny" as const, "browser.interact": "deny" as const, delegate: "deny" as const },
    } };
    expect(hasLegacyAutoReadOnlyProfile(legacy)).toBe(true);
    expect(hasLegacyAutoReadOnlyProfile({ ...legacy, permissions: { ...legacy.permissions, restricted: ["repo_write_file"] } })).toBe(false);
    expect(hasLegacyAutoReadOnlyProfile({ ...legacy, permissions: { ...legacy.permissions, caps: { ...legacy.permissions.caps, "repo.write": "ask" as const } } })).toBe(false);
    expect(hasLegacyAutoReadOnlyProfile({ ...legacy, autoCapabilityVersion: 2 })).toBe(false);
  });
});
