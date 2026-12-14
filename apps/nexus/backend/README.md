# Aroman background worker and video-tool MCP server (opt-in)

A standalone Node.js 20+ service that accepts jobs for OpenAI-compatible Chat Completions, OpenAI Responses, and Anthropic Messages APIs, and executes them even after the submitting browser/phone disconnects. This is a remote job runner, **not** a server-side version of the full Aroman agent runtime: browser tools, local files, streaming, multi-step orchestration, and UI integration are not provided yet. The `provider` aliases `miarouter`, `coarena`, and `coarena-anthropic` preconfigure the providers' documented base endpoints and convert model IDs to dash style. You may also pass a full `apiUrl` to use custom endpoints. Other providers can use the supported wire protocols directly. The static Pages app continues to run entirely locally unless a caller explicitly uses this service.

## Deploy

```sh
export AROMAN_BACKEND_TOKEN="$(node -e 'console.log(require(\"node:crypto\").randomBytes(32).toString(\"hex\"))')"
export DATA_DIR=/var/lib/aroman
export PORT=8787
# Optional, comma-separated exact frontend origins. Empty allows any browser origin;
# bearer auth is still required for every non-health route.
export AROMAN_ALLOWED_ORIGINS=https://your-workspace.example
node apps/nexus/backend/server.mjs
```

Run behind a TLS reverse proxy on an always-on host; bind only through your infrastructure firewall. `DATA_DIR` must be private durable storage and backed up securely. The service writes an atomic JSON snapshot with restrictive file permissions. It is a **single-process** queue; do not run multiple replicas against one data directory. Use a strong unique token, rotate it as an operational secret, and never put it in public client-side source. For production multi-user use, place an authenticated application gateway in front; the current bearer token is shared service-level authentication, not user identity or tenant isolation.

Config: `HOST` (default `0.0.0.0`), `PORT` (8787), `DATA_DIR` (`./data`), `AROMAN_BACKEND_TOKEN` (required, 24+ chars), `AROMAN_ALLOWED_ORIGINS` (optional exact origin list), `MAX_JOBS` (0 = unlimited admission, default), and `WORKER_CONCURRENCY` (default 4). The queue accepts an unbounded number of jobs by default and executes up to the configured worker concurrency; request bodies are capped at 1 MiB, messages at 500 KiB, provider requests time out at 120 seconds, and transient failures retry up to three attempts. Completed/failed job API keys are erased from the queue record; pending keys necessarily persist until execution. Keep the data volume access-controlled and encrypted at rest. Jobs/results may contain sensitive prompt data.

## Run actual local media tools

The repository includes a container profile that installs FFmpeg/ffprobe, yt-dlp, OpenAI Whisper, auto-editor, and PySceneDetect (the final one is installed for local workflows; scene detection currently uses FFmpeg). It is a real executable setup, not a prompt-only skill. Initial image build is large; Whisper downloads its model on first transcription and needs disk space/network. This profile is for a Linux Docker host, not Cloudflare Workers or GitHub Pages.

```sh
export AROMAN_BACKEND_TOKEN="$(node -e 'console.log(require(\"node:crypto\").randomBytes(32).toString(\"hex\"))')"
export AROMAN_ALLOWED_ORIGINS=https://your-aroman-site.example
# Place input files under a persistent mounted media workspace (/data/media).
docker compose -f apps/nexus/backend/docker-compose.video.yml up --build -d
```

The backend exposes authenticated MCP at `POST /mcp`. In Aroman, use the existing `mcp_list_tools` tool with the HTTPS public URL ending in `/mcp` and the bearer token. Then call the exposed names with `http_call`, method `POST`, same URL and bearer header, body `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"video_probe","arguments":{"file":"input.mp4"}}}`. File arguments are paths relative to the private `MEDIA_DIR` volume. Place files there through the host's trusted upload/volume mechanism; `video_download` can fetch a user-provided public HTTPS URL with yt-dlp. The agent receives actual tool errors if a binary is absent; it must not claim output was produced unless a tool returns success.

Current executable MCP tools: capability check, ffprobe metadata, Whisper transcript, FFmpeg silence detection, FFmpeg scene-cut timestamps, auto-editor copy, non-destructive FFmpeg trim and yt-dlp download. These are real implementations, guarded by executable checks. PySceneDetect is installed in the container profile but is not yet a dedicated adapter; WhisperX/Silero VAD, Resolve MCP, MotionClone and desktop apps are not bundled or exposed. HyperFrames/Remotion/GSAP/Lottie/Three.js are code-generation/rendering frameworks, not standalone editors. The Skill links the full list and tells agents when to fall back to a plan rather than falsely claiming execution. Large source files are best placed in the mounted media volume, not pasted into prompts.

## API

Except `GET /health`, routes require `Authorization: Bearer <token>`. `POST /mcp` uses MCP JSON-RPC `initialize`, `tools/list`, and `tools/call`.

- `GET /health` — liveness only (does not expose secrets or queue contents).
- `POST /v1/jobs` — JSON `{ "apiUrl":"https://provider.example/v1/chat/completions", "apiKey":"...", "model":"...", "protocol":"openai-chat", "messages":[{"role":"user","content":"..."}] }`; returns `202 {id,status}`. `protocol` may be `openai-chat` (default), `openai-responses`, or `anthropic-messages`; `apiUrl` must be that protocol's full request endpoint unless using `provider: "miarouter"`, `"coarena"`, or `"coarena-anthropic"`, which supply the endpoint and protocol automatically. Optional `maxOutput` and provider-specific `headers` are also accepted.
- `GET /v1/jobs/:id` — status, timestamps, attempts, result or sanitized failure.
- `DELETE /v1/jobs/:id` — cancels queued work. A running network request cannot be interrupted.
- `GET /v1/jobs` — most recent 100 job metadata.

Each person supplies their own provider endpoint, model, and key; no provider credentials are bundled. Provider URL must use HTTPS (localhost is permitted for development). Treat the backend as trusted with submitted credentials and content. The current storage backend is a simple atomic JSON snapshot, suitable only for a modest single-process installation: although admission is unbounded, disk and memory are finite and each update rewrites the snapshot. For sustained/high-volume workloads, replace it with a transactional database and durable distributed queue, and add per-user auth, tenant isolation, retention/cleanup, audit/metrics, encrypted secret handling, SSRF controls, and operational alerting before multi-tenant production use. Run the backend smoke/integration test with `npm run test:backend`.
