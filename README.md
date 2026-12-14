# Multi-Agent Workspaces

Two complete, local-first, browser-only multi-agent AI consoles, extracted from
their source archives and shipped behind a single **launcher** that lets you pick
which one to open.

```
/                launcher  — choose Nexus or Astra (EN / FA)
/nexus/          Nexus     — dark, dense, chat-first workspace
/astra/          Astra     — vellum/ink "control console" with an instrument strip
```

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
| `launcher/` | Dependency-free landing page: two cards, one per workspace, with an EN/FA switch |
| `apps/nexus/` | Nexus — 20+ providers, Agent Studio, graph orchestrator, token budgeting, research, media, repo index |
| `apps/astra/` | Astra Workbench — instrument strip (live tokens/cost/health), graph canvas, ops console, settings |
| `scripts/build-site.mjs` | Builds `site/` = launcher + `/nexus/` + `/astra/` + a `404.html` redirect |
| `.github/workflows/deploy-pages.yml` | Typecheck → test → build → deploy to GitHub Pages on every push to `main` |

## Develop

```bash
npm --prefix launcher   install
npm --prefix apps/nexus install
npm --prefix apps/astra install

npm run dev:launcher     # http://localhost:5173  (links point at /nexus, /astra)
npm run dev:nexus        # Nexus alone
npm run dev:astra        # Astra alone
```

The dev servers are independent; to preview the *whole* site the way Pages serves
it, build it and serve the folder:

```bash
npm run build            # writes ./site
npx serve site -l 4173
```

## Using it

Speed is part of the design, not an afterthought. Both apps share the same patterns:

| | Nexus | Astra |
|---|---|---|
| Command palette | **Ctrl/⌘ K** or `/` or the search field | **Ctrl/⌘ K** or `?` |
| New chat | **Ctrl ⇧ O** | **Ctrl/⌘ ↵** |
| Toggle sidebar | **Ctrl B** | drawer on phones, rail on desktop |
| Undo a delete | **Ctrl Z** (whole item, via toast) | **Ctrl Z** (graph edits) |
| Failed reply | inline *Retry · Copy · Check providers* | inline *Retry · Diagnose · Copy* |

**No blocking dialogs.** Deleting a conversation applies immediately and offers an
**Undo** in the toast (and on Ctrl+Z), instead of stopping you with a `confirm()`.
**Nothing fails silently.** Unknown slash commands, a bad `/model`, a missing key or
a bad token count all report what went wrong and what to type instead.
**You can see it saved.** Astra's ticker and Nexus's status show a `LOCAL → SAVED`
pulse whenever IndexedDB is written.

## Test

```bash
npm --prefix apps/nexus run test        # 56 unit, mocked e2e, UX and resilience tests
npm --prefix apps/nexus run test:phone  # 10 phone-layout, UX and Persian tests (375 × 812), both apps
npm --prefix apps/nexus run i18n:check  # fails if any UI string lacks Persian copy
npm --prefix apps/astra run i18n:check  # same check for the Astra console
```

`i18n:check` is part of the Pages workflow, so a new English string without a
Persian translation fails the build instead of shipping as a residue of English.

`test:phone` stages `apps/astra/src` inside the Nexus project for the duration of
the run so both apps share one React instance, then removes the copy. The suite
proves that:

* every Nexus view renders at 375 × 812, the phone top bar opens the drawer, the
  backdrop dismisses it, and a new chat docks the composer;
* Astra exposes a six-tab bottom nav in the right DOM order, each tab renders, and
  the mobile bar opens and closes the context sheet;
* **Ctrl+K opens a working command palette** that lists views, sessions, agents and
  actions (also verified with a Persian/RTL query);
* a toast renders with an **Undo** button that actually restores the deleted item.

## Failure paths

A static, local-first app has no server to fall back on, so both consoles own
their failure states:

* **A render error can't blank the page.** Nexus and Astra wrap the workspace in an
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

Both apps are phone-first, not phone-tolerated:

* **Astra** gained a real mobile shell — a slim top bar (context sheet, instrument
  sheet, settings) and a six-tab bottom nav; the context column becomes a
  full-width drawer; the graph canvas pans by dragging and zooms by pinching, with
  a Canvas / Inspector switcher; the providers and agents tables scroll inside
  their own container; modals are bottom-anchored sheets.
* **Nexus** already had a drawer-based layout; it now adds pinch-zoom to the graph,
  a full-width toolbar, bottom-sheet modals, larger icon buttons on touch, and
  16px form controls so iOS Safari never zooms a focused field.
* Both respect `env(safe-area-inset-*)` for notches and use `100dvh` so browser
  chrome can't clip the composer.

## Notes & limitations

* Providers must allow browser calls (CORS). A blocked provider reports a
  network/CORS error — there is intentionally no proxy.
* Seed prices/capabilities come from public docs and may drift; use "Fetch models"
  and edit per model in Providers.
* Tests use mocked APIs; they do not prove connectivity to a real provider.
* The two source archives are ignored (`*.zip`) and the original copies in the zip
  are not kept in Git — `apps/nexus` and `apps/astra` are the extracted sources.
