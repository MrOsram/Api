import { ApiError, fetchChecked } from "./providers/adapters";

const API = "https://api.github.com";
export interface TreeEntry { path: string; type: string; size?: number; sha?: string }

export function parseRepo(input: string): { owner: string; name: string } | null {
  const t = input.trim().replace(/\.git$/, "");
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#?]+)/i.exec(t) ?? /^([\w.-]+)\/([\w.-]+)$/.exec(t);
  return m ? { owner: m[1], name: m[2] } : null;
}

async function gh(path: string, token: string | undefined, init: RequestInit = {}, signal?: AbortSignal) {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init.headers as Record<string, string> ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  try { return await fetchChecked(API + path, { ...init, headers }, { timeoutMs: 30_000, signal }); } catch (e) {
    if (e instanceof ApiError && e.status === 403 && /rate limit/i.test(e.message)) throw new ApiError("rate_limit", "GitHub rate limit reached. Add a personal access token (read-only is enough) to raise the limit.", 403);
    throw e;
  }
}
const j = async <T>(p: Promise<Response>) => (await p).json() as Promise<T>;
const utf8 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export interface GitHubRepoSummary { full_name: string; private: boolean; updated_at: string; language?: string | null }

/** Load one repository page for the authenticated account. GitHub returns at most 100 per page. */
export async function listUserRepos(token: string, page = 1, signal?: AbortSignal): Promise<{ repos: GitHubRepoSummary[]; nextPage: number | null }> {
  const res = await gh(`/user/repos?per_page=100&page=${Math.max(1, Math.floor(page))}&sort=updated&affiliation=owner,collaborator,organization_member`, token, {}, signal);
  const repos = await res.json() as GitHubRepoSummary[];
  const link = res.headers.get("link") ?? "";
  const next = link.split(",").find((part) => /rel="next"/.test(part));
  const nextPage = next ? Number(/[?&]page=(\d+)/.exec(next)?.[1]) : NaN;
  return { repos, nextPage: Number.isFinite(nextPage) ? nextPage : null };
}

export const getRepo = (o: string, n: string, t?: string, s?: AbortSignal) => j<{ default_branch: string; private: boolean; full_name: string; description: string | null; permissions?: { push?: boolean } }>(gh(`/repos/${o}/${n}`, t, {}, s));
export const listBranches = async (o: string, n: string, t?: string, s?: AbortSignal) => (await j<{ name: string; commit: { sha: string } }[]>(gh(`/repos/${o}/${n}/branches?per_page=100`, t, {}, s)));
export async function getTree(o: string, n: string, branch: string, t?: string, s?: AbortSignal): Promise<{ tree: TreeEntry[]; truncated: boolean }> {
  const r = await j<{ tree: TreeEntry[]; truncated: boolean }>(gh(`/repos/${o}/${n}/git/trees/${encodeURIComponent(branch)}?recursive=1`, t, {}, s));
  return { tree: r.tree.filter((e) => e.type === "blob" || e.type === "tree"), truncated: r.truncated };
}
export async function getFileText(o: string, n: string, path: string, ref: string, t?: string, s?: AbortSignal): Promise<string> {
  const res = await gh(`/repos/${o}/${n}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`, t, { headers: { Accept: "application/vnd.github.raw+json" } }, s);
  return res.text();
}
export async function getFileMeta(o: string, n: string, path: string, ref: string, t?: string, s?: AbortSignal) {
  const r = await j<{ sha: string; content?: string }>(gh(`/repos/${o}/${n}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`, t, {}, s));
  return { sha: r.sha, text: r.content ? utf8(r.content) : "" };
}
export async function searchCode(o: string, n: string, q: string, t: string, s?: AbortSignal) {
  const r = await j<{ items: { path: string; html_url: string }[] }>(gh(`/search/code?q=${encodeURIComponent(q + ` repo:${o}/${n}`)}&per_page=100`, t, {}, s));
  return r.items;
}
export async function compare(o: string, n: string, base: string, head: string, t?: string, s?: AbortSignal) {
  return j<{ ahead_by: number; behind_by: number; files: { filename: string; status: string; additions: number; deletions: number; patch?: string }[] }>(gh(`/repos/${o}/${n}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`, t, {}, s));
}
export async function listCommits(o: string, n: string, branch: string, t?: string, s?: AbortSignal) {
  return j<{ sha: string; commit: { message: string; author: { name: string; date: string } } }[]>(gh(`/repos/${o}/${n}/commits?sha=${encodeURIComponent(branch)}&per_page=100`, t, {}, s));
}
// ---- write operations: callers MUST obtain user approval first ----
export async function createBranch(o: string, n: string, from: string, newBranch: string, t: string, s?: AbortSignal) {
  const ref = await j<{ object: { sha: string } }>(gh(`/repos/${o}/${n}/git/ref/heads/${encodeURIComponent(from)}`, t, {}, s));
  await gh(`/repos/${o}/${n}/git/refs`, t, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha: ref.object.sha }) }, s);
}
export async function putFile(o: string, n: string, path: string, content: string, message: string, branch: string, sha: string | undefined, t: string, s?: AbortSignal) {
  const bytes = new TextEncoder().encode(content);
  let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b)));
  await gh(`/repos/${o}/${n}/contents/${enc(path)}`, t, { method: "PUT", body: JSON.stringify({ message, content: btoa(bin), branch, sha }) }, s);
}
export async function createPR(o: string, n: string, title: string, head: string, base: string, body: string, t: string, s?: AbortSignal) {
  return j<{ html_url: string; number: number }>(gh(`/repos/${o}/${n}/pulls`, t, { method: "POST", body: JSON.stringify({ title, head, base, body }) }, s));
}

const TEXT_EXT = /\.(tsx?|jsx?|mjs|cjs|json|md|mdx|txt|css|scss|html|vue|svelte|py|rb|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|sh|ya?ml|toml|sql|graphql|ini|env\.example)$/i;
const SKIP = /(^|\/)(node_modules|dist|build|\.git|vendor|coverage|\.next)\//;
export function indexablePaths(tree: TreeEntry[], limit = 0): TreeEntry[] {
  const files = tree.filter((e) => e.type === "blob" && TEXT_EXT.test(e.path) && !SKIP.test(e.path) && !/lock|\.min\./i.test(e.path));
  const prio = (p: string) => (/^readme/i.test(p) ? 0 : /package\.json$|pyproject|go\.mod|cargo\.toml/i.test(p) ? 1 : /^(src|app|lib)\//.test(p) ? 2 : /test|spec/.test(p) ? 4 : 3) * 100 + p.split("/").length;
  const sorted = files.sort((a, b) => prio(a.path) - prio(b.path));
  return limit > 0 ? sorted.slice(0, limit) : sorted;
}
