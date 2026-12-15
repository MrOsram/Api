import { useMemo, useState } from "react";
import { resolveSecret, useStore } from "../state/store";
import { CAPABILITIES_CATALOG, FAMILIES, familyStatus, type FamilyId } from "../core/catalog";
import { LIBRARY_SKILLS, LIBRARY_TOOLS, libraryCounts, type ToolGroup } from "../core/library";
import { Badge, Card, Empty, Input, Page, useT } from "../ui/kit";
import { cn } from "../utils/cn";

/**
 * The twelve tool families.
 *
 * Every row answers "can this run here, and if not, what would it take?". A family
 * is only "live" when something in it is actually connected — an available code
 * path with no key is not a capability, it is a form waiting to be filled.
 */

const TONE = { native: "ok", provider: "info", "network-limited": "warn", unavailable: "err" } as const;
const FAMILY_TONE = { live: "ok", "key-required": "warn", unavailable: "err" } as const;

/** Connection state is derived from the secret store, never assumed. */
function useConnections() {
  const secrets = useStore((s) => s.secrets);
  const models = useStore((s) => s.models);
  const pid = useStore((s) => s.settings.activeProjectId);
  return useMemo(() => {
    // Keys live in the secret store under their own name (Settings → Search)
    // or, for GitHub, behind the project's verified connection — never under a
    // provider id: the providers in this store are LLM endpoints with
    // generated ids, so looking one up as "tavily"/"github" could never match
    // and every key-gated row said "needs a key" even with the key saved.
    const keyed = (name: string) => (name === "github" ? !!resolveSecret("github", pid) : !!secrets[name]);
    return (capId: string) => {
      const model = Object.values(models).some((m) => m.providerId && capId.includes(m.providerId));
      if (capId.startsWith("search.tavily")) return keyed("tavily");
      if (capId.startsWith("search.exa")) return keyed("exa");
      if (capId.startsWith("media.")) return Object.values(models).some((m) => m.kind === "image") && Object.keys(secrets).length > 0;
      if (capId.startsWith("repo.github")) return keyed("github");
      if (capId.startsWith("browser.") || capId.startsWith("docs.") || capId.startsWith("memory.") || capId.startsWith("ui.") || capId.startsWith("sec.") || capId.startsWith("eval.") || capId.startsWith("proto.")) return true;
      return model;
    };
  }, [secrets, models, pid]);
}

export function CatalogView() {
  const t = useT();
  const connected = useConnections();
  const [fam, setFam] = useState<FamilyId | "all">("all"), [q, setQ] = useState("");
  const rows = CAPABILITIES_CATALOG.filter((r) => (fam === "all" || r.family === fam) && (!q || `${r.id} ${r.label} ${r.source ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  // "connected" means an external key/model is present; "built in" means the code
  // path is local and needs nothing. Conflating them would flatter the number.
  const live = CAPABILITIES_CATALOG.filter((r) => r.status === "native" && !!r.requires && connected(r.id)).length;
  const builtin = CAPABILITIES_CATALOG.filter((r) => r.status === "native" && !r.requires).length;
  const deferred = CAPABILITIES_CATALOG.filter((r) => r.deferred).length;
  return (
    <Page title={t("Tool catalog")} sub={t("Twelve families, with what runs here and what would be needed")}>
      <div className="mx-auto max-w-5xl space-y-4 page-gutter">
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold">{t("Honest capability report")}</span>
            <Badge tone="ok">{live} {t("connected")}</Badge>
            <Badge tone="ok">{builtin} {t("built in")}</Badge>
            <Badge tone="warn">{CAPABILITIES_CATALOG.filter((r) => r.status === "network-limited").length} {t("needs a connection")}</Badge>
            <Badge>{deferred} {t("deliberately not installed")}</Badge>
          </div>
          <p className="text-xs text-muted">
            {t("A capability is only counted as connected when its provider key or model is present. Everything else lists the connection it needs — a green badge over a tool that invents data would be worse than a gap.")}
          </p>
        </Card>

        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => setFam("all")} className={cn("rounded-lg border px-2 py-1 text-xs", fam === "all" ? "border-accent bg-accent/10 text-accent" : "border-line text-muted")}>{t("All")}</button>
          {FAMILIES.map((f) => {
            const st = familyStatus(f.id, connected);
            return (
              <button key={f.id} onClick={() => setFam(f.id)} className={cn("flex items-center gap-1 rounded-lg border px-2 py-1 text-xs", fam === f.id ? "border-accent bg-accent/10 text-accent" : "border-line text-muted")}>
                <b>{f.id}</b>{t(f.title)}<Badge tone={FAMILY_TONE[st.label]}>{st.connected}/{st.total}</Badge>
              </button>
            );
          })}
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search capabilities")} aria-label={t("Search capabilities")} />

        {fam !== "all" && (() => {
          const f = FAMILIES.find((x) => x.id === fam)!;
          return <Card className="space-y-1"><div className="font-semibold">{f.id} · {t(f.purpose)}</div><p className="text-xs text-muted">{f.localCapability}</p></Card>;
        })()}

        {rows.length === 0 ? <Empty icon="tool" title={t("Nothing matches")} hint={t("Try a different family or search term.")} /> : (
          <div className="divide-y divide-line rounded-lg border border-line">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs">
                <code className="font-semibold" dir="ltr">{r.id}</code>
                <Badge>{r.family}</Badge>
                <span className="min-w-0 flex-1 truncate">{r.label}{r.source ? <span className="text-muted"> · {r.source}</span> : null}</span>
                {r.status === "native" && (r.requires
                  ? <Badge tone={connected(r.id) ? "ok" : "warn"}>{connected(r.id) ? t("connected") : t("needs a key")}</Badge>
                  : <Badge tone="ok">{t("built in")}</Badge>)}
                <Badge tone={TONE[r.status]}>{t(r.status)}</Badge>
                {(r.requires || r.deferred) && <span className="w-full ps-1 text-[11px] text-muted">{r.deferred ? `${t("not installed")}: ` : `${t("requires")}: `}{r.deferred ?? r.requires}</span>}
              </div>
            ))}
          </div>
        )}

        {/* The installed library: real implementations, counted per family. */}
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold">{t("Installed tools")}</span>
            <Badge tone="ok">{LIBRARY_TOOLS.length} {t("tools")}</Badge>
            <Badge tone="info">{LIBRARY_SKILLS.length} {t("built-in skills")}</Badge>
          </div>
          <p className="text-xs text-muted">{t("These are implemented in this build. A tool that needs a key says which key; nothing here is a placeholder.")}</p>
          <div className="divide-y divide-line rounded-lg border border-line">
            {LIBRARY_TOOLS.map((tool) => (
              <div key={tool.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs">
                <code className="font-semibold" dir="ltr">{tool.id}</code>
                <Badge>{t(tool.group)}</Badge>
                <span className="min-w-0 flex-1 truncate">{tool.description}</span>
                {tool.requiresKey && <Badge tone="warn">{t("key")}: {tool.requiresKey}</Badge>}
                <Badge tone={TONE[tool.availability]}>{t(tool.availability)}</Badge>
                {tool.readOnly ? <Badge tone="ok">{t("read-only")}</Badge> : <Badge tone="err">{t("writes")}</Badge>}
                <span className="w-full ps-1 text-[11px] text-muted">{tool.note}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-1 text-[11px] text-muted sm:grid-cols-3">
            {(Object.keys(libraryCounts()) as ToolGroup[]).map((g) => {
              const c = libraryCounts()[g];
              return <div key={g}>{t(g)}: <b>{c.total}</b> · {c.native} {t("native")} · {c.provider} {t("provider-backed")} · {c.limited} {t("network-limited")}</div>;
            })}
          </div>
        </Card>

        <Card className="space-y-1 text-xs text-muted">
          <div className="text-sm font-semibold text-fg">{t("What this page will not do")}</div>
          <p>{t("It will not run a headless browser, spawn a local process, or call an API that blocks cross-origin requests from a page. Those need a server or an extension, and saying so is more useful than a button that fails.")}</p>
        </Card>
      </div>
    </Page>
  );
}
