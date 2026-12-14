# Run Aroman's API on Cloudflare Workers

This is the Cloudflare-native backend for the account/workspace and background-job API. It replaces the Node server's file-based storage with D1, uses a Cloudflare Queue for jobs, and encrypts personal provider keys with AES-GCM using a Workers secret. The existing Node backend remains available for VPS/container deployments. This Worker does **not** include the FFmpeg/Whisper video MCP tools; keep those on the documented media-tools container host.

## One-time setup

Requirements: a Cloudflare account, Node.js 20+, and Wrangler. Commands below run from this directory:

```sh
cd apps/nexus/backend/cloudflare
npx wrangler login
npx wrangler d1 create aroman-backend-db
```

Copy the `database_id` printed by Wrangler into `wrangler.toml` where it says `REPLACE_WITH_D1_DATABASE_ID`. Create the job and dead-letter queues, then initialize D1:

```sh
npx wrangler queues create aroman-jobs
npx wrangler queues create aroman-jobs-dlq
npx wrangler d1 migrations apply aroman-backend-db --remote
```

Add two independent random secrets. Keep the first for trusted operator/MCP-style access; it is **not** an end-user token. The second encrypts all personal provider keys stored in D1. Losing the encryption key makes those encrypted keys unrecoverable, so back it up securely outside Cloudflare and keep it separate from the database:

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
npx wrangler secret put AROMAN_BACKEND_TOKEN

node -p "require('node:crypto').randomBytes(32).toString('hex')"
npx wrangler secret put PROVIDER_ENCRYPTION_KEY
```

For each `secret put`, paste the newly generated value when prompted. Never paste either value into the frontend, this repository, or chat. Set `CORS_ORIGINS` in `wrangler.toml` to the exact site origin(s), comma-separated. The provided default is `https://mrosram.github.io`; an origin is only scheme + hostname (no `/Api` path).

Deploy:

```sh
npx wrangler deploy
```

Wrangler prints a public `workers.dev` HTTPS URL, such as `https://aroman-backend.<your-subdomain>.workers.dev`. Put that base URL in the app at **Settings → Personal account & workspace → Backend URL**, then create a separate account for each person. Each person still enters their own provider API keys manually; workspace sync never uploads local API keys.

## Updates and checks

After changing the Worker, run tests from the repository root and then apply any new D1 migrations and deploy again from this directory:

```sh
# From the repository root:
npm run test:backend

# From apps/nexus/backend/cloudflare:
npx wrangler d1 migrations apply aroman-backend-db --remote
npx wrangler deploy
```

`GET /health` is public. Authentication, version-checked per-account workspace sync, the encrypted provider-key routes, and account-scoped `/v1/jobs` use the same REST contract as the Node backend. Job messages carry only a job ID in the Queue; the queued provider API key is encrypted in D1 and erased after a terminal result. Restrict the Worker to your exact frontend origins and do not publish the operator secret.

The rest of the app stays on Cloudflare Pages as it is now; the Worker is a separate Cloudflare service. This setup needs no VPS or container for accounts, sync, or background jobs. The optional video-tool MCP service still needs the Node media container because it depends on FFmpeg/Whisper binaries.
