# Aroman — full-stack multi-agent AI workspace

A browser-first React + Vite + Tailwind frontend paired with a Node.js backend for user accounts, workspace sync, encrypted provider-key storage, and background jobs. For the recommended same-origin production deployment, use [`backend/docker-compose.production.yml`](backend/docker-compose.production.yml).

The app has no telemetry. Workspace data is held in browser storage by default; optional account sync stores workspace snapshots through the backend. API keys stay browser-local unless you explicitly use the encrypted account vault. Provider inference requests go directly from the frontend to the configured provider and require that provider to allow browser CORS; the backend gateway does not proxy inference requests.

Complex chat requests can automatically generate and save specialized agent teams for reuse. Generated specialists can use every enabled, available tool plus relevant project/global skills, including selective execution of named skill steps; writes, external side effects and paid media still pass through the workspace's approval and capability gates. Team runs use a temporary graph so the saved project graph remains unchanged.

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
| Providers | OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, **MiaRouter** (`https://miarouter.online/v1`, keys at `https://miarouter.online/keys`; GPT-6.3 Astra uses the OpenAI-compatible Chat Completions route), **Coarena** (OpenAI `…/api/v1` + Anthropic `…/api`, with mandatory data-policy acknowledgement), local (Ollama/LM Studio), OpenAI-/Anthropic-compatible and fully custom providers. Multiple keys per service = multiple connections. |
| Protocol adapters | OpenAI Chat Completions, OpenAI Responses, Anthropic Messages; SSE streaming, usage + cached/reasoning tokens, timeouts, retries with backoff (429/500/502/503/504/529, only before a response exists, honouring Retry-After), error classification with the provider's support request id preserved, capability-aware failover (agents, chat, research and the planner fall back to the provider's configured Fallback model, or — when none is set and automatic fallback is on — to a usable chat model on another configured provider). |
| Models | Model Capability Registry (context, max output, prices, streaming/tools/structured/vision/audio/video/reasoning… with **Unknown** ≠ supported). Live `/models` fetch, editable per model, any custom model ID. **`gpt-6.3-astra`** is built in (1.05 M ctx, 128 k out, $8/$40, reasoning efforts low→max, Responses API); the picker lets you choose any model per chat / agent / research run. Dots are auto-converted for gateways that use dashes (Coarena). |
| Chat | Streaming, Markdown/tables/code/diff/citations, attachments (text/images, paste, drag&drop), slash commands, @agent mentions, edit/regenerate/stop, 8 modes with real behaviour changes (system prompt, sampling, reasoning, tool access, research pipeline). Complex requests automatically get a model-designed specialist team; simple chat stays direct. |
| Agent Studio | Unlimited agents per project, 18 templates, per-agent model/fallback/reasoning/tools/memory/limits/permissions. Automatically generated specialists are saved here for reuse and marked Auto. They can access enabled tools and matching skill execution; sensitive actions remain approval-gated. Matching specialists are reused across later team runs to avoid duplicate agents and preserve user edits. |
| Graph | SVG canvas: drag, connect, pan/zoom, minimap, marquee/multi-select, groups (collapse), duplicate, sub-agents, undo/redo, search/filter, culling for hundreds of nodes. 10 relation types; validation (cycles), parallel scheduler, per-provider/agent concurrency, feedback loops with iteration caps, human approval gates, resume/retry/cancel. |
| Token engine | Sliding window + recoverable summaries + relevance retrieval + dedupe, budgets (conversation/project/agent/provider/daily), smart routing, prompt caching (Anthropic `cache_control`, OpenAI prefix), result cache, usage dashboard with actual vs estimated. |
| Tools & skills | Manifest-based registry, per-tool approval/limits/logs, custom HTTP tools, skills import (file / GitHub), versions, untrusted-input handling. Tool calls use a provider-agnostic `<tool_call>` text protocol. |
| Research | Quick / web / deep / multi-source / comparative / report, source credibility, conflict check, citations. Search: Wikipedia (keyless) or Tavily (your key). |
| Repository | GitHub REST: public/private (PAT), branches, tree, files, compare, commits, incremental local index in a Web Worker, agent analysis with retrieved chunks only, patch proposals with diff, branch+PR creation **only after approval**. |
| Connections | One click opens GitHub's token page **pre-filled** with name, 90-day expiry and the permissions of the chosen preset — **Full access** (contents, workflows, pull requests, issues, Actions write; gists named as the one manual tick) or **read-only**. A classic-token path carries `repo,workflow,gist` for what a fine-grained token cannot express. The token is verified against `api.github.com` *before* it is stored, kept per project in `secrets`, and its public half (account, token kind, scopes, rate limit, proven repo access) is its own record. Connecting installs the granted tools **on the project's agents**; narrowing back to read-only removes them again. Service catalog lists GitLab/Bitbucket/Notion/Slack/Linear/Vercel as **needs relay** with the measured reason (no CORS headers), instead of a button that fails halfway. |
| GitHub write surface | 17 tools, all through one client that refuses writes on a read-only connection *before* a request is sent: `repo_create_branch`, `repo_commit_file`, `repo_delete_file`, `branch_delete`, `repo_open_pr`, `pr_list`, `pr_merge`, `pr_review`, `issue_create`, `issue_comment`, `issue_close`, `action_status`, `action_dispatch`, `release_create`, `tag_create`, `gist_create`. Every mutating tool is `sensitive` and stops at the approval card; the card names the target and says the change is real. Write access is proven by reading `permissions.push` — never by writing a probe file. |
| Media | Image generation / editing (`/images/*`), async video jobs with polling & cancel (`/videos`), transcription, TTS, library. |
| Security | Keys in memory by default; optional AES-GCM vault (PBKDF2 310k); never exported or logged; strict endpoint validation; no `dangerouslySetInnerHTML`; untrusted web/repo/agent data cannot grant permissions; sensitive tools always ask. |
| i18n / a11y | English + Persian with full RTL; keyboard navigation, ARIA roles, reduced motion. |

## Honest limitations
* **“Sign in with GitHub” cannot happen in the page.** GitHub's `/login/device/code` and `/login/oauth/access_token` send no CORS headers (a preflight answers 404), so the code exchange needs a server and a client secret. The device flow and the OAuth web flow are documented in the connect dialog and *not* faked. `api.github.com` does send `Access-Control-Allow-Origin: *`, which is why the pre-filled token grant works from a static page and why GitHub is the only service in the catalog whose state is “supported”.
* **Fine-grained token permissions are not reported in headers.** The connect record says so, proves read access per repository with a real call, and every write still passes through the approval gate.
* **Memory-only by default.** A credential disappears on reload unless the encrypted vault is enabled; the Connections view says which state it is in instead of leaving a dead “connected” badge.
* **CORS**: a provider must allow browser calls. No proxy is bundled on purpose; a blocked provider will report a network/CORS error.
* **Browser automation** (CDP, screenshots, clicking, forms) is **unavailable** in a static web app. Page *reading* works via `fetch` (CORS-limited) or an opt-in third-party reader.
* **No sync**: move data with Export/Import (keys are never exported).
* Seed prices/capabilities come from public docs and may drift — use “Fetch models” and edit models in Providers.
* Coarena is in maintenance at the time of writing; its CORS behaviour could not be verified. MiaRouter returns CORS headers.
* Tests use **mocked** APIs; they do not prove connectivity with real providers.
