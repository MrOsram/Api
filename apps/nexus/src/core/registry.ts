import type { TraceEvent } from "./types";

/**
 * Extra domain types that arrived with the Astra → Aroman merge.
 *
 * Astra kept a per-message execution trace in memory, a tool registry with a
 * declared availability per tool, and a persisted "saved" indicator. These are
 * the same shapes, retyped against Aroman's `TraceEvent`/`Agent`, so the merged
 * console stores them with everything else in IndexedDB.
 */
export type ToolAvailability = "native" | "provider" | "network-limited" | "unavailable";

/** One row of the tool registry: what runs, whether it can run here, why not. */
export interface ToolManifestEntry {
  /** id of the built-in tool (`web_search`) or `custom:<id>` for an HTTP tool */
  id: string;
  name: string;
  category: string;
  description: string;
  readOnly: boolean;
  sensitive: boolean;
  availability: ToolAvailability;
  /** why the tool cannot run in a browser, in plain language — never a fake */
  availabilityNote: string;
  /** JSON-serialisable parameter description shown in the manifest */
  schema: string;
}

export type { TraceEvent };
