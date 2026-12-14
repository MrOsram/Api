import { estimateTokens, IMAGE_TOKENS } from "./tokens";

export interface CtxMsg { role: "user" | "assistant"; content: string; images?: string[] }
export interface BuiltContext {
  messages: CtxMsg[]; summaryText: string; droppedCount: number; retrieved: number; tokens: number; dedupedCount: number; summarizedUpTo: number;
}

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h); };
const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? []));
export const msgTokens = (m: CtxMsg) => estimateTokens(m.content) + (m.images?.length ?? 0) * IMAGE_TOKENS + 4;

/** Short extractive digest of messages (zero-cost, deterministic). */
export function extractiveSummary(msgs: CtxMsg[], maxCharsPerMsg = 220): string {
  return msgs.map((m) => {
    const first = m.content.replace(/```[\s\S]*?```/g, "[code]").replace(/\s+/g, " ").trim();
    const cut = first.length > maxCharsPerMsg ? first.slice(0, maxCharsPerMsg).replace(/\s+\S*$/, "") + "…" : first;
    return `${m.role === "user" ? "User" : "Assistant"}: ${cut}`;
  }).join("\n");
}

/** Hierarchical compaction: when a summary grows too large, the oldest lines are merged into one terse header line. */
export function compactSummary(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  const lines = text.split("\n").filter(Boolean);
  const keep: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = estimateTokens(lines[i]);
    if (used + t > maxTokens * 0.85) break;
    keep.unshift(lines[i]); used += t;
  }
  const older = lines.slice(0, lines.length - keep.length);
  const topics = [...new Set(older.flatMap((l) => [...(l.toLowerCase().match(/[\p{L}\p{N}_]{5,}/gu) ?? [])]))].slice(0, 25).join(", ");
  return `[Older turns compacted: ${older.length} lines. Topics: ${topics}]\n` + keep.join("\n");
}

export interface BuildOpts {
  messages: CtxMsg[]; budget: number; query?: string; priorSummary?: { text: string; upTo: number }; summaryMaxTokens?: number;
}
export function buildContext(o: BuildOpts): BuiltContext {
  // 1. duplicate removal (identical consecutive or repeated assistant/user turns)
  const seen = new Set<string>();
  let deduped = 0;
  const msgs = o.messages.filter((m, i) => {
    if (!m.content.trim() && !m.images?.length) return false;
    if (i === o.messages.length - 1) return true;
    const h = m.role + hash(m.content);
    if (seen.has(h) && m.content.length > 40) { deduped++; return false; }
    seen.add(h);
    return true;
  });
  // 2. sliding window from the end
  let used = 0, start = msgs.length;
  const budget = Math.max(500, o.budget);
  for (let i = msgs.length - 1; i >= 0; i--) {
    const t = msgsTok(msgs[i]);
    if (used + t > budget * 0.8 && i < msgs.length - 1) break;
    used += t; start = i;
  }
  const kept = msgs.slice(start);
  const dropped = msgs.slice(0, start);
  let summaryText = "", retrieved = 0, extra = "";
  if (dropped.length) {
    const covered = Math.min(o.priorSummary?.upTo ?? 0, dropped.length);
    const fresh = dropped.slice(covered);
    summaryText = [o.priorSummary?.text ?? "", fresh.length ? extractiveSummary(fresh) : ""].filter(Boolean).join("\n");
    summaryText = compactSummary(summaryText, o.summaryMaxTokens ?? Math.min(8000, Math.max(300, Math.floor(budget * 0.15))));
    // 3. relevance-based retrieval from dropped history
    if (o.query) {
      const q = words(o.query);
      const scored = dropped.map((m, i) => ({ m, i, s: [...words(m.content)].filter((w) => q.has(w)).length })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 3);
      retrieved = scored.length;
      extra = scored.sort((a, b) => a.i - b.i).map((x) => `(${x.m.role}) ${x.m.content.slice(0, 500)}`).join("\n---\n");
    }
  }
  const out: CtxMsg[] = [];
  if (summaryText || extra) {
    out.push({ role: "user", content: `[Context memo — earlier conversation, condensed; recoverable on request]\n${summaryText}${extra ? `\n\n[Relevant earlier excerpts]\n${extra}` : ""}` });
    out.push({ role: "assistant", content: "Understood. I will use this memo as background context." });
  }
  out.push(...kept);
  return { messages: out, summaryText, droppedCount: dropped.length, retrieved, tokens: out.reduce((a, m) => a + msgsTok(m), 0), dedupedCount: deduped, summarizedUpTo: dropped.length };
}
const msgsTok = msgTokens;

/** Remove repeated blocks across attachment/context texts. */
export function dedupeBlocks(blocks: string[]): string[] {
  const seen = new Set<string>();
  return blocks.filter((b) => { const h = hash(b.trim()); if (seen.has(h)) return false; seen.add(h); return true; });
}

/** Keep head and tail of a long text within a token cap. */
export function clipText(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  const chars = Math.floor(maxTokens * 3.2);
  return text.slice(0, Math.floor(chars * 0.65)) + `\n…[clipped ${text.length - chars} chars]…\n` + text.slice(-Math.floor(chars * 0.3));
}
