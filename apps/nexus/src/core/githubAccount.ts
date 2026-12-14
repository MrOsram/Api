// GitHub accounts & access, in one place.
//
// A static page can only use credentials GitHub lets it mint *and* use from a
// browser. Measured facts this module is built on (2026-12):
//   • api.github.com sends `Access-Control-Allow-Origin: *` and exposes
//     X-OAuth-Scopes / X-RateLimit-*, so every REST call works from the page.
//   • github.com/login/device/code and /login/oauth/access_token send **no**
//     CORS headers (a preflight answers 404), so the device flow and the OAuth
//     web flow cannot be completed by JavaScript — they need a server-side
//     exchange with a client secret, which this app deliberately does not ship.
//
// Therefore the credential path is a *pre-filled* fine-grained token page:
// one click opens GitHub with name, expiry and the exact permissions already
// filled in; the user presses “Generate token” and pastes it once. Everything
// after that — verification, rate limits, repository access, PRs — happens
// live from the browser against api.github.com.
import { ApiError, fetchChecked } from "./providers/adapters";

const API = "https://api.github.com";
const headers = (token?: string): Record<string, string> => ({
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

export type TokenKind = "classic" | "fine-grained" | "oauth" | "unknown";

/** PAT prefixes are documented; anything else is shown as “unknown” instead of guessed. */
export function tokenKind(token: string): TokenKind {
  if (token.startsWith("github_pat_")) return "fine-grained";
  if (token.startsWith("ghp_")) return "classic";
  if (token.startsWith("gho_") || token.startsWith("ghu_")) return "oauth";
  return "unknown";
}

export interface RateLimit { limit: number; remaining: number; resetAt: number }
export interface AccountProbe {
  login: string;
  name?: string;
  avatar?: string;
  kind: TokenKind;
  /** Classic-token scopes from X-OAuth-Scopes. Fine-grained tokens report none. */
  scopes: string[];
  rateLimit?: RateLimit;
  /** True only when the scopes prove write access (classic `repo`/`public_repo`). */
  writeByScopes: boolean;
}

const WRITE_SCOPES = ["repo", "public_repo", "repo:status", "pull_request"];

function apiError(e: unknown): never {
  if (e instanceof ApiError && e.kind === "auth") {
    throw new ApiError("auth", "GitHub rejected this token (401 bad credentials). Copy it again from GitHub — it may be truncated, expired or revoked.", 401);
  }
  throw e;
}

/** Verify a token and return the account, the token kind, its scopes and its live rate limit. */
export async function probeGithubToken(token: string, signal?: AbortSignal): Promise<AccountProbe> {
  token = token.trim();
  if (!token) throw new ApiError("auth", "Paste the token GitHub generated for you.");
  let res: Response;
  try {
    res = await fetchChecked(`${API}/user`, { headers: headers(token) }, { timeoutMs: 25_000, signal });
  } catch (e) { apiError(e); }
  const me = (await res.json()) as { login?: string; name?: string | null; avatar_url?: string };
  if (!me.login) throw new ApiError("auth", "GitHub answered without an account — the token is probably not valid for this API.");
  const scopes = (res.headers.get("x-oauth-scopes") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  let rateLimit: RateLimit | undefined;
  try {
    const rr = await fetchChecked(`${API}/rate_limit`, { headers: headers(token) }, { timeoutMs: 15_000, signal });
    const j = (await rr.json()) as { resources?: { core?: { limit: number; remaining: number; reset: number } }; rate?: { limit: number; remaining: number; reset: number } };
    const core = j.resources?.core ?? j.rate;
    if (core) rateLimit = { limit: core.limit, remaining: core.remaining, resetAt: core.reset * 1000 };
  } catch { /* the rate endpoint is informational; a failure must not block connecting */ }
  return {
    login: me.login,
    name: me.name ?? undefined,
    avatar: me.avatar_url,
    kind: tokenKind(token),
    scopes,
    rateLimit,
    writeByScopes: scopes.some((s) => WRITE_SCOPES.includes(s)),
  };
}

/**
 * The one-click “grant access” target: GitHub's token form accepts query
 * parameters, so the user lands on a page that already asks for exactly the
 * permissions Aroman needs — no scope checklist to get wrong.
 *
 * Fine-grained tokens always keep read-only access to public repositories;
 * `contents: read` is the whole read surface Aroman uses. Writing is only
 * requested when the user explicitly chooses “read & open pull requests”.
 */
export function prefillTokenUrl(access: "read" | "write"): string {
  const p = new URLSearchParams();
  p.set("name", access === "write" ? "Aroman (read + pull requests)" : "Aroman (read-only)");
  p.set("description", access === "write"
    ? "Aroman workspace: read repository contents and open pull requests on the repositories you select."
    : "Aroman workspace: read repository contents on the repositories you select.");
  p.set("expires_in", "90");
  if (access === "write") { p.set("contents", "write"); p.set("pull_requests", "write"); }
  else p.set("contents", "read");
  return `https://github.com/settings/personal-access-tokens/new?${p.toString()}`;
}

export const GITHUB_DEVICE_URL = "https://github.com/login/device";
export const GITHUB_APPS_URL = "https://github.com/settings/developers";

/** Repository access is explicit in the UI copy; this keeps the exact wording testable. */
export const REPO_SELECTION_TIP = "On GitHub, choose “Only select repositories” and tick just the repositories this workspace may read.";
