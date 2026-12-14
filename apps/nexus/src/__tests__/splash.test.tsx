// @vitest-environment jsdom
// Contract for the boot splash in index.html: it must paint before any JS runs
// (inline styles, inside #root) and disappear the moment React commits — the
// container's pre-existing children are cleared by createRoot's first render.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { createRoot } from "react-dom/client";

describe("boot splash", () => {
  it("is replaced entirely by the app on first render", async () => {
    const el = document.createElement("div");
    el.innerHTML = `<div style="position:fixed;inset:0;">Aroman · Loading workspace…</div>`;
    document.body.appendChild(el);
    const root = createRoot(el);
    await new Promise<void>((r) => {
      root.render(createElement("div", { id: "app" }, "APP"));
      setTimeout(r, 50);
    });
    // no splash residue: exactly the app, nothing else
    expect(el.innerHTML).toBe('<div id="app">APP</div>');
    expect(el.textContent).not.toContain("Loading workspace");
    root.unmount();
    el.remove();
  });
});
