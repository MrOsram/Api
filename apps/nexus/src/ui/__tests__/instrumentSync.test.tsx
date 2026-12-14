// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getState, setState } from "../../state/store";
import { InstrumentStrip } from "../InstrumentStrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  setState({ backendSync: undefined });
});

describe("global cloud sync indicator", () => {
  it("shows conflict state in the instrument strip and opens account settings", async () => {
    setState({ backendSync: { status: "conflict", version: 4, error: "Choose which workspace to keep." } });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(createElement(InstrumentStrip)));

    const button = host.querySelector<HTMLButtonElement>('button[aria-label="CLOUD: CONFLICT"]');
    expect(button).not.toBeNull();
    expect(button?.title).toBe("Choose which workspace to keep.");
    expect(host.textContent).toContain("CONFLICT");
    await act(async () => button?.click());
    expect(getState().settings.view).toBe("settings");
  });
});
