/**
 * Resolve the known production backend for the public GitHub Pages build.
 * Return null for every other host/path so custom deployments and previews
 * continue to use explicit or same-origin backend configuration.
 */
export const DEFAULT_CLOUDFLARE_BACKEND = "https://aroman.altiora-ir.workers.dev";

export function defaultBackendForPage(hostname: string, pathname: string): string | null {
  const host = hostname.trim().toLowerCase();
  const path = pathname || "/";
  if (host === "mrosram.github.io" && /^\/Api(?:\/|$)/.test(path)) {
    return DEFAULT_CLOUDFLARE_BACKEND;
  }
  return null;
}
