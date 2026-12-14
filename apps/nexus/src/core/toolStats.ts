import { D } from "./deps";
import type { ToolStats } from "./selection";

/** Reliability is read from the user's own call log — no shared telemetry exists. */
export function toolStats(): Record<string, ToolStats> {
  const out: Record<string, ToolStats> = {};
  for (const l of D().toolLogs()) {
    const s = (out[l.tool] ??= { calls: 0, failures: 0 });
    if (l.error && !/denied/i.test(l.error)) { s.calls++; s.failures++; } else if (!l.error) s.calls++;
  }
  return out;
}
