const ACCOUNT_TOKEN_KEY = "aroman.account.token";

/** Read a persistent account session, with a legacy sessionStorage fallback. */
export function readAccountSessionToken(): string {
  try {
    const persistent = localStorage.getItem(ACCOUNT_TOKEN_KEY);
    if (persistent) return persistent;
  } catch { /* private browsing can disable localStorage */ }
  try {
    const legacy = sessionStorage.getItem(ACCOUNT_TOKEN_KEY) || "";
    if (legacy) {
      try { localStorage.setItem(ACCOUNT_TOKEN_KEY, legacy); } catch { /* retain the legacy session */ }
    }
    return legacy;
  } catch {
    return "";
  }
}

/** Remember an account session across refreshes and browser restarts on this device. */
export function writeAccountSessionToken(token: string): void {
  if (!token) throw new Error("Cannot persist an empty account session.");
  try {
    localStorage.setItem(ACCOUNT_TOKEN_KEY, token);
    try { sessionStorage.removeItem(ACCOUNT_TOKEN_KEY); } catch { /* best effort */ }
    return;
  } catch {
    // Keep the session usable for the current tab if durable browser storage is blocked.
  }
  try { sessionStorage.setItem(ACCOUNT_TOKEN_KEY, token); }
  catch { throw new Error("Browser storage is unavailable; this account session cannot survive a page close."); }
}

/** Sign-out removes both the current and legacy session copies. */
export function clearAccountSessionToken(): void {
  try { localStorage.removeItem(ACCOUNT_TOKEN_KEY); } catch { /* best effort */ }
  try { sessionStorage.removeItem(ACCOUNT_TOKEN_KEY); } catch { /* best effort */ }
}
