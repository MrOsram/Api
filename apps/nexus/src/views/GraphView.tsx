import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EdgeType, Graph, GraphEdge, Run } from "../core/types";
import { toast, uid, useStore } from "../state/store";
import { cancelRun, createAgent, duplicateAgent, graphOf, removeNodes, saveGraph, startRun } from "../state/actions";
import { buildPlan, edgeColor, edgeLabel, reachable, topoLayers, validateGraph } from "../core/graph";
import { Badge, Btn, Empty, Field, Icon, IconBtn, Input, Select, Tabs, Textarea, useT, useTP } from "../ui/kit";
import { RunTimeline } from "../ui/RightPanel";
import { Markdown } from "../ui/Markdown";
import { cn } from "../utils/cn";

const NW = 188, NH = 58;
const TYPES = Object.keys(edgeLabel) as EdgeType[];
const STATUS_RING: Record<string, string> = { completed: "#22c55e", failed: "#ef4444", running: "#8b5cf6", planning: "#8b5cf6", tool: "#38bdf8", waiting_approval: "#f59e0b", queued: "#64748b", skipped: "#475569", cancelled: "#475569" };

export function GraphView() {
  const t = useT();
  const tp = useTP();
  const pid = useStore((s) => s.settings.activeProjectId);
  const storeGraph = useStore((s) => s.graphs[pid]);
  const agentsAll = useStore((s) => s.agents), runs = useStore((s) => s.runs), busy = useStore((s) => s.busy);
  const graph = useMemo(() => storeGraph ?? graphOf(pid), [storeGraph, pid]);
  const agents = useMemo(() => Object.fromEntries(Object.values(agentsAll).filter((a) => a.projectId === pid).map((a) => [a.id, a])), [agentsAll, pid]);
  const run: Run | undefined = useMemo(() => Object.values(runs).filter((r) => r.projectId === pid).sort((a, b) => b.startedAt - a.startedAt)[0], [runs, pid]);
  const running = run ? !!busy["run:" + run.id] : false;

  const [view, setView] = useState({ x: 40, y: 40, k: 1 });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [selEdge, setSelEdge] = useState<string>("");
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [conn, setConn] = useState<{ from: string; x: number; y: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [edgeType, setEdgeType] = useState<EdgeType>("sequential");
  const [q, setQ] = useState(""), [role, setRole] = useState(""), [objective, setObjective] = useState(""), [pane, setPane] = useState<"canvas" | "agents" | "run">("canvas");
  const [size, setSize] = useState({ w: 800, h: 600 });
  const wrap = useRef<HTMLDivElement>(null);
  const undo = useRef<Graph[]>([]), redo = useRef<Graph[]>([]);
  const [, bump] = useState(0);
  const gRef = useRef(graph); gRef.current = graph;
  const viewRef = useRef(view); viewRef.current = view;

  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight }); return () => ro.disconnect(); }, [pane]);
  useEffect(() => { undo.current = []; redo.current = []; setSel(new Set()); setSelEdge(""); bump((n) => n + 1); }, [pid]);

  const commit = useCallback((next: Graph) => { undo.current.push(gRef.current); if (undo.current.length > 80) undo.current.shift(); redo.current = []; saveGraph(next); bump((n) => n + 1); }, []);
  const doUndo = () => { const p = undo.current.pop(); if (p) { redo.current.push(gRef.current); saveGraph(p); bump((n) => n + 1); } };
  const doRedo = () => { const p = redo.current.pop(); if (p) { undo.current.push(gRef.current); saveGraph(p); bump((n) => n + 1); } };

  // collapsed groups -> pill positions
  const hidden = useMemo(() => { const m = new Map<string, string>(); graph.groups.filter((g) => g.collapsed).forEach((g) => g.members.forEach((id) => m.set(id, g.id))); return m; }, [graph.groups]);
  const basePos = useCallback((id: string) => {
    const n = graph.nodes[id]; if (!n) return { x: 0, y: 0 };
    return sel.has(id) && drag ? { x: n.x + drag.dx, y: n.y + drag.dy } : n;
  }, [graph.nodes, sel, drag]);
  const groupBox = useCallback((gid: string) => {
    const g = graph.groups.find((x) => x.id === gid)!;
    const ps = g.members.filter((m) => graph.nodes[m]).map(basePos);
    if (!ps.length) return null;
    const x0 = Math.min(...ps.map((p) => p.x)) - 18, y0 = Math.min(...ps.map((p) => p.y)) - 34, x1 = Math.max(...ps.map((p) => p.x)) + NW + 18, y1 = Math.max(...ps.map((p) => p.y)) + NH + 18;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }, [graph, basePos]);
  const posOf = useCallback((id: string) => { const gid = hidden.get(id); if (gid) { const b = groupBox(gid); if (b) return { x: b.x, y: b.y + 8 }; } return basePos(id); }, [hidden, groupBox, basePos]);

  const toWorld = (cx: number, cy: number) => { const r = wrap.current!.getBoundingClientRect(); const v = viewRef.current; return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k }; };
  const nodeIds = Object.keys(graph.nodes);
  const inView = (p: { x: number; y: number }) => { const x = p.x * view.k + view.x, y = p.y * view.k + view.y; return x > -NW * view.k - 40 && y > -NH * view.k - 40 && x < size.w + 40 && y < size.h + 40; };
  const match = (id: string) => { const a = agents[id]; if (!a) return false; return (!q || (a.name + a.role).toLowerCase().includes(q.toLowerCase())) && (!role || a.role === role || a.category === role); };
  const filtering = !!q || !!role;
  const taskStatus = useMemo(() => { const m: Record<string, string> = {}; if (run) Object.values(run.tasks).forEach((tk) => { if (tk.phase === "main" || !m[tk.agentId]) m[tk.agentId] = tk.status; }); return m; }, [run]);
  const roles = useMemo(() => [...new Set(Object.values(agents).flatMap((a) => [a.category, a.role]).filter(Boolean))], [agents]);
  const validation = useMemo(() => validateGraph(graph, agents), [graph, agents]);
  const offGraph = useMemo(() => Object.values(agents).filter((a) => !graph.nodes[a.id]).sort((a, b) => a.name.localeCompare(b.name)), [agents, graph.nodes]);

  const fit = useCallback(() => {
    const ids = Object.keys(gRef.current.nodes); if (!ids.length) return setView({ x: 40, y: 40, k: 1 });
    const xs = ids.map((i) => gRef.current.nodes[i]);
    const x0 = Math.min(...xs.map((n) => n.x)), y0 = Math.min(...xs.map((n) => n.y)), x1 = Math.max(...xs.map((n) => n.x)) + NW, y1 = Math.max(...xs.map((n) => n.y)) + NH;
    const k = Math.min(1.2, Math.max(0.1, Math.min((size.w - 80) / (x1 - x0), (size.h - 80) / (y1 - y0))));
    setView({ k, x: (size.w - (x1 - x0) * k) / 2 - x0 * k, y: (size.h - (y1 - y0) * k) / 2 - y0 * k });
  }, [size]);

  const addNodes = (ids: string[]) => {
    const nodes = { ...graph.nodes };
    const c = toWorld((wrap.current?.getBoundingClientRect().left ?? 0) + size.w / 2, (wrap.current?.getBoundingClientRect().top ?? 0) + size.h / 2);
    const start = Object.keys(nodes).length;
    ids.forEach((id, i) => { const col = (start + i) % 6, row = Math.floor((start + i) / 6); nodes[id] = ids.length === 1 ? { x: c.x - NW / 2 + (start % 5) * 12, y: c.y - NH / 2 + (start % 5) * 12 } : { x: col * (NW + 50), y: row * (NH + 40) }; });
    commit({ ...graph, nodes });
    if (ids.length > 1) setTimeout(fit, 50);
  };
  const addEdge = (from: string, to: string, type = edgeType) => {
    if (from === to) return;
    if (graph.edges.some((e) => e.from === from && e.to === to && e.type === type)) return toast("That connection already exists", "error");
    if (type !== "feedback") {
      const adj = new Map<string, string[]>(); graph.edges.filter((e) => e.type !== "feedback").forEach((e) => (adj.get(e.from) ?? adj.set(e.from, []).get(e.from)!).push(e.to));
      if (reachable(adj, to, from)) return toast("That would create a cycle. Use a Feedback edge for loops.", "error");
    }
    const e: GraphEdge = { id: uid(), from, to, type, condition: type === "conditional" ? "" : undefined };
    commit({ ...graph, edges: [...graph.edges, e] }); setSelEdge(e.id);
  };
  const deleteSelection = () => {
    if (selEdge) { commit({ ...graph, edges: graph.edges.filter((e) => e.id !== selEdge) }); setSelEdge(""); return; }
    if (sel.size) { commit(removeNodes(graph, [...sel])); setSel(new Set()); }
  };
  const autoLayout = () => {
    const layers = topoLayers(buildPlan(graph).filter((t) => t.phase === "main"));
    const nodes = { ...graph.nodes }; const placed = new Set<string>();
    layers.forEach((l, i) => l.forEach((id, j) => { nodes[id] = { x: i * (NW + 90), y: j * (NH + 36) }; placed.add(id); }));
    Object.keys(nodes).filter((id) => !placed.has(id)).forEach((id, j) => (nodes[id] = { x: 0, y: (layers[0]?.length ?? 0) * (NH + 36) + j * (NH + 36) }));
    commit({ ...graph, nodes }); setTimeout(fit, 50);
  };
  const duplicate = () => {
    const map = new Map<string, string>(); const nodes = { ...graph.nodes };
    [...sel].forEach((id) => { const n = duplicateAgent(id); map.set(id, n); nodes[n] = { x: graph.nodes[id].x + 36, y: graph.nodes[id].y + 36 }; });
    const edges = [...graph.edges, ...graph.edges.filter((e) => map.has(e.from) && map.has(e.to)).map((e) => ({ ...e, id: uid(), from: map.get(e.from)!, to: map.get(e.to)! }))];
    commit({ ...graph, nodes, edges }); setSel(new Set(map.values()));
  };
  const subAgent = () => {
    const id = [...sel][0], parent = agents[id]; if (!parent) return;
    const n = createAgent(pid, { name: `${parent.name} · worker`, avatar: parent.avatar, color: parent.color, role: "Worker", category: parent.category, modelKey: parent.modelKey, tools: parent.tools, systemPrompt: "" });
    const p = graph.nodes[id];
    commit({ ...graph, nodes: { ...graph.nodes, [n]: { x: p.x + NW + 80, y: p.y + (graph.edges.filter((e) => e.from === id).length) * (NH + 24) } }, edges: [...graph.edges, { id: uid(), from: id, to: n, type: "supervisor" }] });
  };
  const group = () => {
    if (sel.size < 2) return;
    const members = [...sel];
    const groups = graph.groups.map((g) => ({ ...g, members: g.members.filter((m) => !sel.has(m)) })).filter((g) => g.members.length);
    groups.push({ id: uid(), name: `Group ${groups.length + 1}`, color: ["#8b5cf6", "#38bdf8", "#22c55e", "#f59e0b", "#f472b6"][groups.length % 5], collapsed: false, members });
    commit({ ...graph, groups });
  };

  // ---- pointer interactions ----
  const onBgDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-node],[data-port],[data-gh],button,input,select")) return;
    wrap.current?.focus();
    if (e.shiftKey) {
      const s = toWorld(e.clientX, e.clientY); setMarquee({ x0: s.x, y0: s.y, x1: s.x, y1: s.y });
      const mv = (ev: PointerEvent) => { const w = toWorld(ev.clientX, ev.clientY); setMarquee((m) => m && { ...m, x1: w.x, y1: w.y }); };
      const up = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up);
        const w = toWorld(ev.clientX, ev.clientY); const x0 = Math.min(s.x, w.x), x1 = Math.max(s.x, w.x), y0 = Math.min(s.y, w.y), y1 = Math.max(s.y, w.y);
        const picked = Object.entries(gRef.current.nodes).filter(([id, n]) => !hidden.has(id) && n.x + NW > x0 && n.x < x1 && n.y + NH > y0 && n.y < y1).map(([id]) => id);
        setSel((prev) => new Set([...prev, ...picked])); setMarquee(null);
      };
      window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); return;
    }
    setSel(new Set()); setSelEdge("");
    let lx = e.clientX, ly = e.clientY;
    const mv = (ev: PointerEvent) => { setView((v) => ({ ...v, x: v.x + ev.clientX - lx, y: v.y + ev.clientY - ly })); lx = ev.clientX; ly = ev.clientY; };
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };
  /* Touch: two-finger pinch zooms about the midpoint. React's synthetic layer
     tracks one pointer, so this is attached natively on the canvas element. */
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    let d0 = 0, k0 = 1, mx = 0, my = 0, vx = 0, vy = 0;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const r = el.getBoundingClientRect();
      d0 = dist(e.touches); k0 = viewRef.current.k; vx = viewRef.current.x; vy = viewRef.current.y;
      mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
      my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
    };
    const move = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      const k = Math.min(2, Math.max(0.08, k0 * (dist(e.touches) / d0)));
      setView({ k, x: mx - ((mx - vx) / k0) * k, y: my - ((my - vy) / k0) * k });
    };
    const end = () => { d0 = 0; };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end, { passive: true });
    el.addEventListener("touchcancel", end, { passive: true });
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [pane]);

  const onWheel = (e: React.WheelEvent) => {
    const r = wrap.current!.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    setView((v) => { const k = Math.min(2, Math.max(0.08, v.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k }; });
  };
  const nodeDown = (e: React.PointerEvent, id: string) => {
    e.stopPropagation();
    let cur = sel;
    if (e.shiftKey) { cur = new Set(sel); cur.has(id) ? cur.delete(id) : cur.add(id); setSel(cur); setSelEdge(""); return; }
    if (!sel.has(id)) { cur = new Set([id]); setSel(cur); setSelEdge(""); }
    const s = toWorld(e.clientX, e.clientY); let moved = false;
    const mv = (ev: PointerEvent) => { const w = toWorld(ev.clientX, ev.clientY); const dx = w.x - s.x, dy = w.y - s.y; if (Math.abs(dx) + Math.abs(dy) > 2) moved = true; setDrag({ dx, dy }); };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up);
      const w = toWorld(ev.clientX, ev.clientY); const dx = w.x - s.x, dy = w.y - s.y; setDrag(null);
      if (moved) { const nodes = { ...gRef.current.nodes }; cur.forEach((i) => { if (nodes[i]) nodes[i] = { x: Math.round((nodes[i].x + dx) / 4) * 4, y: Math.round((nodes[i].y + dy) / 4) * 4 }; }); commit({ ...gRef.current, nodes }); }
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };
  const portDown = (e: React.PointerEvent, from: string) => {
    e.stopPropagation(); e.preventDefault();
    const w0 = toWorld(e.clientX, e.clientY); setConn({ from, x: w0.x, y: w0.y });
    const mv = (ev: PointerEvent) => { const w = toWorld(ev.clientX, ev.clientY); setConn({ from, x: w.x, y: w.y }); };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); setConn(null);
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-node]") as HTMLElement | null;
      if (el?.dataset.node) addEdge(from, el.dataset.node);
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };

  const edgePath = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, dx = Math.max(40, Math.abs(x2 - x1) / 2);
    return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  };
  const selEdgeObj = graph.edges.find((e) => e.id === selEdge);
  const start = () => {
    if (!objective.trim()) return toast("Describe the objective first", "error");
    if (validation.errors.length) return toast(validation.errors[0], "error");
    startRun(pid, objective.trim()); setPane("run");
  };
  const mini = useMemo(() => {
    const ids = Object.keys(graph.nodes); if (!ids.length) return null;
    const xs = ids.map((i) => graph.nodes[i]); const x0 = Math.min(...xs.map((n) => n.x)) - 40, y0 = Math.min(...xs.map((n) => n.y)) - 40, x1 = Math.max(...xs.map((n) => n.x)) + NW + 40, y1 = Math.max(...xs.map((n) => n.y)) + NH + 40;
    return { x0, y0, w: x1 - x0, h: y1 - y0 };
  }, [graph.nodes]);

  const palette = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 border-b border-line p-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">{tp("Agents not on canvas ({count})", { count: offGraph.length })}</div>
        {offGraph.length > 0 && <Btn s="sm" className="w-full" icon="plus" onClick={() => addNodes(offGraph.map((a) => a.id))}>{t("Add all to canvas")}</Btn>}
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {Object.keys(agents).length === 0 && <div className="p-3 text-center text-xs text-muted">{t("Create agents first (Agents → Templates).")}</div>}
        {offGraph.slice(0, 300).map((a) => <button key={a.id} onClick={() => { addNodes([a.id]); setPane("canvas"); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm hover:bg-panel2"><span>{a.avatar}</span><span className="min-w-0 flex-1 truncate">{a.name}</span><Icon n="plus" className="size-3.5 text-muted" /></button>)}
      </div>
    </div>
  );

  const inspector = (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="space-y-3 border-b border-line p-3">
        <Field label={t("Objective for the team")}><Textarea rows={3} value={objective} onChange={(e) => setObjective(e.target.value)} placeholder={t("What should the agents accomplish together?")} dir="auto" /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("Max parallel")}><Input type="number" min={1} max={20} value={graph.maxParallel} onChange={(e) => commit({ ...graph, maxParallel: Math.max(1, Number(e.target.value)) })} /></Field>
          <Field label={t("Max feedback loops")}><Input type="number" min={0} max={10} value={graph.maxLoops} onChange={(e) => commit({ ...graph, maxLoops: Math.max(0, Number(e.target.value)) })} /></Field>
        </div>
        <div className="flex gap-2">{running ? <Btn v="danger" className="flex-1" icon="stop" onClick={() => run && cancelRun(run.id)}>{t("Cancel run")}</Btn> : <Btn v="primary" className="flex-1" icon="play" onClick={start}>{t("Run graph")}</Btn>}</div>
        {(validation.errors.length > 0 || validation.warnings.length > 0) && (
          <div className="space-y-1 text-xs">{validation.errors.map((x, i) => <div key={i} className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1 text-red-300">✕ {x}</div>)}{validation.warnings.slice(0, 5).map((x, i) => <div key={i} className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-200">! {x}</div>)}</div>
        )}
      </div>
      {selEdgeObj && (
        <div className="space-y-2 border-b border-line p-3"><div className="text-xs font-semibold uppercase text-muted">{t("Connection")}</div>
          <div className="text-sm">{agents[selEdgeObj.from]?.name} → {agents[selEdgeObj.to]?.name}</div>
          <Select value={selEdgeObj.type} onChange={(e) => commit({ ...graph, edges: graph.edges.map((x) => (x.id === selEdgeObj.id ? { ...x, type: e.target.value as EdgeType } : x)) })}>{TYPES.map((x) => <option key={x} value={x}>{edgeLabel[x]}</option>)}</Select>
          {(selEdgeObj.type === "conditional" || selEdgeObj.type === "feedback") && <Input placeholder={t("Condition keyword (matches decision/summary)")} value={selEdgeObj.condition ?? ""} onChange={(e) => commit({ ...graph, edges: graph.edges.map((x) => (x.id === selEdgeObj.id ? { ...x, condition: e.target.value } : x)) })} />}
          <Btn s="sm" v="danger" icon="trash" onClick={deleteSelection}>{t("Remove connection")}</Btn></div>
      )}
      <div className="space-y-3 p-3">
        {run ? <RunTimeline run={run} /> : <p className="py-6 text-center text-xs text-muted">{t("Run history appears here: per-agent status, model, tokens, tool calls and approvals. Failed runs can be resumed.")}</p>}
        {run?.finalText && <div className="rounded-xl border border-line bg-bg/50 p-3"><div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase text-muted">{t("Final result")}<IconBtn n="copy" label={t("Copy result")} className="size-6" onClick={() => void navigator.clipboard?.writeText(run.finalText!)} /></div><Markdown text={run.finalText} /></div>}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 max-sm:gap-1.5 max-sm:px-2">
        <div className="lg:hidden"><Tabs value={pane} onChange={setPane} items={[{ id: "canvas", label: t("Canvas") }, { id: "agents", label: t("Agents") }, { id: "run", label: t("Run") }]} /></div>
        <Select aria-label={t("New connection type")} value={edgeType} onChange={(e) => setEdgeType(e.target.value as EdgeType)} className="h-8 w-full text-xs sm:w-44">{TYPES.map((x) => <option key={x} value={x}>↳ {t(edgeLabel[x])}</option>)}</Select>
        <span className="size-2.5 rounded-full" style={{ background: edgeColor[edgeType] }} />
        <IconBtn n="undo" label={t("Undo (Ctrl+Z)")} onClick={doUndo} disabled={!undo.current.length} /><IconBtn n="redo" label={t("Redo")} onClick={doRedo} disabled={!redo.current.length} />
        <IconBtn n="group" label={t("Group selected")} onClick={group} disabled={sel.size < 2} /><IconBtn n="copy" label={t("Duplicate selected")} onClick={duplicate} disabled={!sel.size} />
        <IconBtn n="bot" label={t("Add sub-agent to selected")} onClick={subAgent} disabled={sel.size !== 1} /><IconBtn n="trash" label={t("Delete selected")} onClick={deleteSelection} disabled={!sel.size && !selEdge} />
        <Btn s="sm" v="ghost" onClick={autoLayout}>{t("Auto-layout")}</Btn><Btn s="sm" v="ghost" onClick={fit}>{t("Fit")}</Btn>
        <div className="ms-auto flex w-full flex-wrap items-center gap-2 sm:w-auto"><Input placeholder={t("Find node…")} value={q} onChange={(e) => setQ(e.target.value)} className="h-8 min-w-0 flex-1 basis-32 text-xs sm:w-36 sm:flex-none sm:basis-auto" aria-label={t("Find node")} />
          <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label={t("Filter by role")} className="h-8 w-28 shrink-0 text-xs sm:w-32"><option value="">{t("All roles")}</option>{roles.map((r) => <option key={r}>{r}</option>)}</Select>
          <Badge>{tp("{nodes} nodes · {links} links", { nodes: nodeIds.length, links: graph.edges.length })}</Badge></div>
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className={cn("w-60 shrink-0 border-e border-line", pane === "agents" ? "block w-full lg:w-60" : "hidden lg:block")}>{palette}</aside>
        <div className={cn("relative min-w-0 flex-1", pane === "canvas" ? "block" : "hidden lg:block")}>
          <div ref={wrap} tabIndex={0} dir="ltr" role="application" aria-label={t("Agent graph canvas. Drag nodes, connect ports, Delete removes selection.")}
            onPointerDown={onBgDown} onWheel={onWheel}
            onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelection(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); setSel(new Set(nodeIds)); } }}
            className="absolute inset-0 touch-none overflow-hidden bg-bg outline-none" style={{ backgroundImage: "radial-gradient(var(--line) 1px, transparent 1px)", backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}>
            {nodeIds.length === 0 && <div className="pointer-events-none absolute inset-0 grid place-items-center"><Empty icon="graph" title={t("Your agent canvas is empty")} hint={t("Add agents from the left list, then drag from a node's right port to another node to connect them.")} /></div>}
            <div style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.k})`, transformOrigin: "0 0" }} className="absolute start-0 top-0">
              <svg className="pointer-events-none absolute overflow-visible" width="1" height="1">
                <defs>{TYPES.map((x) => <marker key={x} id={"ar-" + x} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill={edgeColor[x]} /></marker>)}</defs>
                {graph.groups.map((g) => { const b = groupBox(g.id); if (!b) return null; return <g key={g.id}><rect x={b.x} y={g.collapsed ? b.y : b.y} width={g.collapsed ? NW : b.w} height={g.collapsed ? NH : b.h} rx={14} fill={g.color + (g.collapsed ? "30" : "12")} stroke={g.color} strokeOpacity={0.6} strokeDasharray={g.collapsed ? "0" : "6 4"} /></g>; })}
                {graph.edges.map((e) => {
                  if (!graph.nodes[e.from] || !graph.nodes[e.to]) return null;
                  const hf = hidden.get(e.from), ht = hidden.get(e.to); if (hf && hf === ht) return null;
                  const a = posOf(e.from), b = posOf(e.to); if (!inView(a) && !inView(b)) return null;
                  const sel1 = e.id === selEdge, dim = filtering && !(match(e.from) || match(e.to));
                  const mx = (a.x + NW + b.x) / 2, my = (a.y + b.y) / 2 + NH / 2;
                  return (
                    <g key={e.id} opacity={dim ? 0.15 : 1}>
                      <path d={edgePath(a, b)} fill="none" stroke={edgeColor[e.type]} strokeWidth={sel1 ? 3 : 1.7} strokeDasharray={e.type === "feedback" || e.type === "conditional" ? "6 4" : e.type === "parallel" ? "2 3" : undefined} markerEnd={`url(#ar-${e.type})`} />
                      <path d={edgePath(a, b)} fill="none" stroke="transparent" strokeWidth={14} className="pointer-events-auto cursor-pointer" onPointerDown={(ev) => { ev.stopPropagation(); setSelEdge(e.id); setSel(new Set()); }} />
                      {view.k > 0.55 && <text x={mx} y={my - 5} fontSize={10} textAnchor="middle" fill={edgeColor[e.type]} className="select-none">{t(edgeLabel[e.type])}{e.condition ? `: ${e.condition}` : ""}</text>}
                    </g>
                  );
                })}
                {conn && graph.nodes[conn.from] && <path d={edgePath(posOf(conn.from), { x: conn.x, y: conn.y - NH / 2 })} fill="none" stroke={edgeColor[edgeType]} strokeWidth={2} strokeDasharray="4 4" />}
                {marquee && <rect x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)} width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)} fill="var(--accent)" fillOpacity={0.12} stroke="var(--accent)" />}
              </svg>
              {graph.groups.map((g) => { const b = groupBox(g.id); if (!b) return null; return (
                <div key={g.id} data-gh style={{ left: b.x + 8, top: b.y + (g.collapsed ? 6 : 6) }} className="absolute flex items-center gap-1.5 text-xs font-medium" >
                  <button aria-label={g.collapsed ? t("Expand group") : t("Collapse group")} className="grid size-5 place-items-center rounded bg-panel2/80 hover:bg-line" onClick={() => commit({ ...graph, groups: graph.groups.map((x) => (x.id === g.id ? { ...x, collapsed: !x.collapsed } : x)) })}><Icon n={g.collapsed ? "right" : "down"} className="size-3" /></button>
                  <input aria-label={t("Group name")} value={g.name} onChange={(e) => saveGraph({ ...graph, groups: graph.groups.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)) })} className="w-28 rounded bg-transparent px-1 outline-none focus:bg-panel2" style={{ color: g.color }} />
                  {g.collapsed ? <span className="text-muted">{g.members.length} {t("agents")}</span> : <button aria-label={t("Ungroup")} className="text-muted hover:text-red-400" onClick={() => commit({ ...graph, groups: graph.groups.filter((x) => x.id !== g.id) })}>✕</button>}
                </div>); })}
              {nodeIds.map((id) => {
                const a = agents[id]; if (!a || hidden.has(id)) return null;
                const p = basePos(id); if (!inView(p)) return null;
                const st = taskStatus[id], on = sel.has(id), dim = filtering && !match(id), hit = filtering && match(id);
                return (
                  <div key={id} data-node={id} onPointerDown={(e) => nodeDown(e, id)} style={{ left: p.x, top: p.y, width: NW, height: NH, borderColor: on ? "var(--accent)" : st ? STATUS_RING[st] : undefined, opacity: dim ? 0.25 : 1 }}
                    className={cn("absolute flex cursor-grab select-none items-center gap-2 rounded-xl border bg-panel px-2.5 shadow-md transition-shadow active:cursor-grabbing", on ? "shadow-accent/30 ring-2 ring-accent/40" : "border-line", hit && "ring-2 ring-amber-400/60", (st === "running" || st === "planning") && "shimmer")}>
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg text-base" style={{ background: a.color + "30" }}>{a.avatar}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium leading-tight">{a.name}</span><span className="block truncate text-[10.5px] text-muted">{st ? st.replace("_", " ") : a.role || a.category}</span></span>
                    <span data-port style={{ insetInlineStart: -6 }} className="absolute top-1/2 size-3 -translate-y-1/2 rounded-full border-2 border-bg bg-muted" />
                    <span data-port onPointerDown={(e) => portDown(e, id)} title={t("Drag to connect")} style={{ insetInlineEnd: -7 }} className="absolute top-1/2 size-3.5 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-bg bg-accent transition hover:scale-150" />
                  </div>
                );
              })}
            </div>
            {mini && (
              <svg className="absolute bottom-3 end-3 hidden rounded-lg border border-line bg-panel/90 shadow-lg sm:block" width={170} height={116} viewBox={`${mini.x0} ${mini.y0} ${mini.w} ${mini.h}`} preserveAspectRatio="xMidYMid meet" aria-label={t("Minimap")}
                onPointerDown={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); const sc = Math.max(mini.w / r.width, mini.h / r.height); const wx = mini.x0 + (e.clientX - r.left - (r.width - mini.w / sc) / 2) * sc, wy = mini.y0 + (e.clientY - r.top - (r.height - mini.h / sc) / 2) * sc; setView((v) => ({ ...v, x: size.w / 2 - wx * v.k, y: size.h / 2 - wy * v.k })); }}>
                {nodeIds.map((id) => <rect key={id} x={graph.nodes[id].x} y={graph.nodes[id].y} width={NW} height={NH} rx={8} fill={sel.has(id) ? "var(--accent)" : agents[id]?.color ?? "#888"} opacity={0.8} />)}
                <rect x={-view.x / view.k} y={-view.y / view.k} width={size.w / view.k} height={size.h / view.k} fill="none" stroke="var(--accent)" strokeWidth={Math.max(mini.w, mini.h) / 90} />
              </svg>
            )}
            <div className="absolute bottom-3 start-3 flex items-center gap-1 rounded-lg border border-line bg-panel/90 p-1 max-sm:gap-0.5">
              <IconBtn n="minus" label={t("Zoom out")} onClick={() => setView((v) => ({ ...v, k: Math.max(0.08, v.k / 1.2) }))} /><span className="w-10 text-center text-[11px] text-muted">{Math.round(view.k * 100)}%</span><IconBtn n="plus" label={t("Zoom in")} onClick={() => setView((v) => ({ ...v, k: Math.min(2, v.k * 1.2) }))} />
            </div>
          </div>
        </div>
        <aside className={cn("w-80 shrink-0 border-s border-line bg-panel", pane === "run" ? "block w-full lg:w-80" : "hidden lg:block")}>{inspector}</aside>
      </div>
    </div>
  );
}
