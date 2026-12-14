import { useEffect, useMemo, useState } from "react";
import { connectGithub, getState, patchSettings, toast, useStore } from "../state/store";
import { GITHUB_APPS_URL, GITHUB_DEVICE_URL, REPO_SELECTION_TIP, tokenKind } from "../core/githubAccount";
import { PRESETS, presetOf, prefillUrl } from "../core/githubPermissions";
import { SERVICES } from "../core/connections";
import type { ConnectionAccess } from "../core/types";
import { Badge, Btn, Icon, Input, Modal, Spinner, useT, useTP } from "../ui/kit";
import { cn } from "../utils/cn";

type Step = "grant" | "token" | "done" | "oauth";

const KIND_LABEL: Record<string, string> = {
  "fine-grained": "fine-grained token",
  classic: "classic token",
  oauth: "OAuth token",
  unknown: "unrecognised format",
};

/** Structure of a paste; the live check in the app does the real verification. */
function looksLikeToken(v: string): boolean {
  return /^(github_pat_[\w]{20,}|gh[pousr]_[\w]{20,}|[\w-]{40,})$/.test(v.trim());
}

const openNew = (url: string) => { window.open(url, "_blank", "noopener,noreferrer"); };

/**
 * Connect an external account in a browser-only app.
 *
 * GitHub's OAuth endpoints send no CORS headers, so an in-page OAuth handshake
 * is impossible without a server (and this workspace has none by design). What
 * *is* possible is made as close to one click as physics allows: the grant
 * button opens GitHub's token page **pre-filled** with the name, the 90-day
 * expiry and exactly the permissions Aroman uses, the user presses “Generate
 * token” and pastes the result once into a field that verifies it live before
 * storing it.
 */
export function ConnectDialog({ service, open, onClose, initialAccess, initialStep }: {
  service: (typeof SERVICES)[number] | null; open: boolean; onClose: () => void;
  /** Open directly on the grant step with a chosen access level (from “Grant” / “Add PR permission”). */
  initialAccess?: ConnectionAccess;
  /** Open directly on the explanation step (from “Why not sign in”). */
  initialStep?: Step;
}) {
  const t = useT();
  const tp = useTP();
  const pid = useStore((s) => s.settings.activeProjectId);
  const project = useStore((s) => s.projects[pid]);
  const conns = useStore((s) => s.connections);
  const [step, setStep] = useState<Step>("grant");
  const [access, setAccess] = useState<ConnectionAccess>("write");
  const [mode, setMode] = useState<"fine" | "classic">("fine");
  const [installed, setInstalled] = useState(0);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [warn, setWarn] = useState("");

  const kind = useMemo(() => (token.trim() ? tokenKind(token.trim()) : ""), [token]);
  const persistent = useStore((s) => s.settings.persistSecrets && s.vault.exists && !s.vault.locked);
  const repo = useStore((s) => (s.projects[s.settings.activeProjectId]?.repoId ? s.repos[s.projects[s.settings.activeProjectId].repoId!] : undefined));

  useEffect(() => {
    if (!open) return;
    setStep(initialStep ?? "grant"); setToken(""); setErr(""); setWarn(""); setAccess(initialAccess ?? "write"); setMode("fine"); setInstalled(0); setBusy(false);
  }, [open, service?.id, initialAccess, initialStep]);

  if (!service) return null;
  const supported = service.state === "supported" && service.id === "github";
  const existing = conns[`github:${pid}`];

  const submit = async () => {
    const v = token.trim();
    if (!looksLikeToken(v)) { setErr(t("That does not look like a GitHub token. Copy the whole value shown after “Generate token”.")); return; }
    setBusy(true); setErr("");
    try {
      const r = await connectGithub(pid, v, { access, mode });
      setWarn(r.warn ?? "");
      setInstalled(r.installed.length);
      setAccess(r.access);
      setStep("done");
      toast(t("GitHub connected"), "ok");
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  const preset = presetOf(access);
  const grantUrl = prefillUrl(access, mode, existing?.account);
  const title = t("Connect GitHub");

  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={step === "token" && supported
        ? <><Btn v="ghost" onClick={onClose}>{t("Cancel")}</Btn><Btn v="primary" icon="check" disabled={!token.trim() || busy} onClick={() => void submit()}>{busy ? <Spinner /> : null}{t("Verify & connect")}</Btn></>
        : step === "done" ? <Btn v="primary" onClick={onClose}>{t("Done")}</Btn> : undefined}>
      {!supported ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2"><Icon n="alert" className="size-5 text-amber-400" /><h3 className="font-semibold">{t("Not connectable from this page")}</h3></div>
          <p className="text-sm text-muted" dir="auto">{service.why}</p>
          <div className="rounded-lg border border-line bg-bg/60 p-3 text-xs text-muted">
            <p className="font-medium text-fg">{t("What would make it possible")}</p>
            <p className="mt-1">{t("A tiny OAuth relay: one serverless function holds the client secret, swaps the code for a token, and forwards requests. The UI for it already exists on this page — only that endpoint is missing.")}</p>
          </div>
          <Btn v="ghost" onClick={onClose}>{t("Close")}</Btn>
        </div>
      ) : step === "grant" ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-line bg-bg/50 p-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-panel2"><Icon n="git" className="size-5" /></div>
            <div className="min-w-0">
              <div className="text-sm font-medium">{t("Agents will be able to:")}</div>
              <p className="text-xs text-muted">{t(service.gives)}</p>
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-muted">{t("Access level")}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {PRESETS.slice().reverse().map((p) => (
                <button key={p.id} type="button" onClick={() => setAccess(p.id)} aria-pressed={access === p.id}
                  className={cn("rounded-xl border p-3 text-start transition", access === p.id ? "border-accent bg-accent/8" : "border-line hover:bg-panel2")}>
                  <div className="flex items-center gap-2 text-sm font-medium">
                    {p.id === "read" ? <Icon n="eye" className="size-4" /> : <Icon n="lock" className="size-4" />}
                    {t(p.name)}
                    {access === p.id && <Badge tone="accent" className="ms-auto">{t("selected")}</Badge>}
                  </div>
                  <p className="mt-1 text-[11px] text-muted">{t(p.sentence)}</p>
                  <p className="mt-1.5 text-[11px] text-muted">{p.tools.length} {t("tools")}</p>
                </button>
              ))}
            </div>
          </div>

          {/* The permission table is the honest part: it lists GitHub's own names,
              not a promise. Everything a link cannot pre-fill is marked as a click. */}
          <div className="overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between gap-2 bg-panel2 px-3 py-2">
              <span className="text-xs font-medium">{t("Permissions GitHub will ask for")}</span>
              <Badge tone={access === "write" ? "ok" : "neutral"}>{access === "write" ? t("write") : t("read")}</Badge>
            </div>
            <ul className="divide-y divide-line text-[11px]">
              {preset.permissions.map((perm) => (
                <li key={perm.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="font-mono text-[11px] text-fg">{perm.id}</span>
                  <span className="ms-auto rounded bg-bg/70 px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">{perm.level}</span>
                </li>
              ))}
              {preset.manual.map((perm) => (
                <li key={perm.id} className="flex items-start gap-2 px-3 py-1.5">
                  <span className="font-mono text-[11px] text-fg">{perm.id}</span>
                  <span className="ms-auto flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                    <Icon n="alert" className="size-3" />{t("tick by hand")}
                  </span>
                </li>
              ))}
            </ul>
            {preset.manual.length > 0 && (
              <p className="border-t border-line bg-bg/40 px-3 py-2 text-[11px] text-muted">
                {t("GitHub has no URL parameter for Gists, so after the page opens tick Account permissions → Gists → Read and write. Without it, gist_create is the one tool that fails.")}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-line p-0.5" role="tablist" aria-label={t("Token kind")}>
              {(["fine", "classic"] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                  className={cn("rounded-md px-2.5 py-1 text-[11px]", mode === m ? "bg-panel2 font-medium text-fg" : "text-muted hover:text-fg")}>
                  {m === "fine" ? t("fine-grained (recommended)") : t("classic PAT")}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-muted">
              {mode === "fine"
                ? t("One repository at a time, per-permission, expiring in 90 days.")
                : t("One token for every repository you can reach, with the repo, workflow and gist scopes.")}
            </span>
          </div>

          <ol className="space-y-2 text-sm">
            <li className="flex gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">1</span><span>{t("Open GitHub with the permissions already filled in.")}</span></li>
            <li className="flex gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">2</span><span>{t("Choose the repositories, press “Generate token”.")}</span></li>
            <li className="flex gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">3</span><span>{t("Paste the token here — it is checked against GitHub before anything is saved.")}</span></li>
          </ol>
          <p className="text-[11px] text-muted">{t(REPO_SELECTION_TIP)}</p>

          <div className="flex flex-col gap-2 pt-1">
            <Btn v="primary" s="lg" icon="lock" onClick={() => { openNew(grantUrl); setStep("token"); }}>{t("Grant access on GitHub")}</Btn>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setStep("token")} className="text-xs text-muted underline-offset-2 hover:text-fg hover:underline">{t("I already have a token")}</button>
              <button type="button" onClick={() => setStep("oauth")} className="inline-flex items-center gap-1 text-xs text-muted underline-offset-2 hover:text-fg hover:underline"><Icon n="info" className="size-3.5" />{t("Why not “Sign in with GitHub”?")}</button>
            </div>
          </div>
          {existing && <div className="rounded-lg border border-line bg-panel2 p-2.5 text-[11px] text-muted">{tp("Connected now as {account} — connecting again replaces the stored credential and keeps the repository.", { account: existing.account })}</div>}
        </div>
      ) : step === "token" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium">{t("Paste the token GitHub shows you")}</div>
            <button type="button" className="inline-flex items-center gap-1 text-xs text-accent hover:underline" onClick={() => openNew(grantUrl)}><Icon n="link" className="size-3.5" />{t("Reopen the grant page")}</button>
          </div>
          <div className="flex gap-2">
            <Input type="password" dir="ltr" autoFocus value={token} onChange={(e) => { setToken(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") void submit(); }}
              placeholder="github_pat_… / ghp_…" aria-label={t("GitHub token")} spellCheck={false} autoComplete="off" className="font-mono text-xs" />
            <Btn v="ghost" s="md" icon="copy" aria-label={t("Paste")}
              onClick={async () => { try { const clip = await navigator.clipboard.readText(); if (clip.trim()) { setToken(clip.trim()); setErr(""); } } catch { /* clipboard access can be denied; the field still accepts a manual paste */ } }} >{t("Paste")}</Btn>
          </div>
          {kind && <Badge tone={kind === "unknown" ? "warn" : "ok"}>{kind === "unknown" ? t("unrecognised format") : t(KIND_LABEL[kind])} · {t("checked against GitHub before saving")}</Badge>}
          {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 break-words">{err}</div>}
          <div className="rounded-lg border border-line bg-bg/60 p-3 text-[11px] text-muted">
            <p className="font-medium text-fg">{t("Where it goes")}</p>
            <ul className="mt-1 list-disc space-y-0.5 ps-4">
              <li>{persistent ? t("Encrypted into your vault and saved in this browser.") : t("Kept in memory for this session — enable the encrypted vault in Settings to keep it after a reload.")}</li>
              <li>{t("Never exported; excluded from workspace exports.")}</li>
              <li>{access === "write" ? t("Repository writes still ask for your approval before anything changes on GitHub.") : t("Read-only: every write is refused before a request leaves the page.")}</li>
            </ul>
          </div>
          <p className="text-[11px] text-muted">{t("Project")}: <span className="text-fg">{project?.name}</span> · {t("the token is scoped to this project only.")}</p>
        </div>
      ) : step === "done" ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-emerald-400"><Icon n="check" className="size-5" /><h3 className="font-semibold">{t("Connected")}</h3></div>
          <p className="text-sm">{tp("GitHub verified the token for {account}.", { account: existing?.account ?? "" })}</p>
          {repo && <p className="text-xs text-muted">{tp("Access to {repo} is checked automatically.", { repo: `${repo.owner}/${repo.name}` })}</p>}
          {warn && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">{t(warn)}</div>}
          {!persistent && (
            <div className="space-y-2 rounded-lg border border-amber-500/25 bg-amber-500/8 p-3 text-xs text-amber-300">
              <p>{t(getState().vault.exists
                ? "This token was verified, but is only in memory because the encrypted vault is not unlocked. Unlock the vault, then reconnect GitHub to save it."
                : "This credential lives in memory only and disappears on reload. Enable the encrypted vault in Settings to keep the connection.")}</p>
              {(!getState().vault.exists || !getState().settings.persistSecrets) && <Btn s="sm" v="ghost" icon="settings" onClick={() => { onClose(); patchSettings({ view: "settings" }); }}>{t("Open Settings")}</Btn>}
            </div>
          )}
          <div className="rounded-lg border border-line bg-bg/60 p-3 text-xs text-muted">
            <p className="font-medium text-fg">{t("What this unlocks")}</p>
            <ul className="mt-1 list-disc space-y-0.5 ps-4">
              {access === "write" ? (
                <>
                  <li>{t("Branches, commits, file deletes, pull requests (open, review, merge), issues, tags, releases, workflow runs and gists.")}</li>
                  <li>{tp("Installed on {n} agent(s) in this project — the tools are on the agents, not only in the catalogue.", { n: installed })}</li>
                  <li>{t("Every write still stops at the approval card first, showing the exact call and its parameters.")}</li>
                </>
              ) : (
                <>
                  <li>{t("Repository: browse, search, compare and index private repositories.")}</li>
                  <li>{t("Read-only: no branch, commit, pull request, issue or release can be created — the client refuses before a request is sent.")}</li>
                  <li>{t("Widen it any time with “Add write access” in Connections; nothing has to be re-created.")}</li>
                </>
              )}
            </ul>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <h3 className="font-semibold">{t("“Sign in with GitHub” needs a backend — this is why")}</h3>
          <p className="text-sm text-muted">{t("An OAuth app exchanges the authorization code on a server using a client secret. A static page has no server, and GitHub's login endpoints send no CORS headers, so the exchange cannot happen in the browser. Shipping the client secret in the page would hand it to every visitor.")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-bg/60 p-3 text-xs"><div className="mb-1 font-medium text-fg">{t("Device flow")}</div><p className="text-muted">{t("Designed for CLIs: the code exchange endpoint still requires CORS, which GitHub does not send.")}</p></div>
            <div className="rounded-lg border border-line bg-bg/60 p-3 text-xs"><div className="mb-1 font-medium text-fg">{t("One-click here")}</div><p className="text-muted">{t("A pre-filled token page is the closest a static app can get: same permission screen, no secret, no server.")}</p></div>
          </div>
          <div className="space-y-2 rounded-lg border border-line bg-panel2 p-3 text-xs text-muted">
            <p className="font-medium text-fg">{t("If you do operate a server")}</p>
            <p>{t("Register an OAuth app, enable device flow, and add one tiny endpoint that performs the code exchange. Then this dialog can show a real “Sign in” button — the account record, chips and approval gate already exist.")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn s="sm" icon="link" onClick={() => openNew(GITHUB_APPS_URL)}>{t("OAuth Apps on GitHub")}</Btn>
              <Btn s="sm" v="ghost" icon="key" onClick={() => openNew(GITHUB_DEVICE_URL)}>{t("Device login page")}</Btn>
            </div>
          </div>
          <Btn v="primary" onClick={() => setStep("grant")}>{t("Back to one-click grant")}</Btn>
        </div>
      )}
    </Modal>
  );
}
