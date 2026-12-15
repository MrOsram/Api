import { useMemo, useRef, useState } from "react";
import type { MediaItem } from "../core/types";
import { remove, toast, uid, update, useStore } from "../state/store";
import { generateImageFor } from "../state/chat";
import { generateVideo, speak, transcribe } from "../core/media";
import { resolveModel } from "../core/runtime";
import { describeError } from "../core/providers/adapters";
import { readFile } from "../ui/Composer";
import { ModelPicker } from "../ui/ModelPicker";
import { Badge, Btn, Card, Empty, Field, Icon, Input, Meter as Progress, Page, Select, Spinner, Tabs, Textarea, useT } from "../ui/kit";

const dl = (url: string, name: string) => { const a = document.createElement("a"); a.href = url; a.download = name; a.target = "_blank"; a.rel = "noopener"; a.click(); };
const SIZES = ["1024x1024", "1536x1024", "1024x1536", "512x512"], ASPECT: Record<string, string> = { "1:1": "1024x1024", "3:2": "1536x1024", "2:3": "1024x1536" };

export function MediaView() {
  const t = useT();
  const pid = useStore((s) => s.settings.activeProjectId), media = useStore((s) => s.media), models = useStore((s) => s.models);
  const [tab, setTab] = useState<"image" | "video" | "audio" | "library">("image");
  const [model, setModel] = useState<string | undefined>(), [prompt, setPrompt] = useState(""), [neg, setNeg] = useState(""), [size, setSize] = useState(SIZES[0]), [n, setN] = useState(1), [ref, setRef] = useState<string>(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [out, setOut] = useState<string[]>([]);
  const [vModel, setVModel] = useState<string | undefined>(), [secs, setSecs] = useState("8"), [vsize, setVsize] = useState("1280x720"), [vprog, setVprog] = useState<{ p: number; s: string } | null>(null), [vurl, setVurl] = useState("");
  const [sModel, setSModel] = useState<string | undefined>(), [tModel, setTModel] = useState<string | undefined>(), [transcript, setTranscript] = useState(""), [tts, setTts] = useState(""), [audio, setAudio] = useState(""), [voice, setVoice] = useState("alloy");
  const ac = useRef<AbortController | null>(null);
  const items = useMemo(() => Object.values(media).sort((a, b) => b.ts - a.ts), [media]);
  const run = async (fn: (s: AbortSignal) => Promise<void>) => { ac.current = new AbortController(); setBusy(true); setErr(""); try { await fn(ac.current.signal); } catch (e) { const d = describeError(e); setErr(d.kind === "aborted" ? "Cancelled" : d.message); } finally { setBusy(false); } };
  const cancel = () => ac.current?.abort();
  const pickRef = async (f?: File) => { if (!f) return; const a = await readFile(f); if (a.kind === "image") setRef(a.dataUrl!); else toast("Choose an image", "error"); };
  const noModel = (k?: string) => !k;
  const sm = (k?: string) => (k ? models[k] : undefined);

  return (
    <Page title={t("Media Studio")} sub={t("Image, video and audio through your connected providers")} actions={<Tabs value={tab} onChange={setTab} items={[{ id: "image", label: t("Image"), icon: "image" }, { id: "video", label: t("Video"), icon: "video" }, { id: "audio", label: t("Audio"), icon: "mic" }, { id: "library", label: `${t("Library")} (${items.length})`, icon: "folder" }]} />}>
      <div className="mx-auto max-w-4xl space-y-4 page-gutter">
        {tab === "image" && (
          <>
            <Card className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2"><Field label={t("Image model")} hint={t("Uses POST /images/generations (and /images/edits with a reference). Needs a provider that offers image models.")}><ModelPicker kind="image" allowAuto={false} value={model} onChange={(k) => setModel(k)} placeholder={t("Choose image model")} /></Field>
                <Field label={t("Aspect ratio / resolution")}><Select value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s}>{s}</option>)}</Select></Field></div>
              <Field label={t("Prompt")}><Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} dir="auto" /></Field>
              <div className="grid gap-3 sm:grid-cols-3"><Field label={t("Negative prompt (appended as “avoid”)")}><Input value={neg} onChange={(e) => setNeg(e.target.value)} /></Field><Field label={t("Images")}><Select value={n} onChange={(e) => setN(Number(e.target.value))}>{[1, 2, 3, 4].map((x) => <option key={x}>{x}</option>)}</Select></Field>
                <Field label={t("Reference image (image-to-image)")}><input type="file" accept="image/*" aria-label={t("Reference image")} onChange={(e) => void pickRef(e.target.files?.[0])} className="text-xs" /></Field></div>
              {ref && <div className="flex items-center gap-2"><img src={ref} alt={t("reference")} className="size-14 rounded-lg object-cover" /><Btn s="sm" v="ghost" onClick={() => setRef("")}>{t("Remove")}</Btn></div>}
              <div className="flex gap-2">{busy ? <Btn v="danger" icon="stop" onClick={cancel}>{t("Cancel")}</Btn> : <Btn v="primary" icon="spark" disabled={noModel(model) || !prompt.trim()} onClick={() => void run(async (signal) => { const r = await generateImageFor(prompt, model, { negative: neg, size, n, reference: ref || undefined, signal, projectId: pid }); setOut(r.urls); })}>{t("Generate")}</Btn>}
                {busy && <Spinner className="self-center text-accent" />}{out.length > 0 && !busy && <Btn icon="refresh" onClick={() => void run(async (signal) => { const r = await generateImageFor(prompt, model, { negative: neg, size, n, signal, projectId: pid }); setOut(r.urls); })}>{t("Variations")}</Btn>}</div>
              {sm(model) && sm(model)!.kind !== "image" && <p className="text-xs text-amber-300">{t("This model is not marked as an image model.")}</p>}
            </Card>
            {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300 break-words">{err}</div>}
            <div className="grid gap-3 sm:grid-cols-2">{out.map((u, i) => <div key={i} className="group relative overflow-hidden rounded-xl border border-line"><img src={u} alt={prompt} className="w-full" /><div className="absolute end-2 top-2 hidden gap-1 group-hover:flex"><Btn s="sm" icon="download" onClick={() => dl(u, `image-${i + 1}.png`)}>{t("Download")}</Btn><Btn s="sm" onClick={() => setRef(u)}>{t("Use as reference")}</Btn></div></div>)}</div>
            <p className="text-xs text-muted">{t("Aspect presets:")} {Object.entries(ASPECT).map(([a, s]) => `${a} = ${s}`).join(" · ")}. {t("Generated images are saved to the Library automatically.")}</p>
          </>
        )}
        {tab === "video" && (
          <Card className="space-y-3">
            <p className="text-xs text-muted">{t("Video generation runs as an asynchronous job (submit → poll → download) via the provider's")} <code>/videos</code> {t("API (OpenAI-style, e.g. Sora). Providers without that API are not supported — nothing is simulated.")}</p>
            <div className="grid gap-3 sm:grid-cols-3"><Field label={t("Video model")}><ModelPicker kind="video" allowAuto={false} value={vModel} onChange={(k) => setVModel(k)} placeholder={t("Choose video model")} /></Field><Field label={t("Duration (s)")}><Select value={secs} onChange={(e) => setSecs(e.target.value)}>{["4", "8", "12"].map((s) => <option key={s}>{s}</option>)}</Select></Field><Field label={t("Resolution / aspect")}><Select value={vsize} onChange={(e) => setVsize(e.target.value)}>{["1280x720", "720x1280", "1024x1792", "1792x1024"].map((s) => <option key={s}>{s}</option>)}</Select></Field></div>
            <Field label={t("Prompt")}><Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} dir="auto" /></Field>
            <Field label={t("Reference image (image-to-video, optional)")}><input type="file" accept="image/*" aria-label={t("Video reference")} onChange={(e) => void pickRef(e.target.files?.[0])} className="text-xs" /></Field>
            {vprog && <div className="space-y-1"><div className="flex justify-between text-xs"><span>{vprog.s}</span><span>{Math.round(vprog.p)}%</span></div><Progress value={vprog.p} max={100} /></div>}
            <div className="flex gap-2">{busy ? <Btn v="danger" icon="stop" onClick={cancel}>{t("Cancel job")}</Btn> : <Btn v="primary" icon="video" disabled={!vModel || !prompt.trim()} onClick={() => void run(async (signal) => {
              const { model: m, conn, key } = resolveModel(vModel!); const id = uid(); const item: MediaItem = { id, kind: "video", prompt, modelKey: m.key, ts: Date.now(), projectId: pid, status: "pending" }; update("media", id, item); setVurl("");
              try { const url = await generateVideo({ conn, key, model: m, signal }, { prompt, seconds: secs, size: vsize, reference: ref || undefined }, { onProgress: (p, s) => setVprog({ p, s }) }); update("media", id, { ...item, url, status: "done" }); setVurl(url); }
              catch (e) { update("media", id, { ...item, status: "failed", error: describeError(e).message }); throw e; } finally { setVprog(null); } })}>{t("Generate video")}</Btn>}</div>
            {err && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300 break-words">{err}</div>}
            {vurl && <div className="space-y-2"><video src={vurl} controls className="w-full rounded-xl" /><Btn icon="download" onClick={() => dl(vurl, "video.mp4")}>{t("Download")}</Btn></div>}
          </Card>
        )}
        {tab === "audio" && (
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="space-y-3"><h3 className="font-semibold">{t("Transcription")}</h3><Field label={t("Speech-to-text model")}><ModelPicker kind="stt" allowAuto={false} value={sModel} onChange={(k) => setSModel(k)} placeholder={t("e.g. whisper-1")} /></Field>
              <input type="file" accept="audio/*,video/*" aria-label={t("Audio file")} className="text-xs" onChange={(e) => { const f = e.target.files?.[0]; if (f && sModel) void run(async (signal) => { const { model: m, conn, key } = resolveModel(sModel); const text = await transcribe({ conn, key, model: m, signal }, f); setTranscript(text); const id = uid(); update("media", id, { id, kind: "transcript", prompt: f.name, modelKey: m.key, text, ts: Date.now(), projectId: pid, status: "done" }); }); else if (f) toast("Choose a model first", "error"); }} />
              {busy && <Spinner className="text-accent" />}{transcript && <Textarea rows={6} readOnly value={transcript} dir="auto" />}</Card>
            <Card className="space-y-3"><h3 className="font-semibold">{t("Voice output")}</h3><Field label={t("Text-to-speech model")}><ModelPicker kind="tts" allowAuto={false} value={tModel} onChange={(k) => setTModel(k)} placeholder={t("e.g. gpt-4o-mini-tts")} /></Field>
              <Field label={t("Voice")}><Select value={voice} onChange={(e) => setVoice(e.target.value)}>{["alloy", "echo", "fable", "onyx", "nova", "shimmer"].map((v) => <option key={v}>{v}</option>)}</Select></Field>
              <Textarea rows={3} value={tts} onChange={(e) => setTts(e.target.value)} dir="auto" placeholder={t("Text to speak")} aria-label={t("Text to speak")} />
              <Btn v="primary" icon="mic" disabled={!tModel || !tts.trim() || busy} onClick={() => void run(async (signal) => { const { model: m, conn, key } = resolveModel(tModel!); setAudio(await speak({ conn, key, model: m, signal }, tts, voice)); })}>{t("Speak")}</Btn>
              {audio && <audio src={audio} controls className="w-full" />}</Card>
            {err && <div role="alert" className="col-span-full rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300 break-words">{err}</div>}
            <p className="col-span-full text-xs text-muted">{t("Image, audio and video")} <i>{t("understanding")}</i>{t(": happens in Chat — attach a file to a model that declares the capability (shown as badges in the model picker).")}</p>
          </div>
        )}
        {tab === "library" && (items.length === 0 ? <Empty icon="image" title={t("Library is empty")} hint={t("Everything you generate is saved locally.")} /> : (
          <div className="grid gap-3 sm:grid-cols-3">{items.map((m) => (
            <Card key={m.id} className="space-y-2 p-2.5">
              {m.kind === "image" && m.url && <img src={m.url} alt={m.prompt} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />}
              {m.kind === "video" && (m.url ? <video src={m.url} controls className="aspect-video w-full rounded-lg" /> : <div className="grid aspect-video place-items-center rounded-lg bg-panel2 text-xs text-muted">{m.status === "pending" ? "pending…" : m.error}</div>)}
              {m.kind === "transcript" && <div className="max-h-32 overflow-auto rounded-lg bg-panel2 p-2 text-xs">{m.text}</div>}
              <div className="flex items-center gap-1"><Badge>{m.kind}</Badge><span className="truncate text-xs text-muted" title={m.prompt}>{m.prompt}</span>{m.url && <button aria-label={t("Download")} className="ms-auto text-muted hover:text-fg" onClick={() => dl(m.url!, `${m.kind}-${m.id}`)}><Icon n="download" /></button>}<button aria-label={t("Delete")} className="text-muted hover:text-red-400" onClick={() => remove("media", m.id)}><Icon n="trash" /></button></div>
            </Card>))}</div>
        ))}
      </div>
    </Page>
  );
}
