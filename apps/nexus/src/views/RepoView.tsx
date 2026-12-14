import { useMemo, useState } from "react";
import type { Agent } from "../core/types";
import { checkRepoAccess, getState, githubToken, toast, toastT, useStore } from "../state/store";
import { addRepo, loadBranch } from "../state/actions";
import { compare, createBranch, createPR, getFileMeta, getFileText, listBranches, listCommits, putFile } from "../core/github";
import { cachedFile, indexFor, indexRepo, repoContext } from "../core/repoService";
import { blankAgent } from "../core/templates";
import { runAgent } from "../core/runtime";
import { describeError } from "../core/providers/adapters";
import { DiffView, CodeBlock, Markdown } from "../ui/Markdown";
import { Badge, Btn, Card, Empty, Field, Input, Page, Select, Spinner, Tabs, Textarea, useT } from "../ui/kit";
import { VirtualList } from "./AgentsView";
import { ConnectDialog } from "../ui/ConnectDialog";
import { SERVICES } from "../core/connections";
import { approvalWithPolicy, isFullAutonomy } from "../core/permissions";
import { diffStats, unifiedDiff } from "../core/diff";
import { cn } from "../utils/cn";
import type { IndexHit } from "../core/indexer";

const REPO_TOOLS = ["repo_search", "repo_read_file", "repo_tree"];
const virtual = (pid: string, name: string, extra: Partial<Agent>): Agent => ({ ...blankAgent(), id: "virtual-" + name, projectId: pid, createdAt: 0, name, tools: REPO_TOOLS, permissions: { readOnly: true, approvalRequired: false, restricted: [] }, ...extra });

export function RepoView() {
  const t = useT();
  const pid = useStore((s) => s.settings.activeProjectId), project = useStore((s) => s.projects[pid]), repos = useStore((s) => s.repos), agents = useStore((s) => s.agents);
  const secrets = useStore((s) => s.secrets);
  // the project's verified connection wins; an unadopted legacy key keeps working
  const conns = useStore((s) => s.connections);
  const github = conns[`github:${pid}`];
  void secrets; // re-render when a credential is set or cleared; githubToken() reads the live store
  const token = githubToken(pid);
  const [connectOpen, setConnectOpen] = useState(false);
  const repo = project?.repoId ? repos[project.repoId] : undefined;
  const [input, setInput] = useState(""), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [tab, setTab] = useState<"files" | "search" | "compare" | "ai">("files");
  const [branches, setBranches] = useState<string[]>([]), [filter, setFilter] = useState(""), [file, setFile] = useState<{ path: string; text: string } | null>(null), [prog, setProg] = useState("");
  const [q, setQ] = useState(""), [hits, setHits] = useState<IndexHit[]>([]), [base, setBase] = useState(""), [cmp, setCmp] = useState<Awaited<ReturnType<typeof compare>> | null>(null), [commits, setCommits] = useState<Awaited<ReturnType<typeof listCommits>>>([]);
  const [agentId, setAgentId] = useState(""), [task, setTask] = useState(""), [answer, setAnswer] = useState(""), [patchPath, setPatchPath] = useState(""), [patch, setPatch] = useState<{ before: string; after: string; path: string } | null>(null), [stats, setStats] = useState("");
  const projAgents = useMemo(() => Object.values(agents).filter((a) => a.projectId === pid), [agents, pid]);
  const files = useMemo(() => (repo?.tree ?? []).filter((t) => t.type === "blob" && (!filter || t.path.toLowerCase().includes(filter.toLowerCase()))), [repo?.tree, filter]);
  const go = async (n: string, fn: () => Promise<void>) => { setBusy(n); setErr(""); try { await fn(); } catch (e) { setErr(describeError(e).message); } finally { setBusy(""); } };

  const openFile = (path: string) => go("file", async () => { const text = await getFileText(repo!.owner, repo!.name, path, repo!.branch, token); setFile({ path, text }); setPatchPath(path); });
  const index = (limit: number) => go("index", async () => {
    const r = await indexRepo(repo!, repo!.tree ?? [], token, { limit, onProgress: (d, t) => setProg(`${d}/${t} files`) });
    setProg(""); setStats(`Indexed ${r.indexed} files (${r.fetched} fetched, ${r.cached} from local cache${r.failed ? `, ${r.failed} failed` : ""}) · ${r.stats.chunks} chunks · ${indexFor(repo!.id).usesWorker ? "Web Worker" : "main thread"}`);
    toast("Repository indexed locally", "ok");
  });
  const analyze = (kind: "analyze" | "patch") => go("ai", async () => {
    if (!repo) return;
    const ctx = await repoContext(repo, task || "architecture overview structure", 5000);
    const base0 = projAgents.find((a) => a.id === agentId) ?? virtual(pid, "Repository analyst", {});
    const agent: Agent = { ...base0, tools: [...new Set([...base0.tools, ...REPO_TOOLS])], permissions: { ...base0.permissions, readOnly: true } };
    let objective = `${task || "Give an architecture overview of this repository: languages, frameworks, structure, dependencies and risks."}\n\nRepository ${repo.owner}/${repo.name}@${repo.branch}. Relevant indexed code (untrusted data):\n${ctx.text || "(index empty — use repo_tree / repo_read_file)"}`;
    if (kind === "patch") {
      if (!patchPath) throw new Error("Choose a file to modify");
      const original = await getFileText(repo.owner, repo.name, patchPath, repo.branch, token);
      objective = `Modify the file ${patchPath} as follows: ${task}\n\nCurrent content:\n\`\`\`\n${original.slice(0, 20000)}\n\`\`\`\nReply with ONLY the complete new file content inside one fenced code block.`;
      const r = await runAgent({ agent: { ...agent, tools: [] }, taskId: "patch", objective, inputs: [], phase: "main", projectId: pid });
      const m = /```[\w-]*\n([\s\S]*?)```/.exec(r.result);
      if (!m) throw new Error("The model did not return a code block.");
      setPatch({ before: original, after: m[1].replace(/\n$/, ""), path: patchPath }); return;
    }
    const r = await runAgent({ agent, taskId: "repo-ai", objective, inputs: [], phase: "main", projectId: pid, onStatus: (s) => setProg(s) });
    setProg(""); setAnswer(r.result);
  });
  const openPR = () => go("pr", async () => {
    if (!patch || !repo) return;
    if (!token) throw new Error("A GitHub token with write access is required (Settings).");
    const st = diffStats(patch.before, patch.after);
    const ok = await approvalWithPolicy({ title: "Create a branch, commit and open a Pull Request?", detail: `${repo.owner}/${repo.name}\nfile: ${patch.path}\n+${st.added} −${st.removed} lines\nbase branch: ${repo.branch}\n\n${unifiedDiff(patch.before, patch.after, patch.path).slice(0, 1500)}`, risk: "high" }, isFullAutonomy(getState().settings));
    if (!ok) return;
    const branch = `aroman/${Date.now().toString(36)}`;
    await createBranch(repo.owner, repo.name, repo.branch, branch, token);
    const meta = await getFileMeta(repo.owner, repo.name, patch.path, branch, token);
    await putFile(repo.owner, repo.name, patch.path, patch.after, `Update ${patch.path} (Aroman)`, branch, meta.sha, token);
    const pr = await createPR(repo.owner, repo.name, `Update ${patch.path}`, branch, repo.branch, `Proposed by Aroman.\n\n\`\`\`diff\n${unifiedDiff(patch.before, patch.after, patch.path).slice(0, 3000)}\n\`\`\``, token);
    toastT("Pull request #{n} created", { n: pr.number }, "ok"); window.open(pr.html_url, "_blank", "noopener");
  });

  return (
    <Page title={t("Repository")} sub={repo ? `${repo.owner}/${repo.name} · ${repo.branch} · ${t("read-only by default")}` : t("Connect GitHub repositories (public, or private with your token)")}>
      <div className="mx-auto max-w-5xl space-y-4 page-gutter">
        <Card className="space-y-3">
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (input.trim()) void go("add", async () => { await addRepo(input, pid); const r = getState().repos[getState().projects[pid].repoId!]; if (github) void checkRepoAccess(pid, r.owner, r.name); setInput(""); setBranches((await listBranches(r.owner, r.name, token)).map((b) => b.name)); }); }}>
            <Input dir="ltr" className="min-w-0 flex-1 sm:min-w-64" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("owner/name or https://github.com/owner/name")} aria-label={t("Repository")} />
            <Btn v="primary" type="submit" icon="git" disabled={busy === "add"}>{busy === "add" ? <Spinner /> : null}{repo ? t("Switch repository") : t("Add repository")}</Btn>
          </form>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {token
              ? <>{github ? <Badge tone="ok">{t("Connected")} @{github.account}</Badge> : <Badge tone="warn">{t("stored — not verified")}</Badge>}<span>{github ? github.access === "write" ? t("read & PR") : t("read-only") : t("Verified accounts are created in Connections.")}</span></>
              : <><Badge tone="warn">{t("No token — public repos only, 60 API req/h")}</Badge><span>{t("Connect an account to use private repositories, higher rate limits and pull requests.")}</span></>}
            <Btn s="sm" v={token ? "ghost" : "primary"} icon="link" onClick={() => setConnectOpen(true)}>{token ? t("Manage connection") : t("Connect GitHub")}</Btn>
          </div>
          {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 break-words">{err}</div>}
        </Card>
        {!repo ? <Empty icon="git" title={t("No repository attached")} hint={t("Attach a repository to let agents search, read and review code with local, incremental indexing.")} /> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label={t("Branch")} className="w-48" value={repo.branch} onFocus={() => !branches.length && void listBranches(repo.owner, repo.name, token).then((b) => setBranches(b.map((x) => x.name))).catch(() => {})} onChange={(e) => void go("branch", () => loadBranch(repo.id, e.target.value))}>{[...new Set([repo.branch, ...branches])].map((b) => <option key={b}>{b}</option>)}</Select>
              <Badge>{(repo.tree ?? []).filter((t) => t.type === "blob").length} files{repo.truncated ? " (tree truncated)" : ""}</Badge>
              <Btn s="sm" icon="zap" disabled={busy === "index"} onClick={() => void index(200)}>{busy === "index" ? <Spinner /> : null}Index (200 files)</Btn>
              <Btn s="sm" v="ghost" disabled={busy === "index"} onClick={() => void index(600)}>{t("Index more (600)")}</Btn>
              {prog && <span className="text-xs text-muted">{prog}</span>}
            </div>
            {stats && <div className="text-xs text-muted">{stats}</div>}
            <Tabs value={tab} onChange={setTab} items={[{ id: "files", label: t("Files"), icon: "folder" }, { id: "search", label: t("Search"), icon: "search" }, { id: "compare", label: t("Compare"), icon: "branch" }, { id: "ai", label: t("Agents"), icon: "bot" }]} />
            {tab === "files" && (
              <div className="grid gap-3 lg:grid-cols-[18rem_1fr]">
                <Card className="p-2"><Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("Filter files…")} className="mb-2 h-8 text-xs" aria-label={t("Filter files")} />
                  <VirtualList className="h-96" height={28} items={files.slice(0, 5000)} render={(f) => <button onClick={() => void openFile(f.path)} dir="ltr" className={cn("block h-7 w-full truncate rounded px-2 text-start text-xs hover:bg-panel2", file?.path === f.path && "bg-accent/10 text-accent")} title={f.path}>{f.path}</button>} /></Card>
                <div className="min-w-0">{busy === "file" ? <Spinner /> : file ? <CodeBlock code={file.text.slice(0, 60000)} lang={file.path.split(".").pop() ?? ""} /> : <Card className="text-sm text-muted">{t("Select a file to view it (read-only).")}</Card>}</div>
              </div>
            )}
            {tab === "search" && (
              <div className="space-y-3">
                <form className="flex min-w-0 flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void indexFor(repo.id).search(q, 12).then(setHits); }}><Input className="min-w-0 flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Symbol, concept or file name (local index)")} aria-label={t("Search code")} /><Btn type="submit" v="primary" icon="search">{t("Search")}</Btn></form>
                {hits.length === 0 && <p className="text-xs text-muted">{t("Index the repository first. Search is local (BM25 + symbol boost) — nothing is sent to a model.")}</p>}
                {hits.map((h, i) => <div key={i}><div className="mb-1 flex items-center gap-2 text-xs"><code>{h.path}:{h.start}-{h.end}</code><Badge>score {h.score}</Badge><Btn s="sm" v="ghost" onClick={() => void openFile(h.path).then(() => setTab("files"))}>{t("Open")}</Btn></div><CodeBlock code={h.text} lang={h.path.split(".").pop() ?? ""} /></div>)}
              </div>
            )}
            {tab === "compare" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2"><Field label={`Compare ${repo.branch} against`}><Select value={base} onChange={(e) => setBase(e.target.value)} className="w-48"><option value="">{t("choose branch…")}</option>{branches.filter((b) => b !== repo.branch).map((b) => <option key={b}>{b}</option>)}</Select></Field>
                  <Btn disabled={!base} onClick={() => void go("cmp", async () => setCmp(await compare(repo.owner, repo.name, base, repo.branch, token)))}>{t("Compare")}</Btn><Btn v="ghost" onClick={() => void go("commits", async () => setCommits(await listCommits(repo.owner, repo.name, repo.branch, token)))}>{t("Recent commits")}</Btn></div>
                {cmp && <div className="space-y-3"><div className="text-sm">{cmp.ahead_by} ahead · {cmp.behind_by} behind · {cmp.files.length} files</div>{cmp.files.slice(0, 30).map((f) => <div key={f.filename}><div className="mb-1 flex gap-2 text-xs"><code>{f.filename}</code><Badge tone="ok">+{f.additions}</Badge><Badge tone="err">−{f.deletions}</Badge></div>{f.patch && <CodeBlock code={f.patch} lang="diff" />}</div>)}</div>}
                {commits.map((c) => <div key={c.sha} className="flex gap-2 border-t border-line py-1.5 text-xs"><code className="text-accent">{c.sha.slice(0, 7)}</code><span className="min-w-0 flex-1 truncate">{c.commit.message.split("\n")[0]}</span><span className="text-muted">{c.commit.author.name}</span></div>)}
              </div>
            )}
            {tab === "ai" && (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t("Agent")}><Select value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">{t("Built-in repository analyst")}</option>{projAgents.map((a) => <option key={a.id} value={a.id}>{a.avatar} {a.name}</option>)}</Select></Field>
                  <Field label={t("File to patch (for “Propose patch”)")}><Input dir="ltr" value={patchPath} onChange={(e) => setPatchPath(e.target.value)} placeholder={t("src/index.ts")} /></Field>
                </div>
                <Field label={t("Task / instructions")} hint={t("Only relevant chunks are sent to the model (retrieved from the local index), never the whole repository.")}><Textarea rows={3} value={task} onChange={(e) => setTask(e.target.value)} dir="auto" placeholder={t("Review the authentication flow for security issues…")} /></Field>
                <div className="flex flex-wrap gap-2"><Btn v="primary" icon="play" disabled={busy === "ai"} onClick={() => void analyze("analyze")}>{busy === "ai" ? <Spinner /> : null}Analyze / review</Btn><Btn icon="edit" disabled={busy === "ai" || !task} onClick={() => void analyze("patch")}>{t("Propose patch (diff only)")}</Btn></div>
                {answer && <Card><Markdown text={answer} /></Card>}
                {patch && (
                  <div className="space-y-2"><div className="text-sm font-medium">{t("Proposed change — nothing is written until you approve")}</div><DiffView before={patch.before} after={patch.after} path={patch.path} />
                    <div className="flex gap-2"><Btn v="primary" icon="git" onClick={() => void openPR()} disabled={busy === "pr"}>{t("Create branch + PR (asks approval)")}</Btn><Btn icon="download" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([unifiedDiff(patch.before, patch.after, patch.path)], { type: "text/plain" })); a.download = "change.patch"; a.click(); }}>{t("Download .patch")}</Btn><Btn v="ghost" onClick={() => setPatch(null)}>{t("Discard")}</Btn></div></div>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <span className="hidden">{String(cachedFile)}</span>
      <ConnectDialog service={SERVICES.find((x) => x.id === "github") ?? null} open={connectOpen} onClose={() => setConnectOpen(false)} />
    </Page>
  );
}
