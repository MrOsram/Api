import { useEffect, useMemo, useRef, useState } from "react";
import type { Attachment, Conversation, Effort, ModeId } from "../core/types";
import { getState, uid, useStore } from "../state/store";
import { updateConversation } from "../state/actions";
import { executeNaturalCommand } from "../core/naturalControl";
import { toast } from "../state/store";
import { isBusy, sendMessage, stopGeneration } from "../state/chat";
import { MODES } from "../core/modes";
import { Badge, Icon, IconBtn, Select, useT } from "./kit";
import { ModelPicker } from "./ModelPicker";
import { cn } from "../utils/cn";

const SLASH = [
  ["/ask", "Fast answer"], ["/think", "Deep reasoning mode"], ["/plan", "Plan only"], ["/code", "Code mode"], ["/research", "Deep research with citations"], ["/creative", "Creative mode"],
  ["/agent", "Autonomous tool mode"], ["/team", "Run the project's agent graph"], ["/image", "Generate an image"], ["/summarize", "Condense history"], ["/memory", "Save to project memory"], ["/clear", "Clear conversation"],
];
const TEXT_EXT = /\.(txt|md|json|csv|tsx?|jsx?|py|rb|go|rs|java|kt|c|cc|cpp|h|cs|php|sh|ya?ml|toml|html?|css|sql|xml|log|ini)$/i;

export async function readFile(f: File): Promise<Attachment> {
  const base = { id: uid(), name: f.name, mime: f.type, size: f.size };
  if (f.type.startsWith("image/")) {
    if (f.size > 8_000_000) throw new Error("Image larger than 8 MB");
    const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
    return { ...base, kind: "image", dataUrl };
  }
  if ((f.type.startsWith("text/") || TEXT_EXT.test(f.name) || f.type === "application/json") && f.size < 2_000_000) return { ...base, kind: "text", text: await f.text() };
  return { ...base, kind: "other" };
}

export function Composer({ conv }: { conv: Conversation }) {
  const t = useT();
  const [text, setText] = useState(""), [atts, setAtts] = useState<Attachment[]>([]), [drag, setDrag] = useState(false), [err, setErr] = useState("");
  const [voiceState, setVoiceState] = useState<"idle" | "listening" | "unsupported">("idle");
  const recognition = useRef<any>(null);
  const toggleVoice = () => {
    if (voiceState === "listening") { recognition.current?.stop(); setVoiceState("idle"); return; }
    const w = window as any;
    const Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Speech) { setVoiceState("unsupported"); setErr("Speech recognition is unavailable in this browser. You can still type your message."); return; }
    const r = new Speech(); recognition.current = r; r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = false;
    r.onresult = (e: any) => { const spoken = Array.from(e.results).map((x: any) => x[0]?.transcript ?? "").join(""); setText((old) => `${old}${old && spoken ? " " : ""}${spoken}`); };
    r.onerror = () => { setVoiceState("idle"); setErr("Voice input failed. Please try again or type your message."); };
    r.onend = () => setVoiceState("idle");
    try { r.start(); setVoiceState("listening"); setErr(""); } catch { setVoiceState("idle"); setErr("Could not start voice input. Please type your message."); }
  };
  const ta = useRef<HTMLTextAreaElement>(null);
  const busy = useStore((s) => !!s.busy[conv.id]);
  const agents = useStore((s) => s.agents), models = useStore((s) => s.models);
  const model = conv.modelKey ? models[conv.modelKey] : undefined;
  const projAgents = useMemo(() => Object.values(agents).filter((a) => a.projectId === conv.projectId), [agents, conv.projectId]);
  const agent = conv.agentId ? agents[conv.agentId] : undefined;

  useEffect(() => { const el = ta.current; if (!el) return; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 260) + "px"; }, [text]);
  const add = async (files: FileList | File[]) => {
    try { setErr(""); const r = await Promise.all([...files].map(readFile)); setAtts((a) => [...a, ...r]); } catch (e) { setErr((e as Error).message); }
  };
  const submit = () => {
    if ((!text.trim() && !atts.length) || busy) return;
    const tx = text, at = atts;
    setText(""); setAtts([]);
    if (!at.length) {
      const result = executeNaturalCommand(conv.projectId, tx);
      if (result.handled) { toast(result.message ?? "Command completed", "ok"); return; }
    }
    void sendMessage(conv.id, { text: tx, attachments: at });
  };
  const slashMenu = /^\/\w*$/.test(text) ? SLASH.filter((s) => s[0].startsWith(text.toLowerCase())) : [];
  const mm = /(?:^|\s)@([\w\- ]*)$/.exec(text);
  const mentionMenu = mm ? projAgents.filter((a) => a.name.toLowerCase().includes(mm[1].toLowerCase())).slice(0, 6) : [];
  const efforts: Effort[] | null = model ? (model.efforts ?? (model.caps.reasoning ? ["low", "medium", "high"] : null)) : conv.auto ? ["low", "medium", "high"] : null;

  return (
    <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5">
      <div className="mx-auto w-full max-w-3xl">
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void add(e.dataTransfer.files); }}
          className={cn("composer-box relative rounded-2xl border border-line bg-panel shadow-lg shadow-black/10", drag && "border-accent ring-2 ring-accent/30")}
        >
          {(slashMenu.length > 0 || mentionMenu.length > 0) && (
            <div className="fade-up absolute bottom-full start-0 z-30 mb-2 w-72 max-w-full rounded-xl border border-line bg-panel p-1 shadow-2xl">
              {slashMenu.map(([c, d]) => <button key={c} className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-sm hover:bg-panel2" onClick={() => { setText(c + " "); ta.current?.focus(); }}><code className="text-accent">{c}</code><span className="text-xs text-muted">{d}</span></button>)}
              {mentionMenu.map((a) => <button key={a.id} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-panel2" onClick={() => { setText(text.replace(/@[\w\- ]*$/, "@" + a.name + " ")); ta.current?.focus(); }}><span>{a.avatar}</span>{a.name}<span className="ms-auto text-xs text-muted">{a.role}</span></button>)}
            </div>
          )}
          {atts.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 pt-3">
              {atts.map((a) => (
                <div key={a.id} className="group flex items-center gap-2 rounded-lg border border-line bg-panel2 py-1 pe-1 ps-2 text-xs">
                  {a.kind === "image" ? <img src={a.dataUrl} alt="" className="size-7 rounded object-cover" /> : <Icon n="file" className="size-4 text-muted" />}
                  <span className="max-w-32 truncate">{a.name}</span>{a.kind === "other" && <Badge tone="warn">{t("not readable")}</Badge>}
                  <button aria-label={t("Remove")} className="grid size-5 place-items-center rounded hover:bg-line" onClick={() => setAtts(atts.filter((x) => x.id !== a.id))}><Icon n="x" className="size-3" /></button>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={ta} value={text} rows={1} dir="auto" aria-label={t("Message")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
            onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); void add(f); } }}
            placeholder={agent ? `${t("Type a message…")} (${agent.name})` : t("Type a message…")}
            className="block max-h-64 w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-[15px] leading-relaxed outline-none placeholder:text-muted/70"
          />
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5">
            <button type="button" aria-label={voiceState === "listening" ? "Stop voice input" : "Start voice input"} aria-pressed={voiceState === "listening"} onClick={toggleVoice} className={cn("grid size-8 place-items-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50", voiceState === "listening" ? "animate-pulse bg-red-500 text-white" : "text-muted hover:bg-panel2 hover:text-fg")} title={voiceState === "listening" ? "Listening — click to stop" : "Voice input"}>🎙</button>
            <label className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted transition hover:bg-panel2 hover:text-fg" title={t("Attach files or images")}>
              <Icon n="clip" /><input type="file" multiple className="sr-only" aria-label={t("Attach files")} onChange={(e) => { if (e.target.files) void add(e.target.files); e.target.value = ""; }} />
            </label>
            <ModelPicker compact up value={conv.modelKey} auto={conv.auto} onChange={(k, a) => updateConversation(conv.id, { modelKey: k, auto: a })} />
            <Select aria-label={t("Mode")} value={conv.mode} onChange={(e) => updateConversation(conv.id, { mode: e.target.value as ModeId })} className="h-7 w-auto rounded-lg bg-panel2 px-2 text-xs" title={MODES.find((m) => m.id === conv.mode)?.hint}>
              {MODES.map((m) => <option key={m.id} value={m.id}>{t(m.label)}</option>)}
            </Select>
            <Select aria-label={t("Reasoning")} value={conv.reasoning} disabled={!efforts} onChange={(e) => updateConversation(conv.id, { reasoning: e.target.value as Conversation["reasoning"] })} className="h-7 w-auto rounded-lg bg-panel2 px-2 text-xs" title={efforts ? "Reasoning effort" : "Reasoning: unknown/unsupported for this model"}>
              <option value="default">{t("Reasoning")}: default</option>
              {efforts?.map((e) => <option key={e} value={e}>{e}</option>)}
            </Select>
            <Select aria-label={t("Token budget")} value={conv.tokenBudget ?? 32000} onChange={(e) => updateConversation(conv.id, { tokenBudget: Number(e.target.value) })} className="hidden h-7 w-auto rounded-lg bg-panel2 px-2 text-xs sm:block" title={t("Context token budget")}>
              {[4000, 8000, 16000, 32000, 64000, 128000, 400000].map((n) => <option key={n} value={n}>ctx ≤ {n / 1000}k</option>)}
            </Select>
            <div className="ms-auto flex items-center gap-1">
              {busy || isBusy(conv.id)
                ? <button aria-label={t("Stop")} onClick={() => stopGeneration(conv.id)} className="grid size-9 place-items-center rounded-xl bg-red-500/90 text-white shadow-md shadow-red-500/30 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/60"><Icon n="stop" className="size-4" /></button>
                : <button aria-label={t("Send")} disabled={!text.trim() && !atts.length} onClick={submit} className="grid size-9 place-items-center rounded-xl bg-gradient-to-b from-accent to-accent/85 text-white shadow-md shadow-accent/30 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-35 disabled:shadow-none"><Icon n="send" className="size-4 rtl-flip" /></button>}
            </div>
          </div>
        </div>
        <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-muted">
          <span>{err ? <span className="text-red-400">{err}</span> : t("Enter to send · Shift+Enter for newline · / commands · @ agents")}</span>
          <IconBtn n="trash" label={t("Clear conversation")} className="size-6" onClick={() => { if (getState().conversations[conv.id].messages.length && confirm("Clear this conversation?")) updateConversation(conv.id, { messages: [], summary: undefined }); }} />
        </div>
      </div>
    </div>
  );
}
