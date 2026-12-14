import type { Agent, Run } from "./types";

export interface SupervisorFinding {
  runId: string;
  run: string;
  taskId: string;
  agent: string;
  check: string;
  severity: "warning" | "failure";
  issue: string;
}

/**
 * Turn persisted runtime verification into actionable local findings. This is
 * intentionally deterministic and side-effect free: reviewing telemetry never
 * spends tokens or changes the result/status of an agent task.
 */
export function collectSupervisorFindings(runs: Run[], agents: Record<string, Agent>, limit = 100): SupervisorFinding[] {
  const findings: SupervisorFinding[] = [];
  for (const run of runs) {
    for (const task of Object.values(run.tasks)) {
      const verification = task.result?.verification;
      if (!verification) continue;
      for (const check of verification.checks) {
        if (check.status !== "fail" && check.status !== "warn") continue;
        findings.push({
          runId: run.id,
          run: run.title || run.objective,
          taskId: task.id,
          agent: agents[task.agentId]?.name ?? task.agentId,
          check: check.name,
          severity: check.status === "fail" ? "failure" : "warning",
          issue: check.detail,
        });
        if (findings.length >= limit) return findings;
      }
    }
  }
  return findings;
}
