import { useMemo, useState } from "react";
import type { ModelCaps, ModelInfo, ProviderConn } from "../core/types";
import { flushNow, getState, patchSettings, saveSecret, toast, useStore } from "../state/store";
import { addCustomModel, addProvider, removeProvider, testModel, testProvider, updateModel, updateProvider } from "../state/actions";
import { PRESETS, presetById } from "../core/providers/catalog";
import { describeError, validateEndpoint } from "../core/providers/adapters";
import { maskKey } from "../core/crypto";
import { fmtNum, fmtUsd } from "../core/tokens";
import { Badge, Btn, Card, Empty, Field, Icon, Input, Modal, Page, Select, Spinner, Textarea, Toggle, useT, useTP } from "../ui/kit";
import { CapBadges } from "../ui/ModelPicker";
import { cn } from "../utils/cn";

const CAPS: [keyof ModelCaps, string][] = [["streaming", "Streaming"], ["tools", "Tool calling"], ["structured", "Structured output"], ["imageInput", "Image input"], ["imageGen", "Image generation"], ["audioIn", "Audio input"], ["audioOut", "Audio output"], ["videoIn", "Video understanding"], ["videoGen", "Video generation"], ["reasoning", "Reasoning"], ["embeddings", "Embeddings"], ["files", "File support"]];

function PolicyModal({ conn, onClose }: { conn: ProviderConn; onClose: () => void }) {
  const t = useT();
  const tp = useTP();
  const [ok, setOk] = useState(false);
  return (
    <Modal open onClose={onClose} title={tp("Data policy — {name}", { name: conn.name })} footer={<><Btn v="ghost" onClick={onClose}>{t("Not now")}</Btn><Btn v="primary" disabled={!ok} onClick={() => { updateProvider(conn.id, { policyAck: true }); onClose(); }}>{t("Acknowledge & enable")}</Btn></>}>
      <div className="space-y-3 text-sm">
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200"><span>⚠️</span><p>{conn.policyNotice}</p></div>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>{t("I understand that requests and responses sent to this provider are retained by it, and I will not send private or confidential data.")}</span></label>
      </div>
    </Modal>
  );
}

function ModelEditor({ m, onClose }: { m: ModelInfo; onClose: () => void }) {
  const t = useT();
  const tp = useTP();
  const [d, setD] = useState<ModelInfo>({ ...m, caps: { ...m.caps } });
  const num = (v: string) => (v === "" ? undefined : Number(v));
  return (
    <Modal open onClose={onClose} wide title={tp("Model — {name}", { name: m.id })} footer={<><Btn v="ghost" onClick={onClose}>{t("Cancel")}</Btn><Btn v="primary" onClick={() => { updateModel(m.key, { ...d, source: m.source === "live" ? "live" : "custom" }); onClose(); }}>{t("Save")}</Btn></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("Display name")}><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label={t("Kind")}><Select value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as ModelInfo["kind"] })}>{["chat", "image", "video", "stt", "tts", "embedding"].map((k) => <option key={k}>{k}</option>)}</Select></Field>
        <Field label={t("Context window (tokens)")}><Input type="number" value={d.contextWindow ?? ""} placeholder={t("Unknown")} onChange={(e) => setD({ ...d, contextWindow: num(e.target.value) })} /></Field>
        <Field label={t("Max output tokens")}><Input type="number" value={d.maxOutput ?? ""} placeholder={t("Unknown")} onChange={(e) => setD({ ...d, maxOutput: num(e.target.value) })} /></Field>
        <Field label={t("Input price / 1M tokens (USD)")}><Input type="number" step="any" value={d.priceIn ?? ""} placeholder={t("Unknown")} onChange={(e) => setD({ ...d, priceIn: num(e.target.value) })} /></Field>
        <Field label={t("Output price / 1M tokens (USD)")}><Input type="number" step="any" value={d.priceOut ?? ""} placeholder={t("Unknown")} onChange={(e) => setD({ ...d, priceOut: num(e.target.value) })} /></Field>
        <Field label={t("Cached input price / 1M")}><Input type="number" step="any" value={d.priceCached ?? ""} placeholder={t("Unknown")} onChange={(e) => setD({ ...d, priceCached: num(e.target.value) })} /></Field>
        <Field label={t("Quality tier (1 cheap … 4 frontier)")}><Select value={d.tier ?? ""} onChange={(e) => setD({ ...d, tier: e.target.value ? (Number(e.target.value) as 1) : undefined })}><option value="">{t("Unknown")}</option>{[1, 2, 3, 4].map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label={t("Reasoning efforts (comma separated)")} hint={t("Only efforts the model really supports, e.g. low,medium,high,xhigh,max")}><Input value={d.efforts?.join(",") ?? ""} onChange={(e) => setD({ ...d, efforts: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) as ModelInfo["efforts"] })} /></Field>
        <Field label={t("Protocol override")}><Select value={d.protocol ?? ""} onChange={(e) => setD({ ...d, protocol: (e.target.value || undefined) as ModelInfo["protocol"] })}><option value="">{t("Provider default")}</option><option value="openai-chat">{t("OpenAI Chat Completions")}</option><option value="openai-responses">{t("OpenAI Responses")}</option><option value="anthropic-messages">{t("Anthropic Messages")}</option></Select></Field>
      </div>
      <div className="mt-4 text-xs font-medium text-muted">{t("Capabilities (Unknown is never treated as supported)")}</div>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {CAPS.map(([k, l]) => (
          <label key={k} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs">{l}
            <select className="rounded bg-panel2 px-1 py-0.5" value={d.caps[k] === undefined ? "u" : d.caps[k] ? "y" : "n"} onChange={(e) => setD({ ...d, caps: { ...d.caps, [k]: e.target.value === "u" ? undefined : e.target.value === "y" } })}><option value="u">{t("Unknown")}</option><option value="y">{t("Yes")}</option><option value="n">{t("No")}</option></select>
          </label>
        ))}
      </div>
    </Modal>
  );
}

function ProviderCard({ p }: { p: ProviderConn }) {
  const t = useT();
  const tp = useTP();
  const models = useStore((s) => s.models), secret = useStore((s) => s.secrets["provider:" + p.id]), usage = useStore((s) => s.usage);
  const [open, setOpen] = useState(false), [key, setKey] = useState(""), [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [edit, setEdit] = useState<ModelInfo | null>(null), [policy, setPolicy] = useState(false), [q, setQ] = useState(""), [newId, setNewId] = useState(""), [tm, setTm] = useState(""), [del, setDel] = useState<ProviderConn | null>(null);
  const [hdr, setHdr] = useState(JSON.stringify(p.headers, null, 1));
  const list = useMemo(() => Object.values(models).filter((m) => m.providerId === p.id && (!q || m.id.toLowerCase().includes(q.toLowerCase()) || m.name.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.kind.localeCompare(b.kind) || (b.tier ?? 0) - (a.tier ?? 0)), [models, p.id, q]);
  const all = useMemo(() => Object.values(models).filter((m) => m.providerId === p.id), [models, p.id]);
  const spend = useMemo(() => Object.values(usage).filter((u) => u.providerId === p.id).reduce((a, u) => a + u.cost, 0), [usage, p.id]);
  const run = async (name: string, fn: () => Promise<string>) => { setBusy(name); setMsg(null); try { setMsg({ ok: true, t: await fn() }); } catch (e) { setMsg({ ok: false, t: describeError(e).message }); } finally { setBusy(""); } };
  const needPolicy = !!p.policyNotice && !p.policyAck;
  const chatModels = all.filter((m) => m.kind === "chat");
  const set = (patch: Partial<ProviderConn>) => updateProvider(p.id, patch);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-semibold">{p.name}</h3>
            <Badge tone={p.status === "ok" ? "ok" : p.status === "error" ? "err" : "neutral"}>{p.status === "ok" ? "connected" : p.status === "error" ? "error" : "untested"}</Badge>
            <Badge>{p.protocol.replace("openai-", "OpenAI ").replace("anthropic-messages", "Anthropic Messages")}</Badge>
            {secret || p.auth === "none" ? <Badge tone="ok">{t("key loaded")}</Badge> : <Badge tone="warn">{t("no key in memory")}</Badge>}
            {needPolicy && <Badge tone="warn">{t("policy not acknowledged")}</Badge>}
          </div>
          <div className="truncate text-xs text-muted" dir="ltr">{p.baseUrl} · {all.length} models · spent {fmtUsd(spend)}{p.budgetUsd ? ` / $${p.budgetUsd}` : ""}</div>
        </div>
        <Toggle on={p.enabled} label={t("Enabled")} onChange={(v) => set({ enabled: v })} />
        <Btn s="sm" v="ghost" onClick={() => setOpen(!open)}>{open ? t("Less") : t("Configure")}</Btn>
      </div>
      {p.lastError && p.status === "error" && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 break-words">{p.lastError}</div>}
      {needPolicy && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"><span className="min-w-0 flex-1 line-clamp-2">{p.policyNotice}</span><Btn s="sm" onClick={() => setPolicy(true)}>{t("Review")}</Btn></div>}
      <div className="rounded-xl border border-accent/30 bg-accent/5 p-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Icon n="key" className="size-4 text-accent" />{t("API key")}</div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <div><Input type="password" autoComplete="off" spellCheck={false} dir="ltr" value={key} placeholder={secret ? `${t("Saved:")} ${maskKey(secret)} ${t("— paste to replace")}` : t("Paste API key here")} onChange={(e) => setKey(e.target.value)} aria-label={t("API key")} /></div>
        <div className="flex gap-2">
          <Btn v="primary" disabled={!key.trim()} onClick={async () => { try { await saveSecret("provider:" + p.id, key.trim()); setKey(""); toast("Saved in this browser", "ok"); } catch (e) { toast((e as Error).message, "error"); } }}>{t("Save key")}</Btn>
          {secret && <Btn v="ghost" onClick={async () => { try { await saveSecret("provider:" + p.id, undefined); toast("API key removed", "ok"); } catch (e) { toast((e as Error).message, "error"); } }}>{t("Remove")}</Btn>}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">{t("Paste your provider API key in this field, then choose Save key. Your key stays in this browser.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn s="sm" icon="zap" disabled={!!busy} onClick={() => run("test", () => testProvider(p.id))}>{busy === "test" ? <Spinner /> : null}Test connection</Btn>
        <Btn s="sm" icon="refresh" disabled={!!busy} onClick={() => run("fetch", () => testProvider(p.id))}>{t("Fetch models")}</Btn>
        <Select aria-label={t("Model to test")} value={tm || p.defaultModel || chatModels[0]?.key || ""} onChange={(e) => setTm(e.target.value)} className="h-7 w-44 text-xs">{chatModels.map((m) => <option key={m.key} value={m.key}>{m.id}</option>)}</Select>
        <Btn s="sm" icon="play" disabled={!!busy || needPolicy || !chatModels.length} onClick={() => run("model", async () => { const r = await testModel(tm || p.defaultModel || chatModels[0].key); return `Model replied “${r.text}” in ${r.ms} ms · ${r.tokens} tokens${r.reported ? ` · served by ${r.reported}` : ""}`; })}>{busy === "model" ? <Spinner /> : null}Test model (sends 1 tiny request)</Btn>
        <Btn s="sm" v="danger" icon="trash" className="ms-auto" onClick={() => setDel(p)}>{t("Delete")}</Btn>
      </div>
      {msg && <div role="status" className={cn("rounded-lg border px-3 py-2 text-xs break-words", msg.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-red-500/30 bg-red-500/10 text-red-300")}>{msg.t}</div>}
      {open && (
        <div className="space-y-4 border-t border-line pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Provider name")}><Input value={p.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label={t("Base URL")} hint={validateEndpoint(p.baseUrl) ?? undefined}><Input dir="ltr" value={p.baseUrl} onChange={(e) => set({ baseUrl: e.target.value.trim() })} /></Field>
            <Field label={t("Request format")}><Select value={p.protocol} onChange={(e) => set({ protocol: e.target.value as ProviderConn["protocol"] })}><option value="openai-chat">{t("OpenAI Chat Completions")}</option><option value="openai-responses">{t("OpenAI Responses")}</option><option value="anthropic-messages">{t("Anthropic Messages")}</option></Select></Field>
            <Field label={t("Authentication")}><Select value={p.auth} onChange={(e) => set({ auth: e.target.value as ProviderConn["auth"] })}><option value="bearer">{t("Authorization: Bearer")}</option><option value="x-api-key">x-api-key</option><option value="custom-header">{t("Custom header")}</option><option value="none">{t("None")}</option></Select></Field>
            {p.auth === "custom-header" && <Field label={t("Header name")}><Input dir="ltr" value={p.authHeader ?? ""} onChange={(e) => set({ authHeader: e.target.value })} /></Field>}
            <Field label={t("Chat endpoint")}><Input dir="ltr" value={p.endpoints.chat} onChange={(e) => set({ endpoints: { ...p.endpoints, chat: e.target.value } })} /></Field>
            <Field label={t("Responses endpoint")}><Input dir="ltr" value={p.endpoints.responses} onChange={(e) => set({ endpoints: { ...p.endpoints, responses: e.target.value } })} /></Field>
            <Field label={t("Messages endpoint")}><Input dir="ltr" value={p.endpoints.messages} onChange={(e) => set({ endpoints: { ...p.endpoints, messages: e.target.value } })} /></Field>
            <Field label={t("Models endpoint")}><Input dir="ltr" value={p.endpoints.models} onChange={(e) => set({ endpoints: { ...p.endpoints, models: e.target.value } })} /></Field>
            <Field label={t("Timeout (s)")}><Input type="number" value={p.timeoutMs / 1000} onChange={(e) => set({ timeoutMs: Math.max(5, Number(e.target.value)) * 1000 })} /></Field>
            <Field label={t("Retries (429/5xx before response)")}><Input type="number" min={0} max={5} value={p.retries} onChange={(e) => set({ retries: Number(e.target.value) })} /></Field>
            <Field label={t("Max concurrent requests")}><Input type="number" min={1} value={p.maxConcurrency} onChange={(e) => set({ maxConcurrency: Math.max(1, Number(e.target.value)) })} /></Field>
            <Field label={t("Budget (USD, blocks when exceeded)")}><Input type="number" step="any" value={p.budgetUsd ?? ""} placeholder={t("No limit")} onChange={(e) => set({ budgetUsd: e.target.value ? Number(e.target.value) : undefined })} /></Field>
            <Field label={t("Max-tokens parameter")}><Select value={p.maxTokensParam} onChange={(e) => set({ maxTokensParam: e.target.value as ProviderConn["maxTokensParam"] })}><option value="max_tokens">max_tokens</option><option value="max_completion_tokens">max_completion_tokens</option></Select></Field>
            <Field label={t("Default model")}><Select value={p.defaultModel ?? ""} onChange={(e) => set({ defaultModel: e.target.value || undefined })}><option value="">{t("—")}</option>{chatModels.map((m) => <option key={m.key} value={m.key}>{m.id}</option>)}</Select></Field>
            <Field label={t("Fallback model (used only if capable)")}><Select value={p.fallbackModel ?? ""} onChange={(e) => set({ fallbackModel: e.target.value || undefined })}><option value="">{t("—")}</option>{Object.values(models).filter((m) => m.kind === "chat").map((m) => <option key={m.key} value={m.key}>{m.id}</option>)}</Select></Field>
          </div>
          <Field label={t("Custom headers (JSON)")}><Textarea dir="ltr" rows={3} value={hdr} onChange={(e) => { setHdr(e.target.value); try { const j = JSON.parse(e.target.value); if (j && typeof j === "object") set({ headers: j }); } catch { /* wait */ } }} className="font-mono text-xs" /></Field>
          <div className="flex flex-wrap gap-x-6 gap-y-3"><label className="flex min-w-0 items-center gap-2 text-sm"><Toggle on={p.streamUsage} label={t("stream usage")} onChange={(v) => set({ streamUsage: v })} />{t("Request usage in streams")}</label>
            <label className="flex min-w-0 items-center gap-2 text-sm"><Toggle on={p.idStyle === "dash"} label={t("dash ids")} onChange={(v) => set({ idStyle: v ? "dash" : undefined })} />{t("Convert “.” to “-” in model ids")}</label></div>
          {presetById(p.presetId)?.note && <p className="text-xs text-muted">{presetById(p.presetId)?.note}</p>}
        </div>
      )}
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2"><div className="text-sm font-medium">{t("Models")} <span className="text-muted">({all.length})</span></div><Input placeholder={t("Filter…")} value={q} onChange={(e) => setQ(e.target.value)} className="h-8 max-w-48 text-xs" aria-label={t("Filter models")} />
          <form className="ms-auto flex min-w-0 max-w-full flex-wrap gap-1.5" onSubmit={(e) => { e.preventDefault(); if (newId.trim()) { addCustomModel(p.id, newId); setNewId(""); toast("Model added", "ok"); } }}><Input dir="ltr" placeholder={t("Add model id (e.g. gpt-6.3-astra)")} value={newId} onChange={(e) => setNewId(e.target.value)} className="h-8 min-w-0 flex-1 text-xs sm:w-56 sm:flex-none" /><Btn s="sm" type="submit" icon="plus">{t("Add")}</Btn></form></div>
        <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {list.length === 0 && <div className="p-4 text-center text-xs text-muted">{t("No models. Press “Fetch models” or add an ID manually.")}</div>}
          {list.slice(0, 200).map((m) => (
            <div key={m.key} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1"><div className="flex items-center gap-1.5"><span className="truncate text-[13px] font-medium">{m.name}</span><Badge>{m.kind}</Badge>{m.source !== "seed" && <Badge tone={m.source === "live" ? "ok" : "accent"}>{m.source}</Badge>}</div>
                <div className="flex flex-wrap items-center gap-1 pt-0.5"><code className="text-muted" dir="ltr">{m.id}</code><CapBadges m={m} /></div></div>
              <div className="text-end text-[11px] text-muted"><div>{m.contextWindow ? fmtNum(m.contextWindow) + " " + t("ctx") : t("ctx ?")} · {m.maxOutput ? fmtNum(m.maxOutput) + " " + t("out") : t("out ?")}</div><div>{m.priceIn !== undefined ? tp("{in} / {out} per 1M", { in: `$${m.priceIn}`, out: m.priceOut != null ? `$${m.priceOut}` : "?" }) : t("price unknown")}</div></div>
              <Btn s="sm" v="ghost" icon="edit" onClick={() => setEdit(m)}>{t("Edit")}</Btn>
              <button aria-label={t("Remove model")} className="text-muted hover:text-red-400" onClick={() => import("../state/store").then(({ remove }) => remove("models", m.key))}>✕</button>
            </div>
          ))}
        </div>
        {list.length > 200 && <div className="text-xs text-muted">{tp("Showing 200 of {count}. Use the filter.", { count: list.length })}</div>}
      </div>
      {edit && <ModelEditor m={edit} onClose={() => setEdit(null)} />}
      {policy && <PolicyModal conn={p} onClose={() => setPolicy(false)} />}
      {del && <Modal open onClose={() => setDel(null)} title={t("Remove provider")} footer={[<Btn key="cancel" v="ghost" onClick={() => setDel(null)}>{t("Cancel")}</Btn>, <Btn key="remove" v="danger" onClick={() => { void removeProvider(del.id).then(() => toast("Provider removed", "ok")).catch((e) => toast((e as Error).message, "error")); setDel(null); }}>{t("Remove")}</Btn>]}><p>{tp("Remove {name} and its models?", { name: del.name })}</p></Modal>}
    </Card>
  );
}

export function ProvidersView() {
  const t = useT();
  const providers = useStore((s) => s.providers);
  const [adding, setAdding] = useState(false), [pre, setPre] = useState("openai"), [name, setName] = useState(""), [url, setUrl] = useState(""), [key, setKey] = useState("");
  const list = Object.values(providers).sort((a, b) => a.createdAt - b.createdAt);
  const preset = presetById(pre)!;
  const bad = url ? validateEndpoint(url) : null;
  return (
    <Page title={t("Providers")} sub={t("Bring your own API keys \u00b7 requests go straight from your browser to the provider")} actions={<Btn v="primary" icon="plus" onClick={() => { setAdding(true); setUrl(preset.baseUrl); }}>{t("Add provider")}</Btn>}>
      <div className="mx-auto max-w-4xl space-y-4 page-gutter">
        <Card className="flex items-start gap-3 border-accent/30 bg-accent/5 text-sm"><span className="text-lg">🔐</span><p className="text-muted">{t("No Aroman server exists: keys and data stay in this browser. Calls are made directly from your browser, so a provider must allow")} <b>CORS</b> {t("for browser clients. If a connection fails with a network/CORS error, that provider does not support direct browser access.")}</p></Card>
        {list.length === 0 && <Empty icon="plug" title={t("No providers yet")} hint={t("Add OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, MiaRouter, Coarena, pirouter or any compatible endpoint.")} action={<Btn v="primary" icon="plus" onClick={() => { setAdding(true); setUrl(preset.baseUrl); }}>{t("Add provider")}</Btn>} />}
        {list.map((p) => <ProviderCard key={p.id} p={p} />)}
        <div className="flex justify-center"><Btn v="ghost" onClick={() => patchSettings({ view: "chat" })}>{t("← Back to chat")}</Btn></div>
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} wide title={t("Add provider")} footer={<><Btn v="ghost" onClick={() => setAdding(false)}>{t("Cancel")}</Btn><Btn v="primary" disabled={!!bad || (!url && preset.id.includes("custom"))} onClick={async () => { const id = addProvider(pre, { name: name || preset.name, baseUrl: url || preset.baseUrl }); try { if (key.trim()) await saveSecret("provider:" + id, key.trim()); await flushNow(); if (getState().storageError) throw new Error(getState().storageError); setAdding(false); setName(""); setKey(""); toast("Provider added" + (preset.policyNotice ? " — review its data policy before use" : ""), "ok"); } catch (e) { toast((e as Error).message, "error"); } }}>{t("Add")}</Btn></>}>
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            {PRESETS.map((p) => <button key={p.id} onClick={() => { setPre(p.id); setUrl(p.baseUrl); }} className={cn("rounded-xl border p-2.5 text-start text-xs transition hover:bg-panel2", pre === p.id ? "border-accent bg-accent/10" : "border-line")}><div className="text-[13px] font-medium">{p.name}</div><div className="truncate text-muted" dir="ltr">{p.baseUrl || "you choose"}</div></button>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Name")}><Input value={name} placeholder={preset.name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label={t("Base URL")} hint={bad ?? undefined}><Input dir="ltr" value={url} onChange={(e) => setUrl(e.target.value.trim())} /></Field>
          </div>
          <div className="rounded-xl border border-accent/40 bg-accent/5 p-3 sm:col-span-2">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Icon n="key" className="size-4 text-accent" />{t("Where to enter your API key")}</div>
            <p className="mb-3 text-xs text-muted">{t("Paste your provider API key in the field below. You can also add it later from the provider card.")}</p>
            <Field label={t("Paste API key here (optional)")} hint={preset.docs ? <>{t("Get a key:")} <a className="text-accent underline" href={preset.docs} target="_blank" rel="noopener noreferrer">{preset.docs}</a></> : undefined}><Input type="password" dir="ltr" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("sk-…")} /></Field>
          </div>
          {preset.policyNotice && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">⚠️ {preset.policyNotice}<br />{t("You will be asked to acknowledge this before the provider can be used.")}</div>}
          {preset.note && <p className="text-xs text-muted">{preset.note}</p>}
        </div>
      </Modal>
    </Page>
  );
}
