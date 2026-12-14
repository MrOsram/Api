import { useEffect, useState } from "react";
import { subscribeApprovals, type ApprovalRequest } from "../core/permissions";
import { unlockVault, patchSettings, setState, useStore } from "../state/store";
import { Badge, Btn, Icon, Input, Modal, useT } from "./kit";
import { cn } from "../utils/cn";

export function ApprovalHost() {
  const t = useT();
  const [q, setQ] = useState<ApprovalRequest[]>([]);
  useEffect(() => subscribeApprovals(setQ), []);
  const cur = q[0];
  if (!cur) return null;
  return (
    <Modal open onClose={() => cur.resolve(false)} title={t("Approval required")} footer={<><Btn v="ghost" onClick={() => cur.resolve(false)}>{t("Deny")}</Btn><Btn v="primary" onClick={() => cur.resolve(true)}>{t("Approve")}</Btn></>}>
      <div className="space-y-3">
        <div className="flex items-center gap-2"><Icon n="shield" className="size-5 text-accent" /><div className="font-semibold">{cur.title}</div><Badge tone={cur.risk === "high" ? "err" : cur.risk === "medium" ? "warn" : "ok"}>{t(cur.risk === "high" ? "high risk" : cur.risk === "medium" ? "medium risk" : "low risk")}</Badge>{q.length > 1 && <Badge>{q.length - 1} {t("more")}</Badge>}</div>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg/70 p-3 text-xs" dir="auto">{cur.detail}</pre>
        <p className="text-xs text-muted">{t("Content produced by models, web pages or repositories can never approve actions by itself. Only you can.")}</p>
      </div>
    </Modal>
  );
}

export function VaultGate() {
  const t = useT();
  const locked = useStore((s) => s.vault.locked);
  const [pass, setPass] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!locked) return null;
  const go = async () => {
    setBusy(true); setErr("");
    try { await unlockVault(pass); } catch (e) { setErr((e as Error).message === "wrong_passphrase" ? "Wrong passphrase" : (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-bg/85 p-4 backdrop-blur-md">
      <form onSubmit={(e) => { e.preventDefault(); void go(); }} className="fade-up w-full max-w-sm space-y-4 rounded-2xl border border-line bg-panel p-6 shadow-2xl">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent/15 text-accent"><Icon n="lock" className="size-6" /></div>
        <div className="text-center"><h2 className="text-lg font-semibold">{t("Workspace locked")}</h2><p className="text-sm text-muted">{t("Enter your passphrase to decrypt API keys. They stay in memory only.")}</p></div>
        <Input type="password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} placeholder={t("Passphrase")} aria-label={t("Passphrase")} />
        {err && <div role="alert" className="text-sm text-red-400">{err}</div>}
        <Btn v="primary" className="w-full" type="submit" disabled={!pass || busy}>{busy ? t("Unlocking…") : t("Unlock")}</Btn>
        <Btn v="ghost" className="w-full" type="button" onClick={() => setState({ vault: { exists: true, locked: false } })}>{t("Continue without keys")}</Btn>
      </form>
    </div>
  );
}

export function Toast() {
  const t = useStore((s) => s.toast);
  if (!t) return null;
  // Centering lives on the fixed wrapper (no transform), so the fade-up
  // animation can never clobber it — including in RTL.
  const tone = t.kind === "error"
    ? "border-red-500/40 bg-red-950/95 text-red-100"
    : t.kind === "ok"
      ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-100"
      : "border-line bg-panel text-fg";
  const mark = t.kind === "error" ? "text-red-400" : t.kind === "ok" ? "text-emerald-400" : "text-accent";
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex justify-center px-4">
      <div role="status" className={cn("fade-up pointer-events-auto flex max-w-[90vw] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm shadow-2xl backdrop-blur-sm", tone)}>
        <Icon n={t.kind === "error" ? "alert" : t.kind === "ok" ? "check" : "info"} className={cn("size-4 shrink-0", mark)} />
        <span className="min-w-0 break-words">{t.text}</span>
      </div>
    </div>
  );
}
void patchSettings;
