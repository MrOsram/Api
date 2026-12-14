import type { ToolAvailability } from "./registry";

/**
 * Tool & capability taxonomy — twelve families.
 *
 * This is a *catalog of what the ecosystem can reach*, not a claim that it is
 * reachable now. Only entries marked `connected` have a working path in the
 * browser build. Everything else names the connection it would need, because the
 * alternative — a green badge over a tool that returns invented data — is worse
 * than an honest gap.
 */

export type FamilyId = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K" | "L";

export interface Family {
  id: FamilyId;
  key: string;
  title: string;
  /** Why the family exists, in one line. */
  purpose: string;
  /** What this browser-only build can actually do inside the family. */
  localCapability: string;
}

export const FAMILIES: Family[] = [
  { id: "A", key: "agents", title: "Agent frameworks & runtimes", purpose: "Orchestrate multi-agent work", localCapability: "one built-in TypeScript runtime (graph + supervisor) — no external orchestrator" },
  { id: "B", key: "protocol", title: "Protocol & integration", purpose: "Describe, validate and connect tools", localCapability: "JSON-schema tool defs, Zod validation, OpenAPI/REST import, MCP client over user-provided endpoint" },
  { id: "C", key: "browser", title: "Browser automation", purpose: "Read and operate web pages", localCapability: "page read + extraction in-app; DOM interaction only in the active tab with explicit approval; no headless chromium in-browser" },
  { id: "D", key: "search", title: "Search & research", purpose: "Find, extract and crawl", localCapability: "search/extract/crawl/map are four separate capabilities; each needs its own provider key and CORS allowance" },
  { id: "E", key: "code", title: "Coding & repo", purpose: "Read, edit and run code", localCapability: "GitHub REST + GraphQL read/write via token, Monaco/CodeMirror editors, xterm-style logs; no local sandboxed VM" },
  { id: "F", key: "docs", title: "Files & documents", purpose: "Parse and generate files locally", localCapability: "PDF/DOCX/XLSX/CSV/OCR/PPTX/ZIP all run in-browser or not at all" },
  { id: "G", key: "memory", title: "Memory & retrieval", purpose: "Remember and search local knowledge", localCapability: "IndexedDB + optional OPFS + in-browser embeddings and lexical indexes" },
  { id: "H", key: "ui", title: "UI & visualisation", purpose: "Show work rather than describe it", localCapability: "graph canvas, charts, virtual lists, syntax highlighting" },
  { id: "I", key: "eval", title: "Testing & observability", purpose: "Prove the system works", localCapability: "local call logs, eval sets, selection scoring; dev-time tests stay in CI, runtime traces stay in the browser" },
  { id: "J", key: "security", title: "Security", purpose: "Keep data and users safe", localCapability: "schema validation, HTML sanitising, Web Crypto vault, prompt-injection heuristics" },
  { id: "K", key: "media", title: "Media providers", purpose: "Generate and transcribe media", localCapability: "reported as supported only when a provider AND a model are connected" },
  { id: "L", key: "workflow", title: "Workflow automation", purpose: "Long-running, scheduled chains", localCapability: "optional, never required: an n8n/Temporal endpoint can be attached, but every built-in flow runs without one" },
];

export interface CapabilityEntry {
  id: string;
  family: FamilyId;
  /** What the user gets. */
  label: string;
  /** Third-party project this capability comes from, if any. */
  source?: string;
  status: ToolAvailability;
  /** What is needed to move it to `available`. Named in the UI, never hidden. */
  requires?: string;
  /** Deliberately not installed: a note on why. */
  deferred?: string;
  spec?: string;
}

export const CAPABILITIES_CATALOG: CapabilityEntry[] = [
  // A — runtimes
  { id: "runtime.custom", family: "A", label: "Built-in TS agent runtime", status: "native", spec: "custom" },
  { id: "runtime.graph", family: "A", label: "Graph engine (sequential/parallel/conditional)", status: "native", spec: "custom" },
  { id: "runtime.vercel-ai-sdk", family: "A", label: "Vercel AI SDK provider abstraction", status: "native", spec: "ai" },
  { id: "runtime.langgraph", family: "A", label: "LangGraph", status: "network-limited", requires: "a server-side process; deliberately not added", deferred: "second orchestrator" },
  { id: "runtime.crewai", family: "A", label: "CrewAI", status: "network-limited", requires: "Python runtime", deferred: "second orchestrator" },
  { id: "runtime.agno", family: "A", label: "Agno / Ag2 / LlamaIndex", status: "network-limited", requires: "server runtime", deferred: "second orchestrator" },

  // B — protocol
  { id: "proto.mcp", family: "B", label: "MCP client", status: "network-limited", requires: "MCP server URL + CORS allowance on that server" },
  { id: "proto.zod", family: "B", label: "Zod argument validation", status: "native", spec: "zod" },
  { id: "proto.jsonschema", family: "B", label: "JSON Schema tool definitions", status: "native", spec: "custom" },
  { id: "proto.openapi", family: "B", label: "OpenAPI → tools", status: "native", spec: "custom" },
  { id: "proto.rest", family: "B", label: "Custom REST tool", status: "network-limited", requires: "endpoint that sends CORS headers", spec: "custom" },
  { id: "proto.js", family: "B", label: "Custom JS tool", status: "unavailable", requires: "not offered: dynamic code execution is a security boundary we keep closed", deferred: "sandbox required" },

  // C — browser
  { id: "browser.read", family: "C", label: "Page read & extraction", status: "native", spec: "custom" },
  { id: "browser.interact", family: "C", label: "DOM interaction", status: "network-limited", requires: "content script in the active tab (extension), not available in a plain tab" },
  { id: "browser.playwright", family: "C", label: "Playwright", status: "network-limited", requires: "Node process with a browser binary; not a browser feature" },
  { id: "browser.puppeteer", family: "C", label: "Puppeteer", status: "network-limited", requires: "Node process with a browser binary" },
  { id: "browser.chrome-ext", family: "C", label: "Chrome Extension APIs", status: "network-limited", requires: "installed extension; this site cannot call chrome.* APIs" },
  { id: "browser.use", family: "C", label: "Browser Use", status: "network-limited", requires: "Python service" },

  // D — search & research
  { id: "search.tavily", family: "D", label: "Tavily search", status: "native", requires: "API key (CORS-allowed)", spec: "tavily" },
  { id: "search.exa", family: "D", label: "Exa search", status: "native", requires: "API key", spec: "exa" },
  { id: "search.brave", family: "D", label: "Brave Search", status: "network-limited", requires: "key + server proxy (browser calls are blocked by CORS)" },
  { id: "search.serpapi", family: "D", label: "SerpAPI", status: "network-limited", requires: "key + server proxy" },
  { id: "search.extract", family: "D", label: "Extract one page", status: "native", spec: "custom" },
  { id: "search.crawl", family: "D", label: "Crawl a site (multi-page)", status: "native", requires: "Firecrawl key", spec: "firecrawl" },
  { id: "search.map", family: "D", label: "Map site structure", status: "native", requires: "Firecrawl key", spec: "firecrawl" },
  { id: "search.jina", family: "D", label: "Jina Reader", status: "network-limited", requires: "key + proxy" },
  { id: "search.semanticscholar", family: "D", label: "Semantic Scholar", status: "native", spec: "scholar" },
  { id: "search.crossref", family: "D", label: "Crossref", status: "native", spec: "crossref" },
  { id: "search.arxiv", family: "D", label: "arXiv", status: "native", spec: "arxiv" },

  // E — coding & repo
  { id: "repo.github-rest", family: "E", label: "GitHub REST", status: "native", spec: "github" },
  { id: "repo.github-graphql", family: "E", label: "GitHub GraphQL", status: "native", spec: "github" },
  { id: "repo.monaco", family: "E", label: "Monaco editor", status: "native", spec: "monaco" },
  { id: "repo.codemirror", family: "E", label: "CodeMirror", status: "unavailable", deferred: "Monaco already covers editing; two editors is dead weight" },
  { id: "repo.treesitter", family: "E", label: "Tree-sitter parsing", status: "network-limited", requires: "WASM grammar bundle (~1–3 MB per language) — loaded on demand" },
  { id: "repo.webcontainers", family: "E", label: "WebContainers / StackBlitz", status: "network-limited", requires: "cross-origin isolation headers this host does not send" },
  { id: "repo.e2b", family: "E", label: "E2B sandbox", status: "network-limited", requires: "API key + server proxy" },
  { id: "repo.daytona", family: "E", label: "Daytona workspace", status: "network-limited", requires: "API key + server proxy" },
  { id: "repo.xterm", family: "E", label: "Terminal view (xterm.js)", status: "native", spec: "custom" },

  // F — files
  { id: "docs.pdf", family: "F", label: "PDF text extraction", status: "native", spec: "local" },
  { id: "docs.docx", family: "F", label: "DOCX text extraction", status: "native", spec: "local" },
  { id: "docs.sheet", family: "F", label: "XLSX / CSV tables", status: "native", spec: "local" },
  { id: "docs.ocr", family: "F", label: "Image OCR", status: "network-limited", requires: "Tesseract.js language data (~10 MB, fetched on first use)" },
  { id: "docs.pptx", family: "F", label: "PPTX generation", status: "native", spec: "local" },
  { id: "docs.zip", family: "F", label: "ZIP read/write", status: "native", spec: "local" },

  // G — memory
  { id: "memory.idb", family: "G", label: "IndexedDB store", status: "native", spec: "custom" },
  { id: "memory.opfs", family: "G", label: "Origin Private File System", status: "network-limited", requires: "OPFS support (Chromium/Safari; absent in Firefox)" },
  { id: "memory.embeddings", family: "G", label: "In-browser embeddings", status: "network-limited", requires: "Transformers.js model download (tens of MB)" },
  { id: "memory.orama", family: "G", label: "Lexical index", status: "native", spec: "custom" },
  { id: "memory.minisearch", family: "G", label: "MiniSearch", status: "unavailable", deferred: "one lexical index is enough; chosen implementation is in-repo" },
  { id: "memory.flexsearch", family: "G", label: "FlexSearch", status: "unavailable", deferred: "duplicate of the lexical index" },

  // H — UI
  { id: "ui.flow", family: "H", label: "Graph canvas", status: "native", spec: "custom" },
  { id: "ui.elk", family: "H", label: "ELK layout", status: "unavailable", deferred: "own layered layout is smaller and sufficient" },
  { id: "ui.dagre", family: "H", label: "Dagre layout", status: "unavailable", deferred: "duplicate of layout" },
  { id: "ui.shiki", family: "H", label: "Syntax highlighting", status: "native", spec: "custom" },
  { id: "ui.recharts", family: "H", label: "Charts", status: "native", spec: "custom" },
  { id: "ui.virtual", family: "H", label: "Virtualised lists", status: "native", spec: "custom" },

  // I — testing & observability
  { id: "eval.vitest", family: "I", label: "Vitest + Playwright", status: "native", spec: "dev" },
  { id: "eval.logs", family: "I", label: "Local call & trace log", status: "native", spec: "custom" },
  { id: "eval.sets", family: "I", label: "Eval sets & selection scoring", status: "native", spec: "custom" },
  { id: "eval.langfuse", family: "I", label: "Langfuse", status: "network-limited", requires: "self-hosted or cloud endpoint", deferred: "traces stay local by default" },
  { id: "eval.promptfoo", family: "I", label: "Promptfoo", status: "network-limited", requires: "CLI in CI" },
  { id: "eval.deepeval", family: "I", label: "DeepEval", status: "network-limited", requires: "Python in CI" },
  { id: "eval.ragas", family: "I", label: "Ragas", status: "network-limited", requires: "Python in CI" },
  { id: "eval.otel", family: "I", label: "OpenTelemetry", status: "network-limited", requires: "collector endpoint" },

  // J — security
  { id: "sec.dompurify", family: "J", label: "HTML sanitising", status: "native", spec: "custom" },
  { id: "sec.crypto", family: "J", label: "Web Crypto vault", status: "native", spec: "custom" },
  { id: "sec.csp", family: "J", label: "CSP / origin checks", status: "native", spec: "custom" },
  { id: "sec.injection", family: "J", label: "Prompt-injection detection", status: "native", spec: "custom" },

  // K — media
  { id: "media.fal", family: "K", label: "fal.ai images", status: "native", requires: "fal key + image model", spec: "fal" },
  { id: "media.replicate", family: "K", label: "Replicate", status: "network-limited", requires: "key + server proxy" },
  { id: "media.stability", family: "K", label: "Stability AI", status: "native", requires: "key", spec: "stability" },
  { id: "media.runway", family: "K", label: "Runway video", status: "network-limited", requires: "key + proxy" },
  { id: "media.luma", family: "K", label: "Luma video", status: "network-limited", requires: "key + proxy" },
  { id: "media.elevenlabs", family: "K", label: "ElevenLabs speech", status: "network-limited", requires: "key + proxy (no CORS from browser)" },
  { id: "media.whisper", family: "K", label: "Speech-to-text", status: "native", requires: "provider that exposes transcription", spec: "openai" },
  { id: "media.ffmpeg", family: "K", label: "FFmpeg.wasm", status: "network-limited", requires: "~30 MB wasm core + SharedArrayBuffer" },

  // L — workflow automation (optional by design)
  { id: "wf.n8n", family: "L", label: "n8n", status: "network-limited", requires: "self-hosted endpoint + CORS", deferred: "optional backend — never required" },
  { id: "wf.temporal", family: "L", label: "Temporal", status: "network-limited", requires: "cluster + worker", deferred: "optional backend — never required" },
  { id: "wf.trigger", family: "L", label: "Trigger.dev", status: "network-limited", requires: "service", deferred: "optional backend — never required" },
  { id: "wf.inngest", family: "L", label: "Inngest", status: "network-limited", requires: "service", deferred: "optional backend — never required" },
  { id: "wf.pipedream", family: "L", label: "Pipedream", status: "network-limited", requires: "service", deferred: "optional backend — never required" },
];

export const byFamily = (f: FamilyId) => CAPABILITIES_CATALOG.filter((c) => c.family === f);

/** Honest summary per family: never "supported" when nothing is connected. */
export function familyStatus(f: FamilyId, connected: (id: string) => boolean): { available: number; total: number; connected: number; label: "live" | "key-required" | "unavailable" } {
  const rows = byFamily(f);
  const available = rows.filter((r) => r.status === "native").length;
  const conn = rows.filter((r) => r.status === "native" && !!r.requires && connected(r.id)).length;
  const label = conn > 0 ? "live" : available > 0 ? "key-required" : "unavailable";
  return { available, total: rows.length, connected: conn, label };
}
