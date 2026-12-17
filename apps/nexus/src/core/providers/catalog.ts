import type { AuthType, Endpoints, Effort, ModelCaps, ModelInfo, ModelKind, Protocol, ProviderConn, VideoAdapter } from "../types";

type Seed = Omit<ModelInfo, "key" | "providerId" | "source" | "kind" | "caps"> & { kind?: ModelKind; caps?: ModelCaps };
export interface ProviderPreset {
  id: string; name: string; baseUrl: string; protocol: Protocol; auth: AuthType; authHeader?: string; headers?: Record<string, string>;
  endpoints?: Partial<Endpoints>; maxTokensParam?: "max_tokens" | "max_completion_tokens"; idStyle?: "dash"; maxConcurrency?: number;
  policyNotice?: string; docs?: string; seed: Seed[]; video?: VideoAdapter; note?: string;
}

const E_EFF: Effort[] = ["low", "medium", "high", "xhigh", "max"];
const s = (id: string, name: string, o: Partial<Seed> = {}): Seed => ({ id, name, ...o });
const fullCaps: ModelCaps = { streaming: true, tools: true, structured: true, imageInput: true, reasoning: true };

/** pirouter catalog seeds, read from the public `GET /v1/models` (no key) on 2026-12-17. Prices are USD per 1M tokens. */
const PIROUTER_CLAUDE: Seed[] = [
  s("anthropic/claude-fable-5.1", "Claude Fable 5.1", { contextWindow: 1_000_000, maxOutput: 128_000, priceIn: 10, priceOut: 50, priceCached: 0.25, tier: 4, efforts: E_EFF,
    caps: { streaming: true, tools: true, reasoning: true, imageInput: true, structured: false }, note: "Thinking is mandatory on this gateway (always on, adaptive)." }),
  s("anthropic/claude-opus-5.5", "Claude Opus 5.5", { contextWindow: 1_000_000, maxOutput: 128_000, priceIn: 4, priceOut: 20, priceCached: 0.2, tier: 4, efforts: E_EFF,
    caps: { streaming: true, tools: true, reasoning: true, imageInput: true, structured: false }, note: "Thinking is mandatory on this gateway (always on, adaptive)." }),
  s("anthropic/claude-sonnet-5.5", "Claude Sonnet 5.5", { contextWindow: 1_000_000, maxOutput: 128_000, priceIn: 2, priceOut: 10, priceCached: 0.1, tier: 3, efforts: E_EFF,
    caps: { streaming: true, tools: true, reasoning: true, imageInput: true, structured: false } }),
];
const PIROUTER_GPT: Seed[] = [
  s("openai/gpt-6.3-astra", "GPT-6.3 Astra", { contextWindow: 1_050_000, maxOutput: 128_000, priceIn: 8, priceOut: 40, priceCached: 0.4, tier: 4, efforts: E_EFF,
    caps: { ...fullCaps }, note: "Reasoning is mandatory on this gateway (always on, adaptive)." }),
  s("openai/gpt-6.3-astra-free", "GPT-6.3 Astra (Free)", { contextWindow: 640_000, maxOutput: 128_000, priceIn: 0, priceOut: 0, tier: 4, efforts: ["low", "medium", "high"],
    caps: { ...fullCaps }, note: "Limited-time free tier: billed at $0, rate-limited, 512K input (alias gpt-6.3-astra:free). Availability: pirouter.ai/events." }),
  s("openai/gpt-6.2-astra", "GPT-6.2 Astra", { contextWindow: 1_050_000, maxOutput: 128_000, priceIn: 8, priceOut: 40, priceCached: 0.4, tier: 4, efforts: E_EFF,
    caps: { ...fullCaps }, note: "Reasoning is mandatory on this gateway (always on, adaptive)." }),
  s("openai/gpt-6.2-sol", "GPT-6.2 Sol", { contextWindow: 1_050_000, maxOutput: 128_000, priceIn: 2, priceOut: 10, priceCached: 0.1, tier: 3, efforts: E_EFF,
    caps: { ...fullCaps } }),
];

export const DEFAULT_ENDPOINTS: Endpoints = { chat: "/chat/completions", responses: "/responses", messages: "/v1/messages", models: "/models" };

export const PRESETS: ProviderPreset[] = [
  {
    id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", protocol: "openai-responses", auth: "bearer", maxTokensParam: "max_completion_tokens",
    docs: "https://platform.openai.com/api-keys",
    video: { kind: "openai-videos", submit: "/videos", status: "/videos/{id}", content: "/videos/{id}/content" },
    seed: [
      s("gpt-6.3-astra", "GPT-6.3 Astra", { contextWindow: 1_050_000, maxOutput: 128_000, priceIn: 8, priceOut: 40, priceCached: 0.4, tier: 4, efforts: E_EFF,
        caps: { ...fullCaps, audioIn: true, videoIn: true }, note: "Native audio/video understanding via the Responses API. Reasoning efforts: low, medium, high, xhigh, max." }),
      s("gpt-6.2-astra", "GPT-6.2 Astra", { priceIn: 8, priceOut: 40, tier: 4, caps: { streaming: true, imageInput: true } }),
      s("gpt-6-astra", "GPT-6 Astra", { contextWindow: 1_050_000, priceIn: 10, priceOut: 50, tier: 4, caps: { streaming: true, imageInput: true } }),
      s("gpt-6.2-sol", "GPT-6.2 Sol", { priceIn: 2, priceOut: 10, tier: 3, caps: { streaming: true } }),
      s("gpt-6.1-sol", "GPT-6.1 Sol", { priceIn: 2, priceOut: 10, tier: 3, caps: { streaming: true } }),
      s("gpt-6.1-terra", "GPT-6.1 Terra", { priceIn: 1, priceOut: 5, tier: 2, caps: { streaming: true } }),
      s("gpt-6-luna", "GPT-6 Luna", { priceIn: 0.1, priceOut: 0.5, tier: 1, caps: { streaming: true } }),
      s("gpt-image-1", "GPT Image 1", { kind: "image", caps: {} }),
      s("sora-2", "Sora 2", { kind: "video", caps: { videoGen: true } }),
      s("whisper-1", "Whisper", { kind: "stt", caps: { audioIn: true } }),
      s("gpt-4o-mini-tts", "GPT-4o mini TTS", { kind: "tts", caps: { audioOut: true } }),
    ],
  },
  {
    id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com", protocol: "anthropic-messages", auth: "x-api-key",
    headers: { "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }, endpoints: { models: "/v1/models" },
    docs: "https://console.anthropic.com/settings/keys",
    seed: [
      s("claude-opus-5-5", "Claude Opus 5.5", { tier: 4, caps: { streaming: true } }),
      s("claude-fable-5-1", "Claude Fable 5.1", { tier: 3, caps: { streaming: true } }),
      s("claude-sonnet-4-5", "Claude Sonnet 4.5", { contextWindow: 200_000, maxOutput: 64_000, priceIn: 3, priceOut: 15, priceCached: 0.3, tier: 3, caps: { ...fullCaps } }),
    ],
  },
  {
    id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", protocol: "openai-chat", auth: "bearer",
    docs: "https://aistudio.google.com/apikey",
    seed: [
      s("gemini-2.5-pro", "Gemini 2.5 Pro", { contextWindow: 1_048_576, maxOutput: 65_536, priceIn: 1.25, priceOut: 10, tier: 4, caps: { ...fullCaps, audioIn: true, videoIn: true } }),
      s("gemini-2.5-flash", "Gemini 2.5 Flash", { contextWindow: 1_048_576, maxOutput: 65_536, priceIn: 0.3, priceOut: 2.5, tier: 2, caps: { ...fullCaps, audioIn: true, videoIn: true } }),
      s("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", { contextWindow: 1_048_576, priceIn: 0.1, priceOut: 0.4, tier: 1, caps: { streaming: true, tools: true, imageInput: true } }),
    ],
  },
  {
    id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com", protocol: "openai-chat", auth: "bearer", docs: "https://platform.deepseek.com/api_keys",
    seed: [
      s("deepseek-chat", "DeepSeek Chat", { contextWindow: 128_000, priceIn: 0.27, priceOut: 1.1, tier: 2, caps: { streaming: true, tools: true, structured: true, imageInput: false } }),
      s("deepseek-reasoner", "DeepSeek Reasoner", { contextWindow: 128_000, priceIn: 0.55, priceOut: 2.19, tier: 3, caps: { streaming: true, reasoning: true, imageInput: false } }),
    ],
  },
  {
    id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", protocol: "openai-chat", auth: "bearer", docs: "https://console.mistral.ai/api-keys",
    seed: [
      s("mistral-large-latest", "Mistral Large", { contextWindow: 128_000, priceIn: 2, priceOut: 6, tier: 3, caps: { streaming: true, tools: true, structured: true } }),
      s("mistral-small-latest", "Mistral Small", { priceIn: 0.2, priceOut: 0.6, tier: 1, caps: { streaming: true, tools: true } }),
      s("codestral-latest", "Codestral", { contextWindow: 256_000, priceIn: 0.3, priceOut: 0.9, tier: 2, caps: { streaming: true } }),
    ],
  },
  {
    id: "xai", name: "xAI", baseUrl: "https://api.x.ai/v1", protocol: "openai-chat", auth: "bearer", docs: "https://console.x.ai",
    seed: [
      s("grok-4", "Grok 4", { contextWindow: 256_000, priceIn: 3, priceOut: 15, tier: 4, caps: { streaming: true, tools: true, structured: true, imageInput: true, reasoning: true } }),
      s("grok-3-mini", "Grok 3 mini", { priceIn: 0.3, priceOut: 0.5, tier: 1, caps: { streaming: true, tools: true, reasoning: true } }),
    ],
  },
  {
    id: "qwen", name: "Qwen (DashScope)", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", protocol: "openai-chat", auth: "bearer",
    docs: "https://bailian.console.alibabacloud.com/",
    seed: [
      s("qwen-max", "Qwen Max", { tier: 3, caps: { streaming: true, tools: true } }),
      s("qwen-plus", "Qwen Plus", { tier: 2, caps: { streaming: true, tools: true } }),
      s("qwen-turbo", "Qwen Turbo", { tier: 1, caps: { streaming: true } }),
      s("qwen3-coder-plus", "Qwen3 Coder Plus", { tier: 3, caps: { streaming: true, tools: true } }),
    ],
  },
  {
    id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", protocol: "openai-chat", auth: "bearer", docs: "https://openrouter.ai/keys",
    note: "Models, prices and capabilities are fetched live from the OpenRouter catalog.",
    seed: [],
  },
  {
    id: "miarouter", name: "MiaRouter", baseUrl: "https://miarouter.online/v1", protocol: "openai-chat", auth: "bearer", docs: "https://miarouter.online/keys",
    note: "OpenAI-compatible gateway. Use “Fetch models” to list what your key can reach (GET /v1/models). GPT-6.3 Astra uses Chat Completions here; gateway feature availability may differ from OpenAI's native Responses API.",
    seed: [
      s("gpt-6.3-astra", "GPT-6.3 Astra", { protocol: "openai-chat", contextWindow: 1_050_000, maxOutput: 128_000, tier: 4, efforts: E_EFF,
        caps: { streaming: true, tools: true, structured: true, imageInput: true, reasoning: true }, note: "MiaRouter OpenAI-compatible Chat Completions route; gateway may differ in feature support. Native Responses-only audio/video features are not assumed." }),
      s("gpt-6.2-astra", "GPT-6.2 Astra", { tier: 4, caps: { streaming: true } }),
      s("gpt-6-astra", "GPT-6 Astra", { tier: 4, caps: { streaming: true } }),
      s("claude-opus-5-5", "Claude Opus 5.5", { tier: 4, caps: { streaming: true } }),
      s("claude-fable-5-1", "Claude Fable 5.1", { tier: 3, caps: { streaming: true } }),
      s("kimi-k3", "Kimi K3", { tier: 3, caps: { streaming: true } }),
    ],
  },
  {
    id: "coarena", name: "Coarena AI (OpenAI-compatible)", baseUrl: "https://coarena.ai/api/v1", protocol: "openai-chat", auth: "bearer", idStyle: "dash", maxConcurrency: 2,
    docs: "https://coarena.ai/developers",
    policyNotice: "Coarena stores every request and response of its Model API, whatever the client's `store` setting says. Do not send private or confidential data. Limits: 30 req/min, 2 concurrent calls. The free tier may answer with a lower-cost model; the real model is reported in the response.",
    note: "Model ids use dashes (gpt-6-2-astra). Dots you type are converted automatically.",
    seed: [
      s("gpt-6-astra", "GPT-6 Astra", { contextWindow: 1_050_000, priceIn: 10, priceOut: 50, tier: 4, caps: { streaming: true, imageInput: true } }),
      s("gpt-6-2-astra", "GPT-6.2 Astra", { priceIn: 8, priceOut: 40, tier: 4, caps: { streaming: true } }),
      s("gpt-6-2-sol", "GPT-6.2 Sol", { priceIn: 2, priceOut: 10, tier: 3, caps: { streaming: true } }),
      s("gpt-6-1-sol", "GPT-6.1 Sol", { priceIn: 2, priceOut: 10, tier: 3, caps: { streaming: true } }),
      s("gpt-6-1-terra", "GPT-6.1 Terra", { priceIn: 1, priceOut: 5, tier: 2, caps: { streaming: true } }),
      s("gpt-6-luna", "GPT-6 Luna", { priceIn: 0.1, priceOut: 0.5, tier: 1, caps: { streaming: true } }),
      s("claude-fable-5", "Claude Fable 5", { tier: 3, caps: { streaming: true } }),
    ],
  },
  {
    id: "coarena-anthropic", name: "Coarena AI (Anthropic-compatible)", baseUrl: "https://coarena.ai/api", protocol: "anthropic-messages", auth: "x-api-key", idStyle: "dash", maxConcurrency: 2,
    headers: { "anthropic-version": "2023-06-01" }, endpoints: { models: "/v1/models" }, docs: "https://coarena.ai/developers",
    policyNotice: "Coarena stores every request and response of its Model API, whatever the client's `store` setting says. Do not send private or confidential data.",
    seed: [s("claude-fable-5", "Claude Fable 5", { tier: 3, caps: { streaming: true } })],
  },
  {
    id: "pirouter", name: "pirouter", baseUrl: "https://api.pirouter.ai/v1", protocol: "openai-chat", auth: "bearer",
    docs: "https://app.pirouter.ai/sign-in?lang=en",
    note: "OpenAI-compatible gateway; one key also covers the Anthropic protocol (see the “pirouter (Anthropic)” preset) and /v1/responses. Model IDs are vendor-qualified (openai/gpt-6.3-astra, anthropic/claude-opus-5.5, google/gemini-4-neon); shorter aliases and `:free` free-tier names resolve too. Use “Fetch models” for the live catalog (GET /v1/models needs no key); seed prices come from that public catalog and may drift.",
    seed: [...PIROUTER_GPT, ...PIROUTER_CLAUDE,
      s("google/gemini-4-neon", "Gemini 4 Neon", { contextWindow: 1_048_576, maxOutput: 65_536, priceIn: 3, priceOut: 15, priceCached: 0.15, tier: 4, efforts: ["low", "medium", "high", "xhigh"],
        caps: { streaming: true, tools: true, structured: true, imageInput: true, reasoning: true, audioIn: true, videoIn: true } }),
      s("deepseek/deepseek-v4.1-flash", "DeepSeek V4.1 Flash", { contextWindow: 1_024_000, maxOutput: 384_000, priceIn: 0.3, priceOut: 1.2, priceCached: 0.006, tier: 2, efforts: E_EFF,
        caps: { streaming: true, tools: true, structured: true, imageInput: true, reasoning: true }, note: "Dated release (0910); the alias deepseek-flash-latest moves to newer versions as they are listed." }),
      s("openai/gpt-image-2", "GPT Image 2", { kind: "image", caps: {} }),
    ],
  },
  {
    id: "pirouter-anthropic", name: "pirouter (Anthropic)", baseUrl: "https://api.pirouter.ai", protocol: "anthropic-messages", auth: "x-api-key",
    headers: { "anthropic-version": "2023-06-01" }, endpoints: { models: "/v1/models" }, docs: "https://app.pirouter.ai/sign-in?lang=en",
    note: "Same key, host and catalog as the pirouter preset, on the native Anthropic Messages endpoint (POST /v1/messages). GPT text models also accept this protocol; other models answer 422 listing the endpoints they serve.",
    seed: [...PIROUTER_CLAUDE],
  },
  { id: "openai-compat", name: "OpenAI-compatible (custom)", baseUrl: "", protocol: "openai-chat", auth: "bearer", seed: [] },
  { id: "anthropic-compat", name: "Anthropic-compatible (custom)", baseUrl: "", protocol: "anthropic-messages", auth: "x-api-key", headers: { "anthropic-version": "2023-06-01" }, endpoints: { models: "/v1/models" }, seed: [] },
  { id: "local", name: "Local (Ollama / LM Studio)", baseUrl: "http://localhost:11434/v1", protocol: "openai-chat", auth: "none", note: "Requires the local server to allow this origin (e.g. OLLAMA_ORIGINS).", seed: [] },
  { id: "custom", name: "Custom Provider", baseUrl: "", protocol: "openai-chat", auth: "bearer", seed: [] },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);
export const modelKey = (providerId: string, id: string) => `${providerId}::${id}`;
export const splitKey = (k: string): [string, string] => { const i = k.indexOf("::"); return [k.slice(0, i), k.slice(i + 2)]; };

export function inferKind(id: string): ModelKind {
  const x = id.toLowerCase();
  if (/embed/.test(x)) return "embedding";
  if (/sora|veo|video|kling|runway/.test(x)) return "video";
  if (/whisper|transcribe|stt/.test(x)) return "stt";
  if (/tts|speech/.test(x)) return "tts";
  if (/image|dall-e|imagen|flux|sdxl|diffusion/.test(x)) return "image";
  return "chat";
}
export const tierFromPrice = (p?: number): 1 | 2 | 3 | 4 | undefined => (p === undefined ? undefined : p < 0.5 ? 1 : p < 2.5 ? 2 : p < 7 ? 3 : 4);

export function seedModels(presetId: string, providerId: string): ModelInfo[] {
  return (presetById(presetId)?.seed ?? []).map((sd) => ({ ...sd, kind: sd.kind ?? "chat", caps: sd.caps ?? {}, key: modelKey(providerId, sd.id), providerId, source: "seed" as const }));
}

export function newConn(presetId: string, id: string, over: Partial<ProviderConn> = {}): ProviderConn {
  const p = presetById(presetId) ?? PRESETS[PRESETS.length - 1];
  return {
    id, presetId: p.id, name: p.name, baseUrl: p.baseUrl, protocol: p.protocol, auth: p.auth, authHeader: p.authHeader, headers: { ...(p.headers ?? {}) },
    endpoints: { ...DEFAULT_ENDPOINTS, ...(p.endpoints ?? {}) }, maxTokensParam: p.maxTokensParam ?? "max_tokens", streamUsage: p.id !== "local",
    idStyle: p.idStyle, timeoutMs: 120_000, retries: 2, maxConcurrency: p.maxConcurrency ?? 4, enabled: true, policyNotice: p.policyNotice, policyAck: false,
    status: "unknown", video: p.video, createdAt: Date.now(), ...over,
  };
}

const normId = (x: string) => x.toLowerCase().replace(/\./g, "-");
/** Capabilities documented for a model family on its first-party provider (never prices: gateways price differently). */
export function knownRef(id: string): Partial<ModelInfo> | undefined {
  const n = normId(id);
  for (const p of PRESETS) {
    const sd = p.seed.find((x) => normId(x.id) === n);
    if (sd) return { contextWindow: sd.contextWindow, maxOutput: sd.maxOutput, caps: sd.caps ?? {}, efforts: sd.efforts, tier: sd.tier, kind: sd.kind ?? "chat", note: sd.note ? `${sd.note} (documented for ${p.name}; this gateway may differ)` : undefined };
  }
  return undefined;
}

/** Merge a live /models result into the registry without losing seed capabilities. */
export function mergeLive(providerId: string, existing: ModelInfo[], live: (Partial<ModelInfo> & { id: string })[]): ModelInfo[] {
  // An empty listing carries no information — a gateway answering 200 with an
  // empty array, a key that can reach nothing, a partial outage. Merging it
  // would erase every seed model the preset documents and leave the user's
  // default model dangling, so the registry keeps what it had.
  if (!live.length) return existing;
  const byNorm = new Map(existing.map((m) => [normId(m.id), m]));
  const out = new Map(existing.filter((m) => m.source === "custom").map((m) => [m.key, m]));
  for (const l of live) {
    const seedM = byNorm.get(normId(l.id));
    const ref = seedM ? undefined : knownRef(l.id);
    const key = modelKey(providerId, l.id);
    const kind = l.kind ?? seedM?.kind ?? ref?.kind ?? inferKind(l.id);
    const priceIn = l.priceIn ?? seedM?.priceIn;
    out.set(key, {
      ...(seedM ?? {}), ...(ref ? { contextWindow: ref.contextWindow, maxOutput: ref.maxOutput, efforts: ref.efforts } : {}), ...stripUndef(l), key, providerId, id: l.id, name: l.name && l.name !== l.id ? l.name : seedM?.name ?? l.id, kind,
      caps: { ...(seedM?.caps ?? ref?.caps ?? {}), ...(l.caps ?? {}) },
      tier: seedM?.tier ?? tierFromPrice(priceIn) ?? ref?.tier, source: seedM && seedM.source === "custom" ? "custom" : "live",
      note: seedM?.note ?? ref?.note ?? (kind !== "chat" && !seedM ? "kind inferred from id" : undefined),
    });
  }
  return [...out.values()];
}
const stripUndef = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
