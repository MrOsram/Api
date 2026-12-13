import type { ModelInfo, ProviderConn } from "./types";
import { ApiError, authHeaders, fetchChecked, joinUrl, validateEndpoint, wireId, withRetry } from "./providers/adapters";

interface Ctx { conn: ProviderConn; key: string; model: ModelInfo; signal?: AbortSignal }
const url = (c: ProviderConn, p: string) => { const u = joinUrl(c.baseUrl, p); const e = validateEndpoint(u); if (e) throw new ApiError("invalid_config", e); return u; };
const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
export const dataUrlToBlob = (d: string) => { const m = /^data:([^;]+);base64,(.*)$/.exec(d)!; const bin = atob(m[2]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: m[1] }); };

export interface ImageParams { prompt: string; negative?: string; size?: string; n?: number; reference?: string }
/** OpenAI-compatible /images/generations (and /images/edits when a reference image is given). */
export async function generateImages(c: Ctx, p: ImageParams): Promise<string[]> {
  const prompt = p.negative ? `${p.prompt}\n\nAvoid: ${p.negative}` : p.prompt;
  let res: Response;
  if (p.reference) {
    const fd = new FormData();
    fd.set("model", wireId(c.conn, c.model.id)); fd.set("prompt", prompt); fd.set("n", String(p.n ?? 1)); if (p.size) fd.set("size", p.size);
    fd.set("image", dataUrlToBlob(p.reference), "reference.png");
    const h = authHeaders(c.conn, c.key);
    res = await withRetry(() => fetchChecked(url(c.conn, "/images/edits"), { method: "POST", headers: h, body: fd }, { timeoutMs: c.conn.timeoutMs, signal: c.signal }), c.conn.retries, c.signal);
  } else {
    const body: Record<string, unknown> = { model: wireId(c.conn, c.model.id), prompt, n: p.n ?? 1 };
    if (p.size) body.size = p.size;
    res = await withRetry(() => fetchChecked(url(c.conn, "/images/generations"), { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders(c.conn, c.key) }, body: JSON.stringify(body) }, { timeoutMs: c.conn.timeoutMs, signal: c.signal }), c.conn.retries, c.signal);
  }
  const j = await res.json();
  const out: string[] = (j.data ?? []).map((d: any) => (d.b64_json ? `data:image/png;base64,${d.b64_json}` : d.url)).filter(Boolean);
  if (!out.length) throw new ApiError("bad_request", "The provider returned no images.");
  return out;
}

export async function transcribe(c: Ctx, file: File): Promise<string> {
  const fd = new FormData();
  fd.set("model", wireId(c.conn, c.model.id)); fd.set("file", file, file.name);
  const res = await fetchChecked(url(c.conn, "/audio/transcriptions"), { method: "POST", headers: authHeaders(c.conn, c.key), body: fd }, { timeoutMs: c.conn.timeoutMs, signal: c.signal });
  const j = await res.json();
  return String(j.text ?? "");
}

export async function speak(c: Ctx, text: string, voice = "alloy"): Promise<string> {
  const res = await fetchChecked(url(c.conn, "/audio/speech"), { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders(c.conn, c.key) }, body: JSON.stringify({ model: wireId(c.conn, c.model.id), input: text, voice }) }, { timeoutMs: c.conn.timeoutMs, signal: c.signal });
  return blobToDataUrl(await res.blob());
}

export interface VideoParams { prompt: string; seconds?: string; size?: string; reference?: string }
export interface VideoHandlers { onProgress?: (pct: number, status: string) => void; pollMs?: number }
/** OpenAI-style asynchronous video jobs with polling, progress and cancellation (abort => best-effort DELETE). */
export async function generateVideo(c: Ctx, p: VideoParams, h: VideoHandlers = {}): Promise<string> {
  const v = c.conn.video;
  if (!v || v.kind === "none") throw new ApiError("invalid_config", "This provider has no video job adapter configured.");
  const fd = new FormData();
  fd.set("model", wireId(c.conn, c.model.id)); fd.set("prompt", p.prompt);
  if (p.seconds) fd.set("seconds", p.seconds);
  if (p.size) fd.set("size", p.size);
  if (p.reference) fd.set("input_reference", dataUrlToBlob(p.reference), "reference.png");
  const headers = authHeaders(c.conn, c.key);
  const created = await (await fetchChecked(url(c.conn, v.submit), { method: "POST", headers, body: fd }, { timeoutMs: c.conn.timeoutMs, signal: c.signal })).json();
  const id = created.id as string;
  if (!id) throw new ApiError("bad_request", "The provider did not return a job id.");
  const statusUrl = url(c.conn, v.status.replace("{id}", id));
  try {
    for (let i = 0; i < 400; i++) {
      await new Promise<void>((res, rej) => { const t = setTimeout(res, h.pollMs ?? 4000); c.signal?.addEventListener("abort", () => { clearTimeout(t); rej(new ApiError("aborted", "Aborted")); }, { once: true }); });
      const s = await withRetry(() => fetchChecked(statusUrl, { headers }, { timeoutMs: 30_000, signal: c.signal }).then((r) => r.json()), 3, c.signal);
      h.onProgress?.(Number(s.progress ?? 0), String(s.status));
      if (s.status === "completed") {
        const blob = await (await fetchChecked(url(c.conn, v.content.replace("{id}", id)), { headers }, { timeoutMs: 300_000, signal: c.signal })).blob();
        return blobToDataUrl(blob);
      }
      if (s.status === "failed" || s.status === "cancelled") throw new ApiError("server", s.error?.message ?? `Video job ${s.status}`);
    }
    throw new ApiError("timeout", "Video job polling limit reached");
  } catch (e) {
    if (c.signal?.aborted) fetch(statusUrl, { method: "DELETE", headers }).catch(() => {});
    throw e;
  }
}
