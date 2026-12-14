import { useEffect, useMemo, useRef, useState } from "react";
import { allowGithubWrites, checkRepoAccess, disconnectGithub, githubToken, githubWriteBlockers, patchSettings, toast, useStore, verifyGithub } from "../state/store";
import { addRepo } from "../state/actions";
import { listUserRepos, parseRepo } from "../core/github";
import { SERVICES, capabilityChips, connId, rateLine } from "../core/connections";
import type { Connection, RepoRef } from "../core/types";
import { Badge, Btn, Card, Icon, Input, Page, Spinner, Tabs, useT, useTP } from "../ui/kit";
import { ConnectDialog } from "../ui/ConnectDialog";
import { cn } from "../utils/cn";

const KIND_TEXT: Record<string, string> = {
  "fine-grained": "fine-grained",
  classic: "classic",
  oauth: "OAuth app",
  unknown: "unknown format",
};

const fmtWhen = (ts?: number) => (ts ? new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const initials = (name: string) => name.slice(0, 2).toUpperCase();

/* ------------------------------------------------------------------ hero --- */
/** A quiet, typographic header: eyebrow, one sentence of purpose, and the truth about how auth works here. */
function Hero({ connected }: { connected?: Connection }) {
  const t = useT();
  return (
    <section className="relative overflow-hidden rounded-2xl border border-line bg-panel">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{ background: "radial-gradient(120% 90% at 100% 0%, color-mix(in oklab, var(--accent) 22%, transparent), transparent 60%)" }} />
      <div className="relative space-y-3 p-5 sm:p-6">
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
          <span className="size-1.5 rounded-full bg-accent" /> {t("External accounts")}
        </div>
        <h2 className="max-w-xl text-xl font-semibold tracking-tight sm:text-2xl">{t("After you connect, the agent can do the work itself.")}</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted">{t("One verified credential per project. The agent reads code, searches it, proposes patches and opens pull requests — inside the limits you granted, never past them.")}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-bg/60 px-2 py-1"><Icon n="lock" className="size-3" />{t("verified before storing")}</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-bg/60 px-2 py-1"><Icon n="shield" className="size-3" />{t("every write asks approval")}</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-bg/60 px-2 py-1"><Icon n="globe" className="size-3" />{t("talks straight to api.github.com")}</span>
          <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-1", connected ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-line bg-bg/60")}>
            <Icon n={connected ? "check" : "x"} className="size-3" />{connected ? t("account connected") : t("no account yet")}
          </span>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------- permission --- */
/**
 * The capability matrix, in plain language, derived from `githubPermissions` —
 * so the list the user reads and the parameters the grant URL carries cannot
 * disagree. “Full access” is the honest label only when every write group is on.
 */
const CAPABILITY_GROUPS = [
  { id: "read", label: "Read", hint: "Files, trees, search, commits, comparisons, pull request and Action status. Nothing can change.", write: false },
  { id: "branch", label: "Branches & commits", hint: "Create a branch, commit a file, delete a non-default branch.", write: true },
  { id: "pr", label: "Pull requests", hint: "Open, review and merge — each one behind an approval card.", write: true },
  { id: "issues", label: "Issues", hint: "Open, comment and close issues.", write: true },
  { id: "ci", label: "Actions & releases", hint: "Trigger a workflow run, tag a commit, publish a release.", write: true },
  { id: "gist", label: "Gists", hint: "Create secret (unlisted) gists. Needs the account permission GitHub cannot pre-fill.", write: true },
] as const;

function PermissionPanel({ connection, onGrant }: { connection?: Connection; onGrant: (access: "read" | "write") => void }) {
  const t = useT();
  const hasWrite = connection?.access === "write" || (connection?.tokenKind === "classic" && connection.scopes.some((s) => s === "repo" || s === "public_repo"));
  const items = CAPABILITY_GROUPS.map((g) => ({ id: g.id, label: t(g.label), hint: t(g.hint), write: g.write }));
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("What the agent may do")}</h3>
        <Badge tone={hasWrite ? "ok" : "neutral"}>{t(hasWrite ? "full write access" : "read-only")}</Badge>
      </div>
      <ul className="divide-y divide-line">
        {items.map((i) => {
          const granted = i.write ? !!hasWrite : !!connection;
          return (
            <li key={i.id} className="flex items-start gap-3 py-2.5">
              <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border", granted ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-line bg-panel2 text-muted")}>
                <Icon n={granted ? "check" : "x"} className="size-3" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-sm">{i.label}{i.write && <span className="rounded border border-line px-1 font-mono text-[9.5px] uppercase tracking-wide text-muted">{t("write")}</span>}</div>
                <p className="text-[11.5px] leading-snug text-muted">{i.hint}</p>
              </div>
              {!granted && <button type="button" className="min-h-9 min-w-10 shrink-0 rounded-md px-2 py-1 text-[11px] text-accent hover:bg-panel2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50" onClick={() => onGrant(i.write ? "write" : "read")}>{t("Grant")}</button>}
            </li>
          );
        })}
      </ul>
      {!connection && <Btn v="primary" className="w-full" icon="lock" onClick={() => onGrant("write")}>{t("Grant full access on GitHub")}</Btn>}
      {connection && !hasWrite && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/8 p-2.5 text-[11px] text-amber-300">
          {t("This connection can read but not write. “Add write access” opens GitHub with every write permission pre-filled — the repository stays attached.")}
          <Btn s="sm" v="primary" className="mt-2" icon="lock" onClick={() => onGrant("write")}>{t("Add write access")}</Btn>
        </div>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- receipt --- */
/** Every fact about the live connection, arranged so the important ones come first. */
function Receipt({ c, onRecheck, busy, trusted }: { c: Connection; busy: boolean; onRecheck: () => void; trusted: boolean }) {
  const t = useT();
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("Live connection")}</h3>
        <Btn s="sm" v="ghost" icon="refresh" disabled={busy} onClick={onRecheck}>{busy ? <Spinner /> : null}{t("Re-check")}</Btn>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-[11px]">
        <div><dt className="text-[9.5px] uppercase tracking-[0.14em] text-muted">{t("Account")}</dt><dd className="mt-0.5 truncate text-fg">@{c.account}</dd></div>
        <div><dt className="text-[9.5px] uppercase tracking-[0.14em] text-muted">{t("Token type")}</dt><dd className="mt-0.5 truncate text-fg">{t(KIND_TEXT[c.tokenKind] ?? "unknown format")}</dd></div>
        <div><dt className="text-[9.5px] uppercase tracking-[0.14em] text-muted">{t("Rate limit")}</dt><dd className="mt-0.5 truncate text-fg" dir="ltr">{c.rateLimit ? `${c.rateLimit.remaining.toLocaleString()} / ${c.rateLimit.limit.toLocaleString()}` : "—"}</dd></div>
        <div><dt className="text-[9.5px] uppercase tracking-[0.14em] text-muted">{t("Verified")}</dt><dd className="mt-0.5 truncate text-fg">{fmtWhen(c.lastVerifiedAt)}</dd></div>
        <div className="col-span-2"><dt className="text-[9.5px] uppercase tracking-[0.14em] text-muted">{t("Scopes")}</dt><dd className="mt-0.5 truncate text-fg" dir="ltr">{c.scopes.length ? c.scopes.join(", ") : t("not reported by fine-grained tokens")}</dd></div>
      </dl>
      {!trusted && <p className="rounded-md border border-amber-500/25 bg-amber-500/8 px-2.5 py-1.5 text-[11px] text-amber-300">{t("Memory-only credential: it is gone after a reload.")}</p>}
      {c.rateLimit && <div className="pt-0.5"><div className="h-1 overflow-hidden rounded-full bg-panel2"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, Math.min(100, (c.rateLimit.remaining / Math.max(1, c.rateLimit.limit)) * 100))}%` }} /></div><div className="mt-1 text-[10px] text-muted">{t("requests left this hour")}</div></div>}
    </Card>
  );
}

/* ---------------------------------------------------------------- GitHub --- */
function GitHubSection({ connection, pid, repo, onManage }: { connection?: Connection; pid: string; repo?: RepoRef; onManage: (access?: "read" | "write") => void }) {
  const t = useT();
  const tp = useTP();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [dropOpen, setDropOpen] = useState(false);
  const trusted = useStore((s) => !!s.vault.exists && s.settings.persistSecrets && !s.vault.locked);
  const legacy = useStore((s) => (connection ? undefined : s.secrets.github ?? s.secrets[`provider:github:${pid}`]));
  const chips = useMemo(() => (connection ? capabilityChips(connection) : null), [connection]);

  const run = async (name: string, fn: () => Promise<void>) => { setBusy(name); setErr(""); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } };
  const verify = () => run("verify", async () => { const c = await verifyGithub(pid); toast(tp("Verified · {account}", { account: c.account }), "ok"); if (repo) await checkRepoAccess(pid, repo.owner, repo.name); });
  // How write access is proven without writing: GitHub reports `permissions.push`
  // on the repository object itself. No commit, no branch, no probe file.
  const probeWrite = () => run("access", async () => {
    if (!repo) return;
    const r = await checkRepoAccess(pid, repo.owner, repo.name);
    const ok = r.read && r.write;
    toast(ok
      ? tp("Write confirmed on {repo} — GitHub reports push access.", { repo: `${repo.owner}/${repo.name}` })
      : r.read ? t("Read works, but GitHub does not report push access for this account on the repository.") : t("This account cannot read that repository"),
    ok ? "ok" : "error");
  });

  if (!connection) {
    return (
      <div className="grid gap-3 lg:grid-cols-[1.25fr_1fr]">
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="grid size-11 place-items-center rounded-xl border border-line bg-gradient-to-br from-panel2 to-bg"><Icon n="git" className="size-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-semibold">{t("GitHub")} <Badge>{t("not connected")}</Badge></div>
              <p className="text-xs text-muted">{t("Connect an account to use private repositories, higher rate limits and pull requests.")}</p>
            </div>
          </div>
          {legacy && <div className="rounded-lg border border-amber-500/25 bg-amber-500/8 p-3 text-xs text-amber-300">{t("A GitHub token is present from Settings but has not been verified. Connecting will replace it with a scoped, verified connection.")}</div>}
          <div className="grid gap-2 sm:grid-cols-3">
            {[["60 → 5k", t("requests per hour"), "zap"], [t("Private"), t("repositories you pick"), "lock"], [t("Approval"), t("on every write"), "shield"]].map(([big, small, icon]) => (
              <div key={String(big)} className="rounded-xl border border-line bg-bg/50 p-2.5">
                <Icon n={String(icon)} className="mb-1.5 size-3.5 text-accent" />
                <div className="font-mono text-xs font-semibold">{big}</div>
                <div className="text-[10.5px] leading-tight text-muted">{small}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn v="primary" icon="lock" onClick={() => onManage("write")}>{t("Connect GitHub")}</Btn>
            <Btn v="ghost" icon="info" onClick={() => onManage()}>{t("Why not “Sign in with GitHub”?")}</Btn>
          </div>
        </Card>
        <PermissionPanel onGrant={(a) => onManage(a)} />
      </div>
    );
  }

  const canSee = connection.canRead;
  return (
    <div className="grid gap-3 lg:grid-cols-[1.25fr_1fr]">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {connection.avatar
            ? <img src={connection.avatar} alt="" width={44} height={44} className="size-11 rounded-xl border border-line object-cover" />
            : <div className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-accent to-sky-500 text-sm font-semibold text-white">{initials(connection.account)}</div>}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{connection.displayName ?? connection.account}</span>
              <span className="font-mono text-xs text-muted">@{connection.account}</span>
              <Badge tone="ok">{t("connected")}</Badge>
              <Badge tone={connection.access === "write" ? "ok" : "neutral"}>{t(connection.access === "write" ? "full write access" : "read-only")}</Badge>
            </div>
            <p className="text-xs text-muted">{t("Verified")} {fmtWhen(connection.lastVerifiedAt)}{connection.rateLimit ? ` · ${rateLine(connection)}` : ""}</p>
          </div>
          <div className="flex gap-2">
            <Btn s="sm" v="ghost" icon="refresh" disabled={busy === "verify"} onClick={() => void verify()}>{busy === "verify" ? <Spinner /> : null}{t("Re-check")}</Btn>
            <Btn s="sm" v="ghost" icon="plug" onClick={() => onManage()}>{t("Manage")}</Btn>
          </div>
        </div>

        {chips && (chips.read.length + chips.write.length + chips.unknown.length > 0) && (
          <div className="flex flex-wrap gap-1.5">
            {chips.read.map((c) => <Badge key={c} tone="ok" className="font-mono">{t(c)}</Badge>)}
            {chips.write.map((c) => <Badge key={c} tone="info" className="font-mono">{t(c)}</Badge>)}
            {chips.unknown.map((c) => <Badge key={c} tone="warn" className="font-mono">{t(c)}</Badge>)}
          </div>
        )}

        <div className="rounded-xl border border-line bg-bg/50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t("Repository access")}</span>
            {repo && (
              <div className="flex items-center gap-1.5">
                {canSee === undefined ? <Badge>{t("not checked")}</Badge> : canSee ? <Badge tone="ok">{t("read ✓")}</Badge> : <Badge tone="err">{t("no access")}</Badge>}
                {connection.canWrite === true && <Badge tone="info">{t("write ✓")}</Badge>}
                {connection.canWrite === false && <Badge tone="warn">{t("no write")}</Badge>}
              </div>
            )}
          </div>
          {repo ? (
            <div className="space-y-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Icon n="folder" className="size-4 text-muted" />
                <span className="font-mono text-xs" dir="ltr">{repo.owner}/{repo.name}</span>
                <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted" dir="ltr">{repo.branch}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Btn s="sm" icon="check" disabled={busy === "access"} onClick={() => void run("access", async () => { const r = await checkRepoAccess(pid, repo.owner, repo.name); toast(r.read ? t("The account can read this repository") : t("This account cannot read that repository"), r.read ? "ok" : "error"); })}>{busy === "access" ? <Spinner /> : null}{t("Test read + write")}</Btn>
                <span className="self-center text-[10.5px] text-muted">{t("Reads permissions.push — no request that changes anything is sent.")}</span>
                <Btn s="sm" v="ghost" icon="right" onClick={() => patchSettings({ view: "repo" })}>{t("Open Repository")}</Btn>
              </div>
            </div>
          ) : (
            <p className="p-3 text-xs text-muted">{t("No repository attached to this project yet — add one in Repository, or let a tool ask for it.")}</p>
          )}
        </div>
        {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 break-words">{err}</div>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="text-[11px] text-muted">{t("Token is scoped to this project only. Never exported.")}</p>
          <div className="flex flex-wrap gap-2">
            {connection.access !== "write" && <Btn s="sm" v="ghost" icon="lock" onClick={() => onManage("write")}>{t("Add write access")}</Btn>}
            {connection.canWrite === false && connection.access === "write" && (
              <Btn s="sm" v="ghost" icon="refresh" disabled={busy === "access"} onClick={() => void probeWrite()}>{t("Re-test write")}</Btn>
            )}
            {dropOpen ? (
              <span className="flex items-center gap-1.5">
                <span className="text-[11px] text-muted">{t("Also detach the repository?")}</span>
                <Btn s="sm" v="danger" onClick={() => void run("drop", async () => { await disconnectGithub(pid); setDropOpen(false); toast(t("GitHub disconnected"), "ok"); })}>{busy === "drop" ? <Spinner /> : null}{t("Yes, detach")}</Btn>
                <Btn s="sm" v="ghost" onClick={() => setDropOpen(false)}>{t("No")}</Btn>
              </span>
            ) : (
              <Btn s="sm" v="danger" icon="x" onClick={() => setDropOpen(true)}>{t("Disconnect")}</Btn>
            )}
          </div>
        </div>
      </Card>
      <div className="space-y-3">
        <Receipt c={connection} busy={busy === "verify"} onRecheck={() => void verify()} trusted={trusted} />
        <Card className="space-y-1.5">
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t("What this unlocks")}</h3>
          <ul className="space-y-1 text-[11.5px] text-muted">
            <li className="flex gap-1.5"><Icon n="check" className="mt-0.5 size-3 shrink-0 text-emerald-400" />{t("Repository: add private repositories, browse, search, compare and index them.")}</li>
            <li className="flex gap-1.5"><Icon n="check" className="mt-0.5 size-3 shrink-0 text-emerald-400" />{connection.access === "write"
              ? t("Write tools on this project's agents: branch, commit, delete file, open/review/merge PR, issue, dispatch, tag, release, gist.")
              : t("Agents get the read tools: files, search, commits, comparisons, pull request and Action status.")}</li>
            <li className="flex gap-1.5"><Icon n="check" className="mt-0.5 size-3 shrink-0 text-emerald-400" />{connection.access === "write" ? t("Every write stops at the approval card first; nothing changes on GitHub without a click.") : t("Read-only: every write is refused before a request leaves the page.")}</li>
          </ul>
        </Card>
        <WriteBlockers pid={pid} />
      </div>
    </div>
  );
}

/**
 * A tool on an agent is not a permission. When a connected write tool is blocked
 * by the agent's own table, the fix is one click here — and it sets `ask`, not
 * `auto`, so every write still lands on the approval card.
 */
function WriteBlockers({ pid }: { pid: string }) {
  const t = useT();
  const tp = useTP();
  // subscribe so the list disappears the moment an agent is fixed
  useStore((s) => s.agents);
  const blockers = githubWriteBlockers(pid);
  if (!blockers.length) return null;
  return (
    <Card className="space-y-2 border-amber-500/25 bg-amber-500/6">
      <div className="flex items-center gap-2">
        <Icon n="alert" className="size-4 text-amber-400" />
        <h3 className="text-sm font-semibold">{t("Write tools are installed but blocked")}</h3>
      </div>
      <p className="text-[11.5px] text-muted">
        {t("These agents carry the GitHub write tools, but their own permissions refuse them. Allowing writes keeps the approval card in front of every change.")}
      </p>
      <ul className="divide-y divide-line/60">
        {blockers.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
            <span className="font-medium">{b.name}</span>
            <Badge tone="warn">{t(b.reason === "readOnly" ? "agent is read-only" : b.reason === "restricted" ? "tool restricted" : "repo.write denied")}</Badge>
            <Btn s="sm" v="ghost" className="ms-auto" icon="check" onClick={() => { allowGithubWrites(b.id); toast(tp("“{agent}” may now write to GitHub — each change still asks first.", { agent: b.name }), "ok"); }}>{t("Allow with approval")}</Btn>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ------------------------------------------------------------ add a repo --- */
function AddRepoTab({ connection, pid }: { connection?: Connection; pid: string }) {
  const t = useT();
  const tp = useTP();
  const [q, setQ] = useState("");
  const [mine, setMine] = useState<{ full_name: string; private: boolean; updated_at: string; language?: string }[] | null>(null);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const loaded = useRef(false);

  const load = async (page = 1) => {
    const token = githubToken(pid);
    if (!token) return;
    setBusy(page === 1 ? "list" : "more"); setErr("");
    try {
      const result = await listUserRepos(token, page);
      const rows = result.repos.map((r) => ({ full_name: r.full_name, private: r.private, updated_at: r.updated_at, language: r.language ?? undefined }));
      setMine((current) => page === 1 ? rows : [...new Map([...(current ?? []), ...rows].map((r) => [r.full_name, r])).values()]);
      setNextPage(result.nextPage);
    } catch (e) { setErr(tp("GitHub answered {message}", { message: (e as Error).message })); } finally { setBusy(""); }
  };
  useEffect(() => { if (!connection || loaded.current) return; loaded.current = true; void load(); }, [connection]); // eslint-disable-line react-hooks/exhaustive-deps

  const attach = async (full: string) => {
    setBusy(full); setErr("");
    try {
      const p = parseRepo(full);
      if (!p) throw new Error(t("Use owner/name or a GitHub URL."));
      await addRepo(full, pid);
      const r = await checkRepoAccess(pid, p.owner, p.name);
      toast(r.read ? t("Repository attached") : t("Repository attached — but this account cannot read it"), r.read ? "ok" : "error");
    } catch (e) { setErr(tp("Could not attach: {message}", { message: (e as Error).message })); } finally { setBusy(""); }
  };
  const list = useMemo(() => (mine ?? []).filter((r) => !q || r.full_name.toLowerCase().includes(q.toLowerCase())), [mine, q]);
  const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_18rem]">
      <Card className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Input dir="ltr" value={q} onChange={(e) => setQ(e.target.value)} placeholder="owner/name" className="min-w-0 flex-1 sm:min-w-48 font-mono text-xs" aria-label={t("Repository")} />
          <Btn v="primary" icon="folder" disabled={!/^[\w.-]+\/[\w.-]+$/.test(q.trim()) || !!busy} onClick={() => void attach(q.trim())}>{busy === q.trim() ? <Spinner /> : null}{t("Attach repository")}</Btn>
          <Btn v="ghost" icon="refresh" disabled={!connection || !!busy} onClick={() => { setMine(null); setNextPage(null); void load(1); }}>{busy === "list" ? <Spinner /> : null}{t("Load my repositories")}</Btn>
        </div>
        {!connection && <p className="text-xs text-muted">{t("Connect GitHub to list private repositories. Public ones can be attached without an account from the Repository view.")}</p>}
        {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 break-words">{err}</div>}
        {busy === "list" && <div className="space-y-1.5">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-8 rounded-lg border border-line" />)}</div>}
        {list.length > 0 && (
          <ul className="max-h-[22rem] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {list.map((r) => (
              <li key={r.full_name} className="flex items-center gap-2.5 px-3 py-2 text-xs transition hover:bg-panel2/60">
                <Icon n="lock" className={cn("size-3.5 shrink-0", !r.private && "opacity-25")} />
                <span className="min-w-0 flex-1 truncate font-mono" dir="ltr">{r.full_name}</span>
                {r.language && <span className="hidden text-[10px] text-muted sm:block">{r.language}</span>}
                <span className="text-[10px] text-muted">{when(r.updated_at)}</span>
                <Btn s="sm" v="ghost" disabled={!!busy} onClick={() => void attach(r.full_name)}>{busy === r.full_name ? <Spinner /> : t("Attach")}</Btn>
              </li>
            ))}
          </ul>
        )}
        {nextPage !== null && <div className="flex justify-center"><Btn s="sm" v="soft" disabled={!!busy} onClick={() => void load(nextPage)}>{busy === "more" ? <Spinner /> : null}{t("Load more repositories")}</Btn></div>}
        {mine?.length === 0 && !busy && <p className="rounded-lg border border-dashed border-line p-3 text-center text-xs text-muted">{t("No repositories found for this account.")}</p>}
      </Card>
      <Card className="space-y-2 self-start">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t("What happens after you attach")}</h3>
        <ul className="space-y-1.5 text-[11.5px] text-muted">
          <li className="flex gap-1.5"><Icon n="shield" className="mt-0.5 size-3 shrink-0 text-accent" />{t("Access is verified at once — a repository the account cannot see is reported, not assumed.")}</li>
          <li className="flex gap-1.5"><Icon n="zap" className="mt-0.5 size-3 shrink-0 text-accent" />{t("The file tree is fetched, then indexing keeps unchanged files in the local cache.")}</li>
          <li className="flex gap-1.5"><Icon n="bot" className="mt-0.5 size-3 shrink-0 text-accent" />{t("Only chunks relevant to a question are sent to a model — never the whole repository.")}</li>
        </ul>
      </Card>
    </div>
  );
}

/* -------------------------------------------------------------- catalog --- */
function ServiceCards({ onManage }: { onManage: (id: string) => void }) {
  const t = useT();
  const pid = useStore((s) => s.settings.activeProjectId);
  const conns = useStore((s) => s.connections);
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {SERVICES.filter((s) => s.id !== "github").map((s) => {
        const c = conns[connId(s.id, pid)];
        return (
          <button key={s.id} type="button" onClick={() => onManage(s.id)} className="group flex flex-col rounded-xl border border-line bg-panel p-3 text-start transition hover:border-accent/40 hover:bg-panel2/40">
            <div className="flex items-center gap-2">
              <div className="grid size-7 place-items-center rounded-lg border border-line bg-panel2 text-muted transition group-hover:text-fg"><Icon n="globe" className="size-3.5" /></div>
              <span className="text-sm font-medium">{s.name}</span>
              <Badge tone={s.state === "supported" ? "ok" : "warn"} className="ms-auto">{t(s.state === "supported" ? "supported" : "needs relay")}</Badge>
            </div>
            <p className="mt-1.5 flex-1 text-[11px] leading-snug text-muted">{t(s.gives)}</p>
            {c && <Badge tone="ok" className="mt-1 self-start">{t("connected")}</Badge>}
            <span className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted group-hover:text-fg">{t("Details")}<Icon n="right" className="size-3" /></span>
          </button>
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------------- view --- */
export function ConnectionsView() {
  const t = useT();
  const pid = useStore((s) => s.settings.activeProjectId);
  const project = useStore((s) => s.projects[pid]);
  const repos = useStore((s) => s.repos);
  const conns = useStore((s) => s.connections);
  const github = conns[connId("github", pid)];
  const repo = project?.repoId ? repos[project.repoId] : undefined;
  const [tab, setTab] = useState<"account" | "add" | "catalog">("account");
  const [dialog, setDialog] = useState<{ id: string; access?: "read" | "write" } | null>(null);
  const service = SERVICES.find((s) => s.id === dialog?.id) ?? null;

  return (
    <Page title={t("Connections")} sub={t("Verified accounts agents can use — per project, stored in this browser")}>
      <div className="mx-auto max-w-5xl space-y-4 page-gutter">
        <Hero connected={github} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-muted"><Icon n="folder" className="size-3.5" />{t("Project")}: <span className="font-medium text-fg">{project?.name ?? ""}</span></div>
          <Tabs value={tab} onChange={setTab} items={[{ id: "account", label: t("GitHub"), icon: "git" }, { id: "add", label: t("Add repository"), icon: "folder" }, { id: "catalog", label: t("More services"), icon: "globe" }]} />
        </div>

        {tab === "account" && <GitHubSection connection={github} pid={pid} repo={repo} onManage={(access) => setDialog({ id: "github", access })} />}
        {tab === "add" && <AddRepoTab connection={github} pid={pid} />}
        {tab === "catalog" && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-muted">{t("Each service tile explains whether the current deployment can connect it. Services that need an OAuth relay or server credentials stay listed with the reason.")}</p>
            <ServiceCards onManage={(id) => setDialog({ id })} />
          </div>
        )}

        <div className="rounded-xl border border-line bg-panel2/60 p-3 text-[11px] leading-relaxed text-muted">
          <b className="text-fg">{t("GitHub connection details")}</b>{" "}
          {t("This GitHub connection currently uses a fine-grained token generated on GitHub because the server-side OAuth relay is not configured yet. GitHub's API allows these credentialed requests from this origin (CORS *). Credentials are scoped to this workspace, and every write still needs your approval.")}
        </div>
      </div>
      <ConnectDialog service={service} open={!!dialog} onClose={() => setDialog(null)} initialAccess={dialog?.access} initialStep={dialog?.access === undefined && dialog ? "oauth" : undefined} />
    </Page>
  );
}
