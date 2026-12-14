// One GitHub client, one gate.
//
// Every repo_* / pr_* / issue_* / action_* / release_* / gist_* tool goes through
// `ghCall`. That is deliberate: the access check lives in exactly one place, so
// a read-only connection cannot write through a tool someone forgot to guard,
// and every failure keeps GitHub's own message ("Resource not accessible by
// personal access token") instead of being flattened into "something failed".
//
// The token is resolved per project: `D().secret("github", projectId)` returns
// the verified connection's credential, or the legacy workspace key while a
// project has not connected its own account.
import { ApiError } from "./providers/adapters";
import { D } from "./deps";
import type { ConnectionAccess } from "./types";

export const GH_API = "https://api.github.com";

export interface GhAccess {
  access: ConnectionAccess;
  /** The account this token belongs to, when a connection record knows it. */
  account?: string;
}

/** Raw access info for a project; injected by the store so this module stays UI-free. */
let accessResolver: (projectId: string) => GhAccess = () => ({ access: "read" });
export const setAccessResolver = (fn: (projectId: string) => GhAccess) => { accessResolver = fn; };
export const accessOf = (projectId: string): GhAccess => accessResolver(projectId);

export function ghToken(projectId: string): string {
  const token = D().secret("github", projectId);
  if (!token) {
    throw new ApiError(
      "invalid_config",
      "No GitHub account is connected for this project. Connect one in Connections — one click opens GitHub with the permissions already filled in.",
    );
  }
  return token;
}

export interface GhRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Body is sent as JSON. */
  body?: unknown;
  /** Required for every non-GET call; refused on a read-only connection. */
  write?: boolean;
  accept?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class GhError extends ApiError {
  constructor(public ghStatus: number, message: string, public ghBody?: unknown) {
    super(ghStatus === 401 || ghStatus === 403 ? "auth" : ghStatus === 404 ? "not_found" : ghStatus === 422 ? "bad_request" : "server", message, ghStatus);
  }
}

/**
 * The single entry point. A write on a read-only connection fails **before** a
 * request is made, with an error that says how to widen the permission.
 */
export async function ghCall<T>(projectId: string, path: string, req: GhRequest = {}): Promise<T> {
  const method = req.method ?? "GET";
  const isWrite = method !== "GET";
  if (isWrite && req.write !== true) {
    // a caller that forgets `write: true` on a mutating method is a bug, not a
    // licence: refuse rather than silently performing it
    throw new ApiError("invalid_config", `Internal guard: ${method} ${path} must declare write intent.`);
  }
  const { access } = accessOf(projectId);
  if (isWrite && access !== "write") {
    throw new ApiError(
      "auth",
      `This project's GitHub connection is read-only, so ${method} ${path} was refused. Widen it in Connections → Add write access; Aroman will still ask before every write.`,
    );
  }
  const token = ghToken(projectId);
  const url = path.startsWith("http") ? path : GH_API + path;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Accept: req.accept ?? "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Bearer ${token}`,
        ...(req.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      signal: req.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new ApiError("aborted", "Aborted");
    throw new ApiError("network", `GitHub could not be reached from this page (${(e as Error).message}).`);
  }
  const text = await res.text();
  let json: unknown = undefined;
  try { json = text ? JSON.parse(text) : undefined; } catch { /* some endpoints answer plain text */ }
  if (!res.ok) {
    const msg = (json as { message?: string } | undefined)?.message ?? (text.slice(0, 300) || res.statusText);
    const hint = res.status === 403 && /rate limit/i.test(msg)
      ? " Connect an account — 5,000 requests/hour instead of 60."
      : res.status === 403 || res.status === 404
        ? " The token may lack this permission for this repository, or the repository is not in its selection."
        : res.status === 422 ? " GitHub rejected the values; the message above is its own."
          : "";
    throw new GhError(res.status, `GitHub ${res.status}: ${msg}.${hint}`, json);
  }
  return json as T;
}

/* ------------------------------------------------------------------ helpers -- */

export const b64encode = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
};

export const b64decode = (b64: string): string =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));

export const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** One digest of the write surface, for the Connections UI to show what is reachable. */
export const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
