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
npm --prefix apps/nexus run test        # 48 unit, mocked e2e and UX tests
npm --prefix apps/nexus run test:phone  # 7 phone-layout + UX tests (375 × 812), both apps
```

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
