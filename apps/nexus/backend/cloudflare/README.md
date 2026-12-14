# Deploy Aroman frontend and backend on one Cloudflare Worker

This configuration serves the built Aroman frontend and its API from the same Worker URL. The Worker handles `/health` and `/v1/*`; all other page requests are served from the built static site. D1 stores separate user accounts/workspaces and encrypted provider-key records, and Cloudflare Queues run background jobs. The optional FFmpeg/Whisper media tools are not part of Workers and need a separate host.

The configured Worker name is `aroman`, intended for the supplied URL `https://aroman.altiora-ir.workers.dev`. If that URL belongs to another Cloudflare account or uses a different Workers subdomain, update the Worker name and `CORS_ORIGINS` as appropriate before deploying. Deploying this config updates/replaces the Worker named `aroman` in the currently authenticated Cloudflare account.

## One-time setup

### 1. Build and test from the repository root

```sh
npm run test:backend
npm run build
```

The build creates `site/` in the repository root. Wrangler uploads that folder as static assets.

### 2. Authenticate and create D1

```sh
cd apps/nexus/backend/cloudflare
npx wrangler@4 login
npx wrangler@4 d1 create aroman-backend-db
```

Copy the `database_id` printed by Wrangler into `wrangler.toml`, replacing `REPLACE_WITH_D1_DATABASE_ID`.

Set `CORS_ORIGINS` in `wrangler.toml` to the exact frontend origin. The default matches the URL supplied by the owner:

```toml
CORS_ORIGINS = "https://aroman.altiora-ir.workers.dev"
```

An origin is only scheme plus hostname; do not include a path or trailing slash. If using a custom domain, set its origin instead. To accept both the workers.dev URL and a custom domain, use a comma-separated list, for example:

```toml
CORS_ORIGINS = "https://aroman.altiora-ir.workers.dev,https://app.example.com"
```

### 3. Create queues and apply the database migration

```sh
npx wrangler@4 queues create aroman-jobs
npx wrangler@4 queues create aroman-jobs-dlq
npx wrangler@4 d1 migrations apply aroman-backend-db --remote
```

Create each resource only once. If it already exists in this account, do not create a duplicate; continue with the existing resource.

### 4. Add the two private Worker secrets

Generate a separate random value for each secret and paste it at the Wrangler prompt. Do not put either value in the frontend, source code, GitHub, or chat.

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
npx wrangler@4 secret put AROMAN_BACKEND_TOKEN

node -p "require('node:crypto').randomBytes(32).toString('hex')"
npx wrangler@4 secret put PROVIDER_ENCRYPTION_KEY
```

Keep a secure backup of `PROVIDER_ENCRYPTION_KEY`; losing it makes provider keys encrypted in D1 unrecoverable. `AROMAN_BACKEND_TOKEN` is an operator secret, not an end-user login token, and must never go in the browser.

### 5. Deploy the combined frontend and backend

From this directory:

```sh
npx wrangler@4 deploy
```

The configured static-assets directory is `../../../../site`, relative to this config. The resulting Worker should serve the app at `https://aroman.altiora-ir.workers.dev`, and its backend endpoints at the same base URL.

Check the API:

```sh
curl https://aroman.altiora-ir.workers.dev/health
```

Expected response includes `"ok":true`.

## Connect the app

Open `https://aroman.altiora-ir.workers.dev`, then go to **Settings → Personal account & workspace**. Enter this as **Backend URL**:

```text
https://aroman.altiora-ir.workers.dev
```

Create a personal account and test saving/loading its workspace. Since the app and API are on the same origin, use exactly the same Worker URL. Every person creates a separate account. Provider API keys used by the frontend are added manually under **Providers** and remain in that person's browser; workspace sync does not upload them.

## Updating the site or Worker

From the repository root, run tests and rebuild the frontend:

```sh
npm run test:backend
npm run build
```

Then deploy the new build from the Cloudflare config directory:

```sh
cd apps/nexus/backend/cloudflare
npx wrangler@4 d1 migrations apply aroman-backend-db --remote
npx wrangler@4 deploy
```

Applying migrations again is safe when there are no pending migrations. Do not run `d1 create` or create queues again for an existing setup.

## What this does not host

The frontend UI runs in the user's browser. Workers provides account registration/login, workspace synchronization, encrypted provider-key API routes, and background jobs; it does not move the whole browser app runtime onto the server. FFmpeg/Whisper-based video tools still need a separate Node/container host.
