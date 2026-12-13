import type { ModelCaps, ModelSpec, ProviderConfig, ProviderFormat, AuthType } from './types';

/* -------------------------------------------------------------------------- */
/* Provider presets — endpoints verified against provider documentation.       */
/* MiraRouter : https://miarouter.online  base https://miarouter.online/v1     */
/* Coarena    : https://coarena.ai/developers                                 */
/*              OpenAI-compat https://coarena.ai/api/v1                        */
/*              Anthropic-compat https://coarena.ai/api                        */
/* -------------------------------------------------------------------------- */

export interface ProviderPreset {
  kind: string;
  name: string;
  baseUrl: string;
  format: ProviderFormat;
  auth: AuthType;
  authHeader?: string;
  endpoints: ProviderConfig['endpoints'];
  note?: string;
  retentionNotice?: string;
  defaultModel?: string;
}

const u = (c: Partial<ModelCaps>): ModelCaps => ({
  contextWindow: null, maxOutput: null, inputPrice: null, outputPrice: null,
  streaming: 'unknown', tools: 'unknown', structured: 'unknown',
  imageIn: 'unknown', imageOut: 'unknown', audioIn: 'unknown', audioOut: 'unknown',
  videoIn: 'unknown', videoOut: 'unknown', reasoning: 'unknown',
  embeddings: 'unknown', files: 'unknown', webSearch: 'unknown',
  ...c,
});

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    kind: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', responses: '/responses', models: '/models', images: '/images/generations' },
    defaultModel: 'gpt-6.3-astra',
    note: 'Key must be created in an OpenAI project with billing enabled. Browser calls are subject to OpenAI CORS rules.',
  },
  {
    kind: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com', format: 'anthropic-messages', auth: 'x-api-key',
    endpoints: { messages: '/v1/messages', models: '/v1/models' },
    defaultModel: 'claude-sonnet-5-5',
    note: 'Requires the `anthropic-dangerous-direct-browser-access: true` header for direct browser calls.',
  },
  {
    kind: 'gemini', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/openai/chat/completions', models: '/openai/models' },
    defaultModel: 'gemini-3-pro',
    note: 'Uses the OpenAI-compatible surface of the Generative Language API.',
  },
  {
    kind: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', models: '/models' }, defaultModel: 'deepseek-chat',
  },
  { kind: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', models: '/models' }, defaultModel: 'mistral-large-latest' },
  { kind: 'xai', name: 'xAI', baseUrl: 'https://api.x.ai/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', models: '/models' }, defaultModel: 'grok-4' },
  { kind: 'qwen', name: 'Qwen (DashScope)', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', models: '/models' }, defaultModel: 'qwen3-max' },
  { kind: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', responses: '/responses', models: '/models', images: '/images/generations', videos: '/videos' },
    defaultModel: 'openai/gpt-6.3-astra',
    note: 'Pass `usage: {include: true}` to receive token usage. Model ids are `provider/slug`.' },
  {
    kind: 'miarouter', name: 'MiraRouter', baseUrl: 'https://miarouter.online/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', models: '/models' }, defaultModel: 'gpt-6.3-astra',
    note: 'Unified inference gateway. Base URL and `/v1/models` verified against miarouter.online. Query `/v1/models` with your key for the exact ids your account can reach.',
  },
  {
    kind: 'coarena-openai', name: 'Coarena AI · OpenAI', baseUrl: 'https://coarena.ai/api/v1', format: 'openai-chat', auth: 'bearer',
    endpoints: { chat: '/chat/completions', responses: '/responses', messages: '/messages', models: '/models' },
    defaultModel: 'claude-fable-5',
    retentionNotice: 'Coarena documentation states that requests and responses are stored. Setting `store: false` does not change that. Do not send private data through this provider.',
    note: 'Free tier: 30 requests/min, 2 in flight. Key needs `inference:write`.',
  },
  {
    kind: 'coarena-anthropic', name: 'Coarena AI · Anthropic', baseUrl: 'https://coarena.ai/api', format: 'anthropic-messages', auth: 'bearer',
    endpoints: { messages: '/v1/messages', models: '/models' },
    defaultModel: 'claude-fable-5',
    retentionNotice: 'Coarena documentation states that requests and responses are stored. Setting `store: false` does not change that. Do not send private data through this provider.',
    note: 'Same key as the OpenAI surface; the SDK appends `/v1/messages` itself.',
  },
];

export function presetToProvider(p: ProviderPreset, n: number): ProviderConfig {
  return {
    id: `${p.kind}-${n}`,
    name: p.name,
    kind: p.kind,
    baseUrl: p.baseUrl,
    format: p.format,
    auth: p.auth,
    authHeader: p.authHeader,
    headers: p.format === 'anthropic-messages' ? { 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : {},
    endpoints: { ...p.endpoints },
    timeoutMs: 60000,
    retry: { maxRetries: 2, baseMs: 700, maxMs: 8000 },
    enabled: false,
    defaultModel: p.defaultModel,
    keys: [],
    note: p.note,
    retentionNotice: p.retentionNotice,
  };
}

/* --------------------------------- models ---------------------------------- */

const DOC = 'documented' as const;

export function seedModels(): ModelSpec[] {
  const list: ModelSpec[] = [
    /* ---- OpenAI / astra family (specs from developers.openai.com, Dec 2026) ---- */
    {
      id: 'gpt-6.3-astra', providerId: 'openai', label: 'GPT-6.3 Astra', source: DOC,
      notes: 'Flagship reasoning model (released 2026-12-11). Persistent reasoning, native audio understanding and video understanding via the Responses API. Reasoning effort: low/medium/high/xhigh/max — omit it when using persistent reasoning. Fast mode supported, Ultrafast and Pro mode are not. Long-context rates apply to the whole request above 272K input tokens. Knowledge cutoff 2026-05-18.',
      caps: u({
        contextWindow: 1050000, maxOutput: 128000, inputPrice: 8, outputPrice: 40,
        streaming: true, tools: true, structured: true, imageIn: true, imageOut: false,
        audioIn: true, audioOut: false, videoIn: true, videoOut: false, reasoning: true,
        embeddings: false, files: true, webSearch: true,
      }),
    },
    {
      id: 'gpt-6.2-astra', providerId: 'openai', label: 'GPT-6.2 Astra', source: DOC,
      notes: 'Previous Astra generation, same standard price band. Prefer 6.3 unless a workflow is pinned to it.',
      caps: u({ contextWindow: 1050000, maxOutput: 128000, inputPrice: 8, outputPrice: 40, streaming: true, tools: true, structured: true, imageIn: true, reasoning: true, files: true, webSearch: true }),
    },
    { id: 'gpt-6-astra', providerId: 'openai', label: 'GPT-6 Astra', source: 'unknown', notes: 'Listed by gateways; confirm specs against your provider before budgeting.', caps: u({}) },
    { id: 'gpt-6.2-sol', providerId: 'openai', label: 'GPT-6.2 Sol', source: 'unknown', caps: u({}) },
    { id: 'gpt-6-luna', providerId: 'openai', label: 'GPT-6 Luna', source: 'unknown', caps: u({}) },

    /* ------------------------------ Anthropic ------------------------------- */
    { id: 'claude-opus-5-5', providerId: 'anthropic', label: 'Claude Opus 5.5', source: 'unknown', caps: u({ streaming: true, tools: true, structured: true, imageIn: true, reasoning: true, files: true }) },
    { id: 'claude-sonnet-5-5', providerId: 'anthropic', label: 'Claude Sonnet 5.5', source: 'unknown', caps: u({ streaming: true, tools: true, structured: true, imageIn: true, reasoning: true, files: true }) },
    { id: 'claude-fable-5-2', providerId: 'anthropic', label: 'Claude Fable 5.2', source: 'unknown', caps: u({ streaming: true, tools: true, imageIn: true, reasoning: true }) },
    { id: 'claude-haiku-5-5', providerId: 'anthropic', label: 'Claude Haiku 5.5', source: 'unknown', caps: u({ streaming: true, tools: true, imageIn: true }) },

    /* ------------------------------- Gemini -------------------------------- */
    { id: 'gemini-3-pro', providerId: 'gemini', label: 'Gemini 3 Pro', source: 'unknown', caps: u({ streaming: true, tools: true, imageIn: true, reasoning: true, files: true, webSearch: true }) },
    { id: 'gemini-3-flash', providerId: 'gemini', label: 'Gemini 3 Flash', source: 'unknown', caps: u({ streaming: true, tools: true, imageIn: true }) },

    { id: 'deepseek-chat', providerId: 'deepseek', label: 'DeepSeek V3 (chat)', source: 'unknown', caps: u({ streaming: true, tools: true }) },
    { id: 'deepseek-reasoner', providerId: 'deepseek', label: 'DeepSeek Reasoner', source: 'unknown', caps: u({ streaming: true, reasoning: true }) },
    { id: 'mistral-large-latest', providerId: 'mistral', label: 'Mistral Large', source: 'unknown', caps: u({ streaming: true, tools: true }) },
    { id: 'grok-4', providerId: 'xai', label: 'Grok 4', source: 'unknown', caps: u({ streaming: true, tools: true, imageIn: true }) },
    { id: 'qwen3-max', providerId: 'qwen', label: 'Qwen3 Max', source: 'unknown', caps: u({ streaming: true, tools: true }) },

    /* ----------------------------- aggregators ----------------------------- */
    { id: 'openai/gpt-6.3-astra', providerId: 'openrouter', label: 'GPT-6.3 Astra (via OpenRouter)', source: 'unknown', notes: 'OpenRouter ids use `provider/slug`. Add `usage:{include:true}` to receive token counts.', caps: u({ streaming: true, tools: true, reasoning: true }) },
    { id: 'anthropic/claude-sonnet-5-5', providerId: 'openrouter', label: 'Claude Sonnet 5.5 (via OpenRouter)', source: 'unknown', caps: u({ streaming: true, tools: true }) },

    { id: 'gpt-6.3-astra', providerId: 'miarouter', label: 'GPT-6.3 Astra (MiraRouter)', source: 'unknown', notes: 'Gateway id — verify with GET /v1/models using your own key; gateways sometimes namespace ids differently.', caps: u({ streaming: true, tools: true, reasoning: true }) },
    { id: 'gpt-6.2-astra', providerId: 'miarouter', label: 'GPT-6.2 Astra (MiraRouter)', source: 'unknown', caps: u({ streaming: true }) },
    { id: 'claude-opus-5-5', providerId: 'miarouter', label: 'Claude Opus 5.5 (MiraRouter)', source: 'unknown', caps: u({ streaming: true }) },
    { id: 'kimi-k3', providerId: 'miarouter', label: 'Kimi K3 (MiraRouter)', source: 'unknown', caps: u({ streaming: true }) },

    { id: 'claude-fable-5', providerId: 'coarena-openai', label: 'Claude Fable 5 (Coarena)', source: 'unknown', notes: 'GET /api/v1/models returns per-model pricing from Coarena.', caps: u({ streaming: true, tools: true }) },
    { id: 'claude-fable-5', providerId: 'coarena-anthropic', label: 'Claude Fable 5 (Coarena · Messages)', source: 'unknown', caps: u({ streaming: true, tools: true }) },
  ];
  return list;
}

export const CAP_LABELS: Record<keyof ModelCaps | string, string> = {
  contextWindow: 'CONTEXT', maxOutput: 'MAX OUT', inputPrice: 'IN $/1M', outputPrice: 'OUT $/1M',
  streaming: 'STREAM', tools: 'TOOLS', structured: 'JSON', imageIn: 'IMG IN', imageOut: 'IMG OUT',
  audioIn: 'AUD IN', audioOut: 'AUD OUT', videoIn: 'VID IN', videoOut: 'VID OUT',
  reasoning: 'REASON', embeddings: 'EMBED', files: 'FILES', webSearch: 'WEB',
};

export const CAP_KEYS: (keyof ModelCaps)[] = [
  'streaming', 'tools', 'structured', 'imageIn', 'imageOut', 'audioIn', 'audioOut',
  'videoIn', 'videoOut', 'reasoning', 'embeddings', 'files', 'webSearch',
];
