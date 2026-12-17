# Aroman full-stack API and background service

A standalone Node.js 20+ backend provides individual accounts, tenant-isolated workspace snapshots, a per-account encrypted API-key vault, account-scoped jobs, and the optional background job runner and video-tool MCP server. Every person creates their own account and manually supplies their own provider API keys; there are no shared or preloaded user keys. Provider keys, workspace snapshots, queued prompts and job results are encrypted in storage with AES-256-GCM. The key defaults to a private file in `DATA_DIR`; `AROMAN_ENCRYPTION_KEY_FILE` can instead point to a read-only mounted secret outside that volume. When configured on an existing installation, the backend re-encrypts account and job data before removing the local key. The API returns a provider key only to its authenticated owner on the explicit `/key` route. Workspace snapshots are isolated by account and protected with optimistic version checks.

The production product is a full-stack deployment. After sign-in, the account panel synchronizes workspace collections and settings, restores the cloud copy or asks which copy to use when local data differs. Version checks prevent silent cross-device overwrites. Provider keys can be explicitly uploaded/imported through the encrypted account vault.

The API complements the React frontend; this is **not** a server-side copy of the full Aroman runtime: browser tools, local files, and UI multi-step orchestration still run in the browser. The `provider` aliases `miarouter`, `coarena`, `coarena-anthropic`, `pirouter` and `pirouter-anthropic` preconfigure their endpoints for background jobs; other providers can use the supported protocols directly.

## Deploy

```sh
export AROMAN_BACKEND_TOKEN="$(node -e 'console.log(require(\"node:crypto\").randomBytes(32).toString(\"hex\"))')"
export DATA_DIR=/var/lib/aroman
export PORT=8787
# Comma-separated exact browser frontend origins. Empty blocks cross-origin browser access.
export AROMAN_ALLOWED_ORIGINS=https://your-workspace.example
node apps/nexus/backend/server.mjs
```

Run behind a TLS reverse proxy on an always-on host; bind only through your infrastructure firewall. `DATA_DIR` must be private durable storage and backed up securely. Accounts and jobs use atomic JSON snapshots; an exclusive `.aroman-backend.lock` prevents concurrent processes opening the same data directory, but the service remains a **single-process** queue and store. If a crash leaves a stale lock, verify no process is using the directory before removing it. For stronger key isolation, mount a read-only secret file containing 64 hex characters outside `DATA_DIR`, set `AROMAN_ENCRYPTION_KEY_FILE` to its path inside the container, and protect it separately from data backups. On first adoption this setting rotates/re-encrypts existing Node account and job records; keep an encrypted backup until the migration is verified. Use a strong unique `AROMAN_BACKEND_TOKEN` for trusted operator/MCP access; never put it in public client-side source. End users authenticate with their own account tokens, which are distinct from the operator token. Terminal jobs can be explicitly deleted by their owner; no automatic retention deletion is enabled, to avoid silently destroying user data. Add external monitoring and backup/restore drills before public production deployment.

## Self-hosted full-stack website (frontend + backend)

For one-origin deployment on your own Docker host, Caddy terminates HTTPS and
routes `/v1/*`, `/health`, and `/mcp` to Node; all other paths go to the built
React frontend. Point DNS at the host and use a valid public domain so Caddy can
issue TLS certificates.

```sh
cp apps/nexus/backend/.env.example apps/nexus/backend/.env
# Set SITE_DOMAIN, SITE_ORIGIN, and a unique AROMAN_BACKEND_TOKEN in .env.
docker compose --env-file apps/nexus/backend/.env \\
  -f apps/nexus/backend/docker-compose.production.yml up --build -d
```

The backend URL in the account panel defaults to the current site origin. This
Docker stack is the self-hosted alternative to the Cloudflare full-stack
configuration in `cloudflare/README.md`; GitHub Pages is only a static demo.

### Container deployment

The repository includes a standalone Node container and Compose service for the API (separate from the optional media-tools container profile):

```sh
cp apps/nexus/backend/.env.example apps/nexus/backend/.env
node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
# Put the generated value in AROMAN_BACKEND_TOKEN in apps/nexus/backend/.env.
# Set AROMAN_ALLOWED_ORIGINS to the exact HTTPS origin hosting the workspace.
docker compose --env-file apps/nexus/backend/.env -f apps/nexus/backend/docker-compose.backend.yml up --build -d
curl http://127.0.0.1:8787/health
```

Compose binds to host loopback only and persists accounts, encrypted keys, workspaces, and jobs in a named volume. Publish it through your own TLS reverse proxy, then set that public HTTPS base URL in **Settings → Personal account & workspace**. Each user creates an individual account and enters their own provider keys manually; the operator token is only for trusted administration/MCP and must never be entered into the browser. Copying `.env.example` is not enough for production—the generated secret and public origin must be configured first.

Config: `HOST` (default `0.0.0.0`), `PORT` (8787), `DATA_DIR` (`./data`), `AROMAN_BACKEND_TOKEN` (required, 24+ chars), `AROMAN_ALLOWED_ORIGINS` (exact browser origin allowlist; empty denies cross-origin browser access), `AROMAN_ENCRYPTION_KEY_FILE` (optional mounted hex key file outside `DATA_DIR`; migrates the current key on startup), `ALLOW_LOCAL_PROVIDER_URLS` (default false; only enable for isolated development, and production always disables it), `MAX_JOBS` (maximum queued plus running jobs; default 1000, 0 disables the cap), and `WORKER_CONCURRENCY` (default 4). Sign-in and registration are rate-limited per source IP in process memory. Account passwords are stored as scrypt hashes; sessions expire after 30 days and only token hashes are persisted. Provider keys, workspace snapshots, job prompts and results are encrypted at rest with AES-256-GCM; legacy plaintext workspaces, pending prompts, and stored results migrate on startup. Terminal job data remains available until the account owner explicitly deletes it with `DELETE /v1/jobs/:id`; there is no automatic data deletion. Provider requests reject redirects and responses above 64 MiB. Context, message, and workspace payloads have no application-level size cap; request bodies use a 64 MiB transport safeguard, provider requests time out at 120 seconds, and transient failures retry up to three attempts.

## Run actual local media tools

The repository includes a container profile that installs FFmpeg/ffprobe, yt-dlp, OpenAI Whisper, auto-editor, and PySceneDetect (the final one is installed for local workflows; scene detection currently uses FFmpeg). It is a real executable setup, not a prompt-only skill. Initial image build is large; Whisper downloads its model on first transcription and needs disk space/network. This profile is for a Linux Docker host, not Cloudflare Workers or GitHub Pages.

```sh
export AROMAN_BACKEND_TOKEN="$(node -e 'console.log(require(\"node:crypto\").randomBytes(32).toString(\"hex\"))')"
export AROMAN_ALLOWED_ORIGINS=https://your-aroman-site.example
# Place input files under a persistent mounted media workspace (/data/media).
docker compose -f apps/nexus/backend/docker-compose.video.yml up --build -d
```

The backend exposes authenticated MCP at `POST /mcp`. In Aroman, use the existing `mcp_list_tools` tool with the HTTPS public URL ending in `/mcp` and the bearer token. Then call the exposed names with `http_call`, method `POST`, same URL and bearer header, body `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"video_probe","arguments":{"file":"input.mp4"}}}`. File arguments are paths relative to the private `MEDIA_DIR` volume. Place files there through the host's trusted upload/volume mechanism. `video_download` is disabled by default; set `ENABLE_VIDEO_DOWNLOADS=true` only when yt-dlp is restricted by a host/container egress firewall, because DNS/IP checks cannot pin all connections made internally by yt-dlp. The agent receives actual tool errors if a binary is absent; it must not claim output was produced unless a tool returns success.

Current executable MCP tools: capability check, ffprobe metadata, Whisper transcript, FFmpeg silence detection, FFmpeg scene-cut timestamps, auto-editor copy, non-destructive FFmpeg trim and yt-dlp download. These are real implementations, guarded by executable checks. PySceneDetect is installed in the container profile but is not yet a dedicated adapter; WhisperX/Silero VAD, Resolve MCP, MotionClone and desktop apps are not bundled or exposed. HyperFrames/Remotion/GSAP/Lottie/Three.js are code-generation/rendering frameworks, not standalone editors. The Skill links the full list and tells agents when to fall back to a plan rather than falsely claiming execution. Large source files are best placed in the mounted media volume, not pasted into prompts.

## API

`GET /health` is public. Anonymous visitors can create a backend workspace without registering; see the capability-token routes below. `/v1/account/*` and `/v1/auth/session` require a personal-account token, while `/v1/jobs` requires either an account token or the trusted operator token. The `AROMAN_BACKEND_TOKEN` remains for trusted operator/MCP access and can inspect all jobs; do not expose it to end users. `POST /mcp` uses MCP JSON-RPC `initialize`, `tools/list`, and `tools/call` with the operator token.

### Anonymous and personal workspaces

Ordinary use does not require an account. `POST /v1/anonymous/workspace` creates an isolated workspace and returns a random bearer capability. The browser keeps that token so it can access its workspace; only the token hash and encrypted workspace snapshot are stored by the Node backend, and only the hash plus encrypted snapshot by Cloudflare D1. The token grants access only to that anonymous workspace, not account-provider vaults or background jobs. If browser storage containing the token is cleared, that anonymous workspace cannot be recovered; create an account when you need cross-device sync or recovery. The anonymous workspace data remains on the backend until it is removed by the operator.

- `POST /v1/anonymous/workspace` — no account required; returns `{ "token":"random bearer capability" }`. Rate-limited to 20 creations per minute per client IP.
- `GET /v1/workspace` / `PUT /v1/workspace` — accept either an anonymous-workspace token or a personal-account token. Each identity sees only its own encrypted, versioned workspace. Stale versions return `409`; workspace payloads have no application-level size limit (the 64 MiB request-body safeguard applies).

Personal accounts remain optional and enable cross-device access:

- `POST /v1/auth/register` — JSON `{ "email":"person@example.com", "password":"at least 12 characters" }`; returns a random personal bearer token and account identity. Every person registers separately.
- `POST /v1/auth/login` — same JSON; returns a new token. Failed login uses a generic error.
- `GET /v1/auth/session` — returns the current account identity.
- `DELETE /v1/auth/session` — revokes the current bearer token.

### Personal provider API keys

Provider keys are never auto-created, guessed, or shared: a user must manually submit each one over HTTPS.

- `PUT /v1/account/providers/:providerId` — JSON `{ "apiKey":"user-supplied-key", "baseUrl":"https://api.example/v1", "protocol":"openai-chat" }`. Replaces this account's key for that provider. Allowed protocols are `openai-chat`, `openai-responses`, and `anthropic-messages`. Local HTTP endpoints are disabled by default; for isolated Node development only, set `ALLOW_LOCAL_PROVIDER_URLS=true` while `NODE_ENV` is not `production`. Cloudflare deployments should keep the setting false.
- `GET /v1/account/providers` — this account's provider IDs, endpoint, protocol, update time, and masked key hint; never returns the key.
- `GET /v1/account/providers/:providerId/key` — explicit retrieval of the decrypted key for its owner only.
- `DELETE /v1/account/providers/:providerId` — removes only this account's key.

### Background jobs

- `POST /v1/jobs` — JSON `{ "apiUrl":"https://provider.example/v1/chat/completions", "apiKey":"...", "model":"...", "protocol":"openai-chat", "messages":[{"role":"user","content":"..."}] }`; returns `202 {id,status}`. `protocol` may be `openai-chat` (default), `openai-responses`, or `anthropic-messages`; `apiUrl` must be that protocol's full request endpoint unless using `provider: "miarouter"`, `"coarena"`, `"coarena-anthropic"`, `"pirouter"` or `"pirouter-anthropic"`, which supply the endpoint and protocol automatically. Optional `maxOutput` and provider-specific `headers` are also accepted. Personal users can only read, cancel, or list their own jobs; the trusted operator token has administrative access.
- `GET /v1/jobs/:id` — status, timestamps, attempts, result or sanitized failure.
- `DELETE /v1/jobs/:id` — cancels queued work (running requests return `409`); calling it for a terminal job explicitly erases that job and its encrypted prompt/result for this owner.
- `GET /v1/jobs` — most recent 100 jobs owned by this account.

Provider URLs must use HTTPS and resolve to public addresses in the Node job runner (local HTTP is an explicit development-only opt-in). Treat the backend as trusted with submitted credentials and content. The current storage backend is a simple atomic JSON snapshot, suitable for a modest single-process installation: disk and memory are finite and each update rewrites the snapshot. For sustained/high-volume workloads, replace it with a transactional database and durable distributed queue, and add retention/cleanup, audit/metrics, account recovery, and operational alerting. Run the backend smoke/integration test with `npm run test:backend`.
