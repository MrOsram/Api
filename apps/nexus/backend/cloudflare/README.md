# Deploy Aroman frontend and backend on one Cloudflare Worker

This configuration serves the built Aroman frontend and its API from the same Worker URL. The Worker handles `/health` and `/v1/*`; all other page requests are served from the built static site. D1 stores anonymous browser workspaces and separate user accounts, with AES-GCM-encrypted workspace snapshots, queued prompts, provider keys, and job results; Cloudflare Queues run background jobs. Encrypted snapshots larger than 1,000,000 characters are split into `blob_chunks` rows (migration `0004_blob_chunks.sql`) so they can exceed D1's 2 MB row limit and are reassembled on read. `PROVIDER_HOST_ALLOWLIST` limits custom provider URLs to exact operator-approved hostnames. The optional FFmpeg/Whisper media tools are not part of Workers and need a separate host.

The configured Worker name is `aroman`, intended for the supplied URL `https://aroman.altiora-ir.workers.dev`. If that URL belongs to another Cloudflare account or uses a different Workers subdomain, update the Worker name and `CORS_ORIGINS` as appropriate before deploying. Deploying this config updates/replaces the Worker named `aroman` in the target account.

## No-terminal setup (recommended)

After the one-time dashboard setup below, every push to `main` automatically tests, builds, applies pending D1 migrations, and deploys the site and API. The deployment is implemented by `.github/workflows/deploy-cloudflare-worker.yml`; you do not run commands on your computer.

### A. Create the Cloudflare resources in the dashboard

1. In Cloudflare, create a D1 database named `aroman-backend-db`. Copy its database ID.
2. Create two Queues named `aroman-jobs` and `aroman-jobs-dlq`.
3. Open **Workers & Pages → aroman → Settings → Variables and Secrets**. Add these as **Secret** values: `AROMAN_BACKEND_TOKEN` and `PROVIDER_ENCRYPTION_KEY`. Use a password manager to generate each as 64 random hexadecimal characters (`0-9`, `a-f`). `PROVIDER_ENCRYPTION_KEY` protects provider keys plus workspace and job content in D1; losing it makes that encrypted data unrecoverable. Never add these values to GitHub source code or frontend variables.

If the Worker is not present in the dashboard yet, first deploy it once through the existing Cloudflare flow or create the Worker named `aroman`, then add the secrets. The user already has a Worker at the intended URL, so it should be available there.

### B. Give GitHub permission to deploy

1. In Cloudflare, open **My Profile → API Tokens → Create Token → Custom token**. Give it these account permissions: **Workers Scripts: Edit**, **D1: Edit**, **Queues: Edit**, and **Account Settings: Read**. Create the token and copy it once.
2. In GitHub, open this repository's **Settings → Secrets and variables → Actions**.
3. Add a repository **secret** named `CLOUDFLARE_API_TOKEN` and paste the token.
4. Add repository **variables** named `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_D1_DATABASE_ID`. Find the account ID in Cloudflare's account overview and use the D1 database ID copied in step A.
5. Add the MiaRouter API key as a repository **secret** named `My_API`.

The deployment workflow transfers `My_API` directly into the Cloudflare Worker as `MIAROUTER_API_KEY` using Wrangler's secret API. It is never put in the frontend bundle or printed in logs. Aroman's background agent jobs already read `MIAROUTER_API_KEY` from the Worker environment. Updating `My_API` and rerunning the deployment updates the Worker secret. This server-side key is for background agent jobs; browser-direct provider calls still use the key saved in the Aroman Providers view.

All credentials stay in GitHub Actions Secrets or Cloudflare Worker Secrets; never put them in source files or the website.

### C. Start automatic deployment

Merge this workflow and configuration to `main` (or use **Actions → Deploy Aroman to Cloudflare Worker → Run workflow**). In GitHub, open **Actions** and watch **Deploy Aroman to Cloudflare Worker**. When it finishes successfully, it will update `https://aroman.altiora-ir.workers.dev` to serve both the frontend and API.

Open the site and go to **Settings → Personal account & workspace**. When served from this combined Worker, the app detects the colocated `/health` endpoint and fills in its own origin as the backend URL automatically (including on a custom domain). It then creates a private anonymous workspace and syncs it to D1 without signup. If the frontend is hosted separately, set **Backend URL** to the Worker URL and add that frontend's exact origin to `CORS_ORIGINS` in `wrangler.toml`. Create an account only when you want cross-device sync. The Worker always allows its own same-origin requests; `CORS_ORIGINS` controls only additional cross-origin frontend origins.

If the Action fails, open that run in GitHub **Actions** and read the first red step. The most common causes are a missing GitHub variable/secret, a wrong D1 ID, or a missing queue. No terminal is needed to correct those values; edit them in GitHub or Cloudflare dashboard and re-run the workflow.

## Optional terminal setup

The commands below are an alternative for people who prefer deploying manually. They are not needed when the GitHub Actions setup above is complete.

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

Provider endpoints in Cloudflare use exact-host allowlisting. `wrangler.toml` ships with the built-in provider domains only; when a user configures a different provider, add its exact DNS hostname to `PROVIDER_HOST_ALLOWLIST` and redeploy. No wildcard entries are supported. This limits arbitrary egress but does not provide DNS pinning; for higher-assurance egress, route provider requests through a network-controlled proxy.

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

Keep a secure backup of `PROVIDER_ENCRYPTION_KEY`; losing it makes encrypted provider keys, workspaces, prompts, and results in D1 unrecoverable. `AROMAN_BACKEND_TOKEN` is an operator secret, not an end-user login token, and must never go in the browser.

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

No account is required for ordinary use: the app creates a backend workspace keyed by a random browser-held capability token, migrates the existing browser workspace when the backend workspace is empty, then syncs with version checks and conflict protection. The backend stores only the token hash and encrypted snapshot. Clearing browser storage loses access to that anonymous workspace; create an account when you need cross-device sync or recovery. Since the app and API are on the same origin, no URL entry is needed. Provider keys stay browser-local unless the user explicitly uploads them to or imports them from **Settings → Personal account & workspace → encrypted account vault**.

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
