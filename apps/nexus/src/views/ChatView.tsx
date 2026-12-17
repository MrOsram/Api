import { useEffect, useMemo, useRef, useState } from "react";
import type { Conversation, Message } from "../core/types";
import { patchSettings, toast, useStore } from "../state/store";
import { createConversation, setProjectRepository, updateConversation } from "../state/actions";
import { editAndResend, sendMessage } from "../state/chat";
import { Markdown } from "../ui/Markdown";
import { Composer } from "../ui/Composer";
import { Badge, Btn, Dots, Icon, IconBtn, Select, Spinner, Textarea, useLocale, useT, useTP } from "../ui/kit";
import { digits, activeLangOf, seededName } from "../core/i18n";
import { fmtNum, fmtUsd } from "../core/tokens";
import { cn } from "../utils/cn";

const SUGGEST: [string, string, string][] = [
  ["Plan a product launch", "/plan Plan the launch of a developer tool in 6 weeks", "route"],
  ["Explain a concept", "Explain how CRDTs work, with a short example", "brain"],
  ["Deep research", "/research What are the trade-offs of local-first software?", "search"],
  ["Review my code", "/code Review this function for bugs:\n```ts\n\n```", "code"],
];

function ToolEvents({ m }: { m: Message }) {
  const t = useT();
  if (!m.toolEvents?.length) return null;
  return (
    <div className="my-2 space-y-1.5">
      {m.toolEvents.map((e) => (
        <details key={e.id} className="group rounded-lg border border-line bg-panel2/60 text-xs">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5">
            {e.status === "running" || e.status === "pending" ? <Spinner /> : <Icon n={e.status === "done" ? "check" : "alert"} className={cn("size-3.5", e.status === "done" ? "text-emerald-400" : "text-amber-400")} />}
            <code className="font-semibold">{e.tool}</code>
            <span className="truncate text-muted">{JSON.stringify(e.args).slice(0, 80)}</span>
            <Badge tone={e.status === "done" ? "ok" : e.status === "error" || e.status === "denied" ? "err" : "warn"} className="ms-auto">{e.status === "pending" ? "awaiting approval" : e.status}</Badge>
            {e.ms !== undefined && <span className="text-muted">{e.ms}ms</span>}
          </summary>
          <div className="space-y-1 border-t border-line p-2.5 font-mono text-[11px] text-muted" dir="ltr">
            <div><b>{t("args")}</b> {JSON.stringify(e.args, null, 1)}</div>
            {(e.result || e.error) && <div className={e.error ? "text-red-400" : ""}><b>{e.error ? "error" : "result"}</b> {e.error ?? e.result}</div>}
          </div>
        </details>
      ))}
    </div>
  );
}

/**
 * Execution trace — every route decision, model call, tool call and error for
 * this reply, in order, with timestamps. Ported from Astra: the point is that a
 * slow or odd answer can be explained without opening devtools.
 */
/**
 * Verification verdict.
 *
 * Shown above the trace because it is the answer to "did this actually work?".
 * A run that produced text but failed a tool is not a success, and saying so is
 * more useful than a green checkmark.
 */
function Verification({ m }: { m: Message }) {
  const t = useT();
  const v = m.verification;
  if (!v) return null;
  const bad = v.checks.filter((c) => c.status === "fail" || c.status === "warn");
  return (
    <details className="mt-2 rounded-lg border border-line bg-panel2/50" data-testid={`verify-${m.id}`} open={!v.ok}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-[11px]">
        <Icon n={v.ok ? "check" : "alert"} className={cn("size-3.5", v.ok ? "text-emerald-400" : "text-amber-400")} />
        <span>{t("Verification")}</span>
        <Badge tone={v.ok ? "ok" : "warn"}>{Math.round(v.score * 100)}%</Badge>
        {bad.length > 0 && <span className="text-muted">{bad.length} {t("issue(s)")}</span>}
      </summary>
      <ul className="border-t border-line px-2.5 py-1.5 text-[11px]">
        {v.checks.map((c) => (
          <li key={c.name} className="flex gap-2 py-0.5">
            <span className={cn("w-14 shrink-0 font-mono uppercase", c.status === "pass" ? "text-emerald-400" : c.status === "fail" ? "text-red-400" : c.status === "warn" ? "text-amber-400" : "text-muted")}>{t(c.status)}</span>
            <span className="min-w-0 flex-1"><b>{c.name}</b> — {c.detail}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Trace({ m }: { m: Message }) {
  const t = useT();
  const loc = useLocale();
  const testId = `trace-${m.id}`;
  if (!m.trace?.length) return null;
  const tone = (k: string) =>
    k === "error" ? "text-red-400" : k === "route" ? "text-sky-400" : k === "model" ? "text-emerald-400" : k === "approval" ? "text-amber-400"
      : k === "plan" ? "text-accent" : k === "verify" ? "text-emerald-300" : k === "skill" ? "text-fuchsia-400" : "text-muted";
  return (
    <details className="mt-2 rounded-lg border border-line bg-panel2/50" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-[11px] text-muted hover:text-fg">
        <Icon n="code" className="size-3.5" />
        {t("Execution trace")} · {m.trace.length} {t(m.trace.length === 1 ? "step" : "steps")}
      </summary>
      <ol className="border-t border-line">
        {m.trace.map((e, i) => (
          <li key={i} className="flex gap-2 border-b border-line/60 px-2.5 py-1.5 text-[11px] last:border-0">
            <span className="w-14 shrink-0 font-mono text-[10px] text-muted">{new Date(e.ts).toLocaleTimeString(loc)}</span>
            <span className={cn("w-14 shrink-0 font-mono text-[10px] uppercase", tone(e.type))}>{t(e.type)}</span>
            <span className="min-w-0 flex-1 break-words">
              {e.text}
              {e.detail && <span className="mt-0.5 block font-mono text-[10px] text-muted" dir="auto">{e.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function MessageView({ m, conv, last }: { m: Message; conv: Conversation; last: boolean }) {
  const models = useStore((s) => s.models), agents = useStore((s) => s.agents);
  const t = useT();
  const [edit, setEdit] = useState(false), [draft, setDraft] = useState(m.content), [copied, setCopied] = useState(false);
  const user = m.role === "user";
  const model = m.modelKey ? models[m.modelKey] : undefined;
  const agent = m.agentId ? agents[m.agentId] : undefined;
  if (m.notice === "system") return <div className="fade-up mx-auto my-2 max-w-3xl rounded-lg border border-dashed border-line px-3 py-2 text-center text-xs text-muted"><Markdown text={m.content} /></div>;
  return (
    <div className={cn("fade-up group mx-auto w-full max-w-3xl px-4 py-2.5 sm:px-6", user && "flex justify-end")}>
      <div className={cn("min-w-0", user ? "max-w-[88%] rounded-2xl rounded-ee-md bg-accent/10 px-4 py-2.5 ring-1 ring-accent/20" : "w-full")}>
        {!user && (
          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            <span className="grid size-5 place-items-center rounded-md bg-accent/15 text-[11px] ring-1 ring-accent/25">{agent?.avatar ?? <Icon n="spark" className="size-3 text-accent" />}</span>
            <span className="font-medium text-fg">{agent?.name ?? "Assistant"}</span>
            {model && <span>· {model.name}</span>}
            {m.mode && m.mode !== "ask" && <Badge tone="accent">{m.mode}</Badge>}
          </div>
        )}
        {m.attachments?.length ? <div className="mb-2 flex flex-wrap gap-2">{m.attachments.map((a) => a.kind === "image" ? <img key={a.id} src={a.dataUrl} alt={a.name} className="max-h-40 rounded-lg border border-line" /> : <Badge key={a.id}><Icon n="file" className="size-3" />{a.name}</Badge>)}</div> : null}
        {edit ? (
          <div className="space-y-2"><Textarea value={draft} rows={4} onChange={(e) => setDraft(e.target.value)} dir="auto" />
            <div className="flex gap-2"><Btn s="sm" v="primary" onClick={() => { setEdit(false); void editAndResend(conv.id, m.id, draft); }}>{t("Save & resend")}</Btn><Btn s="sm" v="ghost" onClick={() => setEdit(false)}>{t("Cancel")}</Btn></div></div>
        ) : user ? <div dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</div>
          : m.content ? <Markdown text={m.content} citations={m.citations} /> : m.streaming && !m.toolEvents?.length ? <Dots /> : null}
        {!user && <ToolEvents m={m} />}
        {!user && <Verification m={m} />}
        {!user && <Trace m={m} />}
        {m.media?.map((x, i) => x.type === "image" ? <img key={i} src={x.url} alt={x.prompt ?? "generated"} className="my-2 max-h-[28rem] rounded-xl border border-line" /> : x.type === "video" ? <video key={i} src={x.url} controls className="my-2 max-h-96 rounded-xl" /> : <audio key={i} src={x.url} controls className="my-2" />)}
        {m.streaming && m.content && <span className="ms-1 inline-block"><Dots /></span>}
        {m.error && (
          <div role="alert" className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <div className="flex items-start gap-2"><Icon n="alert" className="mt-0.5 size-4 shrink-0" /><span className="break-words">{m.error}</span></div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Btn s="sm" v="soft" icon="refresh" onClick={() => void sendMessage(conv.id, { text: "", regenerate: true })}>{t("Retry")}</Btn>
              <Btn s="sm" v="ghost" icon="copy" onClick={() => { void navigator.clipboard?.writeText(m.error ?? ""); toast(t("Error copied"), "ok"); }}>{t("Copy")}</Btn>
              <Btn s="sm" v="ghost" icon="plug" onClick={() => patchSettings({ view: "providers" })}>{t("Check providers")}</Btn>
              <Btn s="sm" v="ghost" icon="spark" onClick={() => void sendMessage(conv.id, { text: `The previous request failed with: ${m.error}. Explain in one short paragraph, for a non-developer, what most likely caused it and the exact next step to fix it. Do not retry the original request.` })}>{t("Diagnose")}</Btn>
            </div>
          </div>
        )}
        {m.executionMode === "server" && (
          <div role="status" aria-live="polite" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2 text-xs text-sky-300">
            <Icon n="cloud" className="size-4 shrink-0" />
            <span className="font-medium">{activeLangOf() === "fa" ? "اجرای ابری" : "Cloud execution"}</span>
            <span className="rounded-full bg-sky-500/10 px-2 py-0.5">
              {activeLangOf() === "fa"
                ? ({ queued: "در صف", running: "در حال اجرا", completed: "تکمیل شد", partial: "ناقص", failed: "ناموفق", cancelled: "لغو شد", error: "نیازمند اتصال" } as Record<string, string>)[m.serverRunStatus || "queued"] || "در حال اجرا"
                : m.serverRunStatus || "queued"}
            </span>
            <span>{activeLangOf() === "fa" ? "پس از Refresh نیز ادامه می‌یابد." : "This run survives a page refresh."}</span>
          </div>
        )}
        {m.executionMode === "browser" && (
          <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <Icon n="alert-triangle" className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold">{activeLangOf() === "fa" ? "اجرای محلی در مرورگر" : "Browser-only execution"}</div>
              <div className="mt-0.5 break-words">{m.notice || (activeLangOf() === "fa" ? "با Refresh یا بستن صفحه متوقف می‌شود." : "Refreshing or closing this page will stop this task.")}</div>
            </div>
          </div>
        )}
        {m.notice && m.notice !== "system" && m.executionMode !== "browser" && <div className="mt-1.5 text-[11px] text-muted">{m.notice}</div>}
        {!user && !m.streaming && (m.usage || m.content) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
            <IconBtn n={copied ? "check" : "copy"} label={t("Copy")} className="size-7" onClick={() => { void navigator.clipboard?.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1200); }} />
            {last && <IconBtn n="refresh" label={t("Regenerate")} className="size-7" onClick={() => void sendMessage(conv.id, { text: "", regenerate: true })} />}
            {m.usage && <span title={m.usage.estimated ? "Estimated by Aroman (provider reported no usage)" : "Reported by the provider"}>{fmtNum(m.usage.input)} in{m.usage.cached ? ` (${fmtNum(m.usage.cached)} cached)` : ""} · {fmtNum(m.usage.output)} out{m.usage.estimated ? " ~est" : ""} · {fmtUsd(m.cost ?? 0)}</span>}
          </div>
        )}
        {user && !edit && <div className="mt-1 flex justify-end"><IconBtn n="edit" label={t("Edit")} className="size-7" onClick={() => { setDraft(m.content); setEdit(true); }} /></div>}
      </div>
    </div>
  );
}

export function ChatView() {
  const t = useT();
  const tp = useTP();
  const convId = useStore((s) => s.settings.activeConversationId);
  const conversations = useStore((s) => s.conversations);
  const providers = useStore((s) => s.providers);
  const projectId = useStore((s) => s.settings.activeProjectId);
  const projects = useStore((s) => s.projects);
  const repos = useStore((s) => s.repos);
  const project = projects[projectId];
  const projectRepos = Object.values(repos).filter((repo) => repo.projectId === projectId || repo.id === project?.repoId);
  const conv = convId ? conversations[convId] : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [limit, setLimit] = useState(60);
  const [showLatest, setShowLatest] = useState(false);
  const count = conv?.messages.length ?? 0;
  const lastContent = conv?.messages[count - 1]?.content.length;

  useEffect(() => { setLimit(60); setShowLatest(false); stick.current = true; }, [convId]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (stick.current) {
      el.scrollTop = el.scrollHeight;
      setShowLatest(false);
    } else setShowLatest(true);
  }, [count, lastContent, convId]);
  const scrollToLatest = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
    stick.current = true;
    setShowLatest(false);
  };
  const shown = useMemo(() => conv?.messages.slice(-limit) ?? [], [conv?.messages, limit]);

  if (!conv) {
    const noProv = Object.keys(providers).length === 0;
    return (
      <div className="flex h-full flex-col">
        <div className="grid flex-1 place-items-center overflow-y-auto px-5 py-10">
          <div className="fade-up w-full max-w-2xl space-y-8 text-center">
            <div>
              <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-accent via-accent to-sky-500 text-white shadow-2xl shadow-accent/30 ring-1 ring-white/10"><Icon n="spark" className="size-7" /></div>
              <h1 className="text-3xl font-semibold tracking-tight">{t("Welcome")} <span className="bg-gradient-to-r from-accent to-sky-400 bg-clip-text text-transparent">Aroman</span></h1>
              <p className="mx-auto mt-2 max-w-lg text-balance text-muted">{t("Full-stack multi-agent workspace")} · {project ? seededName(activeLangOf(), project.name) : ""}. {t("Bring your own API keys; nothing leaves your browser except calls to the providers you choose.")}</p>
            </div>
            {noProv ? (
              <div className="rounded-2xl border border-line bg-panel p-5 text-start shadow-sm shadow-black/5">
                <div className="mb-1 font-semibold">{t("Add your first provider to start chatting")}</div>
                <p className="mb-3 text-sm text-muted">{t("OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, MiaRouter, Coarena, pirouter, local models, or any custom endpoint.")}</p>
                <Btn v="primary" icon="plug" onClick={() => patchSettings({ view: "providers" })}>{t("Add provider")}</Btn>
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {SUGGEST.map(([l, p, ic]) => (
                  <button key={l} onClick={() => { const id = createConversation(); setTimeout(() => void sendMessage(id, { text: p }), 0); }}
                    className="lift group flex items-start gap-3 rounded-xl border border-line bg-panel p-3.5 text-start text-sm hover:border-accent/40 hover:shadow-lg hover:shadow-accent/10">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent transition group-hover:bg-accent group-hover:text-white group-hover:shadow-md group-hover:shadow-accent/40"><Icon n={ic} className="size-4" /></span>
                    <span className="min-w-0">
                      <span className="block font-medium">{t(l)}</span>
                      <span className="mt-0.5 line-clamp-1 text-xs text-muted">{t(p)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <Btn v="soft" icon="plus" onClick={() => createConversation()}>{t("New chat")}</Btn>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2 sm:px-6">
        <input aria-label={t("Conversation title")} value={conv.title} onChange={(e) => updateConversation(conv.id, { title: e.target.value })} className="-mx-2 min-w-0 flex-1 truncate rounded-lg bg-transparent px-2 py-1 text-sm font-medium outline-none transition hover:bg-panel2/70 focus:bg-panel2" />
        {conv.summary && <Badge tone="info" className="shrink-0" >{t("summary active")}</Badge>}
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon n="git" className="size-4 shrink-0 text-muted" />
          <Select aria-label={t("Repository")} title={t("Choose the repository for this project")}
            value={project?.repoId ?? ""}
            onChange={(e) => void setProjectRepository(projectId, e.target.value || undefined).catch((error) => toast((error as Error).message, "error"))}
            className="h-8 max-w-[min(42vw,14rem)] truncate rounded-lg bg-panel2 px-2 text-xs">
            <option value="">{t("No repository")}</option>
            {projectRepos.map((repo) => <option key={repo.id} value={repo.id}>{repo.owner}/{repo.name}</option>)}
          </Select>
          <IconBtn n="folder" label={t("Manage repositories")} className="size-8 shrink-0" onClick={() => patchSettings({ view: "repo" })} />
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
      <div ref={scroller} className="h-full overflow-y-auto py-3" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; if (stick.current) setShowLatest(false); }}>
        {conv.messages.length === 0 && <div className="grid h-full place-items-center px-6 text-center text-sm text-muted"><div><Icon n="chat" className="mx-auto mb-2 size-8 opacity-40" />{t("Start the conversation below.")}<br />{t("Try")} <code className="text-accent">/research</code>, <code className="text-accent">/plan</code> {t("or")} <code className="text-accent">@agent</code>.</div></div>}
        {conv.messages.length > limit && <div className="mb-2 text-center"><Btn s="sm" v="ghost" onClick={() => setLimit(limit + 60)}>{tp("Show {count} earlier messages", { count: digits(String(Math.min(60, conv.messages.length - limit)), activeLangOf()) })}</Btn></div>}
        {shown.map((m, i) => <MessageView key={m.id} m={m} conv={conv} last={i === shown.length - 1 && m.role === "assistant"} />)}
      </div>
      {showLatest && <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center"><Btn s="sm" v="soft" icon="down" className="pointer-events-auto shadow-lg" onClick={scrollToLatest}>{t("Jump to latest message")}</Btn></div>}
      </div>
      <Composer conv={conv} />
    </div>
  );
}
