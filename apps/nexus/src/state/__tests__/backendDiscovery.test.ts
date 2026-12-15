import { describe, expect, it } from "vitest";
import { DEFAULT_CLOUDFLARE_BACKEND, defaultBackendForPage } from "../backendDiscovery";

describe("GitHub Pages backend discovery", () => {
  it("uses the Cloudflare API for this repository's project page", () => {
    expect(defaultBackendForPage("mrosram.github.io", "/Api/")).toBe(DEFAULT_CLOUDFLARE_BACKEND);
    expect(defaultBackendForPage("MROSram.GITHUB.IO", "/Api")).toBe(DEFAULT_CLOUDFLARE_BACKEND);
  });

  it("does not override other hosts or similarly named project paths", () => {
    expect(defaultBackendForPage("mrosram.github.io", "/")).toBeNull();
    expect(defaultBackendForPage("mrosram.github.io", "/ApiPreview/")).toBeNull();
    expect(defaultBackendForPage("example.github.io", "/Api/")).toBeNull();
    expect(defaultBackendForPage("aroman.altiora-ir.workers.dev", "/")).toBeNull();
  });
});
