/* ------------------------------------------------------------------
   MiaRouter client — browser only, no backend.
   Base URL : https://miarouter.online/v1
   Auth     : Authorization: Bearer <key>
   Endpoints: GET  /models
              POST /chat/completions   (stream: true, SSE)
------------------------------------------------------------------- */

export type KeyStatus = "unknown" | "checking" | "ok" | "error";

export interface KeyEntry {
  id: string;
  label: string;
  key: string;
  createdAt: number;
  lastUsed: number | null;
  status: KeyStatus;
  note: string;
  uses: number;
}

export type KeyMode = "manual" | "round" | "random";

export interface Settings {
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  system: string;
  keyMode: KeyMode;
  activeKeyId: string | null;
}

export interface Usage {
  prompt?: number;
  completion?: number;
  total?: number;
}

export interface Turn {
  id: string;
  role: "user" | "assistant";
  content: string;
  ts: number;
  ms?: number;
  model?: string;
  usage?: Usage;
  error?: string;
}

export const DEFAULT_BASE = "https://miarouter.online/v1";
export const DEFAULT_MODEL = "gpt-6.3-astra";

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: DEFAULT_BASE,
  model: DEFAULT_MODEL,
  temperature: 0.7,
  maxTokens: 0,
  system:
    "تو دستیار فارسی‌زبانی. پاسخ‌ها را روان، روشن و بدون حاشیه بنویس. اگر نکته‌ای را نمی‌دانی بگو نمی‌دانم.",
  keyMode: "round",
  activeKeyId: null,
};

export const DEFAULT_SYSTEM = DEFAULT_SETTINGS.system;

/* ------------------------------- storage ------------------------------- */

const K_KEYS = "miarouter.keys.v1";
const K_SET = "miarouter.settings.v1";
const K_CHAT = "miarouter.chat.v1";

function read<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(k);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* quota / private mode — the app keeps working in memory */
  }
}

export const loadKeys = () => read<KeyEntry[]>(K_KEYS, []);
export const saveKeys = (k: KeyEntry[]) => write(K_KEYS, k);

export const loadSettings = (): Settings => {
  const s = read<Partial<Settings>>(K_SET, {});
  return { ...DEFAULT_SETTINGS, ...s };
};
export const saveSettings = (s: Settings) => write(K_SET, s);

export const loadChat = (): Turn[] => read<Turn[]>(K_CHAT, []);
export const saveChat = (t: Turn[]) => write(K_CHAT, t.slice(-200));

export const wipeEverything = () => {
  try {
    localStorage.removeItem(K_KEYS);
    localStorage.removeItem(K_SET);
    localStorage.removeItem(K_CHAT);
  } catch {
    /* ignore */
  }
};

export const uid = () => Math.random().toString(36).slice(2, 10);

/* -------------------------------- helpers -------------------------------- */

export function maskKey(k: string): string {
  const v = k.trim();
  if (v.length <= 10) return "•".repeat(Math.max(v.length, 4));
  return `${v.slice(0, 7)}${"•".repeat(8)}${v.slice(-4)}`;
}

export function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, "") + path;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.round(text.length / 3.4));
}

const dateFmt = new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFmt = new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export const fmtDate = (t: number) => dateFmt.format(new Date(t));
export const fmtTime = (t: number) => timeFmt.format(new Date(t));
export const faNum = (n: number) => n.toLocaleString("fa-IR-u-nu-latn");

/* ------------------------------ key picking ------------------------------ */

export function pickKey(
  keys: KeyEntry[],
  mode: KeyMode,
  activeId: string | null,
  roundIndex: number,
): KeyEntry | null {
  const live = keys.filter((k) => k.key.trim().length > 0);
  if (!live.length) return null;
  if (mode === "manual") return live.find((k) => k.id === activeId) ?? live[0];
  if (mode === "random") return live[Math.floor(Math.random() * live.length)];
  return live[roundIndex % live.length];
}

/* -------------------------------- errors -------------------------------- */

export class AgentError extends Error {
  status: number;
  hint: string;
  constructor(message: string, status: number, hint = "") {
    super(message);
    this.status = status;
    this.hint = hint;
  }
}

export function persianError(status: number, detail: string): { message: string; hint: string } {
  const d = detail ? detail.slice(0, 240) : "";
  switch (status) {
    case 401:
      return {
        message: "کلید پذیرفته نشد (۴۰۱)",
        hint: `${d ? d + " — " : ""}کلید را از miarouter.online/keys دوباره کپی کنید و در دفترچهٔ کلید به‌روزرسانی نمایید.`,
      };
    case 403:
      return { message: "دسترسی مجاز نیست (۴۰۳)", hint: d };
    case 402:
      return { message: "اعتبار کافی نیست (۴۰۲)", hint: "کیف پول MiaRouter را شارژ کنید." };
    case 404:
      return {
        message: "مدل یا مسیر پیدا نشد (۴۰۴)",
        hint: "نام مدل را بررسی کنید؛ نمونه: gpt-6.3-astra",
      };
    case 408:
    case 504:
      return { message: "پاسخی نرسید (مهلت تمام شد)", hint: "چند لحظه دوباره بفرستید." };
    case 429:
      return {
        message: "سقف نرخ یا اعتبار تمام شد (۴۲۹)",
        hint: "چند ثانیه صبر کنید یا کلید دیگری را انتخاب کنید.",
      };
    default:
      if (status >= 500)
        return { message: `خطای سمت روتر (${status})`, hint: d || "بعداً دوباره تلاش کنید." };
      if (status === 400 || status === 422)
        return {
          message: `درخواست پذیرفته نشد (${status})`,
          hint: `${d ? d + " — " : ""}احتمالاً یکی از پارامترها (دما یا سقف توکن) توسط این مدل پذیرفته نمی‌شود؛ آن‌ها را در حاشیهٔ مسیریاب روی خودکار بگذارید.`,
        };
      return { message: `درخواست ناموفق (${status})`, hint: d };
  }
}

async function readError(res: Response): Promise<{ message: string; hint: string }> {
  let detail = "";
  try {
    const txt = await res.text();
    try {
      const j = JSON.parse(txt);
      detail = j?.error?.message ?? j?.message ?? txt;
    } catch {
      detail = txt;
    }
  } catch {
    /* ignore */
  }
  return persianError(res.status, detail);
}

/* ------------------------------- endpoints ------------------------------- */

export interface TestResult {
  ok: boolean;
  message: string;
  hint?: string;
  models: string[];
  ms: number;
}

export async function testKey(baseUrl: string, key: string, signal?: AbortSignal): Promise<TestResult> {
  const t0 = performance.now();
  try {
    const res = await fetch(joinUrl(baseUrl, "/models"), {
      headers: { Authorization: `Bearer ${key}` },
      signal,
    });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) {
      const e = await readError(res);
      return { ok: false, message: e.message, hint: e.hint, models: [], ms };
    }
    const j = await res.json();
    const ids: string[] = Array.isArray(j?.data)
      ? j.data.map((m: { id?: string }) => m?.id).filter(Boolean)
      : Array.isArray(j?.models)
        ? j.models.map((m: { id?: string; name?: string }) => m?.id ?? m?.name).filter(Boolean)
        : [];
    return {
      ok: true,
      message: `تأیید شد — ${ids.length ? `${ids.length} مدل در دسترس` : "پاسخ معتبر"}`,
      models: ids,
      ms,
    };
  } catch (err) {
    const ms = Math.round(performance.now() - t0);
    if ((err as Error).name === "AbortError")
      return { ok: false, message: "آزمون لغو شد", models: [], ms };
    return {
      ok: false,
      message: "اتصال برقرار نشد",
      hint: "شبکه، CORS یا نشانی پایه را بررسی کنید.",
      models: [],
      ms,
    };
  }
}

export interface StreamArgs {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  temperature: number;
  maxTokens: number;
  signal: AbortSignal;
  onDelta: (chunk: string) => void;
}

export interface StreamResult {
  ms: number;
  usage?: Usage;
}

export async function streamChat(a: StreamArgs): Promise<StreamResult> {
  const t0 = performance.now();
  let res: Response;
  try {
    res = await fetch(joinUrl(a.baseUrl, "/chat/completions"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${a.apiKey}`,
      },
      body: JSON.stringify({
        model: a.model,
        messages: a.messages,
        ...(a.temperature >= 0 ? { temperature: a.temperature } : {}),
        ...(a.maxTokens > 0 ? { max_tokens: a.maxTokens } : {}),
        stream: true,
      }),
      signal: a.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new AgentError(
      "اتصال برقرار نشد",
      0,
      "شبکه یا مسدودکنندهٔ مرورگر را بررسی کنید؛ درخواست مستقیم از مرورگر به miarouter.online انجام می‌شود.",
    );
  }

  if (!res.ok) {
    const e = await readError(res);
    throw new AgentError(e.message, res.status, e.hint);
  }

  const ctype = res.headers.get("content-type") ?? "";
  let usage: Usage | undefined;
  const ms = () => Math.round(performance.now() - t0);

  // Some gateways answer JSON even when stream was requested.
  if (!res.body || ctype.includes("application/json")) {
    const j = await res.json();
    if (j?.error) throw new AgentError(j.error.message ?? "خطا", 400, j.error.type ?? "");
    const txt = j?.choices?.[0]?.message?.content ?? "";
    if (txt) a.onDelta(txt);
    if (j?.usage)
      usage = {
        prompt: j.usage.prompt_tokens,
        completion: j.usage.completion_tokens,
        total: j.usage.total_tokens,
      };
    return { ms: ms(), usage };
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let finished = false;

  const handleLine = (raw: string) => {
    const line = raw.trim();
    if (!line || line.startsWith(":")) return;
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      finished = true;
      return;
    }
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(data);
    } catch {
      return;
    }
    if (j.error) {
      const e = j.error as { message?: string; code?: string };
      throw new AgentError(e.message ?? "خطای جریان", 400, e.code ?? "");
    }
    const choice = (j.choices as { delta?: { content?: string }; message?: { content?: string } }[])?.[0];
    const piece = choice?.delta?.content ?? choice?.message?.content ?? "";
    if (piece) a.onDelta(piece);
    if (j.usage) {
      const u = j.usage as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      usage = { prompt: u.prompt_tokens, completion: u.completion_tokens, total: u.total_tokens };
    }
  };

  while (!finished) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      handleLine(line);
      if (finished) break;
    }
  }
  if (buf.trim()) handleLine(buf);

  return { ms: ms(), usage };
}
