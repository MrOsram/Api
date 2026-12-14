// @vitest-environment jsdom
// The site opens straight in the workspace: there is no landing/banner page,
// and the product is branded Aroman everywhere a user can see it.
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// vitest runs with cwd = apps/nexus, so the repo root sits two levels up
const root = resolve(process.cwd(), "..", "..");

describe("site entry", () => {
  it("has no launcher / landing page left over", () => {
    expect(existsSync(resolve(root, "launcher"))).toBe(false);
    const build = readFileSync(resolve(root, "scripts", "build-site.mjs"), "utf8");
    expect(build).toContain("apps");
    expect(build).not.toContain("launcher");
    // the workspace itself is what lands at the site root
    expect(build).toContain("cpSync(join(app, \"dist\"), site");
  });

  it("brands the app as Aroman", () => {
    const html = readFileSync(resolve(root, "apps", "nexus", "index.html"), "utf8");
    expect(html).toContain("<title>Aroman");
    expect(html).not.toMatch(/<title>[^<]*Nexus/i);
  });

  it("applies the language before the first paint (no LTR/English flash)", () => {
    const html = readFileSync(resolve(root, "apps", "nexus", "index.html"), "utf8");
    const mirror = html.indexOf("aroman.lang");
    expect(mirror).toBeGreaterThan(-1);
    // the pre-paint script must run before React mounts into #root
    expect(mirror).toBeLessThan(html.indexOf('<div id="root">'));
    expect(html).toMatch(/document\.documentElement\.dir\s*=/);
  });
});

describe("first-run language", () => {
  it("follows the browser, like the removed landing page did", async () => {
    const { detectLang } = await import("../state/store");
    const nav = window.navigator;
    const desc = Object.getOwnPropertyDescriptor(nav, "language");
    const set = (v: string) => Object.defineProperty(nav, "language", { value: v, configurable: true });

    set("fa-IR");
    expect(detectLang()).toBe("fa");
    set("ar-EG");
    expect(detectLang()).toBe("fa");
    set("de-DE");
    expect(detectLang()).toBe("en");
    set("en-US");
    expect(detectLang()).toBe("en");

    if (desc) Object.defineProperty(nav, "language", desc);
    else delete (nav as { language?: string }).language;
  });
});
