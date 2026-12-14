import { describe, expect, it } from "vitest";
import { collectSupervisorFindings } from "../supervisor";
import type { Run } from "../types";

const run = (checks: { name: string; status: "pass" | "warn" | "fail" | "skipped"; detail: string }[], ok: boolean): Run => ({
  id: "run-1", projectId: "project-1", title: "Test run", objective: "Check supervisor", status: "completed", startedAt: 1, endedAt: 2,
  events: [], tasks: { task: {
    id: "task", agentId: "agent-1", phase: "main", deps: [], status: "completed", attempts: 1, loop: 0,
    result: { taskId: "task", agentId: "agent-1", status: "completed", objective: "check", inputRefs: [], result: "done", artifacts: [], decisions: [], warnings: [], usage: { input: 0, output: 0, cached: 0, estimated: false }, cost: 0, nextActions: [], summary: "done", verification: { checks, ok, unverified: !ok, score: ok ? 1 : 0 } },
  } },
});

describe("COMMANDER deterministic findings", () => {
  it("surfaces warnings even when the overall verdict is still ok", () => {
    const findings = collectSupervisorFindings([run([
      { name: "answer", status: "pass", detail: "present" },
      { name: "grounding", status: "warn", detail: "unsupported figure" },
      { name: "permissions", status: "skipped", detail: "not applicable" },
    ], true)], {});
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ check: "grounding", severity: "warning", issue: "unsupported figure", agent: "agent-1" });
  });

  it("keeps explicit failures and respects the display limit", () => {
    const findings = collectSupervisorFindings([run([
      { name: "answer", status: "fail", detail: "empty" },
      { name: "evidence", status: "fail", detail: "no sources" },
    ], false)], {}, 1);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("failure");
  });
});
