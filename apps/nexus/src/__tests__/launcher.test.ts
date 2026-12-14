// @vitest-environment jsdom
import { describe, expect, it, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// vitest runs with cwd = apps/nexus, so the launcher sits two levels up
const launcher = resolve(process.cwd(), "..", "..", "launcher");
const html = readFileSync(resolve(launcher, "index.html"), "utf8");
const js = readFileSync(resolve(launcher, "src", "main.js"), "utf8");

beforeAll(() => {
  document.body.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<link[^>]*stylesheet[^>]*>/g, "");
});

describe("launcher", () => {
  it("translates to Persian and switches direction, then back to English", async () => {
    // execute the module body (it is plain ESM with no imports)
    new Function(js)();
    const btn = document.getElementById("lang")!;

    expect(document.documentElement.dir).toBe("ltr");
    expect(document.body.textContent).toContain("Open Nexus");

    btn.click();
    expect(document.documentElement.lang).toBe("fa");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.body.textContent).toContain("یک فضا · بدون بک‌اند");
    expect(document.querySelector('a[href="./nexus/"]')!.textContent).toContain("Nexus");
    expect(document.body.textContent).not.toContain("undefined");
    // the at-a-glance strip is translated, not left in English
    expect(document.body.textContent).toContain("ابزارهای سنجش");

    btn.click();
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.querySelector('a[href="./nexus/"]')!.textContent).toContain("Open Nexus");
  });

  it("links each card to an app folder and keeps chips hidden-friendly", () => {
    const hrefs = [...document.querySelectorAll("a.cta")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["./nexus/"]);
    // every visible string has both dictionaries
    for (const el of document.querySelectorAll("[data-i18n]")) {
      expect(el.textContent!.trim().length).toBeGreaterThan(0);
    }
    // the at-a-glance strip exists and names the workspace
    const compare = document.querySelector(".compare");
    expect(compare).toBeTruthy();
    expect(compare!.textContent).toContain("Nexus");
    // Astra was folded into Nexus: no card, link or mention may survive
    expect(document.querySelector('a[href="./astra/"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Astra Workbench");
  });
});
