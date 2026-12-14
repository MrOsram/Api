import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import type { GraphEdge, NodeStatus } from '../lib/types';
import { EDGE_KINDS, runGraph, validateGraph } from '../lib/graph';
import { cx, Btn, Chip, Icon, ICONS, Label, Panel, Select, Modal, Tabs } from './primitives';
import { fmtTokens, costOf } from '../lib/tokens';

const STATUS_TONE: Record<NodeStatus, string> = {
  idle: 'border-rule bg-panel text-inks', queued: 'border-rule bg-panel2 text-inks',
  planning: 'border-blue bg-blue text-white', running: 'border-signal bg-signal text-white',
  tool: 'border-warn bg-warn text-white', approval: 'border-warn bg-warn text-white',
  completed: 'border-ok bg-ok text-white', failed: 'border-signal bg-signal text-white',
  cancelled: 'border-rule bg-panel2 text-inkf', skipped: 'border-rule bg-panel2 text-inkf',
};

const W = 176, H = 74;

export default function GraphView() {
  const T = useT();
  const { s, set, patchGraph, undo, redo, canUndo, canRedo, pushUsage } = useWorkspace();
  const graph = s.graphs.find((g) => g.id === s.ui.activeGraphId) || s.graphs[0];
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [wire, setWire] = useState<{ from: string; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, NodeStatus>>({});
  const [outputs, setOutputs] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [showOutput, setShowOutput] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fit, setFit] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  /* phones can't show canvas + inspector side by side, so the view is tabbed */
  const [pane, setPane] = useState<'canvas' | 'inspect'>('canvas');
  /* background drag = pan; a ref keeps it from re-rendering on every pixel */
  const panDrag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const validation = useMemo(() => (graph ? validateGraph(graph) : null), [graph]);
  const nodes = graph?.nodes || [];
  const agentOf = useCallback((nodeId: string) => s.agents.find((a) => a.id === graph?.nodes.find((n) => n.id === nodeId)?.agentId), [s.agents, graph]);

  const toWorld = (clientX: number, clientY: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: (clientX - r.left - pan.x) / zoom, y: (clientY - r.top - pan.y) / zoom };
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        patchGraph((g) => ({ ...g, nodes: g.nodes.filter((n) => n.id !== selected), edges: g.edges.filter((e2) => e2.from !== selected && e2.to !== selected) }));
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, undo, redo, patchGraph]);

  if (!graph) return <div className="p-6 text-inks">{T("No graph yet.")}</div>;

  const startWire = (id: string) => setWire({ from: id, x: 0, y: 0 });
  const finishWire = (toId: string) => {
    if (!wire || wire.from === toId) { setWire(null); return; }
    const kind = (validation?.cycles?.[0]?.includes(toId) ? 'feedback' : 'sequential') as GraphEdge['kind'];
    patchGraph((g) => ({
      ...g,
      edges: [...g.edges.filter((e) => !(e.from === wire.from && e.to === toId)), { id: `e${Date.now().toString(36)}`, from: wire.from, to: toId, kind }],
    }));
    setWire(null);
  };

  const run = async () => {
    if (running) { abortRef.current?.abort(); return; }
    const v = validateGraph(graph);
    if (!v.ok) { setErrors({ __g: v.cycles.length ? T('Cycle detected — resolve feedback edges before running.') : T('Graph has no runnable nodes.') }); return; }
    setRunning(true); setErrors({}); setOutputs({});
    const ctrl = new AbortController(); abortRef.current = ctrl;
    const agentMap = Object.fromEntries(s.agents.map((a) => [a.id, a]));
    const provMap = Object.fromEntries(s.providers.map((p) => [p.id, p]));
    const modelMap = s.models.reduce<Record<string, typeof s.models>>((acc, m) => { (acc[m.providerId] ||= []).push(m); return acc; }, {});
    const usageTotals: Record<string, { input: number; output: number }> = {};

    await runGraph({
      graph, agents: agentMap, providers: provMap, models: modelMap,
      seed: `Objective: run the "${graph.name}" pipeline for project ${s.projects[0]?.name}.`,
      maxParallel: Math.max(1, Math.min(4, s.settings.density === 'compact' ? 3 : 2)),
      signal: ctrl.signal,
      hooks: {
        onStatus: (id, st) => setStatus((p) => ({ ...p, [id]: st })),
        onEnvelope: (id, env) => {
          setOutputs((p) => ({ ...p, [id]: env.result }));
          if (env.status === 'failed') setErrors((p) => ({ ...p, [id]: env.result.split('\n')[0] }));
        },
        onTokens: (id, usage) => {
          usageTotals[id] = { input: (usageTotals[id]?.input || 0) + usage.input, output: (usageTotals[id]?.output || 0) + usage.output };
          const ag = agentMap[graph.nodes.find((n) => n.id === id)?.agentId || ''];
          const spec = s.models.find((m) => m.id === ag?.modelId && m.providerId === ag?.providerId);
          pushUsage({
            at: Date.now(), providerId: ag?.providerId || '', modelId: ag?.modelId || '', agentId: ag?.id,
            input: usage.input, output: usage.output, cached: usage.cached, estimated: usage.estimated,
            costUsd: costOf(spec, usage.input, usage.output, usage.cached), ok: true,
          });
        },
        onError: (id, msg) => setErrors((p) => ({ ...p, [id]: msg })),
      },
    });
    setRunning(false);
  };

  /* two-finger pinch: React's synthetic events only track one pointer, so the
     gesture is wired natively on the <svg>. */
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    let d0 = 0;
    let z0 = 1;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      d0 = dist(e.touches); z0 = zoom; panDrag.current = null;
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      setZoom(Math.max(0.35, Math.min(2.4, z0 * (dist(e.touches) / d0))));
    };
    const onEnd = () => { d0 = 0; };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [zoom]);

  const fitView = () => {
    const el = svgRef.current;
    if (!el || !nodes.length) { setZoom(1); setPan({ x: 0, y: 0 }); return; }
    const w = el.clientWidth, h = el.clientHeight;
    const gw = Math.max(1, bbox.x2 - bbox.x1 + 80), gh = Math.max(1, bbox.y2 - bbox.y1 + 80);
    const k = Math.max(0.35, Math.min(1.6, Math.min(w / gw, h / gh)));
    setZoom(k);
    setPan({ x: (w - gw * k) / 2 - (bbox.x1 - 40) * k, y: (h - gh * k) / 2 - (bbox.y1 - 40) * k });
  };

  const bbox = nodes.length
    ? { x1: Math.min(...nodes.map((n) => n.x)), y1: Math.min(...nodes.map((n) => n.y)),
        x2: Math.max(...nodes.map((n) => n.x + W)), y2: Math.max(...nodes.map((n) => n.y + H)) }
    : { x1: 0, y1: 0, x2: 800, y2: 400 };

  const selectedEdge = graph.edges.find((e) => e.id === selected);

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule px-4 py-2">
        <div>
          <div className="mlabel">{T("ORCHESTRATION")}</div>
          <h1 className="cond text-[1.02rem] font-bold uppercase tracking-[0.04em]">{graph.name}</h1>
        </div>
        <Chip tone={validation?.ok ? 'ok' : 'signal'}>{validation?.ok ? 'VALID' : 'ISSUES'}</Chip>
        <span className="mono text-[0.7rem] text-inks">{nodes.length} nodes · {graph.edges.length} edges</span>
        <span className="flex-1" />
        <Btn onClick={undo} disabled={!canUndo} title={T("Undo (Ctrl+Z)")} aria-label={T("Undo")} className="max-sm:px-2"><Icon d={ICONS.undo} size={13} /></Btn>
        <Btn onClick={redo} disabled={!canRedo} title={T("Redo")} aria-label={T("Redo")} className="max-sm:px-2"><Icon d={ICONS.redo} size={13} /></Btn>
        <Btn onClick={() => { if (fit) { setZoom(1); setPan({ x: 0, y: 0 }); setFit(false); } else { fitView(); setFit(true); } }}>{fit ? '1:1' : 'FIT'}</Btn>
        <Btn onClick={() => setZoom((z) => Math.min(2.4, z + 0.15))} aria-label={T("Zoom in")} className="max-sm:hidden">＋</Btn>
        <Btn onClick={() => setZoom((z) => Math.max(0.35, z - 0.15))} aria-label={T("Zoom out")} className="max-sm:hidden">－</Btn>
        <Btn variant={running ? 'danger' : 'signal'} onClick={() => void run()}>
          <Icon d={running ? ICONS.stop : ICONS.play} size={13} />{running ? 'STOP' : 'RUN GRAPH'}
        </Btn>
      </header>

      {validation && !validation.ok && (
        <div className="flex flex-wrap items-center gap-3 border-b border-signal/40 bg-signal/8 px-4 py-1.5">
          <Icon d={ICONS.alert} size={14} className="text-signal" />
          <span className="text-[0.76rem] text-signal">{validation.issues.join(' · ')}</span>
        </div>
      )}

      {/* phones: switch between the canvas and the inspector instead of squeezing both */}
      <div className="shrink-0 border-b border-rule bg-panel px-3 py-1.5 lg:hidden">
        <Tabs tabs={[{ id: 'canvas', label: 'CANVAS' }, { id: 'inspect', label: 'INSPECTOR' }]} active={pane}
          onChange={(v) => setPane(v as 'canvas' | 'inspect')} />
      </div>

      <div className="flex min-h-0 flex-1">
        <div className={cx('relative min-w-0 flex-1 overflow-hidden bg-paper vellum-grid', pane === 'canvas' ? 'block' : 'hidden lg:block')}
          style={{ backgroundImage: undefined }}>
          <svg
            ref={svgRef}
            className="h-full w-full touch-none select-none"
            onPointerDown={(e) => {
              if (e.target !== svgRef.current) return;
              setSelected(null);
              panDrag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
              svgRef.current?.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              const p = panDrag.current;
              if (p) setPan({ x: p.px + (e.clientX - p.x), y: p.py + (e.clientY - p.y) });
              else if (wire) setWire({ ...wire, ...toWorld(e.clientX, e.clientY) });
            }}
            onPointerUp={() => { panDrag.current = null; }}
            onPointerCancel={() => { panDrag.current = null; }}
            onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom((z) => Math.max(0.35, Math.min(2.4, z - e.deltaY * 0.002))); } }}
          >
            <defs>
              <marker id="arw" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                <path d="M0,0 L9,4.5 L0,9 z" fill="var(--color-inks)" />
              </marker>
              <marker id="arw-live" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                <path d="M0,0 L9,4.5 L0,9 z" fill="var(--color-signal)" />
              </marker>
            </defs>
            <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
              {/* groups */}
              {graph.groups.map((gp) => {
                const members = nodes.filter((n) => n.group === gp.id);
                if (!members.length) return null;
                const x1 = Math.min(...members.map((m) => m.x)) - 16, y1 = Math.min(...members.map((m) => m.y)) - 26;
                const x2 = Math.max(...members.map((m) => m.x + W)) + 16, y2 = Math.max(...members.map((m) => m.y + H)) + 16;
                return (
                  <g key={gp.id}>
                    <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="none" stroke={gp.color} strokeDasharray="4 4" />
                    <text x={x1 + 6} y={y1 - 6} fontSize="10" fontFamily="var(--font-mono)" fill={gp.color}>{gp.name.toUpperCase()}</text>
                  </g>
                );
              })}

              {/* edges */}
              {graph.edges.map((e) => {
                const a = nodes.find((n) => n.id === e.from), b = nodes.find((n) => n.id === e.to);
                if (!a || !b) return null;
                const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
                const mx = (x1 + x2) / 2;
                const d = e.kind === 'feedback'
                  ? `M ${a.x + W / 2} ${a.y + H} C ${a.x + W / 2} ${a.y + H + 90}, ${b.x + W / 2} ${b.y + H + 90}, ${b.x + W / 2} ${b.y + H}`
                  : `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
                const live = running && status[e.from] === 'completed' && status[e.to] !== 'idle';
                const sel = selected === e.id;
                return (
                  <g key={e.id} onClick={() => setSelected(e.id)} className="cursor-pointer">
                    <path d={d} fill="none" stroke="transparent" strokeWidth="12" />
                    <path d={d} fill="none" strokeWidth={sel ? 2 : 1.2}
                      stroke={sel ? 'var(--color-signal)' : live ? 'var(--color-signal)' : 'var(--color-inks)'}
                      strokeDasharray={e.kind === 'conditional' ? '3 3' : e.kind === 'feedback' ? '7 5' : undefined}
                      className={live ? 'edge-flow' : undefined} markerEnd={live ? 'url(#arw-live)' : 'url(#arw)'} />
                    <text x={mx} y={(y1 + y2) / 2 - 5} fontSize="8.5" textAnchor="middle"
                      fontFamily="var(--font-mono)" fill="var(--color-inkf)" letterSpacing="0.08em">
                      {e.kind.toUpperCase()}
                    </text>
                  </g>
                );
              })}

              {/* live wire */}
              {wire && (() => {
                const a = nodes.find((n) => n.id === wire.from);
                if (!a) return null;
                return <path d={`M ${a.x + W} ${a.y + H / 2} L ${wire.x} ${wire.y}`} stroke="var(--color-signal)" strokeDasharray="4 4" fill="none" />;
              })()}

              {/* nodes */}
              {nodes.map((n, i) => {
                const ag = agentOf(n.id);
                const st = status[n.id] || 'idle';
                const active = selected === n.id;
                return (
                  <g key={n.id} transform={`translate(${n.x} ${n.y})`}
                    className="cursor-grab"
                    onPointerDown={(e) => {
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                      const p = toWorld(e.clientX, e.clientY);
                      setSelected(n.id); setWire(null);
                      patchGraph((g) => g); // one undo checkpoint per drag, not per pixel
                      setDrag({ id: n.id, dx: p.x - n.x, dy: p.y - n.y });
                    }}
                    onPointerMove={(e) => {
                      if (!drag || drag.id !== n.id) return;
                      const p = toWorld(e.clientX, e.clientY);
                      patchGraph((g) => ({ ...g, nodes: g.nodes.map((x) => (x.id === n.id ? { ...x, x: Math.round(p.x - drag.dx), y: Math.round(p.y - drag.dy) } : x)) }), false);
                    }}
                    onPointerUp={() => setDrag(null)}
                    onDoubleClick={() => setShowOutput(n.id)}
                  >
                    <rect width={W} height={H} className={cx('transition-[stroke] duration-150', active ? 'stroke-[var(--color-signal)]' : 'stroke-[var(--color-rule2)]')}
                      fill="var(--color-panel)" strokeWidth={active ? 2 : 1} />
                    <rect width={W} height="3" fill={ag?.color || 'var(--color-blue)'} />
                    <text x="8" y="20" fontSize="9" fontFamily="var(--font-mono)" fill="var(--color-inkf)" letterSpacing="0.1em">
                      {`N-${String(i + 1).padStart(2, '0')} · ${ag?.role?.slice(0, 10).toUpperCase() || 'AGENT'}`}
                    </text>
                    <text x="8" y="38" fontSize="12.5" fontFamily="var(--font-cond)" fontWeight="700" fill="var(--color-ink)">
                      {(ag?.name || 'missing').slice(0, 20)}
                    </text>
                    <text x="8" y="53" fontSize="9" fontFamily="var(--font-mono)" fill="var(--color-inks)">
                      {(ag?.modelId || '—').slice(0, 24)}
                    </text>
                    <rect x="8" y="59" width={W - 16} height="9" fill="var(--color-panel2)" />
                    <text x="11" y="66.5" fontSize="7.5" fontFamily="var(--font-mono)" fill={st === 'failed' ? 'var(--color-signal)' : st === 'completed' ? 'var(--color-ok)' : 'var(--color-inks)'}>
                      {st.toUpperCase()}{errors[n.id] ? ' · ERR' : ''}
                    </text>
                    {/* ports */}
                    <circle cx={W} cy={H / 2} r="5" fill="var(--color-blue)" className="cursor-crosshair"
                      onPointerUp={() => finishWire(n.id)} />
                    <circle cx="0" cy={H / 2} r="5" fill="var(--color-signal)"
                      onPointerDown={(e) => { e.stopPropagation(); startWire(n.id); }} />
                  </g>
                );
              })}
            </g>
          </svg>

          {/* minimap */}
          <div className="absolute bottom-3 end-3 hidden h-28 w-44 border border-rule2 bg-panel/95 p-1 sm:block">
            <div className="mlabel mb-0.5">{T("MINIMAP")}</div>
            <svg viewBox={`${bbox.x1 - 40} ${bbox.y1 - 40} ${bbox.x2 - bbox.x1 + 80} ${bbox.y2 - bbox.y1 + 80}`} className="h-[80px] w-full">
              {graph.edges.map((e) => {
                const a = nodes.find((n) => n.id === e.from), b = nodes.find((n) => n.id === e.to);
                if (!a || !b) return null;
                return <line key={e.id} x1={a.x + W / 2} y1={a.y + H / 2} x2={b.x + W / 2} y2={b.y + H / 2} stroke="var(--color-rule2)" strokeWidth="6" />;
              })}
              {nodes.map((n) => <rect key={n.id} x={n.x} y={n.y} width={W} height={H} fill={agentOf(n.id)?.color || '#999'} opacity={status[n.id] === 'completed' ? 1 : 0.45} />)}
            </svg>
          </div>

          <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-center sm:justify-start">
            <span className="border border-rule bg-panel/95 px-2 py-1">
              <span className="mlabel hidden sm:inline">{T("DRAG PORT → PORT TO WIRE · DOUBLE-CLICK NODE FOR OUTPUT · CTRL+Z UNDO")}</span>
              <span className="mlabel sm:hidden">{T("DRAG TO PAN · PINCH TO ZOOM · DOUBLE-TAP A NODE")}</span>
            </span>
          </div>
        </div>

        {/* inspector */}
        <aside className={cx('w-full shrink-0 flex-col gap-2 overflow-y-auto border-s border-rule bg-panel2 p-3 lg:flex lg:w-72', pane === 'inspect' ? 'flex' : 'hidden lg:flex')}>
          <div className="flex items-baseline justify-between">
            <span className="cond text-[0.85rem] font-bold uppercase tracking-[0.08em]">{T("Inspector")}</span>
            <span className="mlabel">{T("EDG / NOD")}</span>
          </div>

          {selectedEdge ? (
            <Panel title={T("Edge")} code="EDG-01">
              <Label className="mb-1">{T("TYPE")}</Label>
              <Select value={selectedEdge.kind} className="mb-2"
                onChange={(e) => patchGraph((g) => ({ ...g, edges: g.edges.map((x) => (x.id === selectedEdge.id ? { ...x, kind: e.target.value as GraphEdge['kind'] } : x)) }))}>
                {EDGE_KINDS.map((k) => <option key={k.id} value={k.id}>{T(k.label)}</option>)}
              </Select>
              <p className="text-[0.74rem] leading-snug text-inks">{T(EDGE_KINDS.find((k) => k.id === selectedEdge.kind)?.desc || '')}</p>
              <div className="mt-2 flex gap-1.5">
                <Btn variant="danger" onClick={() => { patchGraph((g) => ({ ...g, edges: g.edges.filter((x) => x.id !== selectedEdge.id) })); setSelected(null); }}>{T("REMOVE")}</Btn>
                <Btn onClick={() => { const { from, to } = selectedEdge; patchGraph((g) => ({ ...g, edges: g.edges.map((x) => (x.id === selectedEdge.id ? { ...x, from: to, to: from } : x)) })); }}>{T("REVERSE")}</Btn>
              </div>
            </Panel>
          ) : selected && agentOf(selected) ? (
            <Panel title={T("Node")} code={`NOD-${selected.slice(-4)}`} right={<Chip tone="blue">{status[selected] || 'idle'}</Chip>}>
              <div className="mb-2 flex items-center gap-2">
                <span className="mono flex h-8 w-8 items-center justify-center text-[0.66rem] font-semibold text-white" style={{ background: agentOf(selected)!.color }}>
                  {agentOf(selected)!.avatar}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[0.85rem]">{agentOf(selected)!.name}</div>
                  <div className="mlabel">{agentOf(selected)!.role}</div>
                </div>
              </div>
              <div className="space-y-1 text-[0.74rem]">
                <div className="flex justify-between"><span className="mlabel">{T("MODEL")}</span><span className="mono truncate">{agentOf(selected)!.modelId}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("REASONING")}</span><span className="mono">{agentOf(selected)!.reasoning}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("BUDGET")}</span><span className="mono">{fmtTokens(agentOf(selected)!.contextBudget)}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("PERMISSION")}</span><span className="mono">{agentOf(selected)!.permissions}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("CONCURRENCY")}</span><span className="mono">{agentOf(selected)!.limits.concurrency}</span></div>
              </div>
              {errors[selected] && <div className="mt-2 border border-signal/50 bg-signal/8 p-2 text-[0.72rem] text-signal">{errors[selected]}</div>}
              <div className="mt-2 flex gap-1.5">
                <Btn onClick={() => setShowOutput(selected)}>{T("OUTPUT")}</Btn>
                <Btn onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'agents', editingAgentId: agentOf(selected)!.id } }))}>{T("EDIT AGENT")}</Btn>
              </div>
            </Panel>
          ) : (
            <Panel title={T("Graph checks")} code="VAL-01">
              <ul className="space-y-1.5 text-[0.75rem]">
                {(validation?.issues.length ? validation.issues : ['No structural issues detected.']).map((i) => (
                  <li key={i} className="flex gap-1.5"><span className="text-blue">▸</span><span className="text-inks">{i}</span></li>
                ))}
              </ul>
              <div className="mt-3 space-y-1">
                <Label>{T("EXECUTION LEVELS")}</Label>
                {['—'].map((x) => <span key={x} className="mono text-[0.72rem] text-inks">{x}</span>)}
              </div>
            </Panel>
          )}

          <Panel title={T("Run log")} code="LOG-01" className="min-h-40">
            {Object.keys(status).length === 0 && <div className="text-[0.75rem] text-inkf">{T("Nothing executed yet. Press RUN GRAPH.")}</div>}
            <ul className="space-y-1">
              {Object.entries(status).map(([id, st]) => {
                const ag = agentOf(id);
                return (
                  <li key={id} className="flex items-center gap-2 text-[0.73rem]">
                    <span className={cx('mono w-[70px] shrink-0 px-1 py-0.5 text-center text-[0.6rem] uppercase', STATUS_TONE[st])}>{st}</span>
                    <span className="truncate">{ag?.name}</span>
                    {outputs[id] && <span className="mono ms-auto text-[0.62rem] text-ok">{fmtTokens(Math.ceil(outputs[id].length / 4))}T</span>}
                  </li>
                );
              })}
            </ul>
          </Panel>
        </aside>
      </div>

      <Modal open={!!showOutput} onClose={() => setShowOutput(null)} title={`Output · ${agentOf(showOutput || '')?.name || ''}`} code="ART-01" width="max-w-3xl">
        <pre className="max-h-[55vh] overflow-auto border border-rule bg-panel2 p-3 text-[0.78rem] leading-relaxed whitespace-pre-wrap">
          {outputs[showOutput || ''] || 'No output captured for this node.'}
        </pre>
        <div className="mt-2 flex justify-between">
          <span className="mlabel">{T("PASSED AS STRUCTURED ENVELOPE — TASK ID · AGENT ID · STATUS · RESULT · WARNINGS · TOKENS · NEXT ACTIONS")}</span>
          <Btn onClick={() => void navigator.clipboard?.writeText(outputs[showOutput || ''] || '')}>{T("COPY")}</Btn>
        </div>
      </Modal>
    </div>
  );
}
