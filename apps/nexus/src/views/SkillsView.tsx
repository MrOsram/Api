import { useMemo, useState } from "react";
import type { Skill } from "../core/types";
import { remove, toast, toastT, update, useStore } from "../state/store";
import { runSkill, type StepResult } from "../core/skillRunner";
import { saveSkill, updateAgent, updateProject } from "../state/actions";
import { parseSkillMd, inspect, resolveDependencies, disclosureTrace, DEFAULT_META, LEVEL_COST, type Inspection } from "../core/skills";
import { allTools } from "../core/tools";
import { Badge, Btn, Card, Empty, Input, Modal, Page, Select, Toggle, useT, useTP } from "../ui/kit";
import { cn } from "../utils/cn";

/**
 * Skill library.
 *
 * The list is level 1 (discovery). A card is level 2 (activation). The reference
 * drawer is level 3. Execution steps are level 4 and are inert until approved —
 * which is the whole point of the ladder: a library can be large only because
 * almost none of it is ever loaded.
 */

const LEVELS = [
  { n: 1, key: "Discovery", desc: "Name, description and triggers only. ~60 tokens per skill." },
  { n: 2, key: "Activation", desc: "Summary and playbook for the skills that match the task." },
  { n: 3, key: "References", desc: "One reference file, fetched only when a step needs it." },
  { n: 4, key: "Execution", desc: "Executable steps. Each needs inspection, approval and a permission check." },
];

const SAMPLE = `---
name: repo-triage
description: Triage a bug report against the attached repository.
version: 1.0.0
category: engineering
triggers: [triage, bug report, stack trace]
required-tools: [repo_tree, repo_read_file]
optional-tools: [web_search]
compatibility: repository, coding
risk: low
context-cost: 420
permissions: []
---

## Summary
Find the most likely file and explain the failure path before proposing a fix.

## Activation
1. Read the tree, naming the file that owns the failing entry point.
2. Read only that file. Do not read the whole repository.
3. State the hypothesis, then the smallest change that tests it.

## Execution
- [repo_tree] list the tree: name the owning file
- [repo_read_file] read one file: confirm the hypothesis
`;

function LevelLadder({ active }: { active: number }) {
  const t = useT();
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {LEVELS.map((l) => (
        <div key={l.n} className={cn("rounded-lg border px-2.5 py-2 text-xs", active >= l.n ? "border-accent/40 bg-accent/5" : "border-line")}>
          <div className="flex items-center gap-1.5 font-semibold">{l.n}. {t(l.key)}{active >= l.n && <Badge tone="ok">{t("loaded")}</Badge>}</div>
          <div className="text-muted">{t(l.desc)}</div>
        </div>
      ))}
    </div>
  );
}

function ImportReview({ text, files, origin, onClose }: { text: string; files: { path: string; text: string }[]; origin: string; onClose: () => void }) {
  const t = useT();
  const tp = useTP();
  const skills = useStore((s) => s.skills);
  const known = { toolIds: (() => { try { return allTools().map((x) => x.id); } catch { return []; } })(), skillNames: Object.values(skills).map((x) => x.name) };
  const parsed = useMemo(() => parseSkillMd(text, files), [text, files]); // eslint-disable-line react-hooks/exhaustive-deps
  const insp: Inspection = useMemo(() => inspect(parsed, known), [parsed]); // eslint-disable-line react-hooks/exhaustive-deps
  const deps = useMemo(() => resolveDependencies(parsed, Object.values(skills)), [parsed, skills]);
  const [acceptRisk, setAcceptRisk] = useState(false);
  const install = () => {
    const id = saveSkill({
      name: parsed.name, description: parsed.description, instructions: parsed.instructions,
      requiredTools: parsed.requiredTools, permissions: parsed.permissions, dependencies: parsed.dependencies,
      version: parsed.version, // installed disabled when executable capability exists
      meta: { ...parsed.meta, enabled: !insp.requiresApproval }, scope: "global",
      versions: [{ version: parsed.version, instructions: parsed.instructions, ts: Date.now() }], origin, trusted: false,
    });
    toastT("Installed “{name}” — review and enable it before use", { name: parsed.name }, "ok");
    onClose();
    void id;
  };
  const blocked = insp.blockers.length > 0 || !acceptRisk;
  return (
    <Modal open onClose={onClose} wide title={tp("Inspect skill — {name}", { name: parsed.name })} footer={
      <>
        <Btn v="ghost" onClick={onClose}>{t("Cancel")}</Btn>
        <Btn v="primary" disabled={blocked} onClick={install}>{t("Install skill")}</Btn>
      </>
    }>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="info">v{parsed.version}</Badge><Badge>{parsed.meta.category}</Badge>
          <Badge tone={parsed.meta.risk === "high" ? "err" : parsed.meta.risk === "medium" ? "warn" : "ok"}>{t("risk")}: {parsed.meta.risk}</Badge>
          <Badge>~{parsed.meta.contextCost} {t("tokens")}</Badge>
          {parsed.meta.execution.length > 0 && <Badge tone="warn">{parsed.meta.execution.length} {t("executable step(s)")}</Badge>}
        </div>
        <p className="text-muted">{parsed.description}</p>
        {parsed.meta.triggers.length > 0 && <div className="text-xs"><b>{t("Triggers")}:</b> {parsed.meta.triggers.join(", ")}</div>}
        {parsed.requiredTools.length > 0 && <div className="text-xs"><b>{t("Requires tools")}:</b> <code dir="ltr">{parsed.requiredTools.join(", ")}</code></div>}
        <LevelLadder active={insp.requiresApproval ? 2 : 1} />
        {insp.blockers.map((b) => <p key={b} className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-xs text-red-300"><b>{t("Blocked")}:</b> {b}</p>)}
        {insp.warnings.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-200">
            <div className="mb-1 font-semibold">{t("What this skill does that you should know")}</div>
            <ul className="list-disc space-y-0.5 ps-4">{insp.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        )}
        {deps.missing.length > 0 && <p className="text-xs text-amber-300">{t("Missing dependencies")}: {deps.missing.join(", ")}</p>}
        {deps.cycle.length > 0 && <p className="text-xs text-red-300">{t("Dependency cycle")}: {deps.cycle.join(" → ")}</p>}
        {deps.order.length > 0 && <p className="text-xs text-muted">{t("Install order")}: {deps.order.join(" → ")} → {parsed.name}</p>}
        {parsed.meta.execution.length > 0 && (
          <div className="rounded-lg border border-line px-2.5 py-2 text-xs">
            <div className="mb-1 font-semibold">{t("Executable steps (kept inert until you approve)")}</div>
            {parsed.meta.execution.map((e) => <div key={e.name} className="flex gap-2"><code dir="ltr">{e.tool}</code><span className="text-muted">{e.hint}</span></div>)}
          </div>
        )}
        <label className="flex items-start gap-2 rounded-lg border border-line px-2.5 py-2 text-xs">
          <input type="checkbox" checked={acceptRisk} onChange={(e) => setAcceptRisk(e.target.checked)} className="mt-0.5" />
          <span>{t("I have read this skill and I want to install it with the steps it declares.")}</span>
        </label>
      </div>
    </Modal>
  );
}

function SkillCard({ s }: { s: Skill }) {
  const t = useT();
  const tp = useTP();
  const m = s.meta ?? DEFAULT_META;
  const [open, setOpen] = useState<"ref" | "exec" | null>(null);
  const [steps, setSteps] = useState<StepResult[] | null>(null);
  const agentsAll = useStore((x) => x.agents);
  const [running, setRunning] = useState(false);
  const [refName, setRefName] = useState(m.references[0]?.name ?? "");
  const pid = useStore((x) => x.settings.activeProjectId);
  const project = useStore((x) => x.projects[pid]);
  // Only this project's agents: the assign button and Run steps are both
  // scoped to pid, so an agent from another project must neither be shown as
  // assigned here nor be handed the run (its permissions would gate a run
  // that belongs to this project).
  const assignedTo = Object.values(agentsAll).filter((a) => a.projectId === pid && a.skillIds.includes(s.id)).map((a) => a.name);
  const toggleEnabled = () => update("skills", s.id, (old) => ({ ...old!, meta: { ...m, enabled: !m.enabled } }));
  const ref = m.references.find((r) => r.name === refName);
  return (
    <Card className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-semibold">{s.name}</div>
          <div className="line-clamp-2 text-xs text-muted">{m.summary || s.description}</div>
        </div>
        <Badge>v{s.version}</Badge>
      </div>
      <div className="flex flex-wrap gap-1">
        <Badge tone="info">{m.category}</Badge>
        <Badge tone={m.risk === "high" ? "err" : m.risk === "medium" ? "warn" : "ok"}>{m.risk}</Badge>
        <Badge>~{m.contextCost} tok</Badge>
        {!s.trusted && <Badge tone="warn">{t("untrusted")}</Badge>}
        {m.enabled ? <Badge tone="ok">{t("enabled")}</Badge> : <Badge>{t("disabled")}</Badge>}
        {m.execution.length > 0 && <Badge tone="warn">{m.execution.length} {t("steps")}</Badge>}
      </div>
      {m.triggers.length > 0 && <div className="truncate text-[11px] text-muted">{t("triggers")}: {m.triggers.join(", ")}</div>}
      <div className="text-[11px] text-muted">{assignedTo.length ? `${t("assigned to")}: ${assignedTo.join(", ")}` : t("not assigned to any agent")}</div>
      <div className="flex flex-wrap gap-1.5">
        <Toggle on={m.enabled} label={tp("Enable {name}", { name: s.name })} onChange={toggleEnabled} />
        <Btn s="sm" onClick={() => setOpen(open === "ref" ? null : "ref")}>{t("References")} ({m.references.length})</Btn>
        <Btn s="sm" onClick={() => setOpen(open === "exec" ? null : "exec")}>{t("Steps")} ({m.execution.length})</Btn>
        <Btn s="sm" onClick={() => {
          const list = Object.values(agentsAll).filter((a) => a.projectId === pid);
          const all = list.every((a) => a.skillIds.includes(s.id));
          list.forEach((a) => updateAgent(a.id, { skillIds: all ? a.skillIds.filter((x) => x !== s.id) : [...new Set([...a.skillIds, s.id])] }));
          if (project) updateProject(pid, { skillIds: all ? project.skillIds.filter((x) => x !== s.id) : [...new Set([...project.skillIds, s.id])] });
        }}>{t("Assign to project")}</Btn>
        <Btn s="sm" v="danger" onClick={() => remove("skills", s.id)}>{t("Uninstall")}</Btn>
      </div>
      {open === "ref" && (
        <div className="rounded-lg border border-line p-2 text-xs">
          {m.references.length === 0 ? <span className="text-muted">{t("This skill ships no reference file. Level 3 stays empty.")}</span> : (
            <>
              <Select value={refName} onChange={(e) => setRefName(e.target.value)} aria-label={t("Reference file")}>
                {m.references.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
              </Select>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-bg/60 p-2 font-mono text-[11px]" dir="ltr">{ref?.body}</pre>
            </>
          )}
        </div>
      )}
      {open === "exec" && (
        <div className="space-y-1 rounded-lg border border-line p-2 text-xs">
          {m.execution.length === 0 ? <span className="text-muted">{t("No executable step. This skill is pure guidance.")}</span> : m.execution.map((e) => {
            const r = steps?.find((x) => x.name === e.name);
            return (
              <div key={e.name} className="flex flex-wrap items-center gap-2">
                <code dir="ltr">{e.tool}</code><span className="min-w-0 flex-1 truncate text-muted">{e.hint}</span>
                {r ? <Badge tone={r.status === "done" ? "ok" : r.status === "skipped" ? "info" : r.status === "denied" ? "warn" : "err"}>{r.status}</Badge>
                  : <Badge tone="warn">{m.enabled ? t("needs approval") : t("inert")}</Badge>}
                {r?.output && <span className="w-full truncate font-mono text-[10px] text-muted" dir="ltr">{r.output}</span>}
                {r?.error && <span className="w-full text-[10px] text-red-300">{r.error}</span>}
              </div>
            );
          })}
          {m.execution.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Btn s="sm" v="primary" disabled={running || !m.enabled} onClick={async () => {
                setRunning(true);
                const agents = Object.values(agentsAll).filter((a) => a.projectId === pid && a.skillIds.includes(s.id));
                const res = await runSkill({ skill: s, agent: agents[0] ?? null, projectId: pid, onStep: (r) => setSteps((prev) => [...(prev ?? []).filter((x) => x.name !== r.name), r]) });
                setSteps(res.steps);
                setRunning(false);
                void (res.ok ? toastT("Skill run finished", {}, "ok") : toast(`${s.name}: some steps failed — see the list`, "error"));
              }}>{running ? t("Running…") : t("Run steps")}</Btn>
              <Btn s="sm" disabled={running} onClick={async () => {
                const res = await runSkill({ skill: s, agent: null, projectId: pid, dryRun: true });
                setSteps(res.steps);
              }}>{t("Preview plan")}</Btn>
              {steps && <Btn s="sm" v="ghost" onClick={() => setSteps(null)}>{t("Clear")}</Btn>}
            </div>
          )}
          {m.execution.length > 0 && <p className="pt-1 text-[10px] text-muted">{t("Each step goes through the same permission gate as a normal tool call, and write steps ask first.")}</p>}
        </div>
      )}
    </Card>
  );
}

export function SkillsView() {
  const t = useT();
  const skills = useStore((s) => s.skills);
  const [q, setQ] = useState(""), [cat, setCat] = useState("all");
  const [importText, setImportText] = useState<string | null>(null), [importOrigin, setImportOrigin] = useState("");
  const [files, setFiles] = useState<{ path: string; text: string }[]>([]);
  const list = Object.values(skills);
  const cats = ["all", ...new Set(list.map((s) => (s.meta ?? DEFAULT_META).category))];
  const shown = list.filter((s) => (cat === "all" || (s.meta ?? DEFAULT_META).category === cat) && (!q || `${s.name} ${s.description} ${(s.meta ?? DEFAULT_META).triggers.join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const tokens = list.filter((sk) => (sk.meta ?? DEFAULT_META).enabled !== false).reduce((n) => n + LEVEL_COST.discovery, 0);
  const trace = disclosureTrace({ discovered: list.length, active: [], references: [], steps: [] });
  return (
    <Page title={t("Skills library")} sub={t("Self-contained SKILL.md skills with four-level disclosure")}>
      <div className="mx-auto max-w-5xl space-y-4 page-gutter">
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-semibold">{t("Progressive disclosure")}</span><Badge tone="ok">{tokens} {t("tokens at rest")}</Badge></div>
          <LevelLadder active={tokens ? 1 : 0} />
          <div className="grid gap-1 text-[11px] text-muted sm:grid-cols-2">{trace.map((r) => <div key={r.level}><b>{r.level}</b> · {r.text} · {r.tokens} tok</div>)}</div>
          <p className="text-xs text-muted">{t("Only level 1 is always present. A large library costs almost nothing until a skill matches the task.")}</p>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Btn v="primary" icon="plus" onClick={() => { setImportText(SAMPLE); setImportOrigin("manual"); setFiles([]); }}>{t("New from SKILL.md")}</Btn>
          <label className="inline-flex">
            <span className="sr-only">{t("Import skill folder")}</span>
            <input type="file" multiple className="sr-only" aria-label={t("Import skill folder")} onChange={async (e) => {
              const fs = e.target.files; if (!fs?.length) return;
              const read: { path: string; text: string }[] = [];
              for (const f of Array.from(fs)) read.push({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, text: await f.text() });
              const main = read.find((r) => /skill\.md$/i.test(r.path));
              setFiles(read.filter((r) => r !== main)); setImportText(main?.text ?? read[0]?.text ?? ""); setImportOrigin(main?.path ?? "folder");
              e.target.value = "";
            }} />
            <Btn icon="upload">{t("Import folder / files")}</Btn>
          </label>
          <div className="flex min-w-0 flex-1 gap-2 sm:min-w-56">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search skills")} aria-label={t("Search skills")} />
            <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t("Category")}>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</Select>
          </div>
        </div>

        {shown.length === 0 ? <Empty icon="spark" title={t("No skills yet")} hint={t("Import a SKILL.md file or folder. Nothing is enabled until you review it.")} /> : (
          <div className="grid gap-3 sm:grid-cols-2">{shown.map((s) => <SkillCard key={s.id} s={s} />)}</div>
        )}

        <Card className="space-y-2">
          <div className="text-sm font-semibold">{t("Export")}</div>
          <p className="text-xs text-muted">{t("Skills are portable: export the whole library or one skill as SKILL.md so it can be versioned in git.")}</p>
          <div className="flex flex-wrap gap-2">
            <Btn s="sm" onClick={() => {
              const body = list.map((s) => `---\nname: ${s.name}\nversion: ${s.version}\ncategory: ${(s.meta ?? DEFAULT_META).category}\ntriggers: [${(s.meta ?? DEFAULT_META).triggers.join(", ")}]\n---\n\n${s.instructions}`).join("\n\n<!-- next skill -->\n\n");
              void navigator.clipboard.writeText(body).then(() => toast(t("Library copied as SKILL.md"), "ok"));
            }}>{t("Copy library as SKILL.md")}</Btn>
          </div>
        </Card>
      </div>
      {importText !== null && <ImportReview text={importText} files={files} origin={importOrigin} onClose={() => setImportText(null)} />}
    </Page>
  );
}
