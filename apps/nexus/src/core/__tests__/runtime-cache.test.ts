import { describe, expect, it } from "vitest";
import { responseCacheKey } from "../runtime";
import type { CallOpts } from "../runtime";

const request = (json = false): Pick<CallOpts, "system" | "messages" | "temperature" | "reasoning" | "maxOutput" | "json"> => ({
  system: "Return a concise answer.",
  messages: [{ role: "user", content: "Extract the title." }],
  temperature: 0,
  reasoning: "low",
  maxOutput: 120,
  json,
});

describe("model response cache fingerprint", () => {
  it("reuses equivalent deterministic requests", () => {
    expect(responseCacheKey("provider::model", request())).toBe(responseCacheKey("provider::model", request()));
  });

  it("does not reuse a text response for a structured JSON request", () => {
    expect(responseCacheKey("provider::model", request(false))).not.toBe(responseCacheKey("provider::model", request(true)));
  });

  it("keeps models isolated", () => {
    expect(responseCacheKey("provider::model-a", request())).not.toBe(responseCacheKey("provider::model-b", request()));
  });
});
