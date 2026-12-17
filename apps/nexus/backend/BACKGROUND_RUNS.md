# Server background runs

Aroman's **Remote background runs** panel in Commander submits one text-generation task to the Cloudflare Worker. Once the API returns `202 queued`, processing continues in the Worker queue even if the user's browser or phone closes. The UI polls the account-owned run record and shows its final status, result summary, or provider error.

## What runs remotely

The server executes **text generation only**. The browser's local tools, browser automation, local repository/filesystem access, skills, approvals, and device resources do not move to Cloudflare and are not invoked by a background run. The server receives the selected agent's name, role, description, system/custom instructions, objectives, constraints, output format, model ID, provider connection ID, and the task objective. It does not receive local tool definitions or local memory.

Supported provider protocols are:

- OpenAI-compatible Chat Completions (`openai-chat`)
- OpenAI Responses (`openai-responses`)
- Anthropic Messages (`anthropic-messages`)

Built-in provider hosts currently allowlisted in `wrangler.toml`:

- `miarouter.online`, `coarena.ai`
- `api.openai.com`, `api.anthropic.com`
- `generativelanguage.googleapis.com` (Gemini)
- `api.deepseek.com`, `api.mistral.ai`, `api.x.ai`
- `dashscope-intl.aliyuncs.com` (Qwen / DashScope)
- `openrouter.ai`
- `api.pirouter.ai` (pirouter)

Custom provider hosts must be added as exact hostnames to `PROVIDER_HOST_ALLOWLIST` after operator review. When that variable is set, it is the explicit allowlist for the deployment; include every built-in host that should remain available.

## User setup

1. Sign in to an Aroman account. Background run records are scoped to that account.
2. Configure the backend URL in Settings as the deployed Worker root (for this deployment: `https://aroman.altiora-ir.workers.dev`), not `/health` or a `/v1/...` route.
3. Add a supported remote text provider and select a chat model on the agent.
4. In Settings, upload that provider connection's API key to the account's encrypted provider vault. The UI checks that the selected connection has a server-side key before enabling submission.
5. Open Commander → Remote background runs, choose the agent, describe the task, and start it.

The provider key is not sent in the run request. The Worker retrieves the encrypted key and saved endpoint/protocol using the authenticated account ID and provider connection ID, then decrypts it server-side. The connection ID is never treated as a hostname.

## Deployment requirements

- Cloudflare Worker `aroman` with D1 binding `DB` and the D1 migrations applied.
- Queue producer and consumer bound as `AGENT_RUN_QUEUE` to `agent-run-queue`.
- Cron fallback configured by `wrangler.toml` to sweep queued runs every two minutes.
- Worker Secret `PROVIDER_ENCRYPTION_KEY` set to a strong random 32-byte key (64 hex characters) before account provider keys are uploaded. Keep it stable; rotating it without a planned re-encryption of existing provider entries makes those entries unreadable.
- Deployment variables `CORS_ORIGINS`, `PROVIDER_HOST_ALLOWLIST` and the D1 database ID configured as appropriate.
- The GitHub Actions deploy workflow also requires `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_D1_DATABASE_ID`.

A successful static build or Worker deploy alone does not prove that provider credentials, Queue delivery, or a live model request are configured. Validate those in the deployed account before declaring operational readiness.

## Operational and security boundaries

- Runs are created under the authenticated account; list and detail reads are owner-scoped.
- Provider credentials stay in the encrypted account vault; no API key is placed in browser run payloads.
- Provider hostnames are allowlisted; nonstandard HTTPS ports, unapproved hosts, redirects, and oversized provider responses are rejected.
- Server requests have a 120-second timeout and generation output is capped at 4,096 tokens for supported protocols.
- A queue-less deployment can still process the scheduled fallback, but progress may take up to the next two-minute sweep.
- A provider authentication error, unsupported protocol, absent vault key, or unapproved host is reported as a failed run rather than a simulated success.
- The server-side run path does not offer cancellation after a run has started. The user can close the browser without cancelling the queued task.

## Validation

The `.github/workflows/validate-product-changes.yml` workflow runs TypeScript, Persian translation checks, frontend tests, Cloudflare/Node backend tests, and the production build on feature branches and pull requests. It is intentionally validation-only and does not deploy. The main-branch deployment remains controlled by `.github/workflows/deploy-cloudflare-worker.yml`.
