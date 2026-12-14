import { useStore } from "../state/store";
import { useT } from "./kit";

/** Tiny decorative companion driven by persisted real run state, not a fake progress loop. */
export function ActivitySpider() {
  const t = useT();
  const enabled = useStore((s) => s.settings.spiderEnabled !== false && !s.settings.reducedMotion);
  const commander = useStore((s) => s.settings.commanderEnabled !== false);
  const activity = useStore((s) => Object.values(s.runs).some((r) => Object.values(r.tasks).some((x) => ["running", "tool", "planning"].includes(x.status))));
  const waiting = useStore((s) => Object.values(s.runs).some((r) => Object.values(r.tasks).some((x) => x.status === "waiting_approval")));
  if (!enabled) return null;
  const mode = waiting ? "waiting" : activity ? "active" : "idle";
  return <div className={`activity-spider spider-${mode}`} role="img" aria-label={t(waiting ? "Spider paused while an agent needs approval" : activity ? "Spider tracking active agent work" : "Aroman activity spider")}>
    <svg viewBox="0 0 64 56" aria-hidden="true" focusable="false">
      <g className="spider-legs" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M26 24 17 17 8 17 3 11"/><path d="M24 29 14 27 6 31 2 28"/><path d="M24 34 14 38 8 46 3 47"/><path d="M28 39 21 47 18 54 13 55"/>
        <path d="m38 24 9-7h9l5-6"/><path d="m40 29 10-2 8 4 4-3"/><path d="m40 34 10 4 6 8 5 1"/><path d="m36 39 7 8 3 7 5 1"/>
      </g>
      <ellipse cx="32" cy="33" rx="11" ry="12" fill="currentColor" className="spider-body"/>
      <circle cx="32" cy="17" r="8" fill="currentColor"/>
      <circle cx="29" cy="16" r="1.5" fill="#fff"/><circle cx="35" cy="16" r="1.5" fill="#fff"/>
      <path d="M27 10 24 6m13 4 3-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    </svg>
    {commander && waiting && <span className="spider-alert" aria-hidden="true" />}
  </div>;
}
