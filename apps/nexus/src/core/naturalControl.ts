import { createAgent, graphOf, saveGraph, updateAgent } from "../state/actions";
import { getState, uid } from "../state/store";

export interface CommandPlan {
  intent: string; target: string; risk: "safe" | "reversible" | "sensitive";
  steps: string[]; verification: string; rollback: string;
}

/** Deterministic, allow-listed natural-language control. It never evaluates code or mutates arbitrary settings. */
export function executeNaturalCommand(projectId: string, input: string): { handled: boolean; message?: string; plan?: CommandPlan } {
  const text = input.trim();
  const agents = Object.values(getState().agents).filter(a => a.projectId === projectId);
  const named = agents.find(a => text.toLowerCase().includes(a.name.toLowerCase()));
  if (/\b(create|add)\b.*\b(agent|developer|reviewer|designer|tester)\b|ایجاد.*(ایجنت|عامل)/i.test(text)) {
    const role = /review|reviewer|بازبین/i.test(text) ? "Reviewer" : /test|tester|آزمایش/i.test(text) ? "Tester" : /design|designer|طراح/i.test(text) ? "Designer" : /front.?end|frontend|فرانت/i.test(text) ? "Frontend Developer" : "Development Agent";
    const id = createAgent(projectId, { name: role, role, description: `Conversationally created ${role.toLowerCase()} agent.`, customInstructions: text });
    const a = getState().agents[id];
    return { handled: true, message: `Created ${a.name}. It is saved in this project; choose its model and tools when ready.`, plan: { intent: "create_agent", target: a.name, risk: "reversible", steps: ["Create agent with requested role and instructions"], verification: "Agent appears in project agent list", rollback: "Delete the new agent" } };
  }
  if (named && /\b(strict|stricter|critical|creative|verbose|concise|security|read.only|permission)\b|سختگیر|خلاق|امنیت/i.test(text)) {
    const current = named.customInstructions || "";
    const addendum = /strict|stricter|سختگیر/i.test(text) ? "Be exceptionally strict: verify assumptions, enforce stated quality requirements, and reject untested or incomplete work." : /creative|خلاق/i.test(text) ? "Use creative, original approaches while respecting requirements." : /security|امنیت/i.test(text) ? "Apply security-first reasoning; identify threats and never expose secrets." : /concise|verbose/i.test(text) ? "Keep responses concise and focused." : "Critically evaluate work and explain issues with evidence.";
    updateAgent(named.id, { customInstructions: [current, addendum].filter(Boolean).join("\n\n") });
    return { handled: true, message: `Updated ${named.name} instructions. Existing configuration was preserved.`, plan: { intent: "customize_agent", target: named.name, risk: "reversible", steps: ["Append a focused instruction without replacing current settings"], verification: "Updated instruction is stored", rollback: "Restore the previous instruction" } };
  }
  const pair = agents.filter(a => text.toLowerCase().includes(a.name.toLowerCase()));
  if (pair.length >= 2 && /\b(connect|link|route|report|connecter|connects)\b|وصل|متصل/i.test(text)) {
    const graph = graphOf(projectId), [from, to] = pair;
    const edges = graph.edges.filter(e => !(e.from === from.id && e.to === to.id));
    edges.push({ id: uid(), from: from.id, to: to.id, type: "delegation" });
    const next = { ...graph, nodes: { ...graph.nodes, [from.id]: graph.nodes[from.id] ?? { x: 120 + Object.keys(graph.nodes).length * 220, y: 120 }, [to.id]: graph.nodes[to.id] ?? { x: 340 + Object.keys(graph.nodes).length * 220, y: 120 } }, edges };
    saveGraph(next);
    return { handled: true, message: `Connected ${from.name} → ${to.name} in the project workflow.`, plan: { intent: "connect_agents", target: `${from.name} → ${to.name}`, risk: "reversible", steps: ["Add workflow nodes if absent", "Add delegation edge"], verification: "Edge is present in saved project graph", rollback: "Remove the added graph edge" } };
  }
  return { handled: false };
}
