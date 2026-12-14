import type { RepoRef } from "./types";
import { getDoc, getAll, putMany } from "./storage";
import { IndexClient } from "./indexer";
import { getFileText, indexablePaths, type TreeEntry } from "./github";
import { estimateTokens } from "./tokens";

const clients = new Map<string, IndexClient>();
export const indexFor = (repoId: string) => { let c = clients.get(repoId); if (!c) clients.set(repoId, (c = new IndexClient())); return c; };
type Cached = { sha?: string; text: string };

/** Incremental indexing: unchanged files (same blob sha) are served from IndexedDB; only changed files are re-fetched. */
export async function indexRepo(repo: RepoRef, tree: TreeEntry[], token: string | undefined, o: { limit: number; signal?: AbortSignal; onProgress?: (done: number, total: number) => void }) {
  const ix = indexFor(repo.id);
  const picks = indexablePaths(tree, o.limit);
  const cache = await getAll<Cached>(`repofiles-${repo.id}`);
  const todo = picks.filter((p) => cache[encodeURIComponent(p.path)]?.sha !== p.sha || !p.sha);
  const batchAdd: { path: string; text: string }[] = picks.filter((p) => !todo.includes(p) && cache[encodeURIComponent(p.path)]).map((p) => ({ path: p.path, text: cache[encodeURIComponent(p.path)].text }));
  if (batchAdd.length) await ix.add(batchAdd);
  let done = 0, i = 0, failed = 0;
  const worker = async () => {
    while (i < todo.length) {
      const p = todo[i++];
      if (o.signal?.aborted) return;
      try {
        const text = await getFileText(repo.owner, repo.name, p.path, repo.branch, token, o.signal);
        await ix.add([{ path: p.path, text }]);
        await putMany(`repofiles-${repo.id}`, [{ id: encodeURIComponent(p.path), value: { sha: p.sha, text } }]);
      } catch { failed++; }
      o.onProgress?.(++done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  const live = new Set(picks.map((p) => p.path));
  const stale = Object.keys(cache).map(decodeURIComponent).filter((p) => !live.has(p));
  if (stale.length) { await ix.remove(stale); await putMany(`repofiles-${repo.id}`, [], stale.map(encodeURIComponent)); }
  return { indexed: picks.length, fetched: todo.length - failed, cached: picks.length - todo.length, failed, stats: await ix.stats() };
}

/** Build prompt context from only the relevant chunks, within a token budget. */
export async function repoContext(repo: RepoRef, query: string, maxTokens: number): Promise<{ text: string; files: string[] }> {
  const hits = await indexFor(repo.id).search(query, 12);
  const out: string[] = [], files = new Set<string>();
  let used = 0;
  for (const h of hits) {
    const block = `### ${h.path}:${h.start}-${h.end}\n\`\`\`\n${h.text}\n\`\`\``;
    const t = estimateTokens(block);
    // maxTokens <= 0 means unlimited (the model's own window is the only limit).
    if (maxTokens > 0 && used + t > maxTokens) continue;
    used += t; out.push(block); files.add(h.path);
  }
  return { text: out.join("\n\n"), files: [...files] };
}
export const cachedFile = async (repoId: string, path: string) => (await getDoc<Cached>(`repofiles-${repoId}/${encodeURIComponent(path)}`))?.text;
