import type { Effort, ModelInfo, Protocol, ProviderConn, ReasoningLevel, Usage } from "../types";
import { estimateTokens } from "../tokens";

export type ErrorKind = "auth" | "rate_limit" | "quota" | "bad_request" | "not_found" | "server" | "network" | "timeout" | "aborted" | "invalid_config" | "context_length";
export class ApiError extends Error {
  /** `requestId` is the upstream gateway's support reference (e.g. MiaRouter `request id: …`), kept verbatim. */
  constructor(public kind: ErrorKind, message: string, public status?: number, public retryAfter?: number, public requestId?: string) { super(message); }
}

export interface ChatMsg { role: "user" | "assistant"; content: string; images?: string[] }
export interface ChatRequest {
  conn: ProviderConn; apiKey: string; model: ModelInfo; system?: string; messages: ChatMsg[]; temperature?: number; maxOutput?: number;
  reasoning?: ReasoningLevel; json?: boolean; cacheSystem?: boolean; signal?: AbortSignal; onDelta?: (t: string) => void;
}
export interface ChatResult { text: string; usage: Usage; finish?: string; modelReported?: string; protocolUsed: Protocol; effort?: Effort }

// ---------- validation & helpers ----------
export function validateEndpoint(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "Invalid URL"; }
  if (u.username || u.password) return "Credentials in URL are not allowed";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol === "https:" || (u.protocol === "http:" && local)) return null;
  return "Only https:// (or http://localhost) endpoints are allowed";
}
export function joinUrl(base: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return base.replace(/\/+$/, "") + (path.startsWith("/") ? path : "/" + path);
}
export const wireId = (conn: Pick<ProviderConn, "idStyle">, id: string) => (conn.idStyle === "dash" ? id.replace(/\./g, "-") : id);

export function authHeaders(conn: ProviderConn, key: string): Record<string, string> {
  const h: Record<string, string> = { ...conn.headers };
  if (key && conn.auth === "bearer") h["Authorization"] = `Bearer ${key}`;
  else if (key && conn.auth === "x-api-key") h["x-api-key"] = key;
  else if (key && conn.auth === "custom-header" && conn.authHeader) h[conn.authHeader] = key;
  return h;
}

const ORDER: Effort[] = ["none", "low", "medium", "high", "xhigh", "max"];
/** Clamp the requested reasoning level to what the model really supports. undefined => send no reasoning parameter. */
export function resolveEffort(model: ModelInfo, level: ReasoningLevel | undefined): Effort | undefined {
  // "None" is a request to omit the reasoning parameter entirely; it is not the
  // lowest supported effort. Mapping it onto the first entry of `efforts` used to
  // send `reasoning_effort: "low"` to every model that advertises an explicit
  // effort list, so the switch the user turned off was still on.
  if (!level || level === "default" || level === "none") return undefined;
  if (model.efforts?.length) {
    if (model.efforts.includes(level)) return level;
    const want = ORDER.indexOf(level);
    const sorted = [...model.efforts].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    const below = sorted.filter((e) => ORDER.indexOf(e) <= want);
    return below.length ? below[below.length - 1] : sorted[0];
  }
  if (model.caps.reasoning === true) return level === "xhigh" || level === "max" ? "high" : level;
  return undefined;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); rej(new ApiError("aborted", "Aborted")); }, { once: true });
  });

/**
 * Some gateways report client request-validation failures as HTTP 500 (e.g. a
 * Chinese gateway answering `请求参数有误: 开启 JSON 输出时, 消息里必须出现 json
 * 这个词` when response_format is json_object but the prompt never says "json").
 * Those are request-shape problems, not provider health problems: classifying
 * them as `server` would retry and fail over for nothing.
 */
const REQUEST_VALIDATION_MESSAGE = /请求参数|参数有误|请在提示词里|开启\s*JSON\s*输出|不支持|无效的?(?:参数|字段)|must (?:contain|include) the word\b|(?:response_format|json_object|reasoning_effort|stream_options).{0,60}(?:must|require|invalid|not supported|unsupported)|(?:unrecognized|unknown|invalid) (?:request )?(?:argument|parameter|field)|not supported.{0,40}(?:parameter|argument|field)/i;
const JSON_WORD_REQUIRED = /必须.{0,8}出现.{0,8}json|(?:must|should) (?:contain|include) the word\s*["']?json|请?在提示词里写上\s*json|开启\s*JSON\s*输出/i;
/** Provider/gateway "prompt too long" errors: fail over to a larger-context model instead of stopping. */
const CONTEXT_LENGTH_MESSAGE = /context[ _-]?(?:length|window)|maximum context|prompt is too long|too many tokens|(?:input|prompt|request) (?:is )?too (?:long|large)|exceeds? (?:the )?(?:maximum|max|model'?s?|context)|too many (?:input )?tokens/i;

function classify(status: number, msg: string): ErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 402 || /insufficient|quota|credit|billing/i.test(msg) && status !== 400) return "quota";
  if (status === 429) return "rate_limit";
  if (status === 404) return "not_found";
  if (CONTEXT_LENGTH_MESSAGE.test(msg)) return "context_length";
  if (status >= 500) return REQUEST_VALIDATION_MESSAGE.test(msg) ? "bad_request" : "server";
  if (status === 408) return "timeout";
  return "bad_request";
}

const REQUEST_ID_RE = /request[ _-]?id\s*[:=]\s*([A-Za-z0-9._-]{4,})/i;
const headerRequestId = (res: Response) => res.headers.get("x-request-id") || res.headers.get("request-id") || res.headers.get("x-amzn-requestid") || undefined;

async function toApiError(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  let msg = text;
  let requestId = headerRequestId(res);
  try {
    const j = JSON.parse(text);
    const e = j.error ?? j;
    msg = (typeof e === "string" ? e : e.message ?? e.error ?? msg) || msg;
    if (typeof msg !== "string") msg = JSON.stringify(msg);
    const id = typeof e === "object" && e ? e.request_id ?? e.requestId ?? e.id : undefined;
    if (typeof id === "string" && id.trim()) requestId ??= id.trim();
  } catch { /* plain text */ }
  // Gateways such as MiaRouter put the support reference inside the message
  // body ("… (request id: …)"). Keep it on the error so the user can hand it to
  // support even after retries and failover fail.
  if (!requestId) requestId = REQUEST_ID_RE.exec(msg)?.[1] ?? undefined;
  if (!requestId) requestId = REQUEST_ID_RE.exec(text)?.[1] ?? undefined;
  const ra = Number(res.headers.get("retry-after"));
  const message = `${res.status}: ${msg || res.statusText}${requestId && !msg.includes(requestId) ? ` (request id: ${requestId})` : ""}`;
  return new ApiError(classify(res.status, msg), message, res.status, Number.isFinite(ra) && ra > 0 ? ra : undefined, requestId);
}

function link(a?: AbortSignal, ms = 0): { signal: AbortSignal; done: () => void; timedOut: () => boolean } {
  const c = new AbortController();
  let to = false;
  const onAbort = () => c.abort();
  a?.addEventListener("abort", onAbort, { once: true });
  if (a?.aborted) c.abort();
  const t = ms > 0 ? setTimeout(() => { to = true; c.abort(); }, ms) : undefined;
  return { signal: c.signal, done: () => { if (t) clearTimeout(t); a?.removeEventListener("abort", onAbort); }, timedOut: () => to };
}

/** fetch to response headers with timeout. Maps failures to ApiError. */
export async function fetchChecked(url: string, init: RequestInit, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Response> {
  const l = link(opts.signal, opts.timeoutMs ?? 60_000);
  try {
    const res = await fetch(url, { ...init, signal: l.signal });
    if (!res.ok) throw await toApiError(res);
    return res;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (l.timedOut()) throw new ApiError("timeout", `Timed out after ${Math.round((opts.timeoutMs ?? 60000) / 1000)}s`);
    if (opts.signal?.aborted || (e as Error)?.name === "AbortError") throw new ApiError("aborted", "Aborted");
    throw new ApiError("network", `Network/CORS error: the request never reached a readable response. The provider may not allow browser (CORS) calls, or the URL is unreachable. (${(e as Error).message})`);
  } finally { l.done(); }
}

/** Backoff before retry `n` (0-based): provider Retry-After wins, else exponential with jitter. */
export function retryDelayMs(n: number, retryAfter?: number): number {
  if (retryAfter && retryAfter > 0) return Math.min(30_000, retryAfter * 1000);
  return Math.min(15_000, 1000 * 2 ** n + Math.random() * 400);
}

const RETRYABLE_SERVER_STATUS = new Set([500, 502, 503, 504, 529]);

/**
 * Retries only before a response exists (429/5xx/network). Timeouts are NOT
 * retried to avoid double billing. 500 and 529 (Anthropic "overloaded") are
 * retried like 502/503/504 because gateways surface temporary upstream faults
 * under all of these. Backoff starts at ~1s so a short gateway outage can
 * clear; the caller bounds the total time via the retry count.
 */
export async function withRetry<T>(fn: () => Promise<T>, retries: number, signal?: AbortSignal): Promise<T> {
  for (let n = 0; ; n++) {
    try { return await fn(); } catch (e) {
      const er = e as ApiError;
      const retryable = er instanceof ApiError && (er.kind === "rate_limit" || er.kind === "network" || (er.kind === "server" && RETRYABLE_SERVER_STATUS.has(er.status ?? 0)));
      if (!retryable || n >= retries || signal?.aborted) throw e;
      await sleep(retryDelayMs(n, er.retryAfter), signal);
    }
  }
}

async function readSSE(res: Response, onJson: (j: any) => void, signal?: AbortSignal, idleMs = 90_000) {
  if (!res.body) throw new ApiError("network", "Empty stream body");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let sawEvent = false;
  const abort = () => reader.cancel().catch(() => {});
  signal?.addEventListener("abort", abort, { once: true });
  try {
    for (;;) {
      let idle: ReturnType<typeof setTimeout> | undefined;
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, rej) => { idle = setTimeout(() => rej(new ApiError("timeout", "Stream stalled")), idleMs); }),
      ]).finally(() => idle && clearTimeout(idle));
      if (signal?.aborted) throw new ApiError("aborted", "Aborted");
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        const d = line.slice(5).trim();
        if (!d || d === "[DONE]") continue;
        sawEvent = true;
        try { onJson(JSON.parse(d)); } catch (e) { if (e instanceof ApiError) throw e; }
      }
    }
  } finally { signal?.removeEventListener("abort", abort); reader.cancel().catch(() => {}); }
  // A 200 response is not an event stream just because the request asked for one:
  // gateways behind a maintenance page or a captive portal answer with HTML, and
  // some answer with a JSON error object. Both used to produce an empty reply
  // (the parser never saw a `data:` line), which reads as "the model said
  // nothing" instead of "the provider failed".
  if (!sawEvent && buf.trim()) {
    const raw = buf.trim();
    let parsed: any;
    try { parsed = JSON.parse(raw); } catch { /* not JSON: fall through to the generic message */ }
    const err = parsed?.error ?? parsed?.response?.error;
    if (err) throw new ApiError("server", typeof err === "string" ? err : err.message ?? "Stream error");
    throw new ApiError("server", `Provider answered HTTP ${res.status} with a non-event-stream ${(res.headers.get("content-type") ?? "").split(";")[0] || "body"}. The gateway may be serving an error or login page; try again or switch to another model.`, res.status);
  }
}

/**
 * Parse a successful provider response. A 2xx body is not guaranteed to be JSON:
 * gateways routinely answer with an HTML interstitial (a login page, a "blocked"
 * notice, a maintenance banner) or with a truncated body. `res.json()` would
 * throw a bare SyntaxError carrying no status, no provider name and no support
 * reference — and, because it is not an ApiError, `callModel` would skip failover
 * entirely. Classifying it keeps retries, fallback and the error copy honest.
 */
async function readJsonBody(res: Response): Promise<any> {
  const text = await res.text();
  try { return JSON.parse(text); }
  catch {
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    throw new ApiError("server", `Provider answered HTTP ${res.status} with a non-JSON ${type || "response"} (${text.length} bytes). The gateway may be serving an error or login page; try again, or switch to another model.`, res.status);
  }
}

// ---------- request builders ----------
function mergeRoles(msgs: ChatMsg[]): ChatMsg[] {
  const out: ChatMsg[] = [];
  for (const m of msgs) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) out[out.length - 1] = { role: m.role, content: last.content + "\n\n" + m.content, images: [...(last.images ?? []), ...(m.images ?? [])] };
    else out.push({ ...m });
  }
  return out;
}
const ANTH_BUDGET: Record<Effort, number> = { none: 0, low: 2048, medium: 6000, high: 12000, xhigh: 24000, max: 32000 };

/**
 * JSON output (`response_format: json_object`) is only accepted by some
 * providers when the prompt contains the literal word "json" — several gateways
 * check for lowercase `json`, so a prompt that only says "JSON" is refused with
 * a request error. When the prompt never mentions it, add one explicit sentence
 * to the system prompt (or the last user message when there is none).
 */
function withJsonMention(req: ChatRequest): Pick<ChatRequest, "system" | "messages"> {
  const mentions = (text: string | undefined) => !!text && /(^|[^A-Za-z0-9_])json([^A-Za-z0-9_]|$)/.test(text);
  if (mentions(req.system) || req.messages.some((m) => mentions(m.content))) return { system: req.system, messages: req.messages };
  const note = "Respond with a single valid json object and nothing else.";
  if (req.system) return { system: `${req.system}\n\n${note}`, messages: req.messages };
  if (!req.messages.length) return { system: note, messages: req.messages };
  const messages = [...req.messages];
  const last = messages.length - 1;
  messages[last] = { ...messages[last], content: `${messages[last].content}\n\n${note}` };
  return { system: req.system, messages };
}

export function build(req: ChatRequest, proto: Protocol, effort: Effort | undefined) {
  const { conn, model } = req;
  const stream = !!req.onDelta;
  // Only protocols that actually send a JSON output flag need the mention.
  const jsonMode = !!req.json && model.caps.structured !== false && proto !== "anthropic-messages";
  const src = jsonMode ? withJsonMention(req) : req;
  const system = src.system;
  const msgs = mergeRoles(src.messages);
  const id = wireId(conn, model.id);
  const maxOut = req.maxOutput && req.maxOutput > 0 ? Math.min(req.maxOutput, model.maxOutput ?? Infinity) : undefined;
  if (proto === "openai-chat") {
    const messages: unknown[] = [];
    if (system) messages.push({ role: "system", content: system });
    for (const m of msgs) messages.push({ role: m.role, content: m.images?.length ? [{ type: "text", text: m.content }, ...m.images.map((u) => ({ type: "image_url", image_url: { url: u } }))] : m.content });
    const body: Record<string, unknown> = { model: id, messages, stream };
    if (stream && conn.streamUsage) body.stream_options = { include_usage: true };
    if (maxOut) body[conn.maxTokensParam] = maxOut;
    if (effort && effort !== "none") body.reasoning_effort = effort;
    else if (req.temperature !== undefined && !(model.caps.reasoning && effort === undefined && model.efforts)) body.temperature = req.temperature;
    if (req.json && model.caps.structured !== false) body.response_format = { type: "json_object" };
    return { path: conn.endpoints.chat, body };
  }
  if (proto === "openai-responses") {
    const input = msgs.map((m) => ({
      role: m.role,
      content: m.role === "assistant" ? [{ type: "output_text", text: m.content }] : [{ type: "input_text", text: m.content }, ...(m.images ?? []).map((u) => ({ type: "input_image", image_url: u }))],
    }));
    const body: Record<string, unknown> = { model: id, input, stream, store: false };
    if (system) body.instructions = system;
    if (maxOut) body.max_output_tokens = maxOut;
    if (effort && effort !== "none") body.reasoning = { effort };
    else if (req.temperature !== undefined && !model.efforts) body.temperature = req.temperature;
    if (req.json && model.caps.structured !== false) body.text = { format: { type: "json_object" } };
    return { path: conn.endpoints.responses, body };
  }
  // anthropic
  const messages = msgs.map((m) => ({
    role: m.role,
    content: m.images?.length
      ? [...m.images.map((u) => { const mt = /^data:([^;]+);base64,(.*)$/.exec(u); return { type: "image", source: mt ? { type: "base64", media_type: mt[1], data: mt[2] } : { type: "url", url: u } }; }), { type: "text", text: m.content }]
      : m.content,
  }));
  const modelMax = model.maxOutput && model.maxOutput > 0 ? model.maxOutput : undefined;
  // Anthropic requires max_tokens; otherwise honour the model's full declared output limit.
  let maxTokens = maxOut ?? modelMax ?? 4096;
  const body: Record<string, unknown> = { model: id, messages, stream };
  if (system) body.system = req.cacheSystem ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : system;
  if (effort && effort !== "none") {
    let budget = ANTH_BUDGET[effort];
    maxTokens = Math.max(maxTokens, budget + 2048);
    if (modelMax && maxTokens > modelMax) { maxTokens = modelMax; budget = Math.max(1024, maxTokens - 1024); }
    body.thinking = { type: "enabled", budget_tokens: budget };
  } else if (req.temperature !== undefined) body.temperature = Math.min(1, req.temperature);
  body.max_tokens = maxTokens;
  return { path: conn.endpoints.messages, body };
}

const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((p: any) => (typeof p === "string" ? p : p?.text ?? "")).join("") : "";

function usageFrom(proto: Protocol, u: any): Partial<Usage> | null {
  if (!u) return null;
  if (proto === "anthropic-messages") {
    const cached = u.cache_read_input_tokens ?? 0;
    return { input: (u.input_tokens ?? 0) + cached + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0, cached };
  }
  if (proto === "openai-responses") return { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cached: u.input_tokens_details?.cached_tokens ?? 0, reasoning: u.output_tokens_details?.reasoning_tokens };
  return { input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0, cached: u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0, reasoning: u.completion_tokens_details?.reasoning_tokens };
}

async function run(req: ChatRequest, proto: Protocol): Promise<ChatResult> {
  const { conn } = req;
  const effort = resolveEffort(req.model, req.reasoning);
  const { path, body } = build(req, proto, effort);
  const url = joinUrl(conn.baseUrl, path);
  const bad = validateEndpoint(url);
  if (bad) throw new ApiError("invalid_config", bad);
  const headers = { "Content-Type": "application/json", ...authHeaders(conn, req.apiKey), ...(req.onDelta ? { Accept: "text/event-stream" } : {}) };
  const res = await withRetry(() => fetchChecked(url, { method: "POST", headers, body: JSON.stringify(body) }, { timeoutMs: conn.timeoutMs, signal: req.signal }), conn.retries, req.signal);
  return parseChatResponse(res, proto, req, effort);
}

/**
 * Parse a provider response (streaming SSE or plain JSON) into a ChatResult.
 * Shared by the direct path and the backend proxy path so both behave identically.
 */
async function parseChatResponse(res: Response, proto: Protocol, req: ChatRequest, effort: Effort | undefined): Promise<ChatResult> {
  const conn = req.conn;
  let text = "", finish: string | undefined, reported: string | undefined = res.headers.get("x-coarena-model") ?? undefined, u: Partial<Usage> | null = null;
  const contentType = res.headers.get("content-type") || "";
  // Providers answering JSON instead of a stream (a gateway ignoring the SSE
  // Accept header) fall back to plain JSON parsing instead of an empty stream —
  // but a response with no content-type keeps the streaming parse, as before.
  const isSSE = !contentType || contentType.includes("text/event-stream");
  if (req.onDelta && isSSE) {
    const emit = (d: string) => { if (d) { text += d; req.onDelta!(d); } };
    await readSSE(res, (j) => {
      if (j.error) throw new ApiError("server", typeof j.error === "string" ? j.error : j.error.message ?? "Stream error");
      if (proto === "openai-chat") {
        reported ??= j.model;
        const ch = j.choices?.[0];
        if (ch?.delta?.content) emit(textOf(ch.delta.content));
        if (ch?.finish_reason) finish = ch.finish_reason;
        if (j.usage) u = usageFrom(proto, j.usage);
      } else if (proto === "openai-responses") {
        if (j.type === "response.output_text.delta") emit(j.delta ?? "");
        else if (j.type === "response.completed" || j.type === "response.incomplete") { u = usageFrom(proto, j.response?.usage); reported ??= j.response?.model; finish = j.response?.incomplete_details?.reason ?? j.response?.status; }
        else if (j.type === "response.failed") throw new ApiError("server", j.response?.error?.message ?? "Response failed");
        else if (j.type === "error") throw new ApiError("server", j.message ?? "Stream error");
      } else {
        if (j.type === "message_start") { reported ??= j.message?.model; u = usageFrom(proto, j.message?.usage); }
        else if (j.type === "content_block_delta" && j.delta?.type === "text_delta") emit(j.delta.text);
        else if (j.type === "message_delta") { finish = j.delta?.stop_reason ?? finish; if (j.usage) u = { ...(u ?? {}), output: j.usage.output_tokens ?? 0 }; }
        else if (j.type === "error") throw new ApiError("server", j.error?.message ?? "Stream error");
      }
    }, req.signal, Math.max(60_000, conn.timeoutMs));
  } else {
    const j = await readJsonBody(res);
    // Some gateways answer HTTP 200 with an error object instead of a completion.
    // Surfacing it keeps the failure honest (and retryable) instead of rendering
    // an empty message as if the model had answered with nothing.
    if (j?.error) throw new ApiError("server", typeof j.error === "string" ? j.error : j.error.message ?? "Provider error");
    reported ??= j.model;
    if (proto === "openai-chat") { text = textOf(j.choices?.[0]?.message?.content); finish = j.choices?.[0]?.finish_reason; }
    else if (proto === "openai-responses") {
      text = typeof j.output_text === "string" ? j.output_text : (j.output ?? []).filter((o: any) => o.type === "message").map((o: any) => textOf((o.content ?? []).map((c: any) => c.text ?? ""))).join("");
      finish = j.incomplete_details?.reason ?? j.status;
    } else { text = (j.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(""); finish = j.stop_reason; }
    u = usageFrom(proto, j.usage);
  }
  const uu = u as Partial<Usage> | null;
  const inTxt = (req.system ?? "") + req.messages.map((m) => m.content).join("\n");
  const usage: Usage = uu && (uu.input || uu.output)
    ? { input: uu.input ?? 0, output: uu.output ?? 0, cached: uu.cached ?? 0, reasoning: uu.reasoning, estimated: false }
    : { input: estimateTokens(inTxt), output: estimateTokens(text), cached: 0, estimated: true };
  return { text, usage, finish, modelReported: reported, protocolUsed: proto, effort };
}

/**
 * Optional request flags (JSON output, reasoning effort) are stripped and the
 * call retried once when a provider refuses them as a request-shape error: a
 * gateway supporting fewer parameters should still answer, just less strictly.
 */
function withoutOptionalFlags(req: ChatRequest, message: string): ChatRequest | null {
  const dropJson = !!req.json;
  const dropReasoning = !!req.reasoning;
  const dropStreamUsage = req.conn.streamUsage && /stream_options|include_usage/i.test(message);
  if (!dropJson && !dropReasoning && !dropStreamUsage) return null;
  return { ...req, json: false, reasoning: undefined, conn: dropStreamUsage ? { ...req.conn, streamUsage: false } : req.conn };
}


// ---------- backend provider proxy (opt-in fallback for CORS-blocked providers) ----------

/**
 * When a provider blocks direct browser calls (CORS) or the endpoint is
 * unreachable, the workspace already runs against the backend — same origin,
 * same session — so the identical request is forwarded through the backend's
 * narrow relay (`POST /v1/provider/chat`) instead of failing. The state layer
 * sets the volatile token here at runtime; without a configured backend the
 * fallback is simply absent and the original direct error is thrown.
 */
let providerVolatile: { baseUrl: string; token: string } | undefined;
export function setProviderProxyVolatileToken(config: { baseUrl: string; token: string } | undefined): void { providerVolatile = config; }
function currentProviderProxy(): { baseUrl: string; token: string } | null {
  try {
    const base = (localStorage.getItem("aroman.backend.url") || "").trim().replace(/\/+$/, "");
    if (!base) return null;
    const accountToken = sessionStorage.getItem("aroman.account.token");
    if (accountToken) return { baseUrl: base, token: accountToken };
    if (providerVolatile && providerVolatile.baseUrl === base) return providerVolatile;
    const tokens = JSON.parse(localStorage.getItem("aroman.anonymous.workspace.tokens") || "{}") as Record<string, string>;
    const token = tokens[base];
    return token ? { baseUrl: base, token } : null;
  } catch { return null; }
}

async function relayChat(req: ChatRequest, proto: Protocol): Promise<ChatResult | null> {
  if (req.signal?.aborted) return null;
  const proxy = currentProviderProxy();
  if (!proxy) return null;
  const effort = resolveEffort(req.model, req.reasoning);
  const { path, body } = build(req, proto, effort);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), req.conn.timeoutMs ?? 120_000);
  const onAbort = () => controller.abort();
  req.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(`${proxy.baseUrl}/v1/provider/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${proxy.token}`, ...(req.onDelta ? { accept: "text/event-stream" } : {}) },
      body: JSON.stringify({
        method: "POST",
        baseUrl: req.conn.baseUrl,
        path,
        auth: req.conn.auth,
        authHeader: req.conn.authHeader,
        headers: req.onDelta ? { ...req.conn.headers, accept: "text/event-stream" } : req.conn.headers,
        apiKey: req.apiKey,
        payload: body,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw await toApiError(res);
    return await parseChatResponse(res, proto, req, effort);
  } catch (e) {
    if (e instanceof ApiError) throw e; // relay returned a response: report it honestly
    if (req.signal?.aborted || (e as Error)?.name === "AbortError") return null;
    return null; // the relay itself could not be reached: keep the direct error
  } finally {
    clearTimeout(timeout);
    req.signal?.removeEventListener("abort", onAbort);
  }
}

async function relayListModels(conn: ProviderConn, apiKey: string, signal?: AbortSignal): Promise<(Partial<ModelInfo> & { id: string })[] | null> {
  if (signal?.aborted) return null;
  const proxy = currentProviderProxy();
  if (!proxy) return null;
  try {
    const res = await fetch(`${proxy.baseUrl}/v1/provider/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${proxy.token}` },
      body: JSON.stringify({
        method: "GET",
        baseUrl: conn.baseUrl,
        path: conn.endpoints.models,
        auth: conn.auth,
        authHeader: conn.authHeader,
        headers: conn.headers,
        apiKey,
      }),
      signal: signal ?? (AbortSignal.timeout ? AbortSignal.timeout(20_000) : undefined),
    });
    if (!res.ok) throw await toApiError(res);
    // Same standard as the chat path: a 2xx body is not guaranteed to be a
    // model list. An HTML interstitial must not surface as a bare SyntaxError,
    // and a gateway error object must not be read as "this provider has no
    // models" — an empty merge would wipe every seeded model from the registry.
    const j = await readJsonBody(res);
    if (j?.error) throw new ApiError("server", typeof j.error === "string" ? j.error : j.error.message ?? "Provider error");
    return mapModels(j, conn);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (signal?.aborted || (e as Error)?.name === "AbortError") return null;
    return null;
  }
}

/** Unified entry point. Falls back from Responses to Chat only when the endpoint itself is missing (nothing was billed). */
export async function chat(req: ChatRequest): Promise<ChatResult> {
  const proto = req.model.protocol ?? req.conn.protocol;
  try { return await run(req, proto); } catch (e) {
    if (proto === "openai-responses" && e instanceof ApiError && [404, 405, 501].includes(e.status ?? 0)) return run(req, "openai-chat");
    if (!(e instanceof ApiError)) throw e;
    // A gateway may still refuse JSON mode on a prompt rule we cannot predict.
    // The answer parsers accept fenced/embedded JSON, so retry once as plain
    // text instead of failing the whole request over an output flag.
    if (req.json && JSON_WORD_REQUIRED.test(e.message)) return run({ ...req, json: false }, proto);
    // Gateways that reject an optional flag (reasoning_effort, response_format,
    // stream_options…) answer with a request-shape error; retry once without
    // the optional flags rather than leaving a working model unusable.
    if (e.kind === "bad_request" || REQUEST_VALIDATION_MESSAGE.test(e.message)) {
      const relaxed = withoutOptionalFlags(req, e.message);
      if (relaxed) return run(relaxed, proto);
    }
    // Last resort: the provider blocked the browser (CORS) or is unreachable —
    // forward the identical request through the backend proxy instead of failing.
    if (e.kind === "network" && !req.signal?.aborted) {
      const proxied = await relayChat(req, proto);
      if (proxied) return proxied;
    }
    throw e;
  }
}

// ---------- models listing ----------
/** Catalogs in OpenRouter's response shape (OpenRouter itself, pirouter) carry `name` and per-token `pricing`; others must not be read as if they did. */
const openStyleCatalog = (conn: ProviderConn) => conn.presetId === "openrouter" || conn.presetId === "pirouter" || conn.presetId === "pirouter-anthropic";
function mapModels(j: any, conn: ProviderConn): (Partial<ModelInfo> & { id: string })[] {
  const arr: any[] = Array.isArray(j) ? j : j.data ?? j.models ?? [];
  const num = (x: unknown) => (typeof x === "number" && x > 0 ? x : undefined);
  const openStyle = openStyleCatalog(conn);
  return arr.filter((m) => m && (m.id || m.name)).map((m) => {
    const id = String(m.id ?? m.name).replace(/^models\//, "");
    const per = (p: unknown) => { const n = Number(p); return Number.isFinite(n) && n > 0 ? n * 1_000_000 : undefined; };
    const out: Partial<ModelInfo> & { id: string } = { id, name: m.display_name ?? m.displayName ?? m.name_display ?? (openStyle ? m.name : undefined) ?? id, caps: {} };
    out.contextWindow = num(m.context_length) ?? num(m.context_window) ?? num(m.inputTokenLimit) ?? num(m.max_context_length);
    out.maxOutput = num(m.top_provider?.max_completion_tokens) ?? num(m.max_output_tokens) ?? num(m.outputTokenLimit);
    if (m.pricing && openStyle) {
      // Free-tier models (…-free, …:free) list the paid model's rates but bill at $0.
      if (/(^|[:/-])free$/.test(id)) { out.priceIn = 0; out.priceOut = 0; }
      else { out.priceIn = per(m.pricing.prompt); out.priceOut = per(m.pricing.completion); out.priceCached = per(m.pricing.input_cache_read); }
    }
    // pirouter reports the exact effort set per model (`reasoning.supported_efforts`);
    // keep only levels this workspace can send, in ascending order.
    if (conn.presetId === "pirouter" || conn.presetId === "pirouter-anthropic") {
      const valid = new Set<string>(["none", "low", "medium", "high", "xhigh", "max"]);
      const supported: unknown[] = Array.isArray(m.reasoning?.supported_efforts) ? m.reasoning.supported_efforts : [];
      const efforts = supported.filter((x): x is Effort => typeof x === "string" && valid.has(x))
        .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
      if (efforts.length) out.efforts = efforts;
    }
    if (m.architecture?.input_modalities) {
      const im: string[] = m.architecture.input_modalities, om: string[] = m.architecture.output_modalities ?? [];
      out.caps = { imageInput: im.includes("image"), audioIn: im.includes("audio"), videoIn: im.includes("video"), files: im.includes("file"), imageGen: om.includes("image") || undefined };
    }
    if (Array.isArray(m.supported_parameters)) {
      const sp: string[] = m.supported_parameters;
      out.caps = { ...out.caps, tools: sp.includes("tools"), structured: sp.includes("structured_outputs") || sp.includes("response_format"), reasoning: sp.includes("reasoning") || sp.includes("include_reasoning") };
    }
    return out;
  });
}

export async function listModels(conn: ProviderConn, apiKey: string, signal?: AbortSignal): Promise<(Partial<ModelInfo> & { id: string })[]> {
  const url = joinUrl(conn.baseUrl, conn.endpoints.models);
  const bad = validateEndpoint(url);
  if (bad) throw new ApiError("invalid_config", bad);
  // Same guard as the chat path: a connection that requires a key must not be
  // sent unauthenticated — the provider's 401 would be the only thing the
  // user sees, and it says nothing about the real cause (the key is missing).
  if (conn.auth !== "none" && !apiKey.trim()) throw new ApiError("auth", `No API key loaded for “${conn.name}”. Add it in Providers (or unlock the vault).`);
  try {
    const res = await withRetry(() => fetchChecked(url, { headers: authHeaders(conn, apiKey) }, { timeoutMs: 20_000, signal }), 1, signal);
    // Same standard as the chat path (see relayListModels): a 2xx body is not
    // guaranteed to be a model list, and an error object swallowed as success
    // would report "Connected · 0 models" and then erase the registry.
    const j = await readJsonBody(res);
    if (j?.error) throw new ApiError("server", typeof j.error === "string" ? j.error : j.error.message ?? "Provider error");
    return mapModels(j, conn);
  } catch (e) {
    if (!(e instanceof ApiError && e.kind === "network") || signal?.aborted) throw e;
    const proxied = await relayListModels(conn, apiKey, signal);
    if (proxied) return proxied;
    throw e;
  }
}

export function describeError(e: unknown): { kind: ErrorKind | "unknown"; message: string; status?: number; requestId?: string } {
  if (e instanceof ApiError) {
    // Keep the provider's own words, status and request id. Gateways report
    // auth failures with the same generic phrase ("User account is not
    // active") no matter what actually went wrong — a missing key, a quota
    // problem, a gateway fault — so re-labelling it as an account inactive
    // misdirects the user toward the provider's signup page instead of the
    // one thing this workspace owns: the key in its store.
    return { kind: e.kind, message: e.message, status: e.status, requestId: e.requestId };
  }
  return { kind: "unknown", message: (e as Error)?.message ?? String(e) };
}
