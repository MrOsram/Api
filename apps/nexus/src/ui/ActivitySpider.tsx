import { useEffect, useRef } from "react";
import { useStore } from "../state/store";
import { useT } from "./kit";

type Mode = "idle" | "thinking" | "active" | "waiting" | "alert" | "scared" | "disabled";
type Point = { x: number; y: number };
type Leg = { side: -1 | 1; root: Point; index: number };
const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const angleMix = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
export function gaitPhaseAfterDistance(phase: number, distance: number, stepLength: number) {
  return (phase + Math.max(0, distance) / Math.max(1, stepLength) * TAU) % TAU;
}
export function legStepAtPhase(phase: number, stride: number, liftHeight: number) {
  const cycle = ((phase % TAU) + TAU) % TAU;
  if (cycle < Math.PI) return { offset: stride - (cycle / Math.PI) * stride * 2, lift: 0 };
  const swing = (cycle - Math.PI) / Math.PI;
  const eased = swing * swing * (3 - 2 * swing);
  return { offset: -stride + eased * stride * 2, lift: Math.sin(swing * Math.PI) * liftHeight };
}
const LEG_LAYOUT: Leg[] = ([-1, 1] as const).flatMap((side) => Array.from({ length: 4 }, (_, index) => ({ side, index, root: { x: 4.5 - index * 3, y: side * 2.8 } })));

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

function drawSpider(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, gait: number, speed: number, mode: Exclude<Mode, "disabled">, time: number) {
  const size = innerWidth >= 1280 ? 1.42 : innerWidth >= 768 ? 1.28 : 1.12;
  const color = mode === "alert" ? "#ff3c46" : mode === "scared" ? "#ff545c" : mode === "thinking" ? "#ff3447" : mode === "waiting" ? "#d5d5dc" : "#f7f7fa";
  const glow = mode === "alert" ? "rgba(255,40,55,.7)" : mode === "scared" ? "rgba(255,45,55,.62)" : "rgba(255,45,55,.32)";
  const pulse = .82 + .18 * Math.sin(time * (mode === "active" ? 9 : mode === "thinking" ? 5 : 2));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(size * 1.3, size * 1.3);
  ctx.translate(0, Math.sin(time * (mode === "active" ? 10 : mode === "thinking" ? 6 : 3)) * (mode === "active" ? .45 : .24));

  // White angular legs with a graphite bevel, echoing the supplied black/white/red emblem.
  for (const leg of LEG_LAYOUT) {
    const phaseOffset = (leg.index % 2 === 0 ? 0 : Math.PI) + (leg.side < 0 ? Math.PI : 0);
    const phase = gait + phaseOffset + leg.index * .08;
    const stride = speed > 2 ? mode === "scared" ? 13.5 : 8.2 : 0;
    const step = legStepAtPhase(phase, stride, 4.5);
    const shapes = [
      { knee: [leg.root.x + 5, leg.side * 7], elbow: [leg.root.x + 15, leg.side * 14], foot: [22 + step.offset, leg.side * 27 - leg.side * step.lift] },
      { knee: [leg.root.x + 10, leg.side * 5], elbow: [leg.root.x + 22, leg.side * 10], foot: [25 + step.offset, leg.side * 19 - leg.side * step.lift] },
      { knee: [leg.root.x - 11, leg.side * 5], elbow: [leg.root.x - 22, leg.side * 10], foot: [-25 + step.offset, leg.side * 19 - leg.side * step.lift] },
      { knee: [leg.root.x - 8, leg.side * 10], elbow: [leg.root.x - 21, leg.side * 20], foot: [-21 + step.offset, leg.side * 30 - leg.side * step.lift] },
    ][leg.index];
    const points = [leg.root, { x: shapes.knee[0], y: shapes.knee[1] }, { x: shapes.elbow[0], y: shapes.elbow[1] }, { x: shapes.foot[0], y: shapes.foot[1] }];
    ctx.globalAlpha = mode === "idle" ? .84 : .98;
    ctx.lineCap = "butt"; ctx.lineJoin = "miter";
    ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.strokeStyle = "#4c4c53"; ctx.lineWidth = 4.1; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 2.45; ctx.shadowColor = glow; ctx.shadowBlur = 4.5 * pulse; ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.72)"; ctx.lineWidth = .55; ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(points[0].x - .2, points[0].y - leg.side * .55); ctx.lineTo(points[1].x, points[1].y - leg.side * .55); ctx.stroke();
    for (const p of [points[1], points[2]]) {
      ctx.fillStyle = "#d8d8de"; ctx.beginPath(); ctx.moveTo(p.x, p.y - 1.7); ctx.lineTo(p.x + 1.6, p.y); ctx.lineTo(p.x, p.y + 1.7); ctx.lineTo(p.x - 1.6, p.y); ctx.closePath(); ctx.fill();
    }
    if (step.lift > .25) {
      ctx.globalAlpha *= .4; ctx.strokeStyle = "#ff3d49"; ctx.lineWidth = .65;
      ctx.beginPath(); ctx.moveTo(points[3].x - 1.4, points[3].y + leg.side * 2); ctx.lineTo(points[3].x + 1.4, points[3].y + leg.side * 2); ctx.stroke();
    }
  }

  // Long, sharp-edged abdomen plate: black enamel, silver rim, restrained seams.
  ctx.save(); ctx.shadowColor = glow; ctx.shadowBlur = 8 * pulse;
  ctx.beginPath();
  ctx.moveTo(8, 0); ctx.lineTo(3, -5); ctx.lineTo(-2, -9); ctx.lineTo(-8, -17); ctx.lineTo(-13, -11); ctx.lineTo(-17, -4); ctx.lineTo(-18, 0);
  ctx.lineTo(-17, 4); ctx.lineTo(-13, 11); ctx.lineTo(-8, 17); ctx.lineTo(-2, 9); ctx.lineTo(3, 5); ctx.closePath();
  ctx.fillStyle = "#030304"; ctx.fill(); ctx.strokeStyle = "#f4f4f7"; ctx.lineWidth = 1.25; ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = "#77777e"; ctx.lineWidth = .6;
  for (const seam of [-11, -7, -3]) { ctx.beginPath(); ctx.moveTo(seam, -9); ctx.lineTo(seam + 1, 0); ctx.lineTo(seam, 9); ctx.stroke(); }
  ctx.restore();

  // Compact angular head and unmistakable paired red eyes.
  ctx.save(); ctx.shadowColor = glow; ctx.shadowBlur = 7 * pulse;
  ctx.beginPath(); ctx.moveTo(8, -6); ctx.lineTo(12, -3); ctx.lineTo(14, 0); ctx.lineTo(12, 3); ctx.lineTo(8, 6); ctx.lineTo(3, 4); ctx.lineTo(1, 0); ctx.lineTo(3, -4); ctx.closePath();
  ctx.fillStyle = "#020203"; ctx.fill(); ctx.strokeStyle = "#f8f8fa"; ctx.lineWidth = 1.05; ctx.stroke();
  ctx.fillStyle = "#ff071d"; ctx.shadowColor = "#ff001b"; ctx.shadowBlur = 9 * pulse;
  ctx.beginPath(); ctx.moveTo(9.5, -.8); ctx.lineTo(4, -3.2); ctx.lineTo(6.2, .1); ctx.lineTo(10.2, 1.5); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(9.5, .8); ctx.lineTo(4, 3.2); ctx.lineTo(6.2, -.1); ctx.lineTo(10.2, -1.5); ctx.closePath(); ctx.fill();
  ctx.restore();

  // Paired pale fangs finish the sharp, graphic head silhouette.
  ctx.strokeStyle = "#f3f3f6"; ctx.lineWidth = 1.05; ctx.lineCap = "square"; ctx.shadowColor = glow; ctx.shadowBlur = 3;
  ctx.beginPath(); ctx.moveTo(11, -3.2); ctx.lineTo(15, -6); ctx.lineTo(14, -2.6); ctx.moveTo(11, 3.2); ctx.lineTo(15, 6); ctx.lineTo(14, 2.6); ctx.stroke();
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
  const modeRef = useRef<Mode>(mode);
  const agentRef = useRef(preferredAgent || "");
  const reducedBySettingRef = useRef(reducedBySetting);
  const wakeRef = useRef<() => void>(() => {});
  modeRef.current = mode;
  agentRef.current = preferredAgent || "";
  reducedBySettingRef.current = reducedBySetting;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode === "disabled") return;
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
  }, [mode === "disabled"]);

  useEffect(() => { if (mode !== "waiting" && mode !== "disabled") wakeRef.current(); }, [mode]);

  if (mode === "disabled") return null;
  const aria = mode === "active" ? "Spider tracking active agent work" : mode === "thinking" ? "Spider tracking agent planning" : mode === "waiting" && approvalWait ? "Spider paused while an agent needs approval" : mode === "alert" ? "Spider alert: agent verification needs attention" : "Aroman activity spider";
  return <canvas ref={canvasRef} className="activity-spider" aria-label={t(aria)} role="img" />;
}
