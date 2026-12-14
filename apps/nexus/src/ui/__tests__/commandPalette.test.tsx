// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandPalette } from "../CommandPalette";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let host: HTMLDivElement | undefined;
let opener: HTMLButtonElement | undefined;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  opener?.remove();
  opener = undefined;
});

describe("accessible command palette", () => {
  it("exposes an active list option and supports Home and End", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(CommandPalette, { open: true, onClose: vi.fn() })));

    const input = host.querySelector<HTMLInputElement>("input[role=combobox]")!;
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-controls")).toBe("command-palette-results");
    expect(host.querySelector(`#${input.getAttribute("aria-activedescendant")}`)?.getAttribute("aria-selected")).toBe("true");
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })));
    expect(document.activeElement).toBe(input);

    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "End", ctrlKey: true, bubbles: true })));
    const lastId = input.getAttribute("aria-activedescendant");
    expect(lastId).toBe(`command-option-${host.querySelectorAll('[role="option"]').length - 1}`);
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", ctrlKey: true, bubbles: true })));
    expect(input.getAttribute("aria-activedescendant")).toBe("command-option-0");
  });

  it("clears a query on the first Escape and restores focus when dismissed", async () => {
    host = document.createElement("div");
    opener = document.createElement("button");
    opener.textContent = "Open palette";
    document.body.append(opener, host);
    opener.focus();
    expect(document.activeElement).toBe(opener);
    root = createRoot(host);
    const onClose = vi.fn();
    await act(async () => root!.render(createElement(CommandPalette, { open: true, onClose })));
    const input = host.querySelector<HTMLInputElement>("input[role=combobox]")!;

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "not-a-command");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe("not-a-command");

    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(input.value).toBe("");
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => root!.render(createElement(CommandPalette, { open: false, onClose })));
    expect(document.activeElement).toBe(opener);
  });
});
