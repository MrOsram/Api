import type { ModeId, ReasoningLevel } from "./types";

/** `maxOutput` 0 = no artificial cap; the model's own output limit applies. */
export interface ModeDef { id: ModeId; label: string; hint: string; system: string; temperature: number; reasoning?: ReasoningLevel; tools: boolean; maxOutput: number }
/** Each mode changes real request behaviour: system prompt, sampling, reasoning, tool access, routing class. */
export const MODES: ModeDef[] = [
  { id: "ask", label: "Ask", hint: "Fast, direct answers", system: "Answer directly and concisely. Do not use tools. Ask a clarifying question only if essential.", temperature: 0.5, tools: false, maxOutput: 0 },
  { id: "think", label: "Think", hint: "Deliberate reasoning", system: "Reason carefully before answering. Consider alternatives and edge cases, then present the final answer with a brief justification.", temperature: 0.3, reasoning: "high", tools: false, maxOutput: 0 },
  { id: "plan", label: "Plan", hint: "Plan only, no execution", system: "Produce a structured plan ONLY (goal, assumptions, numbered steps with owners, risks, success criteria). Do not carry out the steps.", temperature: 0.3, reasoning: "medium", tools: false, maxOutput: 0 },
  { id: "agent", label: "Agent", hint: "Tools & agents", system: "Work autonomously with the available tools to accomplish the user's goal. Use tools when they add real value; verify results before concluding.", temperature: 0.3, tools: true, maxOutput: 0 },
  { id: "research", label: "Research", hint: "Deep research with citations", system: "Research mode.", temperature: 0.2, tools: true, maxOutput: 0 },
  { id: "code", label: "Code", hint: "Precise engineering help", system: "You are a senior software engineer. Produce correct, minimal, idiomatic code. Use fenced code blocks with language tags; show diffs (```diff) for modifications. State assumptions. If a repository is attached, use repo tools to read code before changing it.", temperature: 0.15, tools: true, maxOutput: 0 },
  { id: "creative", label: "Creative", hint: "Ideas & writing", system: "Be imaginative, vivid and original. Offer distinct options when helpful. Prefer strong voice over cliché.", temperature: 1, tools: false, maxOutput: 0 },
  { id: "custom", label: "Custom", hint: "Your own mode", system: "", temperature: 0.7, tools: true, maxOutput: 0 },
];
export const modeDef = (id: ModeId) => MODES.find((m) => m.id === id) ?? MODES[0];
