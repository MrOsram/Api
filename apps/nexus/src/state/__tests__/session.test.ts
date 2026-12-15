// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAccountSessionToken, readAccountSessionToken, writeAccountSessionToken } from "../session";

beforeEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("durable account session storage", () => {
  it("persists account sessions beyond the current browser tab", () => {
    sessionStorage.setItem("aroman.account.token", "legacy-session");
    writeAccountSessionToken("persistent-session");

    expect(localStorage.getItem("aroman.account.token")).toBe("persistent-session");
    expect(sessionStorage.getItem("aroman.account.token")).toBeNull();
    expect(readAccountSessionToken()).toBe("persistent-session");
  });

  it("migrates a legacy sessionStorage token to persistent storage on read", () => {
    sessionStorage.setItem("aroman.account.token", "legacy-session");

    expect(readAccountSessionToken()).toBe("legacy-session");
    expect(localStorage.getItem("aroman.account.token")).toBe("legacy-session");
  });

  it("falls back to the current tab when persistent storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => { throw new DOMException("Storage is blocked", "QuotaExceededError"); },
      removeItem: () => {},
      clear: () => {},
    });

    writeAccountSessionToken("tab-session");
    expect(sessionStorage.getItem("aroman.account.token")).toBe("tab-session");
    expect(readAccountSessionToken()).toBe("tab-session");
  });

  it("clears both current and legacy session copies on sign out", () => {
    localStorage.setItem("aroman.account.token", "persistent-session");
    sessionStorage.setItem("aroman.account.token", "legacy-session");

    clearAccountSessionToken();

    expect(localStorage.getItem("aroman.account.token")).toBeNull();
    expect(sessionStorage.getItem("aroman.account.token")).toBeNull();
    expect(readAccountSessionToken()).toBe("");
  });
});
