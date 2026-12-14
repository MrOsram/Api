import type { ToolEvent } from "./types";
import type { TaskAnalysis } from "./selection";

/**
 * Verification — "a 200 response is not success".
 *
 * The runtime already knows what actually happened: how many tool calls ran, which
 * failed, whether an artifact came back, whether the final text cites anything.
 * Those facts are checked here rather than trusted to the model's own verdict,
 * because a model that failed a search will happily write a confident answer.
 */

export type CheckStatus = "pass" | "warn" | "fail" | "skipped";
export interface Check { name: string; status: CheckStatus; detail: string }
export interface Verdict { checks: Check[]; ok: boolean; unverified: boolean; score: number }

const fail = (name: string, detail: string): Check => ({ name, status: "fail", detail });
const pass = (name: string, detail: string): Check => ({ name, status: "pass", detail });
const skip = (name: string, detail: string): Check => ({ name, status: "skipped", detail });

/** Numbers that appear in the answer but in none of the tool outputs are a red flag. */
function unsupportedNumbers(text: string, toolOutput: string): string[] {
  const nums = (text.match(/\b\d[\d.,]{1,}\b/g) ?? []).filter((n) => n.length > 2).slice(0, 40);
  return [...new Set(nums)].filter((n) => !toolOutput.includes(n)).slice(0, 5);
}

export function verify(o: { text: string; toolEvents: ToolEvent[]; plan: TaskAnalysis }): Verdict {
  const checks: Check[] = [];
  const ran = o.toolEvents.filter((e) => e.status === "done");
  const failed = o.toolEvents.filter((e) => e.status === "error");
  const denied = o.toolEvents.filter((e) => e.status === "denied");
  const hasText = !!o.text.trim();
  const wantsEvidence = o.plan.classes.some((c) => ["web", "research", "repository", "browser"].includes(c));

  if (!hasText) checks.push(fail("answer", "the run produced no text"));
  else checks.push(pass("answer", `${o.text.trim().split(/\s+/).length} words`));

  if (failed.length) checks.push(fail("tool execution", `${failed.length} call(s) failed: ${failed.map((f) => `${f.tool} (${f.error})`).join("; ").slice(0, 240)}`));
  else if (ran.length) checks.push(pass("tool execution", `${ran.length} call(s) completed`));
  else checks.push(skip("tool execution", "no tool was called"));

  if (denied.length) checks.push({ name: "permissions", status: "warn", detail: `${denied.length} call(s) were denied by policy — the answer may be incomplete` });

  // cited evidence: if the task needed the outside world, the answer should reference it
  // (an empty answer is already reported by the "answer" check — a missing answer is not an evidence problem)
  if (!hasText) checks.push(skip("evidence", "no answer to cite evidence"));
  else if (wantsEvidence) {
    const cited = /https?:\/\/\S+|\[\d+\]|[\w.-]+\.(?:ts|tsx|js|py|md|json)\b/.test(o.text);
    checks.push(cited ? pass("evidence", "the answer references a source or file") : fail("evidence", "the task needed external evidence but the answer cites none"));
  } else checks.push(skip("evidence", "not an evidence-based task"));

  if (ran.some((e) => e.tool === "generate_image")) {
    const got = /!\[|\.png|\.jpg|data:image/.test(o.text) || ran.some((e) => /https?:|data:image/.test(e.result ?? ""));
    checks.push(got ? pass("artifact", "an image artifact came back") : fail("artifact", "the media call returned but no image is present"));
  }

  const numbers = unsupportedNumbers(o.text, o.toolEvents.map((e) => e.result ?? "").join("\n"));
  if (numbers.length && wantsEvidence) checks.push({ name: "grounding", status: "warn", detail: `figures not found in tool output: ${numbers.join(", ")}` });

  const failures = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  const total = checks.filter((c) => c.status !== "skipped").length || 1;
  return {
    checks,
    ok: failures === 0,
    unverified: failures > 0 || warns > 0,
    score: Math.max(0, 1 - (failures * 0.35 + warns * 0.15) / total),
  };
}
