/** Retry policy shared by backend discovery, workspace bootstrap and live sync. */
export function backendRetryDelay(attempt: number): number {
  const step = Math.max(0, Math.min(5, Math.floor(Number.isFinite(attempt) ? attempt : 0)));
  return Math.min(60_000, 2_000 * 2 ** step);
}

export function isTransientBackendError(error: unknown): boolean {
  const status = Number((error as { status?: number } | null)?.status);
  return !Number.isFinite(status) || status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}
