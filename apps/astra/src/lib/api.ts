import type { ProviderConfig, TokenUsage } from './types';

export type Role = 'system' | 'user' | 'assistant';
export interface WireImage { mime: string; data: string }
export interface WireMessage { role: Role; content: string; images?: WireImage[] }

/** Builds the multimodal content array when attachments are present. */
function contentOf(m: WireMessage): unknown {
  if (!m.images?.length) return m.content;
  if (m.images.some((i) => !i.data.startsWith('data:'))) return m.content;
  return [{ type: 'text', text: m.content }, ...m.images.map((i) => (
    { type: 'image_url', image_url: { url: i.data } }
  ))];
}

function anthropicContentOf(m: WireMessage): unknown {
  if (!m.images?.length) return m.content;
  return [{ type: 'text', text: m.content }, ...m.images.map((i) => {
    const [meta, b64] = i.data.split(',');
    const mime = /data:([^;]+)/.exec(meta)?.[1] || i.mime || 'image/png';
    return { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } };
  })];
}

export class ProviderError extends Error {
  constructor(
    public status: number,
    message: string,
    public kind: 'auth' | 'rate' | 'quota' | 'badrequest' | 'server' | 'network' | 'cors' | 'timeout' | 'aborted' | 'unknown',
    public hint: string,
  ) { super(message); }
}

export function joinUrl(base: string, path?: string): string {
  if (!path) return base.replace(/\/+$/, '');
  const b = base.replace(/\/+$/, '');
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${b}${p}`;
}

function headersFor(p: ProviderConfig, key: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', ...p.headers };
  if (p.auth === 'bearer') h.Authorization = `Bearer ${key}`;
  else if (p.auth === 'x-api-key') h['x-api-key'] = key;
  else if (p.auth === 'header') h[p.authHeader || 'Authorization'] = key;
  return h;
}

async function readError(res: Response): Promise<ProviderError> {
  let msg = '';
  try { msg = await res.text(); } catch { /* ignore */ }
  let detail = msg.slice(0, 600);
  try {
    const j = JSON.parse(msg);
    detail = j?.error?.message || j?.message || j?.error?.type || detail;
  } catch { /* keep raw */ }
  const s = res.status;
  const kind: ProviderError['kind'] =
    s === 401 || s === 403 ? 'auth' :
    s === 429 ? 'rate' :
    s === 402 ? 'quota' :
    s === 400 || s === 404 || s === 422 ? 'badrequest' :
    s >= 500 ? 'server' : 'unknown';
  const hint =
    kind === 'auth' ? 'Key rejected. Check the key, its project, and that the provider allows browser (CORS) calls.' :
    kind === 'rate' ? 'Rate limited. Backoff is applied automatically; retry after the window resets.' :
    kind === 'quota' ? 'Out of credit or below the minimum balance on this account.' :
    kind === 'badrequest' ? 'Request rejected — usually an unknown model id, a missing parameter, or a capability this model does not support.' :
    kind === 'server' ? 'Provider-side failure. Automatic retry with exponential backoff will run.' :
    'Unrecognised response from the provider.';
  return new ProviderError(s, detail || res.statusText || 'Request failed', kind, hint);
}

function classifyNetwork(e: unknown): ProviderError {
  if ((e as Error)?.name === 'AbortError') return new ProviderError(0, 'Request cancelled', 'aborted', 'Cancelled by user.');
  const msg = (e as Error)?.message || String(e);
  if (/timed? ?out/i.test(msg)) return new ProviderError(0, msg, 'timeout', 'The provider did not answer within the configured timeout.');
  return new ProviderError(0, msg, 'cors',
    'The browser blocked the call. Most often this is CORS or a network failure — the provider must allow cross-origin requests from this page, or you need a provider that does.');
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), ms);
  const onAbort = () => ctrl.abort();
  outer?.addEventListener('abort', onAbort);
  try { return await fn(ctrl.signal); }
  finally { clearTimeout(t); outer?.removeEventListener('abort', onAbort); }
}

/* ------------------------------- streaming -------------------------------- */

export interface StreamOptions {
  provider: ProviderConfig;
  apiKey: string;
  model: string;
  messages: WireMessage[];
  system?: string;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  reasoning?: 'none' | 'low' | 'medium' | 'high';
  onDelta?: (text: string, reasoning?: string) => void;
  onUsage?: (u: TokenUsage) => void;
}

async function sseLines(res: Response, signal: AbortSignal | undefined, onLine: (line: string) => void) {
  if (!res.body) throw new ProviderError(0, 'Empty response body', 'network', 'The provider returned no stream.');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    if (signal?.aborted) { try { await reader.cancel(); } catch { /* noop */ } throw new ProviderError(0, 'Aborted', 'aborted', 'Cancelled by user.'); }
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (line) onLine(line);
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface StreamResult {
  text: string;
  usage: TokenUsage;
  finish: string;
}

/** Streams one chat request with retry + exponential backoff + cancellation. */
export async function streamChat(o: StreamOptions): Promise<StreamResult> {
  const p = o.provider;
  const maxRetries = p.retry?.maxRetries ?? 2;
  let attempt = 0;
  for (;;) {
    try {
      return await attemptStream(o);
    } catch (e) {
      const err = e as ProviderError;
      if (err.kind === 'aborted') throw err;
      const retryable = ['rate', 'server', 'network', 'timeout'].includes(err.kind);
      if (!retryable || attempt >= maxRetries || o.signal?.aborted) throw err;
      const wait = Math.min(p.retry.maxMs, p.retry.baseMs * 2 ** attempt) + Math.random() * 250;
      attempt++;
      await sleep(wait);
    }
  }
}

async function attemptStream(o: StreamOptions): Promise<StreamResult> {
  const p = o.provider;
  const useResponses = p.format === 'openai-responses' || (p.format === 'openai-chat' && !p.endpoints.chat && !!p.endpoints.responses);
  const path = p.format === 'anthropic-messages' ? (p.endpoints.messages || '/v1/messages')
    : useResponses ? (p.endpoints.responses || '/responses')
    : (p.endpoints.chat || '/chat/completions');
  const url = joinUrl(p.baseUrl, path);
  const temperature = o.temperature ?? 0.7;

  let body: Record<string, unknown>;
  if (p.format === 'anthropic-messages') {
    body = { model: o.model, max_tokens: o.maxTokens ?? 4096, stream: true, messages: o.messages.map((m) => ({ role: m.role, content: anthropicContentOf(m) })) };
    if (o.system) body.system = o.system;
    if (temperature != null) body.temperature = temperature;
    if (o.reasoning && o.reasoning !== 'none') body.thinking = { type: 'enabled', budget_tokens: 1024 };
  } else if (useResponses) {
    body = {
      model: o.model, stream: true,
      input: o.messages.map((m) => ({
        role: m.role,
        content: m.images?.length
          ? [{ type: 'input_text', text: m.content }, ...m.images.map((i) => ({ type: 'input_image', image_url: i.data }))]
          : m.content,
      })),
    };
    if (o.system) body.instructions = o.system;
    if (o.maxTokens) body.max_output_tokens = o.maxTokens;
    if (o.reasoning && o.reasoning !== 'none') body.reasoning = { effort: o.reasoning };
  } else {
    body = {
      model: o.model,
      messages: [...(o.system ? [{ role: 'system', content: o.system }] : []),
        ...o.messages.map((m) => ({ role: m.role, content: contentOf(m) }))],
      stream: true, stream_options: { include_usage: true },
    };
    if (temperature != null) body.temperature = temperature;
    if (o.maxTokens) body.max_tokens = o.maxTokens;
    if (o.reasoning && o.reasoning !== 'none') (body as Record<string, unknown>).reasoning_effort = o.reasoning;
  }

  let text = '';
  let reasoning = '';
  const usage: TokenUsage = { input: 0, output: 0, cached: 0, estimated: true };
  let finish = 'stop';

  const res = await withTimeout(async (signal) => {
    let r: Response;
    try {
      r = await fetch(url, { method: 'POST', headers: headersFor(p, o.apiKey), body: JSON.stringify(body), signal });
    } catch (e) { throw classifyNetwork(e); }
    if (!r.ok) throw await readError(r);
    return r;
  }, p.timeoutMs ?? 60000, o.signal);

  await sseLines(res, o.signal, (raw) => {
    const line = raw.startsWith('data:') ? raw.slice(5).trim() : raw.trim();
    if (!line || line === '[DONE]') return;
    let ev: any;
    try { ev = JSON.parse(line); } catch { return; }

    if (p.format === 'anthropic-messages') {
      if (ev.type === 'content_block_delta') {
        const d = ev.delta;
        if (d?.type === 'text_delta') { text += d.text; o.onDelta?.(d.text); }
        else if (d?.type === 'thinking_delta') { reasoning += d.thinking || ''; o.onDelta?.('', d.thinking); }
      } else if (ev.type === 'message_start') {
        usage.input = ev.message?.usage?.input_tokens ?? 0;
        usage.cached = ev.message?.usage?.cache_read_input_tokens ?? 0;
      } else if (ev.type === 'message_delta') {
        usage.output = ev.usage?.output_tokens ?? usage.output;
        if (ev.delta?.stop_reason) finish = ev.delta.stop_reason;
      } else if (ev.type === 'error') {
        throw new ProviderError(400, ev.error?.message || 'stream error', 'badrequest', 'The provider reported an error mid-stream.');
      }
      return;
    }

    if (useResponses) {
      if (ev.type === 'response.output_text.delta') { text += ev.delta; o.onDelta?.(ev.delta); }
      else if (ev.type === 'response.completed') {
        const u = ev.response?.usage;
        if (u) { usage.input = u.input_tokens ?? 0; usage.output = u.output_tokens ?? 0; usage.cached = u.input_tokens_details?.cached_tokens ?? 0; usage.estimated = false; }
      } else if (ev.type === 'response.failed' || ev.type === 'error') {
        throw new ProviderError(400, ev.error?.message || ev.response?.error?.message || 'stream error', 'badrequest', 'The provider reported an error mid-stream.');
      }
      return;
    }

    // openai chat completions
    const d = ev.choices?.[0]?.delta;
    if (d?.content) { text += d.content; o.onDelta?.(d.content); }
    if (d?.reasoning_content) { reasoning += d.reasoning_content; o.onDelta?.('', d.reasoning_content); }
    if (ev.choices?.[0]?.finish_reason) finish = ev.choices[0].finish_reason;
    if (ev.usage) {
      usage.input = ev.usage.prompt_tokens ?? 0;
      usage.output = ev.usage.completion_tokens ?? 0;
      usage.cached = ev.usage.prompt_tokens_details?.cached_tokens ?? 0;
      usage.estimated = false;
    }
  });

  o.onUsage?.(usage);
  return { text, usage, finish };
}

/* --------------------------- non-streaming calls --------------------------- */

export async function testConnection(p: ProviderConfig, key: string): Promise<{ ok: boolean; detail: string; models?: string[] }> {
  const modelsPath = p.endpoints.models;
  if (modelsPath) {
    try {
      const res = await withTimeout((signal) => fetch(joinUrl(p.baseUrl, modelsPath), { headers: headersFor(p, key), signal }), Math.min(p.timeoutMs, 20000));
      if (res.ok) {
        const j = await res.json().catch(() => null);
        const ids = (j?.data || j?.models || []).map((m: any) => m.id || m.name).filter(Boolean);
        return { ok: true, detail: `${ids.length} models reachable`, models: ids };
      }
      if (res.status === 401 || res.status === 403) return { ok: false, detail: `Auth rejected (${res.status})` };
    } catch (e) { /* fall through to chat probe */ }
  }
  try {
    const res = await withTimeout((signal) => fetch(joinUrl(p.baseUrl, p.endpoints.chat || p.endpoints.messages || '/chat/completions'), {
      method: 'POST', headers: headersFor(p, key),
      body: JSON.stringify(p.format === 'anthropic-messages'
        ? { model: p.defaultModel, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }
        : { model: p.defaultModel, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }),
      signal,
    }), Math.min(p.timeoutMs, 25000));
    if (res.ok) return { ok: true, detail: `Chat endpoint accepted the key (${p.defaultModel || 'default model'})` };
    const err = await readError(res);
    return { ok: false, detail: `${err.message}` };
  } catch (e) {
    const err = e as ProviderError;
    return { ok: false, detail: err.message };
  }
}

export async function listModels(p: ProviderConfig, key: string): Promise<string[]> {
  const path = p.endpoints.models;
  if (!path) return [];
  const res = await withTimeout((signal) => fetch(joinUrl(p.baseUrl, path), { headers: headersFor(p, key), signal }), 20000);
  if (!res.ok) throw await readError(res);
  const j = await res.json();
  return (j?.data || j?.models || []).map((m: any) => m.id || m.name).filter(Boolean);
}

/* ------------------------------ image / media ----------------------------- */

export interface ImageRequest { prompt: string; negative?: string; size?: string; n?: number; model?: string }

export async function generateImage(p: ProviderConfig, key: string, req: ImageRequest): Promise<string[]> {
  const path = p.endpoints.images;
  if (!path) throw new ProviderError(0, 'No image endpoint configured', 'badrequest', 'This provider has no image endpoint — mark the capability unavailable instead of faking it.');
  const res = await withTimeout((signal) => fetch(joinUrl(p.baseUrl, path), {
    method: 'POST', headers: headersFor(p, key),
    body: JSON.stringify({ model: req.model || 'gpt-image-1', prompt: req.negative ? `${req.prompt}\nAvoid: ${req.negative}` : req.prompt, n: req.n || 1, size: req.size || '1024x1024' }),
    signal,
  }), 180000);
  if (!res.ok) throw await readError(res);
  const j = await res.json();
  const items: string[] = j.data || [];
  return items.map((d: any) => (d.b64_json ? `data:image/png;base64,${d.b64_json}` : d.url)).filter(Boolean);
}
