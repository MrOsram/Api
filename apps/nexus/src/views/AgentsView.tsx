import { useEffect, useMemo, useRef, useState } from "react";
import type { Agent, PermitMode } from "../core/types";
import { CAPABILITIES } from "../core/types";
import { patchSettings, useStore } from "../state/store";
import { createAgent, createFromTemplate, deleteAgent, duplicateAgent, updateAgent } from "../state/actions";
import { TEMPLATES } from "../core/templates";
import { allTools } from "../core/tools";
import { effective, PERMISSION_PRESETS as PRESETS } from "../core/permissions";
import { Badge, Btn, Empty, Field,  Input, Modal, Page, Select, Tabs, Textarea, Toggle, useT, useTP } from "../ui/kit";
import { ModelPicker } from "../ui/ModelPicker";
import { newChatFor } from "../state/chat";
import { cn } from "../utils/cn";

const ROW = 58;
export function VirtualList<T>({ items, render, height = ROW, className }: { items: T[]; render: (t: T) => React.ReactNode; height?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0), [h, setH] = useState(600);
  useEffect(() => { const el = ref.current; if (!el) return; setH(el.clientHeight); const ro = new ResizeObserver(() => setH(el.clientHeight)); ro.observe(el); return () => ro.disconnect(); }, []);
  const start = Math.max(0, Math.floor(top / height) - 4), end = Math.min(items.length, Math.ceil((top + h) / height) + 4);
  return (
    <div ref={ref} onScroll={(e) => setTop(e.currentTarget.scrollTop)} className={cn("overflow-y-auto", className)}>
      <div style={{ height: items.length * height, position: "relative" }}>
        {items.slice(start, end).map((it, i) => <div key={start + i} style={{ position: "absolute", top: (start + i) * height, height, insetInline: 0 }}>{render(it)}</div>)}
      </div>
    </div>
  );
}

const EMOJI = ["🤖", "🧠", "🔎", "💻", "🎨", "🛡️", "📚", "🧪", "🧭", "🏛️", "📋", "✅", "🐞", "🌐", "🎬", "🖼️", "🔐", "📝", "⚙️", "🦾"];
const COLORS = ["#8b5cf6", "#38bdf8", "#22c55e", "#f59e0b", "#f472b6", "#14b8a6", "#ef4444", "#6366f1", "#84cc16", "#e879f9"];

function Editor({ a }: { a: Agent }) {
  const t = useT();
  const tp = useTP();
  const [del, setDel] = useState<Agent | null>(null);
  const [tab, setTab] = useState<"id" | "ai" | "ins" | "tools" | "mem" | "lim" | "perm">("id");
  const skills = useStore((s) => s.skills);
  const tools = useMemo(() => allTools(), [useStore((s) => s.customTools)]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<Agent>) => updateAgent(a.id, p);
  const lim = (p: Partial<Agent["limits"]>) => set({ limits: { ...a.limits, ...p } });
  const num = (k: keyof Agent["limits"], label: string, hint?: string) => <Field label={label} hint={hint}><Input type="number" min={0} value={a.limits[k]} onChange={(e) => lim({ [k]: Number(e.target.value) })} /></Field>;
  const toggleIn = (key: "tools" | "skillIds", id: string) => set({ [key]: a[key].includes(id) ? a[key].filter((x) => x !== id) : [...a[key], id] } as Partial<Agent>);
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl text-2xl" style={{ background: a.color + "30", border: `1px solid ${a.color}66` }}>{a.avatar}</span>
        <div className="min-w-0 flex-1"><div className="truncate text-lg font-semibold">{a.name}</div><div className="truncate text-xs text-muted">{a.role || t("No role set")} · {a.category}</div></div>
        <Btn s="sm" icon="chat" onClick={() => newChatFor(a.id)}>{t("Chat")}</Btn><Btn s="sm" icon="group" onClick={() => duplicateAgent(a.id)}>{t("Duplicate")}</Btn>
        <Btn s="sm" v="danger" icon="trash" onClick={() => setDel(a)}>{t("Delete")}</Btn>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "id", label: t("Identity") }, { id: "ai", label: t("Intelligence") }, { id: "ins", label: t("Instructions") }, { id: "tools", label: `${t("Tools")} & ${t("Skills")}` }, { id: "mem", label: `${t("Memory")} & Run` }, { id: "lim", label: t("Limits") }, { id: "perm", label: t("Permissions") }]} />
      {tab === "id" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Name")}><Input value={a.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label={t("Role")}><Input value={a.role} onChange={(e) => set({ role: e.target.value })} /></Field>
          <Field label={t("Category")}><Input value={a.category} onChange={(e) => set({ category: e.target.value })} /></Field>
          <Field label={t("Description")}><Input value={a.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Field label={t("Avatar")}><div className="flex flex-wrap gap-1">{EMOJI.map((e) => <button key={e} onClick={() => set({ avatar: e })} className={cn("grid size-8 place-items-center rounded-lg border text-base", a.avatar === e ? "border-accent bg-accent/10" : "border-line hover:bg-panel2")}>{e}</button>)}</div></Field>
          <Field label={t("Color")}><div className="flex flex-wrap gap-1.5">{COLORS.map((c) => <button key={c} aria-label={c} onClick={() => set({ color: c })} className={cn("size-7 rounded-full border-2", a.color === c ? "border-fg" : "border-transparent")} style={{ background: c }} />)}</div></Field>
        </div>
      )}
      {tab === "ai" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`${t("Model")} (empty = auto-route)`}><ModelPicker value={a.modelKey} auto={!a.modelKey} onChange={(k) => set({ modelKey: k })} placeholder={t("Auto")} /></Field>
          <Field label={t("Fallback model (used only if capable)")}><ModelPicker value={a.fallbackModelKey} allowAuto={false} onChange={(k) => set({ fallbackModelKey: k })} placeholder={t("None")} /></Field>
          <Field label={t("Reasoning")}><Select value={a.reasoning} onChange={(e) => set({ reasoning: e.target.value as Agent["reasoning"] })}>{["default", "none", "low", "medium", "high", "xhigh", "max"].map((x) => <option key={x}>{x}</option>)}</Select></Field>
          <Field label={`${t("Temperature")}: ${a.temperature}`}><input type="range" min={0} max={1.5} step={0.05} value={a.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} className="w-full accent-[var(--accent)]" aria-label={t("Temperature")} /></Field>
          <Field label={t("Max output tokens")}><Input type="number" value={a.maxOutput} onChange={(e) => set({ maxOutput: Number(e.target.value) })} /></Field>
          <Field label={t("Context budget (tokens)")} hint={t("0 = unlimited")}><Input type="number" min={0} value={a.contextBudget} onChange={(e) => set({ contextBudget: Number(e.target.value) })} /></Field>
        </div>
      )}
      {tab === "ins" && (
        <div className="grid gap-3">
          <Field label={t("System prompt")}><Textarea rows={5} value={a.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} dir="auto" /></Field>
          <Field label={t("Custom instructions")}><Textarea rows={3} value={a.customInstructions} onChange={(e) => set({ customInstructions: e.target.value })} dir="auto" /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label={t("Objectives")}><Textarea rows={3} value={a.objectives} onChange={(e) => set({ objectives: e.target.value })} dir="auto" /></Field><Field label={t("Constraints")}><Textarea rows={3} value={a.constraints} onChange={(e) => set({ constraints: e.target.value })} dir="auto" /></Field></div>
          <Field label={t("Preferred output format")}><Input value={a.outputFormat} placeholder={t("e.g. Markdown with sections; JSON; bullet list")} onChange={(e) => set({ outputFormat: e.target.value })} /></Field>
        </div>
      )}
      {tab === "tools" && (
        <div className="space-y-4">
          <div className="space-y-1.5">{tools.map((tl) => (
            <div key={tl.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2"><div className="min-w-0 flex-1"><div className="flex items-center gap-1.5 text-sm font-medium"><code>{tl.name}</code><Badge>{tl.category}</Badge>{tl.sensitive && <Badge tone="warn">{t("approval")}</Badge>}{!tl.readOnly && <Badge tone="err">{t("writes")}</Badge>}</div><div className="truncate text-xs text-muted">{tl.description}</div></div><Toggle on={a.tools.includes(tl.id)} label={tl.name} onChange={() => toggleIn("tools", tl.id)} /></div>
          ))}</div>
          <div><div className="mb-1.5 text-sm font-medium">{t("Skills")}</div>{Object.values(skills).length === 0 ? <p className="text-xs text-muted">{t("No skills yet — create or import one in Skills & Tools.")}</p> : <div className="flex flex-wrap gap-2">{Object.values(skills).map((s) => <button key={s.id} onClick={() => toggleIn("skillIds", s.id)} className={cn("rounded-lg border px-2.5 py-1 text-xs", a.skillIds.includes(s.id) ? "border-accent bg-accent/10 text-accent" : "border-line text-muted hover:text-fg")}>{s.name} <span className="opacity-60">v{s.version}</span></button>)}</div>}</div>
        </div>
      )}
      {tab === "mem" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Memory")}><Select value={a.memory} onChange={(e) => set({ memory: e.target.value as Agent["memory"] })}><option value="none">{t("No memory")}</option><option value="conversation">{t("Conversation memory")}</option><option value="project">{t("Project memory")}</option><option value="persistent">{t("Persistent local memory")}</option><option value="custom">{t("Custom rules")}</option></Select></Field>
          <Field label={t("Execution")}><Select value={a.execution} onChange={(e) => set({ execution: e.target.value as Agent["execution"] })}><option value="manual">{t("Manual")}</option><option value="automatic">{t("Automatic (in graph runs)")}</option><option value="scheduled">{t("Scheduled (active session)")}</option><option value="on-demand">{t("On-demand")}</option><option value="trigger">{t("Trigger-based")}</option></Select></Field>
          {a.memory === "custom" && <Field className="sm:col-span-2" label={t("Memory rules")} hint={t("Describe what this agent should remember (injected with project memory).")}><Textarea rows={3} value={a.memoryRules} onChange={(e) => set({ memoryRules: e.target.value })} /></Field>}
        </div>
      )}
      {tab === "lim" && (
        <div className="grid gap-3 sm:grid-cols-3">
          {num("tokenBudget", "Token budget / run", "0 = unlimited")}{num("maxIterations", "Max iterations", "0 = unlimited")}{num("maxToolCalls", "Max tool calls", "0 = unlimited")}{num("timeoutSec", "Timeout (s)", "0 = unlimited")}{num("maxRetries", "Max retries", "Only for 429/5xx before any response")}{num("priority", "Priority (higher first)")}{num("concurrency", "Concurrency limit")}
        </div>
      )}
      {tab === "perm" && (
        <div className="space-y-3">
          <label className="flex items-center justify-between rounded-lg border border-line px-3 py-2.5 text-sm"><span>{t("Read-only (blocks every tool that writes)")}</span><Toggle on={!!a.permissions.readOnly} label={t("Read only")} onChange={(v) => set({ permissions: { ...a.permissions, readOnly: v } })} /></label>
          <label className="flex items-center justify-between rounded-lg border border-line px-3 py-2.5 text-sm"><span>{t("Require approval for every tool call")}</span><Toggle on={!!a.permissions.approvalRequired} label={t("Approval")} onChange={(v) => set({ permissions: { ...a.permissions, approvalRequired: v } })} /></label>
          <Field label={t("Start from a preset")} hint={t("Presets set every capability at once; you can adjust them below.")}>
            <div className="flex flex-wrap gap-1.5">{(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => <Btn key={k} s="sm" onClick={() => set({ permissions: { ...PRESETS[k], caps: { ...PRESETS[k].caps } } })}>{k}</Btn>)}</div>
          </Field>
          <div className="overflow-hidden rounded-lg border border-line">
            <div className="grid grid-cols-[1fr_auto] gap-2 border-b border-line bg-panel px-3 py-2 text-[11px] uppercase tracking-wider text-muted"><span>{t("Capability")}</span><span>{t("Mode")}</span></div>
            {CAPABILITIES.map((cap) => {
              const mode = effective(a.permissions, cap);
              const setCap = (m: PermitMode) => set({ permissions: { ...a.permissions, caps: { ...(a.permissions.caps ?? {}), [cap]: m } } });
              return (
                <div key={cap} className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-line/60 px-3 py-2 last:border-0">
                  <span className="font-mono text-xs">{cap}</span>
                  <div className="flex gap-1">
                    {(["auto", "ask", "deny"] as PermitMode[]).map((m) => (
                      <button key={m} onClick={() => setCap(m)} className={cn("rounded-md border px-2 py-0.5 text-[11px]", mode === m ? (m === "auto" ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" : m === "ask" ? "border-amber-500/50 bg-amber-500/10 text-amber-300" : "border-red-500/50 bg-red-500/10 text-red-300") : "border-line text-muted")}>{m}</button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted">{t("Enforced by the runtime, not by the prompt. A read-only agent cannot be escalated by delegation.")}</p>
          <Field label={t("Restricted tools (never allowed for this agent)")}><div className="flex flex-wrap gap-1.5">{allTools().map((tl) => <button key={tl.id} onClick={() => set({ permissions: { ...a.permissions, restricted: a.permissions.restricted.includes(tl.id) ? a.permissions.restricted.filter((x) => x !== tl.id) : [...a.permissions.restricted, tl.id] } })} className={cn("rounded-lg border px-2 py-1 text-xs", a.permissions.restricted.includes(tl.id) ? "border-red-500/50 bg-red-500/10 text-red-300" : "border-line text-muted")}>{tl.name}</button>)}</div></Field>
        </div>
      )}
      {del && <Modal open onClose={() => setDel(null)} title={t("Delete")} footer={[<Btn key="cancel" v="ghost" onClick={() => setDel(null)}>{t("Cancel")}</Btn>, <Btn key="delete" v="danger" onClick={() => { deleteAgent(del.id); setDel(null); }}>{t("Delete")}</Btn>]}><p>{tp("Delete {name}?", { name: del.name })}</p></Modal>}
    </div>
  );
}

export function AgentsView() {
  const t = useT();
  const tp = useTP();
  const pid = useStore((s) => s.settings.activeProjectId), agents = useStore((s) => s.agents);
  const [sel, setSel] = useState<string>(""), [q, setQ] = useState(""), [cat, setCat] = useState(""), [tpl, setTpl] = useState(false);
  const list = useMemo(() => Object.values(agents).filter((a) => a.projectId === pid), [agents, pid]);
  const cats = useMemo(() => [...new Set(list.map((a) => a.category))], [list]);
  const filtered = useMemo(() => list.filter((a) => (!cat || a.category === cat) && (!q || (a.name + a.role + a.description).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name)), [list, q, cat]);
  const cur = agents[sel] && agents[sel].projectId === pid ? agents[sel] : undefined;
  return (
    <Page title={t("Agents")} sub={`${list.length} ${t("agents in this project · no artificial limit")}`} actions={<><Btn icon="layers" onClick={() => setTpl(true)}>{t("Templates")}</Btn><Btn v="primary" icon="plus" onClick={() => setSel(createAgent(pid))}>{t("Create agent")}</Btn></>}>
      <div className="flex h-full min-h-0 flex-col lg:flex-row">
        <div className={cn("flex w-full min-w-0 shrink-0 flex-col border-line lg:w-80 lg:border-e", cur && "hidden lg:flex")}>
          <div className="space-y-2 p-3"><Input placeholder={t("Search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search agents")} />
            <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t("Category")}><option value="">{t("All categories")}</option>{cats.map((c) => <option key={c}>{c}</option>)}</Select></div>
          {list.length === 0 ? <Empty icon="bot" title={t("No agents yet")} hint={t("Start from a template (Research, Coding, Reviewer, QA…) or build one from scratch.")} action={<Btn v="primary" onClick={() => setTpl(true)}>{t("Browse templates")}</Btn>} /> : (
            <VirtualList className="min-h-0 flex-1" items={filtered} render={(a) => (
              <button onClick={() => setSel(a.id)} className={cn("mx-2 flex h-[52px] w-[calc(100%-1rem)] items-center gap-2.5 rounded-xl px-2.5 text-start transition hover:bg-panel2", cur?.id === a.id && "bg-accent/10")}>
                <span className="grid size-9 shrink-0 place-items-center rounded-xl text-lg" style={{ background: a.color + "30" }}>{a.avatar}</span>
                <span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-1.5 text-sm font-medium"><span className="truncate">{a.name}</span>{a.templateId === "auto-generated" && <Badge tone="accent">{t("Auto")}</Badge>}</span><span className="block truncate text-xs text-muted">{a.role || a.category}</span></span>
              </button>
            )} />
          )}
        </div>
        <div className="min-w-0 flex-1 overflow-y-auto">
          {cur ? <><div className="px-4 pt-3 lg:hidden"><Btn s="sm" v="ghost" onClick={() => setSel("")}>← {t("Agents")}</Btn></div><Editor key={cur.id} a={cur} /></> : <Empty icon="bot" title={t("Select or create an agent")} hint={t("Each agent has its own model, tools, memory, limits and permissions.")} />}
        </div>
      </div>
      <Modal open={tpl} onClose={() => setTpl(false)} wide title={t("Agent templates")}>
        <div className="grid gap-2 sm:grid-cols-2">
          {TEMPLATES.map((tp, i) => (
            <button key={tp.name} onClick={() => { setSel(createFromTemplate(pid, i)); setTpl(false); }} className="flex items-start gap-3 rounded-xl border border-line p-3 text-start transition hover:border-accent/60 hover:bg-panel2">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl text-xl" style={{ background: tp.color + "30" }}>{tp.avatar}</span>
              <span className="min-w-0"><span className="block text-sm font-medium">{tp.name}</span><span className="block text-xs text-muted">{tp.role}</span><span className="mt-1 flex gap-1"><Badge>{tp.category}</Badge>{tp.tools.length > 0 && <Badge tone="info">{tp.tools.length} tools</Badge>}</span></span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex justify-between text-xs text-muted"><span>{t("Templates are copied; edit everything afterwards.")}</span>
          <Btn s="sm" icon="plus" onClick={() => { for (let i = 0; i < TEMPLATES.length; i++) createFromTemplate(pid, i); setTpl(false); patchSettings({ view: "graph" }); }}>{tp("Add all {count} & open graph", { count: TEMPLATES.length })}</Btn></div>
      </Modal>
    </Page>
  );
}
