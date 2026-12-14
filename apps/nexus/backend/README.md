# Aroman background worker (opt-in)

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

## API

Except `GET /health`, routes require `Authorization: Bearer <token>`.

- `GET /health` — liveness only (does not expose secrets or queue contents).
- `POST /v1/jobs` — JSON `{ "apiUrl":"https://provider.example/v1/chat/completions", "apiKey":"...", "model":"...", "protocol":"openai-chat", "messages":[{"role":"user","content":"..."}] }`; returns `202 {id,status}`. `protocol` may be `openai-chat` (default), `openai-responses`, or `anthropic-messages`; `apiUrl` must be that protocol's full request endpoint unless using `provider: "miarouter"`, `"coarena"`, or `"coarena-anthropic"`, which supply the endpoint and protocol automatically. Optional `maxOutput` and provider-specific `headers` are also accepted.
- `GET /v1/jobs/:id` — status, timestamps, attempts, result or sanitized failure.
- `DELETE /v1/jobs/:id` — cancels queued work. A running network request cannot be interrupted.
- `GET /v1/jobs` — most recent 100 job metadata.

Each person supplies their own provider endpoint, model, and key; no provider credentials are bundled. Provider URL must use HTTPS (localhost is permitted for development). Treat the backend as trusted with submitted credentials and content. The current storage backend is a simple atomic JSON snapshot, suitable only for a modest single-process installation: although admission is unbounded, disk and memory are finite and each update rewrites the snapshot. For sustained/high-volume workloads, replace it with a transactional database and durable distributed queue, and add per-user auth, tenant isolation, retention/cleanup, audit/metrics, encrypted secret handling, SSRF controls, and operational alerting before multi-tenant production use. Run the backend smoke/integration test with `npm run test:backend`.
