import { z } from "zod";

/**
 * Tool argument contracts.
 *
 * The runtime already asks a model to emit JSON; without a schema that JSON is a
 * hope. Zod validates it before a tool sees it, and the same schema renders the
 * "parameters" table for the model and the manifest, so the contract a model reads
 * and the contract code enforces cannot drift apart.
 */

export type ParamKind = "string" | "number" | "boolean" | "string[]";

export interface ParamSpec { kind: ParamKind; description: string; optional?: boolean; max?: number }

/** Builds a validator from the compact `params` map used by every tool definition. */
export function paramsToSchema(params: Record<string, string>): z.ZodType<Record<string, unknown>> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [key, desc] of Object.entries(params)) {
    // The description string is the whole spec: "max results (default 5)", "comma separated ids", etc.
    const d = desc.toLowerCase();
    const isArray = /comma|list|array|\[\]/.test(d);
    const isNum = /number|max|limit|count|top|\b\d+\b/.test(d) && !/url|query|text|name/.test(d);
    const isBool = /true|false|boolean|flag/.test(d);
    const base = isArray ? z.array(z.string()) : isNum ? z.coerce.number() : isBool ? z.coerce.boolean() : z.string();
    shape[key] = /optional|may be omitted|\?/.test(d) ? base.optional() : base;
  }
  // tools tolerate unknown keys: a model adding a hint is not an argument error
  return z.object(shape).passthrough() as unknown as z.ZodType<Record<string, unknown>>;
}

export interface Validation { ok: boolean; args: Record<string, unknown>; error?: string }

/**
 * Validates and coerces in one step. A failure names the field and what was
 * expected — "invalid arguments" alone gives a model nothing to correct.
 */
export function validateArgs(params: Record<string, string>, raw: unknown): Validation {
  const schema = paramsToSchema(params);
  const parsed = schema.safeParse(raw ?? {});
  if (parsed.success) return { ok: true, args: parsed.data as Record<string, unknown> };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    args: {},
    error: issue ? `argument “${issue.path.join(".") || "body"}” ${issue.message} — expected ${params[String(issue.path[0])] ?? "a valid value"}` : "invalid arguments",
  };
}

/** JSON Schema for the model-facing parameter block (kept tiny on purpose). */
export function paramsToJsonSchema(params: Record<string, string>): string {
  const props = Object.entries(params).map(([k, v]) => `${k}: ${v}`);
  return `{ ${props.join("; ")} }`;
}
