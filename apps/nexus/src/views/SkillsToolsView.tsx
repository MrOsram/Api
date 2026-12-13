import { useMemo, useRef, useState } from "react";
import type { CustomTool, Skill } from "../core/types";
import { remove, toast, uid, update, useStore } from "../state/store";
import { parseSkill, saveSkill, updateAgent, updateProject } from "../state/actions";
import { BUILTIN_TOOLS, DEFAULT_TOOL_CONFIG } from "../core/tools";
import { fetchChecked } from "../core/providers/adapters";
import { Badge, Btn, Card, Empty, Field, Input, Modal, Page, Select, Tabs, Textarea, Toggle } from "../ui/kit";
import { cn } from "../utils/cn";

function SkillEditor({ s, onClose }: { s: Skill; onClose: () => void }) {
  const agents = useStore((x) => x.agents), pid = useStore((x) => x.settings.activeProjectId), project = useStore((x) => x.projects[pid]);
  const [d, setD] = useState<Skill>(s);
  const list = Object.values(agents).filter((a) => a.projectId === pid);
  const [assigned, setAssigned] = useState(new Set(list.filter((a) => a.skillIds.includes(s.id)).map((a) => a.id)));
  const [proj, setProj] = useState(!!project?.skillIds.includes(s.id));
  const save = () => {
    const id = saveSkill({ ...d, version: d.version || "1.0.0" });
    list.forEach((a) => { const has = a.skillIds.includes(id), want = assigned.has(a.id); if (has !== want) updateAgent(a.id, { skillIds: want ? [...a.skillIds, id] : a.skillIds.filter((x) => x !== id) }); });
    if (project) { const has = project.skillIds.includes(id); if (has !== proj) updateProject(pid, { skillIds: proj ? [...project.skillIds, id] : project.skillIds.filter((x) => x !== id) }); }
    onClose();
  };
  const csv = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
  return (
    <Modal open onClose={onClose} wide title={s.name ? `Skill — ${s.name}` : "New skill"} footer={<><Btn v="ghost" onClick={onClose}>Cancel</Btn><Btn v="primary" disabled={!d.name.trim() || !d.instructions.trim()} onClick={save}>Save</Btn></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label="Version"><Input value={d.version} onChange={(e) => setD({ ...d, version: e.target.value })} /></Field>
        <Field label="Description" className="sm:col-span-2"><Input value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></Field>
        <Field label="Instructions" className="sm:col-span-2" hint="Injected into the agent's prompt (max ~1800 chars used). Skills are guidance only and never grant permissions."><Textarea rows={8} value={d.instructions} onChange={(e) => setD({ ...d, instructions: e.target.value })} dir="auto" className="font-mono text-xs" /></Field>
        <Field label="Required tools (comma separated ids)" hint="Requests only — the agent must already have these tools enabled."><Input value={d.requiredTools.join(", ")} onChange={(e) => setD({ ...d, requiredTools: csv(e.target.value) })} /></Field>
        <Field label="Declared permissions"><Input value={d.permissions.join(", ")} onChange={(e) => setD({ ...d, permissions: csv(e.target.value) })} /></Field>
        <Field label="Dependencies (other skills)"><Input value={d.dependencies.join(", ")} onChange={(e) => setD({ ...d, dependencies: csv(e.target.value) })} /></Field>
        <Field label="Scope"><Select value={d.scope} onChange={(e) => setD({ ...d, scope: e.target.value as Skill["scope"] })}><option value="global">Global (available everywhere)</option><option value="project">Project</option><option value="agent">Agent</option></Select></Field>
      </div>
      <div className="mt-4 space-y-2">
        <label className="flex items-center gap-2 text-sm"><Toggle on={proj} label="Attach to project" onChange={setProj} />Attach to this project (all its agents)</label>
        <div className="text-xs font-medium text-muted">Assign to agents</div>
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">{list.map((a) => <button key={a.id} onClick={() => setAssigned((p) => { const n = new Set(p); n.has(a.id) ? n.delete(a.id) : n.add(a.id); return n; })} className={cn("rounded-lg border px-2 py-1 text-xs", assigned.has(a.id) ? "border-accent bg-accent/10 text-accent" : "border-line text-muted")}>{a.avatar} {a.name}</button>)}{list.length === 0 && <span className="text-xs text-muted">No agents in this project.</span>}</div>
      </div>
      {s.versions.length > 1 && <div className="mt-4"><div className="mb-1 text-xs font-medium text-muted">Version history</div>{s.versions.map((v, i) => <div key={i} className="flex items-center gap-2 border-t border-line py-1 text-xs"><Badge>{v.version}</Badge><span className="text-muted">{new Date(v.ts).toLocaleString()}</span><Btn s="sm" v="ghost" className="ms-auto" onClick={() => setD({ ...d, instructions: v.instructions, version: v.version })}>Restore</Btn></div>)}</div>}
    </Modal>
  );
}

function ToolEditor({ t, onClose }: { t: CustomTool; onClose: () => void }) {
  const [d, setD] = useState(t), [h, setH] = useState(JSON.stringify(t.headers));
  return (
    <Modal open onClose={onClose} wide title="Custom HTTP tool" footer={<><Btn v="ghost" onClick={onClose}>Cancel</Btn><Btn v="primary" disabled={!/^[a-z_][a-z0-9_]*$/i.test(d.name) || !d.url} onClick={() => { let headers = {}; try { headers = JSON.parse(h); } catch { return toast("Headers must be JSON", "error"); } update("customTools", d.id, { ...d, headers }); onClose(); }}>Save</Btn></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tool name (snake_case)"><Input dir="ltr" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label="Method"><Select value={d.method} onChange={(e) => setD({ ...d, method: e.target.value as "GET" | "POST" })}><option>GET</option><option>POST</option></Select></Field>
        <Field label="Description (shown to the model)" className="sm:col-span-2"><Input value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></Field>
        <Field label="URL template — use {param}" className="sm:col-span-2" hint="https only. Calls always need your approval and are subject to the target's CORS policy."><Input dir="ltr" value={d.url} onChange={(e) => setD({ ...d, url: e.target.value })} placeholder="https://api.example.com/search?q={query}" /></Field>
        <Field label="Parameters (comma separated)"><Input dir="ltr" value={d.params.join(",")} onChange={(e) => setD({ ...d, params: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} /></Field>
        <Field label="Headers (JSON)"><Input dir="ltr" value={h} onChange={(e) => setH(e.target.value)} /></Field>
        {d.method === "POST" && <Field label="Body template" className="sm:col-span-2"><Textarea dir="ltr" rows={3} value={d.bodyTemplate ?? ""} onChange={(e) => setD({ ...d, bodyTemplate: e.target.value })} className="font-mono text-xs" /></Field>}
      </div>
    </Modal>
  );
}

export function SkillsToolsView() {
  const [tab, setTab] = useState<"skills" | "tools" | "logs">("skills");
  const skills = useStore((s) => s.skills), customTools = useStore((s) => s.customTools), cfgs = useStore((s) => s.toolConfigs), logs = useStore((s) => s.toolLogs);
  const [edit, setEdit] = useState<Skill | null>(null), [editTool, setEditTool] = useState<CustomTool | null>(null), [url, setUrl] = useState(""), [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const blank = (): Skill => ({ id: uid(), name: "", description: "", instructions: "", requiredTools: [], permissions: [], dependencies: [], version: "1.0.0", scope: "global", versions: [], origin: "manual", trusted: true, createdAt: Date.now() });
  const logList = useMemo(() => Object.values(logs).sort((a, b) => b.ts - a.ts).slice(0, 100), [logs]);
  const importText = (text: string, origin: string) => { const sk = parseSkill(text, origin); const id = saveSkill(sk); toast(`Imported “${sk.name}” as untrusted guidance — review it before assigning`, "ok"); setEdit({ ...sk, id, createdAt: Date.now() }); };
  const fromUrl = async () => {
    setBusy(true);
    try {
      let u = url.trim();
      const gh = /^([\w.-]+)\/([\w.-]+)\/(.+)$/.exec(u);
      if (gh && !u.startsWith("http")) u = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/HEAD/${gh[3]}`;
      const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(u);
      if (m) u = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
      if (!u.startsWith("https://")) throw new Error("Use https:// URL or owner/repo/path/SKILL.md");
      const r = await fetchChecked(u, {}, { timeoutMs: 20000 });
      importText((await r.text()).slice(0, 40000), u.split("/").pop() ?? "skill"); setUrl("");
    } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); }
  };
  return (
    <Page title="Skills & Tools" sub="Extend agents with reusable instructions and governed tools" actions={<Tabs value={tab} onChange={setTab} items={[{ id: "skills", label: "Skills", icon: "spark" }, { id: "tools", label: "Tools", icon: "tool" }, { id: "logs", label: "Execution log", icon: "code" }]} />}>
      <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-7">
        {tab === "skills" && (
          <>
            <Card className="flex items-start gap-2 text-xs text-muted"><span>🛡️</span><p>Skill files are treated as <b>untrusted input</b>: they are stored as text, HTML is stripped, they can only add prompt guidance, and installing one never grants tool access. Permissions stay under the Permission Manager.</p></Card>
            <div className="flex flex-wrap gap-2">
              <Btn v="primary" icon="plus" onClick={() => setEdit(blank())}>New skill</Btn>
              <Btn icon="upload" onClick={() => file.current?.click()}>Import file</Btn>
              <input ref={file} type="file" accept=".md,.txt,.json,.skill" className="sr-only" aria-label="Import skill file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) importText(await f.text(), f.name); e.target.value = ""; }} />
              <div className="flex min-w-64 flex-1 gap-2"><Input dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="GitHub: owner/repo/path/SKILL.md or https URL" aria-label="Skill URL" /><Btn disabled={!url || busy} onClick={fromUrl} icon="git">Import</Btn></div>
            </div>
            {Object.keys(skills).length === 0 && <Empty icon="spark" title="No skills yet" hint="Create a skill, import a Markdown/JSON file, or pull one from a GitHub repository." />}
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.values(skills).map((s) => (
                <Card key={s.id} className="space-y-2"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate font-semibold">{s.name}</div><div className="line-clamp-2 text-xs text-muted">{s.description || s.instructions.slice(0, 100)}</div></div><Badge>v{s.version}</Badge></div>
                  <div className="flex flex-wrap gap-1"><Badge tone="info">{s.scope}</Badge>{!s.trusted && <Badge tone="warn">imported · untrusted</Badge>}{s.requiredTools.map((t) => <Badge key={t}>{t}</Badge>)}</div>
                  <div className="flex gap-2"><Btn s="sm" icon="edit" onClick={() => setEdit(s)}>Edit / assign</Btn><Btn s="sm" v="danger" icon="trash" onClick={() => confirm("Delete skill?") && remove("skills", s.id)}>Delete</Btn></div></Card>
              ))}
            </div>
          </>
        )}
        {tab === "tools" && (
          <>
            <div className="space-y-2">{BUILTIN_TOOLS.map((t) => {
              const c = { ...DEFAULT_TOOL_CONFIG, ...cfgs[t.id] };
              return (
                <Card key={t.id} className="flex flex-wrap items-center gap-3 p-3">
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><code className="font-semibold">{t.name}</code><Badge>{t.category}</Badge>{t.readOnly ? <Badge tone="ok">read-only</Badge> : <Badge tone="err">writes</Badge>}{t.sensitive && <Badge tone="warn">always asks</Badge>}</div>
                    <div className="text-xs text-muted">{t.description}</div><div className="text-[11px] text-muted" dir="ltr">schema: {JSON.stringify(t.params)}</div></div>
                  <label className="flex items-center gap-1.5 text-xs">Approval<Toggle on={c.requireApproval || t.sensitive} label="Require approval" onChange={(v) => update("toolConfigs", t.id, { ...c, requireApproval: v })} /></label>
                  <label className="flex items-center gap-1.5 text-xs">Max/run<Input type="number" min={1} value={c.maxCallsPerRun} onChange={(e) => update("toolConfigs", t.id, { ...c, maxCallsPerRun: Math.max(1, Number(e.target.value)) })} className="h-7 w-16 text-xs" /></label>
                  <Toggle on={c.enabled} label={"Enable " + t.name} onChange={(v) => update("toolConfigs", t.id, { ...c, enabled: v })} />
                </Card>
              );
            })}</div>
            <div className="flex items-center justify-between pt-2"><div className="text-sm font-semibold">Custom HTTP tools</div><Btn v="primary" icon="plus" onClick={() => setEditTool({ id: uid(), name: "", description: "", method: "GET", url: "https://", headers: {}, params: [] })}>Add tool</Btn></div>
            {Object.values(customTools).map((t) => <Card key={t.id} className="flex items-center gap-3 p-3"><div className="min-w-0 flex-1"><code className="font-semibold">{t.name}</code> <Badge>{t.method}</Badge><div className="truncate text-xs text-muted" dir="ltr">{t.url}</div></div><Btn s="sm" icon="edit" onClick={() => setEditTool(t)}>Edit</Btn><Btn s="sm" v="danger" icon="trash" onClick={() => remove("customTools", t.id)}>Delete</Btn></Card>)}
          </>
        )}
        {tab === "logs" && (logList.length === 0 ? <Empty icon="code" title="No tool executions yet" hint="Every tool call (arguments, output, errors, duration) is logged here." /> : (
          <div className="space-y-1.5">{logList.map((l) => <details key={l.id} className="rounded-lg border border-line bg-panel text-sm"><summary className="flex cursor-pointer items-center gap-2 px-3 py-2"><Badge tone={l.error ? "err" : "ok"}>{l.error ? "error" : "ok"}</Badge><code>{l.tool}</code><span className="truncate text-xs text-muted">{l.args}</span><span className="ms-auto text-xs text-muted">{l.ms}ms · {new Date(l.ts).toLocaleTimeString()}</span></summary><pre className="overflow-auto whitespace-pre-wrap border-t border-line p-3 text-xs text-muted" dir="ltr">{l.error ? "ERROR: " + l.error + "\n" : ""}{l.output}</pre></details>)}</div>
        ))}
      </div>
      {edit && <SkillEditor key={edit.id} s={edit} onClose={() => setEdit(null)} />}
      {editTool && <ToolEditor key={editTool.id} t={editTool} onClose={() => setEditTool(null)} />}
    </Page>
  );
}
