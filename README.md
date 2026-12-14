# Nexus

One complete, local-first, browser-only multi-agent AI workspace.

```
/                landing page — opens the workspace (EN / FA)
/nexus/          Nexus — dark, dense, chat-first console with instruments
```

Astra Workbench used to ship beside Nexus as a second app. Its distinguishing
features were ported into Nexus (see [What Astra added](#what-astra-added--and-where-it-lives-now))
and the app was removed, so there is one workspace to maintain instead of two.

Live site: **https://mrosram.github.io/Api/**

Every build is a single self-contained `index.html` (assets inlined), so each app
also works when opened from disk, from a phone's home screen, or from any static
host. There is **no backend and no telemetry** — API keys live in your browser
(memory by default, optional AES-GCM vault) and requests go straight from the
browser to the providers you add.

---

## What's here

| Path | What it is |
|---|---|
| `launcher/` | Dependency-free landing page with an EN/FA switch |
| `apps/nexus/` | Nexus — 20+ providers, Agent Studio, graph orchestrator, token budgeting, research, media, repo index, connections, instrument strip |
| `scripts/build-site.mjs` | Builds `site/` = landing page + `/nexus/` + a `404.html` redirect |
| `.github/workflows/deploy-pages.yml` | Typecheck → test → build → deploy to GitHub Pages on every push to `main` |

## Develop

```bash
npm --prefix launcher   install
npm --prefix apps/nexus install

npm run dev:launcher     # http://localhost:5173  (links to /nexus)
npm run dev:nexus        # the workspace itself
```

The dev servers are independent; to preview the *whole* site the way Pages serves
it, build it and serve the folder:

```bash
npm run build            # writes ./site
npx serve site -l 4173
```

## Connecting GitHub without a backend

**Connections** (sidebar, or `Ctrl K` → *Connect GitHub*) is the account surface the
Repository view used to lack. One click opens GitHub's fine-grained token form
**pre-filled** with the name, a 90-day expiry and exactly the permissions Nexus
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

| | Nexus |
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
npm --prefix apps/nexus run test        # 60 unit, mocked e2e, phone, UX, resilience and merged-feature tests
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

## What Astra added — and where it lives now

Astra Workbench was a second, more instrumented console. Each thing it did better
was ported rather than dropped:

| Astra feature | Now in Nexus |
|---|---|
| Instrument strip: live tokens in/out/cached, cost, context pressure, provider health, keys in RAM, failed calls, clock | `ui/InstrumentStrip.tsx`, a footer under every view (`CTX` reads the active conversation, `PROVIDERS LIVE` counts enabled providers with a key in memory) |
| `LOCAL → SAVED` write indicator | `saving`/`savedAt` in the store, fed by the real IndexedDB flush; click the chip to flush now |
| Per-message execution trace (route → model → tool → error) with timestamps | `Message.trace`, written by `state/chat.ts` and rendered by the *Execution trace* disclosure on every assistant reply — persisted, so it survives a reload |
| **Honest tool registry**: every tool declares `native` / `provider` / `network-limited` / `unavailable` | `toolRegistry()` + `UNAVAILABLE_TOOLS` in `core/tools.ts`, shown at the top of **Skills & Tools → Tools** with the reason each impossible tool is impossible |
| Inline *Diagnose* action on a failed reply | The error card now offers Retry · Copy · Check providers · **Diagnose**, which asks the model to explain the failure and the next step |
| Write-gated external actions (approve once / deny) | Already stronger in Nexus: `requestApproval` gates every sensitive tool, with the same "the requesting agent cannot approve itself" rule |

What did **not** come across: the vellum/paper theme, the second set of
Persian strings, and a duplicate graph canvas, since Nexus already had a full
graph editor with its own undo history.

## Failure paths

A static, local-first app has no server to fall back on, so both consoles own
their failure states:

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
* **Seeded data is localized at render.** The default project is stored as
  `Personal` and translated on the way out, so a user who renames it keeps exactly
  what they typed.

## Mobile

Nexus is phone-first, not phone-tolerated:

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

* Providers must allow browser calls (CORS). A blocked provider reports a
  network/CORS error — there is intentionally no proxy.
* Seed prices/capabilities come from public docs and may drift; use "Fetch models"
  and edit per model in Providers.
* Tests use mocked APIs; they do not prove connectivity to a real provider.
* The source archives are ignored (`*.zip`) and the original copies in the zip are
  not kept in Git — `apps/nexus` is the extracted source.
* Astra Workbench was removed in this round; its features now live in Nexus, so
  existing `/astra/` bookmarks fall through to the `404.html` redirect.
