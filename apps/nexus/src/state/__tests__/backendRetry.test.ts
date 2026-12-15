import { describe, expect, it } from "vitest";
import { backendRetryDelay, isTransientBackendError } from "../backendRetry";

describe("cloud reconnect retry policy", () => {
  it("uses bounded exponential backoff", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(backendRetryDelay))
      .toEqual([2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000]);
  });

  it("retries network, throttling and server failures", () => {
    expect(isTransientBackendError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransientBackendError({ status: 0 })).toBe(true);
    expect(isTransientBackendError({ status: 408 })).toBe(true);
    expect(isTransientBackendError({ status: 429 })).toBe(true);
    expect(isTransientBackendError({ status: 503 })).toBe(true);
  });

  it("does not retry authentication, missing-route or conflict responses forever", () => {
    expect(isTransientBackendError({ status: 400 })).toBe(false);
    expect(isTransientBackendError({ status: 401 })).toBe(false);
    expect(isTransientBackendError({ status: 404 })).toBe(false);
    expect(isTransientBackendError({ status: 409 })).toBe(false);
  });
});
