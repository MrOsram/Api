import { useEffect, useRef } from "react";
import { useStore } from "../state/store";
import { useT } from "./kit";

type Mode = "idle" | "thinking" | "active" | "waiting" | "alert" | "scared" | "disabled";
type Point = { x: number; y: number };
type Leg = { side: -1 | 1; root: Point; index: number };
const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const angleMix = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
export function gaitPhaseAfterDistance(phase: number, distance: number, stepLength: number) {
  return (phase + Math.max(0, distance) / Math.max(1, stepLength) * TAU) % TAU;
}
const LEG_LAYOUT: Leg[] = ([-1, 1] as const).flatMap((side) => Array.from({ length: 4 }, (_, index) => ({ side, index, root: { x: 3.3 - index * 2.15, y: side * 2.05 } })));

export function fleeTarget(spider: Point, pointer: Point, width: number, height: number, heading: number, distance = 320) {
  let dx = spider.x - pointer.x, dy = spider.y - pointer.y;
  const length = Math.hypot(dx, dy);
  if (length < .001) { dx = -Math.cos(heading); dy = -Math.sin(heading); }
  else { dx /= length; dy /= length; }
  return {
    direction: { x: dx, y: dy },
    target: { x: clamp(spider.x + dx * distance, 36, width - 36), y: clamp(spider.y + dy * distance, 36, height - 36) },
  };
}

export function solveLegJoint(hip: Point, foot: Point, l1: number, l2: number, bend: number): Point {
  const dx = foot.x - hip.x, dy = foot.y - hip.y;
  const rawDistance = Math.hypot(dx, dy), d = clamp(rawDistance, Math.abs(l1 - l2) + .01, l1 + l2 - .01);
  const ux = dx / Math.max(rawDistance, .001), uy = dy / Math.max(rawDistance, .001);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const across = Math.sqrt(Math.max(0, l1 * l1 - along * along)) * bend;
  return { x: hip.x + ux * along - uy * across, y: hip.y + uy * along + ux * across };
}

function limb(ctx: CanvasRenderingContext2D, hip: Point, foot: Point, l1: number, l2: number, bend: number, phase: number) {
  const joint = solveLegJoint(hip, foot, l1, l2, bend);
  ctx.beginPath(); ctx.moveTo(hip.x, hip.y); ctx.lineTo(joint.x, joint.y); ctx.lineTo(foot.x, foot.y);
  ctx.stroke();
  for (const [p, r] of [[hip, 1.05], [joint, 1.18], [foot, .82]] as const) {
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
  }
  // Tiny grounded contact tick: gives the foot a readable planted/reaching cue.
  const lift = Math.max(0, Math.sin(phase)) * 2.5;
  if (lift > .25) { const alpha = ctx.globalAlpha; ctx.globalAlpha = alpha * .48; ctx.beginPath(); ctx.moveTo(foot.x - 1, foot.y + lift); ctx.lineTo(foot.x + 1, foot.y + lift); ctx.stroke(); ctx.globalAlpha = alpha; }
}

function drawSpider(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, gait: number, speed: number, mode: Exclude<Mode, "disabled">, time: number) {
  // Keep the companion legible on large monitors without overpowering phone layouts.
  const size = innerWidth >= 1280 ? 1.42 : innerWidth >= 768 ? 1.28 : 1.12;
  ctx.save(); ctx.translate(x, y); ctx.rotate(heading); ctx.scale(size * 1.3, size * 1.3);
  ctx.translate(0, Math.sin(time * (mode === "active" ? 10 : mode === "thinking" ? 6 : 3)) * (mode === "active" ? .58 : .32));
  const pulse = .84 + .16 * Math.sin(time * (mode === "active" ? 9 : mode === "thinking" ? 5.5 : 2.2));
  const color = mode === "alert" ? "#ff718f" : mode === "scared" ? "#ffb4f3" : mode === "thinking" ? "#d28cff" : mode === "waiting" ? "#a9bdd1" : mode === "active" ? "#ff62d7" : "#ff39c8";
  const glow = mode === "alert" ? "rgba(255,85,125,.58)" : mode === "scared" ? "rgba(255,120,235,.68)" : mode === "thinking" ? "rgba(190,110,255,.52)" : mode === "waiting" ? "rgba(125,165,205,.3)" : "rgba(255,40,203,.5)";
  ctx.save(); ctx.globalAlpha = (mode === "idle" ? .13 : .2) * pulse; ctx.fillStyle = glow; ctx.shadowColor = glow; ctx.shadowBlur = 14 * pulse;
  ctx.beginPath(); ctx.ellipse(0, 1.5, 12.5, 8, 0, 0, TAU); ctx.fill(); ctx.restore();
  ctx.globalAlpha = mode === "idle" ? .84 : .98;
  ctx.shadowColor = glow; ctx.shadowBlur = 7 * pulse;
  ctx.strokeStyle = color; ctx.fillStyle = "#ffd5f5"; ctx.lineWidth = .78;
  for (const leg of LEG_LAYOUT) {
    const phaseOffset = (leg.index % 2 === 0 ? 0 : Math.PI) + (leg.side < 0 ? Math.PI : 0);
    // `gait` is accumulated from distance traveled, not wall-clock time, so planted feet stop skating when the body pauses.
    const phase = gait + phaseOffset + leg.index * .11;
    const stride = speed > 2 ? mode === "scared" ? 13.5 : 8.2 : 1.8;
    // Feet advance in alternating pairs; foot lift is small so planted legs do not skate.
    const fx = leg.root.x + (Math.cos(phase) * stride) + (1.8 - leg.index) * 1.8;
    const lift = Math.max(0, Math.sin(phase)) * (1.2 + clamp(speed / 45, 0, 1) * 2.4);
    const fy = leg.side * (mode === "scared" ? 23 + (leg.index % 2) * 2 : 15.5 + (leg.index % 2) * 1.1) - lift;
    const foot = { x: fx, y: fy };
    const mid = { x: mix(leg.root.x, foot.x, .51) + (leg.side * (mode === "scared" ? 1.7 : .8)), y: leg.side * (mode === "scared" ? 13.5 : 9.5) - lift * .38 };
    // Stagger intensity and line weight per limb so the gait reads as eight
    // independently articulated structures, not a mirrored icon stamp.
    ctx.globalAlpha = (mode === "idle" ? .78 : .96) * (.82 + .18 * (.5 + .5 * Math.sin(phase + leg.index * .7)));
    ctx.strokeStyle = leg.index % 2 ? color : "#ffb4ec"; ctx.lineWidth = .62;
    ctx.beginPath(); ctx.moveTo(leg.root.x, leg.root.y); ctx.lineTo(mid.x, mid.y); ctx.stroke();
    ctx.lineWidth = .68 + (leg.index % 3) * .035;
    limb(ctx, mid, foot, 13.2, 12.2, leg.index % 2 ? -leg.side : leg.side, phase);
    // A pin-sized glint on each knee gives the fine joints depth without thickening the limb.
    ctx.globalAlpha *= .72; ctx.fillStyle = "#fff0fc"; ctx.beginPath(); ctx.arc(mid.x, mid.y, .48, 0, TAU); ctx.fill();
  }
  ctx.shadowBlur = 4.8 * pulse; ctx.lineWidth = .8; ctx.strokeStyle = color;
  // Compact plated body with a dark enamel fill and a fine luminous seam.
  const shell = ctx.createRadialGradient(-1.5, -1.5, .5, 0, 0, 9);
  shell.addColorStop(0, "#501044"); shell.addColorStop(.52, "#210b25"); shell.addColorStop(1, "#090b12");
  ctx.beginPath(); ctx.ellipse(-2.5, 0, 6.2, 3.55, 0, 0, TAU); ctx.fillStyle = shell; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(3.2, 0, 4.25, 3.15, 0, 0, TAU); ctx.fillStyle = "#190a1e"; ctx.fill(); ctx.stroke();
  // Abdomen segmentation and two pin-fine telemetry marks read as crafted hardware, not a face.
  ctx.save(); ctx.beginPath(); ctx.ellipse(-2.5, 0, 6.15, 3.5, 0, 0, TAU); ctx.clip();
  ctx.globalAlpha *= .55; ctx.strokeStyle = "#ff63d3"; ctx.lineWidth = .42;
  for (const seamX of [-5.2, -2.7, -.2]) { ctx.beginPath(); ctx.moveTo(seamX, -3.4); ctx.quadraticCurveTo(seamX + 1.1, 0, seamX, 3.4); ctx.stroke(); }
  ctx.restore();
  ctx.globalAlpha = mode === "idle" ? .82 : .98;
  ctx.strokeStyle = "#ffb4ec"; ctx.lineWidth = .48; ctx.shadowBlur = 2.5;
  ctx.beginPath(); ctx.moveTo(1.3, -1.4); ctx.lineTo(5.6, -1.4); ctx.moveTo(1.3, 1.4); ctx.lineTo(5.6, 1.4); ctx.stroke();
  ctx.fillStyle = "#fff0fc"; ctx.shadowBlur = 4.5; ctx.beginPath(); ctx.arc(3.4, 0, .6, 0, TAU); ctx.fill();
  // Paired short chelicerae beneath the head form a precise, non-cute silhouette.
  ctx.strokeStyle = "#ff8fe2"; ctx.lineWidth = .6; ctx.beginPath(); ctx.moveTo(6.1, -1.1); ctx.lineTo(8, -2.1); ctx.moveTo(6.1, 1.1); ctx.lineTo(8, 2.1); ctx.stroke();
  ctx.restore();
}

function readObstacles() {
  const result: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("button, input, textarea, select, [role=dialog], [role=menu], .composer-box")) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(el).visibility !== "hidden") result.push({ left: r.left - 18, right: r.right + 18, top: r.top - 14, bottom: r.bottom + 14 });
  }
  return result;
}

type Surface = { rect: DOMRect; agentId?: string };
function getSurfaceTargets(): Surface[] {
  return [...document.querySelectorAll<HTMLElement>("[data-spider-surface]")].map<Surface | null>((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 90 && rect.height > 80 && rect.bottom > 0 && rect.top < innerHeight ? { rect, agentId: el.dataset.spiderAgent } : null;
  }).filter((r): r is Surface => !!r);
}

function pointIsClear(p: Point, obstacles: ReturnType<typeof readObstacles>) {
  return !obstacles.some((r) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom);
}

/** Canvas-based procedural companion. React only observes coarse task-state transitions. */
export function ActivitySpider() {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activity = useStore((s) => {
    if (s.settings.spiderEnabled === false) return "disabled";
    if (s.settings.reducedMotion) return "waiting";
    const runs = Object.values(s.runs);
    const tasks = runs.flatMap((r) => Object.values(r.tasks));
    const approval = tasks.find((x) => x.status === "waiting_approval");
    if (approval) return `waiting:${approval.agentId}`;
    const latest = runs.reduce<typeof runs[number] | undefined>((best, run) => !best || run.startedAt > best.startedAt ? run : best, undefined);
    const latestTasks = latest ? Object.values(latest.tasks) : [];
    const alertTask = latestTasks.find((x) => x.result?.verification?.checks.some((c) => c.status === "fail" || c.status === "warn"));
    const failedRun = latest?.status === "failed" || latestTasks.some((x) => x.status === "failed");
    if (failedRun || alertTask) return `alert:${alertTask?.agentId ?? latestTasks.find((x) => x.status === "failed")?.agentId ?? ""}`;
    const active = tasks.find((x) => ["running", "tool"].includes(x.status));
    if (active) return `active:${active.agentId}`;
    const thinking = tasks.find((x) => x.status === "planning");
    return thinking ? `thinking:${thinking.agentId}` : "idle";
  });
  const [modeKey, preferredAgent] = activity.split(":", 2);
  const mode = modeKey as Mode;
  const approvalWait = useStore((s) => Object.values(s.runs).some((run) => Object.values(run.tasks).some((task) => task.status === "waiting_approval")));
  const reducedBySetting = useStore((s) => s.settings.reducedMotion);
  const activeView = useStore((s) => s.settings.view);
  const modeRef = useRef<Mode>(mode);
  const agentRef = useRef(preferredAgent || "");
  const reducedBySettingRef = useRef(reducedBySetting);
  const wakeRef = useRef<() => void>(() => {});
  modeRef.current = mode;
  agentRef.current = preferredAgent || "";
  reducedBySettingRef.current = reducedBySetting;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode === "disabled" || mode === "idle" || activeView !== "graph" || (mode === "waiting" && !approvalWait)) return;
    // JSDOM and older embedded browsers can lack a 2D context; the UI remains usable.
    if (typeof CanvasRenderingContext2D === "undefined") return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;
    let width = innerWidth, height = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
    let x = width * .16, y = height * .22, vx = 0, vy = 0, heading = 0, gaitPhase = 0, target: Point = { x: width * .7, y: height * .6 };
    let pauseUntil = 0, completionUntil = 0, last = 0, lastObstacleRead = 0, obstacles: ReturnType<typeof readObstacles> = [], surfaces: ReturnType<typeof getSurfaceTargets> = [];
    let raf = 0, timer = 0, lastMode = modeRef.current, lastAgent = agentRef.current, scaredUntil = 0;
    const motionPreference = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduceMotion = !!motionPreference?.matches;
    const resize = () => { width = innerWidth; height = innerHeight; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    resize();
    const chooseTarget = (now: number, agentId = "") => {
      obstacles = readObstacles(); surfaces = getSurfaceTargets(); lastObstacleRead = now;
      const pad = 42, candidates: Point[] = [];
      // While an agent runs, favor that agent's actual card; otherwise roam along card edges.
      const relevantSurfaces = agentId ? surfaces.filter((surface) => surface.agentId === agentId) : [];
      for (const { rect: r } of relevantSurfaces.length ? relevantSurfaces : surfaces) {
        const inset = 17;
        candidates.push({ x: r.left + inset, y: r.top + inset }, { x: r.right - inset, y: r.top + inset }, { x: r.right - inset, y: r.bottom - inset }, { x: r.left + inset, y: r.bottom - inset });
      }
      if (!relevantSurfaces.length) for (let i = 0; i < 20; i++) candidates.push({ x: pad + Math.random() * Math.max(1, width - 2 * pad), y: pad + Math.random() * Math.max(1, height - 2 * pad) });
      const clean = candidates.filter((p) => p.x > pad && p.x < width - pad && p.y > pad && p.y < height - pad && pointIsClear(p, obstacles));
      const useful = clean.filter((p) => Math.hypot(p.x - x, p.y - y) > Math.min(110, Math.min(width, height) * .22));
      const choices = useful.length ? useful : clean;
      if (choices.length) {
        // Bias some targets toward cards/panels, but choose among several candidates to avoid rigid routes.
        const ordered = choices.map((p) => ({ p, rank: Math.hypot(p.x - x, p.y - y) + Math.random() * 180 })).sort((a, b) => a.rank - b.rank);
        target = ordered[Math.floor(Math.random() * Math.min(4, ordered.length))].p;
      }
      pauseUntil = now + (Math.random() < .28 ? 700 + Math.random() * 1000 : 180);
    };
    let resume = () => {};
    const onVisibility = () => { if (document.hidden) { cancelAnimationFrame(raf); clearTimeout(timer); raf = 0; timer = 0; last = 0; } else resume(); };
    const onMotionPreference = (event: MediaQueryListEvent) => {
      reduceMotion = event.matches;
      if (reduceMotion) { cancelAnimationFrame(raf); clearTimeout(timer); raf = 0; timer = 0; last = 0; frame(performance.now()); }
      else resume();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (reduceMotion || reducedBySettingRef.current || modeRef.current === "disabled" || event.button !== 0) return;
      const targetEl = event.target as Element | null;
      if (targetEl?.closest("button, input, textarea, select, a, [role=button], [role=dialog]")) return;
      if (Math.hypot(x - event.clientX, y - event.clientY) > 44) return;
      const flee = fleeTarget({ x, y }, { x: event.clientX, y: event.clientY }, width, height, heading);
      const now = performance.now(); scaredUntil = now + 1650; pauseUntil = 0;
      target = flee.target;
      vx = flee.direction.x * 34; vy = flee.direction.y * 34;
      resume();
    };
    const frame = (stamp: number) => {
      raf = 0;
      if (modeRef.current === "disabled" || document.hidden) return;
      const dt = Math.min(.034, last ? (stamp - last) / 1000 : 1 / 60); last = stamp;
      const now = stamp, currentMode = reduceMotion || reducedBySettingRef.current ? "waiting" : now < scaredUntil ? "scared" : modeRef.current;
      if (currentMode !== lastMode) {
        if ((lastMode === "active" || lastMode === "thinking") && currentMode === "idle") completionUntil = now + 950;
        lastMode = currentMode;
        if (currentMode !== "waiting" && currentMode !== "scared") chooseTarget(now, currentMode === "active" || currentMode === "thinking" ? agentRef.current : "");
      }
      if ((currentMode === "active" || currentMode === "thinking") && agentRef.current !== lastAgent) { lastAgent = agentRef.current; chooseTarget(now, lastAgent); }
      if (now - lastObstacleRead > 1600) { obstacles = readObstacles(); surfaces = getSurfaceTargets(); lastObstacleRead = now; }
      const alert = currentMode === "alert";
      const justCompleted = !alert && currentMode === "idle" && now < completionUntil;
      let speedMax = currentMode === "scared" ? 220 : currentMode === "active" ? 88 : currentMode === "thinking" ? 24 : justCompleted ? 25 : 34;
      if (alert) speedMax = 12;
      const dx = target.x - x, dy = target.y - y, dist = Math.hypot(dx, dy);
      if (dist < 10 && now > pauseUntil) chooseTarget(now);
      const shouldMove = currentMode !== "waiting" && now > pauseUntil && dist > 8;
      const desiredHeading = shouldMove ? Math.atan2(dy, dx) : heading;
      const turnRate = currentMode === "scared" ? 7 : currentMode === "active" ? 4.2 : 2.6;
      if (shouldMove) heading = angleMix(heading, desiredHeading, 1 - Math.exp(-turnRate * dt));
      const desiredSpeed = shouldMove ? Math.min(speedMax, dist * 1.5) : 0;
      const desiredVx = Math.cos(heading) * desiredSpeed;
      const desiredVy = Math.sin(heading) * desiredSpeed;
      const response = shouldMove ? currentMode === "scared" ? 5.4 : currentMode === "active" ? 2.6 : 1.9 : 4.1;
      vx += (desiredVx - vx) * (1 - Math.exp(-response * dt)); vy += (desiredVy - vy) * (1 - Math.exp(-response * dt));
      const next = { x: x + vx * dt, y: y + vy * dt };
      if (!pointIsClear(next, obstacles) && shouldMove) { vx *= -.25; vy *= -.25; chooseTarget(now); }
      else { x = clamp(next.x, 36, width - 36); y = clamp(next.y, 36, height - 36); }
      const speed = Math.hypot(vx, vy);
      const stepLength = currentMode === "scared" ? 48 : currentMode === "active" ? 30 : 38;
      if (speed > 1.5) gaitPhase = gaitPhaseAfterDistance(gaitPhase, speed * dt, stepLength);
      ctx.clearRect(0, 0, width, height);
      // Tiny, restrained motion echo only while fast; no particles or persistent trails.
      if (speed > 58) { ctx.save(); ctx.globalAlpha = .12; ctx.translate(x - Math.cos(heading) * 8, y - Math.sin(heading) * 8); ctx.rotate(heading); ctx.fillStyle = "#ff39c8"; ctx.beginPath(); ctx.ellipse(0, 0, 4, 1.2, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      drawSpider(ctx, x, y, heading, gaitPhase, speed, currentMode, stamp / 1000);
      if (currentMode === "active" || currentMode === "scared") raf = requestAnimationFrame(frame);
      else if (currentMode !== "waiting") timer = window.setTimeout(() => { timer = 0; raf = requestAnimationFrame(frame); }, 32);
    };
    resume = () => { if (!raf && !timer && !reduceMotion && !reducedBySettingRef.current && !document.hidden && (modeRef.current !== "waiting" || performance.now() < scaredUntil) && modeRef.current !== "disabled") raf = requestAnimationFrame(frame); };
    wakeRef.current = resume;
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(document.documentElement);
    window.addEventListener("resize", resize, { passive: true }); document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    motionPreference?.addEventListener("change", onMotionPreference);
    chooseTarget(performance.now());
    if (modeRef.current === "waiting" || reduceMotion) { frame(performance.now()); } else resume();
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); wakeRef.current = () => {}; observer?.disconnect(); window.removeEventListener("resize", resize); document.removeEventListener("visibilitychange", onVisibility); document.removeEventListener("pointerdown", onPointerDown); motionPreference?.removeEventListener("change", onMotionPreference); };
  }, [mode === "disabled" || mode === "idle" || activeView !== "graph" || (mode === "waiting" && !approvalWait)]);

  useEffect(() => { if (mode !== "waiting" && mode !== "disabled") wakeRef.current(); }, [mode]);

  if (mode === "disabled" || mode === "idle" || activeView !== "graph" || (mode === "waiting" && !approvalWait)) return null;
  const aria = mode === "active" ? "Spider tracking active agent work" : mode === "thinking" ? "Spider tracking agent planning" : mode === "waiting" && approvalWait ? "Spider paused while an agent needs approval" : mode === "alert" ? "Spider alert: agent verification needs attention" : "Aroman activity spider";
  return <canvas ref={canvasRef} className="activity-spider" aria-label={t(aria)} role="img" />;
}
