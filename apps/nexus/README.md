# Aroman — local-first multi-agent AI workspace

A 100 % frontend app (React + Vite + Tailwind, no backend, no telemetry). Everything — keys, chats, agents, graphs,
memory, usage — lives in **your browser** (IndexedDB). Calls go **directly from the browser to the providers you add**.

## Run
```
npm install
npm run dev        # development
npm run build      # single-file static build in dist/index.html
npx vitest run     # unit + mocked end-to-end tests
```

## What is implemented
| Area | Notes |
|---|---|
| Providers | OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, **MiaRouter** (`https://miarouter.online/v1`), **Coarena** (OpenAI `…/api/v1` + Anthropic `…/api`, with mandatory data-policy acknowledgement), local (Ollama/LM Studio), OpenAI-/Anthropic-compatible and fully custom providers. Multiple keys per service = multiple connections. |
| Protocol adapters | OpenAI Chat Completions, OpenAI Responses, Anthropic Messages; SSE streaming, usage + cached/reasoning tokens, timeouts, retries with backoff (only before a response exists), error classification, capability-aware failover. |
| Models | Model Capability Registry (context, max output, prices, streaming/tools/structured/vision/audio/video/reasoning… with **Unknown** ≠ supported). Live `/models` fetch, editable per model, any custom model ID. **`gpt-6.3-astra`** is built in (1.05 M ctx, 128 k out, $8/$40, reasoning efforts low→max, Responses API); the picker lets you choose any model per chat / agent / research run. Dots are auto-converted for gateways that use dashes (Coarena). |
| Chat | Streaming, Markdown/tables/code/diff/citations, attachments (text/images, paste, drag&drop), slash commands, @agent mentions, edit/regenerate/stop, 8 modes with real behaviour changes (system prompt, sampling, reasoning, tool access, research pipeline). |
| Agent Studio | Unlimited agents per project, 18 templates, per-agent model/fallback/reasoning/tools/memory/limits/permissions. |
| Graph | SVG canvas: drag, connect, pan/zoom, minimap, marquee/multi-select, groups (collapse), duplicate, sub-agents, undo/redo, search/filter, culling for hundreds of nodes. 10 relation types; validation (cycles), parallel scheduler, per-provider/agent concurrency, feedback loops with iteration caps, human approval gates, resume/retry/cancel. |
| Token engine | Sliding window + recoverable summaries + relevance retrieval + dedupe, budgets (conversation/project/agent/provider/daily), smart routing, prompt caching (Anthropic `cache_control`, OpenAI prefix), result cache, usage dashboard with actual vs estimated. |
| Tools & skills | Manifest-based registry, per-tool approval/limits/logs, custom HTTP tools, skills import (file / GitHub), versions, untrusted-input handling. Tool calls use a provider-agnostic `<tool_call>` text protocol. |
| Research | Quick / web / deep / multi-source / comparative / report, source credibility, conflict check, citations. Search: Wikipedia (keyless) or Tavily (your key). |
| Repository | GitHub REST: public/private (PAT), branches, tree, files, compare, commits, incremental local index in a Web Worker, agent analysis with retrieved chunks only, patch proposals with diff, branch+PR creation **only after approval**. |
| Media | Image generation / editing (`/images/*`), async video jobs with polling & cancel (`/videos`), transcription, TTS, library. |
| Security | Keys in memory by default; optional AES-GCM vault (PBKDF2 310k); never exported or logged; strict endpoint validation; no `dangerouslySetInnerHTML`; untrusted web/repo/agent data cannot grant permissions; sensitive tools always ask. |
| i18n / a11y | English + Persian with full RTL; keyboard navigation, ARIA roles, reduced motion. |

## Honest limitations
* **CORS**: a provider must allow browser calls. No proxy is bundled on purpose; a blocked provider will report a network/CORS error.
* **Browser automation** (CDP, screenshots, clicking, forms) is **unavailable** in a static web app. Page *reading* works via `fetch` (CORS-limited) or an opt-in third-party reader.
* **No sync**: move data with Export/Import (keys are never exported).
* Seed prices/capabilities come from public docs and may drift — use “Fetch models” and edit models in Providers.
* Coarena is in maintenance at the time of writing; its CORS behaviour could not be verified. MiaRouter returns CORS headers.
* Tests use **mocked** APIs; they do not prove connectivity with real providers.
