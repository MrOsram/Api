# Aroman

A full-stack, browser-first multi-agent AI workspace: a React frontend paired with account, workspace-sync, encrypted provider-key, and jobs APIs. Complex chat requests can automatically generate and save specialized agent teams for reuse.

```
/                Aroman — dark, dense, chat-first console with instruments
```

Astra Workbench used to ship beside Aroman as a second app. Its distinguishing
features were ported into Aroman (see [What Astra added](#what-astra-added--and-where-it-lives-now))
and the app was removed, so there is one workspace to maintain instead of two.

The production path is a **single full-stack deployment**. For a managed edge
stack, deploy the frontend and backend together on Cloudflare Workers; see
[`apps/nexus/backend/cloudflare/README.md`](apps/nexus/backend/cloudflare/README.md)
for Worker, D1, Queues, secrets, and deploy steps. For a self-hosted Docker
installation, the repository also provides Caddy + Nginx + Node in one
same-origin deployment; see [`apps/nexus/backend/README.md`](apps/nexus/backend/README.md).
The app syncs workspace collections and settings after sign-in; provider keys
can be explicitly encrypted into the account vault. The React UI and orchestration
run in the browser, while account services and background jobs run in the API.
FFmpeg/Whisper media tools require a separate host.

GitHub Pages remains available as a **static demo** and does not provide the
full-stack account and workspace services.

The site has **no landing/banner page**: the root URL opens the workspace
directly (EN / FA switch lives in the sidebar).

---

## What's here

| Path | What it is |
|---|---|
| `apps/nexus/` | Aroman — 20+ providers, Agent Studio, graph orchestrator, token budgeting, research, media, repo index, connections, instrument strip |
| `scripts/build-site.mjs` | Builds `site/` = Aroman at the root + a `404.html` redirect |
| `.github/workflows/deploy-pages.yml` | Typecheck → test → build → deploy to GitHub Pages on every push to `main` |

## Develop

```bash
npm --prefix apps/nexus install

npm run dev:nexus        # the workspace itself
```

To preview the *whole* site the way Pages serves it, build it and serve the
folder:

```bash
npm run build            # writes ./site
node scripts/preview.mjs   # no-store preview on http://localhost:4173
```

## Connecting GitHub without a backend

**Connections** (sidebar, or `Ctrl K` → *Connect GitHub*) is the account surface the
Repository view used to lack. One click opens GitHub's fine-grained token form
**pre-filled** with the name, a 90-day expiry and exactly the permissions Aroman
uses (`contents: read`, optionally `+ pull_requests: write`). The pasted token is
verified against `api.github.com` before it is stored, recorded per project
(account, token kind, scopes, live rate limit, proven repository access), and can
be re-checked or revoked in place. Every write still goes through the approval
gate.

What is deliberately *not* offered is a “Sign in with GitHub” button that cannot
work: GitHub's OAuth endpoints send no CORS headers, so the code exchange needs a
server and a client secret — both of which this app does not have, on purpose. The
dialog explains that, links the OAuth app page, and lists GitLab, Bitbucket,
Notion, Slack, Linear and Vercel as **needs relay** with the measured reason,
instead of hiding them or shipping a button that fails halfway.

## Using it

Speed is part of the design, not an afterthought:

| | Aroman |
|---|---|
| Command palette | **Ctrl/⌘ K** or `/` or the search field |
| New chat | **Ctrl ⇧ O** |
| Toggle sidebar / panel | **Ctrl B** / **Ctrl E** |
| Undo a delete | **Ctrl Z** (whole item, via toast; graph edits have their own history) |
| Failed reply | inline *Retry · Copy · Check providers · Diagnose* |

**No blocking dialogs.** Deleting a conversation applies immediately and offers an
**Undo** in the toast (and on Ctrl+Z), instead of stopping you with a `confirm()`.
**Nothing fails silently.** Unknown slash commands, a bad `/model`, a missing key or
a bad token count all report what went wrong and what to type instead.
**You can see it saved.** The instrument strip at the bottom of every view shows
`LOCAL → SAVING → SAVED` (with a timestamp) matching each IndexedDB write, and
clicking it flushes the queue immediately.

## Test

```bash
npm --prefix apps/nexus run test        # 241 tests across unit, implementation, mocked e2e, phone, UX and resilience suites
npm --prefix apps/nexus run i18n:check  # fails if any UI string lacks Persian copy
```

`i18n:check` is part of the Pages workflow, so a new English string without a
Persian translation fails the build instead of shipping as a residue of English.

The suite proves that:

* every view renders at 375 × 812, the phone top bar opens the drawer, the
  backdrop dismisses it, and a new chat docks the composer;
* **Ctrl+K opens a working command palette** that lists views, sessions, agents and
  actions (also verified with a Persian/RTL query);
* a toast renders with an **Undo** button that actually restores the deleted item;
* the instruments report real numbers (an injected usage record shows up as cost
  and live-provider counts), the execution trace of a stored reply is rendered,
  and the tool registry never claims a capability the page does not have;
* a render error shows the localized fallback, and a blocked database surfaces a
  recovery screen instead of a permanent splash.

## Tool & skills ecosystem

Four views behind the sidebar: **Skills library**, **Tools**, **Tool catalog**,
**Routing**, **Evaluation**. Each one is the working engine's own surface — the
routing tester runs the same classifier and ranker the runtime uses, so what it
shows is the decision, not a drawing of one.

**Twelve tool families** (`core/catalog.ts`). Every capability row states where it
runs: `built in` (local code, needs nothing), `needs a key` (native path plus a
provider key), `network-limited` (a server, an extension, or CORS stands in the
way — with the reason), or `not installed` (deliberately left out: second
orchestrators, duplicate editors and duplicate search indexes). A family is only
counted `live` when something in it is actually connected, so a fresh install
honestly reads `0 connected`. Workflow automation (n8n, Temporal, Trigger.dev,
Inngest, Pipedream) is listed and never required: every built-in flow runs without
a backend.

**SKILL.md skills** (`core/skills.ts`) are parsed with their front matter —
category, triggers, required/optional tools, dependencies, compatibility, risk,
`context-cost` — plus `references/` files and executable steps. Disclosure is four
levels and only level 1 is always present: discovery rows (~60 tokens per skill) →
activation for the skills that match (~260) → one reference file on request (~700)
→ executable steps, inert until approved. Import inspects before it installs:
`child_process`-style dependencies are blockers, network/storage/credential
patterns are warnings, dependencies are resolved for order and cycles, and the
install button stays disabled until you tick that you have read it. An imported
skill lands **disabled**; nothing in a skill ever grants a tool or a permission.

**Selection** (`core/selection.ts`) runs seven stages: classify (deterministic
patterns, no extra model call) → capability match with hard constraints before
ranking → skill retrieval → ranking by editable weights (suitability 30 / quality
20 / reliability 15 / cost 15 / latency 10 / privacy 10, under four policies:
economy, balanced, quality, private) → a compact plan that goes to the execution
timeline and never into the prompt → execution → verification. **Zero tools is a
first-class outcome**: "what does CRDT stand for" selects nothing and says so.

The **ten rules** (`core/rules.ts`) are code, not prompt text — a rule in a prompt
is a suggestion. They suppress a tool when model knowledge suffices, skip search
without freshness, prefer one page over a crawl and one file over a repo, keep one
agent unless the work is independent, prefer the cheapest sufficient model, reuse
a valid result, and force confirmation on anything irreversible.

**Permissions** (`core/permissions.ts`) are thirteen capabilities — tool discovery
and execution, file read/write, browser read/interact, repo read/write, search,
media, delegation, external API, local storage — each `auto`, `ask` or `deny`, with
four presets. They are checked in the runtime before a tool runs, and delegation
computes the child's rights as the intersection of parent and child, so an agent
can never gain permission by handing work to another agent.

**Verification** (`core/verify.ts`) refuses to treat a 200 as success: a failed tool
call, an evidence-based answer with no citation, a media call with no artifact, or
figures that appear nowhere in the tool output all produce a visible verdict on the
message — `50%` and a list of what failed, rather than a green check.

**Arguments** are validated with Zod (`core/schema.ts`) before a tool sees them, so
a bad call comes back as a correctable "argument `query` expected…" instead of a
crash, and reads inside one run are deduplicated.

**Evaluation** (`core/metrics.ts`, **Evaluation** view) is local-only: calls,
successes, failures, denials and average duration from your own log; auto-flags for
unused, unreliable, noisy, expensive and duplicate tools, each with the action to
take; and labelled selection cases scored for correct-tool rate and unnecessary
invocations. There is no telemetry — an empty install reports empty numbers.

What it will not do, on the same page: run a headless browser, spawn a local
process, or call an API that blocks cross-origin requests from a page. Those need a
server or a browser extension, and the catalog says so instead of offering a button
that fails.

## The installed library

The ecosystem is not a catalog of intentions: `core/toolImpls.ts` implements every
tool declared in `core/library.ts`, and `core/__tests__/tools.test.ts` runs the real
functions — a ZIP round-trip, a PDF whose cross-reference table is checked, a CSV
with quoted fields, DOM reads, SHA-256 against a known digest, a skill's steps
executed end to end.

| Family | Representative tools | Runs with |
|---|---|---|
| Browser | `browser_read_tab`, `browser_inspect`, `fetch_url`, `browser_extract` | this tab's DOM; CORS or the reader proxy for other sites |
| Search & research | `web_search`, `search_exa`, `firecrawl_scrape/crawl/map`, `crossref_search`, `semanticscholar_search`, `arxiv_search` | Tavily/Exa/Firecrawl keys; Crossref and Semantic Scholar need none |
| Code & repo | `repo_read_file`, `repo_search`, `repo_search_code`, `repo_commits`, `repo_compare`, `repo_create_branch`, `repo_write_file`, `repo_open_pr`, `gist_create`, `editor_insert` | GitHub token (write tools are sensitive and ask first) |
| Files & documents | `csv_query`, `read_zip`, `make_zip`, `make_document`, `make_slides`, `file_text` | nothing — ZIP, PDF and PPTX writers are in-repo |
| Memory | `memory_save`, `memory_search`, `memory_forget`, `file_store` | IndexedDB; OPFS where the browser has it |
| Media | `generate_image`, `generate_video`, `transcribe_audio`, `speak_text` | a connected image / video / STT / TTS model |
| Security | `scan_injection`, `sanitize_html`, `hash_secret` | Web Crypto, in-page |
| Agents | `list_agents`, `set_agent_tool`, `ask_agent` | local workspace state |
| Protocol | `http_call`, `openapi_import`, `mcp_list_tools`, `json_to_tool` | an endpoint that allows CORS |
| Workflow | `schedule_run`, `webhook_post` | local queue; a webhook only if you have one |
| UI & eval | `make_chart`, `highlight_code`, `tool_health`, `trace_last_run` | Canvas, local logs |

Twelve built-in skills ship installed (`core/library.ts`): repo triage, deep
research, code review, document writer, deck builder, data analyst, memory keeper,
security review, browser session, media director, API integrator, workflow builder.
They are the app's own guidance, so they arrive enabled and assigned like any other
skill — and their steps run through `core/skillRunner.ts`, which uses the same
permission gate and approval prompt as a normal tool call. **Run steps** executes
them and shows each step's status; **Preview plan** shows what would run.

What remains genuinely impossible in a page, and is still listed with its reason:
running shell commands on your machine, writing outside the browser sandbox, and
reading tabs other than this one.

## What Astra added — and where it lives now

Astra Workbench was a second, more instrumented console. Each thing it did better
was ported rather than dropped:

| Astra feature | Now in Aroman |
|---|---|
| Instrument strip: live tokens in/out/cached, cost, context pressure, provider health, keys in RAM, local persistence and cloud sync | `ui/InstrumentStrip.tsx`, a footer under every view; the cloud indicator opens account sync settings and shows conflict/offline states |
| `LOCAL → SAVED` write indicator | `saving`/`savedAt` in the store, fed by the real IndexedDB flush; click the chip to flush now |
| Per-message execution trace (route → model → tool → error) with timestamps | `Message.trace`, written by `state/chat.ts` and rendered by the *Execution trace* disclosure on every assistant reply — persisted, so it survives a reload |
| **Honest tool registry**: every tool declares `native` / `provider` / `network-limited` / `unavailable` | `toolRegistry()` + `UNAVAILABLE_TOOLS` in `core/tools.ts`, shown at the top of **Skills & Tools → Tools** with the reason each impossible tool is impossible |
| Inline *Diagnose* action on a failed reply | The error card now offers Retry · Copy · Check providers · **Diagnose**, which asks the model to explain the failure and the next step |
| Write-gated external actions (approve once / deny) | Already stronger in Aroman: `requestApproval` gates every sensitive tool, with the same "the requesting agent cannot approve itself" rule |

What did **not** come across: the vellum/paper theme, the second set of
Persian strings, and a duplicate graph canvas, since Aroman already had a full
graph editor with its own undo history.

## Failure paths

The frontend and API each own their failure states, so rendering, storage, or
network issues cannot silently blank the workspace:

* **A render error can't blank the page.** The workspace is wrapped in an
  error boundary with a localized fallback (`Something broke in this view`), the
  error message behind a *details* disclosure, and a reload button. The workspace
  in IndexedDB is untouched, so reloading loses nothing.
* **A blocked database is reported.** If IndexedDB refuses to open (private window,
  blocked site data), `boot()` surfaces the reason on a recovery screen with a
  retry action instead of sitting on `OPENING WORKSPACE…` forever.
* **Dialogs trap focus.** `Modal` moves focus inside, cycles Tab and Shift+Tab within
  the dialog, restores focus to the invoking control on close, and is labelled by
  its visible title (`aria-labelledby`).
* **Interrupted sessions recover.** A run left in `running`, or a message left
  `streaming` when the tab was killed, is marked cancelled/interrupted on the next
  boot rather than spinning forever.
* **Gateway outages are retried, then routed around.** 429, 500, 502, 503, 504 and
  529 responses before any text arrives are retried with bounded exponential
  backoff (honouring `Retry-After`), then the call fails over to the provider's
  **Fallback model** when one is configured and usable — plain chat, research and
  the automatic planner included, not only agents. When no Fallback model is set,
  **automatic provider fallback** (on by default, switchable in Settings → Token
  optimisation) tries up to two usable chat models from *other* configured
  providers — a gateway fault affects every model behind that provider, so it
  never retries a second model on the same one; providers marked failed are
  deprioritised. A final error keeps the provider's own message and its support
  **request id** (header, JSON field or `(request id: …)` in the body) and says
  what to do next, and provider failures mark that provider's status so the
  *FAILED* cell in the instrument strip reflects reality. The Node and Cloudflare
  job runners surface the same provider text and request id instead of a bare
  `Provider returned HTTP <status>.`, and no longer retry permanent 4xx answers
  (except 408/409/429).
* **Optional request flags are tolerated.** JSON output mode adds the literal
  lowercase word `json` to the prompt when it is missing (some gateways refuse
  `response_format: json_object` otherwise), and a request-shape refusal —
  including gateways that report it as HTTP 500 — is classified as
  `bad_request` (no provider-health flip, no useless retry/failover) and retried
  once without the optional flags (`response_format`, `reasoning_effort`,
  `stream_options`) so a model behind a stricter gateway still answers.
* **Seeded data is localized at render.** The default project is stored as
  `Personal` and translated on the way out, so a user who renames it keeps exactly
  what they typed.

## Mobile

Aroman is phone-first, not phone-tolerated:

* a drawer-based layout with a slim top bar: the sidebar and context panel become
  overlays, and the composer docks above the keyboard;
* pinch-zoom and drag-pan on the graph, a full-width toolbar, bottom-sheet modals,
  larger icon buttons on touch, and 16px form controls so iOS Safari never zooms a
  focused field;
* the instrument strip drops its secondary cells on phones and keeps cost,
  context pressure and the save dot, so it never competes with the composer;
* `env(safe-area-inset-*)` is respected and the shell uses `100dvh` so browser
  chrome can't clip the composer.

## Notes & limitations

* Providers must allow browser calls (CORS). When a configured backend is set
  up, a browser-blocked call falls back to the backend's narrow provider relay
  (`POST /v1/provider/chat` — allow-listed provider paths, HTTPS public hosts,
  bounded payload) so a blocked provider still answers; without a backend the
  provider reports the same network/CORS error as before.
* Seed prices/capabilities come from public docs and may drift; use "Fetch models"
  and edit per model in Providers.
* Tests use mocked APIs; they do not prove connectivity to a real provider.
* The source archives are ignored (`*.zip`) and the original copies in the zip are
  not kept in Git — `apps/nexus` is the extracted source.
* Astra Workbench was removed in this round; its features now live in Aroman, so
  existing `/astra/` bookmarks fall through to the `404.html` redirect. The old
  `/nexus/` path and the former landing page are gone too — the root URL is the
  workspace itself, and `404.html` bounces any stale deep link back to it.
* The tools are installed; what needs a key says which key. The catalog names
  frameworks that would be a *second* implementation of something already here
  (another orchestrator, a second editor) and does not add them — that is a build
  decision, not a user-facing limit, and every capability is reachable through a
  tool that exists.
* Tesseract.js, Transformers.js, FFmpeg.wasm and OPFS are listed as
  `network-limited` because their assets are multi-megabyte (or absent in some
  browsers) and must be fetched on first use; nothing downloads them at boot.
