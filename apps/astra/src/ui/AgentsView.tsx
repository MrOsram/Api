import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import type { AgentConfig } from '../lib/types';
import { TOOL_IDS, TEMPLATES, AGENT_COLORS, blankAgent, defaultLimits } from '../lib/agents';
import { cx, Btn, Chip, Field, Input, Panel, Select, TextArea, Toggle, Icon, ICONS } from './primitives';
import { tr } from '../lib/i18n';

function Section({ title, code, children }: { title: string; code: string; children: ReactNode }) {
  return (
    <Panel title={title} code={code} className="mb-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{children}</div>
    </Panel>
  );
}

function Editor({ agent, onClose }: { agent: AgentConfig; onClose: () => void }) {
  const T = useT();
  const { s, upsertAgent, removeAgent } = useWorkspace();
  const [draft, setDraft] = useState<AgentConfig>(agent);
  const isNew = !s.agents.some((a) => a.id === agent.id);
  const upd = (p: Partial<AgentConfig>) => setDraft((d) => ({ ...d, ...p }));
  const providerModels = s.models.filter((m) => m.providerId === draft.providerId && !m.disabled);

  useEffect(() => { setDraft(agent); }, [agent.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
        <span className="mono flex h-8 w-8 items-center justify-center text-[0.66rem] font-semibold text-white" style={{ background: draft.color }}>{draft.avatar}</span>
        <div className="min-w-0">
          <div className="mlabel">{isNew ? 'NEW AGENT' : `AGENT · ${draft.id.slice(-8)}`}</div>
          <h1 className="cond truncate text-[1.02rem] font-bold uppercase tracking-[0.04em]">{draft.name || 'Untitled'}</h1>
        </div>
        <span className="flex-1" />
        <Chip tone="blue">{draft.category}</Chip>
        <Chip>{draft.permissions}</Chip>
        <Btn onClick={onClose}>{isNew ? 'DISCARD' : 'CLOSE'}</Btn>
        <Btn variant="primary" onClick={() => { upsertAgent(draft); onClose(); }}>{isNew ? 'CREATE AGENT' : 'SAVE'}</Btn>
        {!isNew && <Btn variant="danger" onClick={() => { removeAgent(draft.id); onClose(); }}><Icon d={ICONS.trash} size={13} />DELETE</Btn>}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-5xl">
          <Section title={T("Identity")} code="AGT-IDN">
            <Field label={T("NAME")}><Input value={draft.name} onChange={(e) => upd({ name: e.target.value })} /></Field>
            <Field label={T("ROLE")}><Input value={draft.role} onChange={(e) => upd({ role: e.target.value })} placeholder={T("engineer / researcher / reviewer")} /></Field>
            <Field label={T("CATEGORY")}><Input value={draft.category} onChange={(e) => upd({ category: e.target.value })} /></Field>
            <Field label={T("AVATAR (2 CHARS)")}><Input maxLength={2} value={draft.avatar} onChange={(e) => upd({ avatar: e.target.value.toUpperCase() })} /></Field>
            <Field label={T("COLOUR")} className="md:col-span-1">
              <div className="flex flex-wrap gap-1.5">
                {AGENT_COLORS.map((c) => (
                  <button key={c} onClick={() => upd({ color: c })} aria-label={c}
                    className={cx('h-6 w-6 border-2', draft.color === c ? 'border-ink' : 'border-transparent')}
                    style={{ background: c }} />
                ))}
              </div>
            </Field>
            <Field label={T("DESCRIPTION")} className="md:col-span-2">
              <TextArea rows={2} value={draft.description} onChange={(e) => upd({ description: e.target.value })} />
            </Field>
          </Section>

          <Section title={T("Intelligence")} code="AGT-INT">
            <Field label={T("PROVIDER")}>
              <Select value={draft.providerId} onChange={(e) => {
                const pid = e.target.value;
                const first = s.models.find((m) => m.providerId === pid);
                upd({ providerId: pid, modelId: first?.id || '' });
              }}>
                {s.providers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.keys.length ? '' : ' (no key)'}</option>)}
              </Select>
            </Field>
            <Field label={T("MODEL")}>
              <Select value={draft.modelId} onChange={(e) => upd({ modelId: e.target.value })}>
                {providerModels.map((m) => <option key={m.id + m.providerId} value={m.id}>{m.id}</option>)}
                {!providerModels.some((m) => m.id === draft.modelId) && <option value={draft.modelId}>{draft.modelId}</option>}
              </Select>
            </Field>
            <Field label={T("FALLBACK MODEL")}>
              <Select value={draft.fallbackModelId || ''} onChange={(e) => upd({ fallbackModelId: e.target.value || undefined })}>
                <option value="">{T("— none —")}</option>
                {providerModels.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
              </Select>
            </Field>
            <Field label={T("REASONING LEVEL")}>
              <Select value={draft.reasoning} onChange={(e) => upd({ reasoning: e.target.value as AgentConfig['reasoning'] })}>
                {['none', 'low', 'medium', 'high'].map((r) => <option key={r} value={r}>{r}</option>)}
              </Select>
            </Field>
            <Field label={T("TEMPERATURE")} hint={draft.temperature.toFixed(2)}>
              <input type="range" min={0} max={2} step={0.05} value={draft.temperature}
                onChange={(e) => upd({ temperature: Number(e.target.value) })}
                className="w-full accent-[var(--color-blue)]" />
            </Field>
            <Field label={T("MAX OUTPUT TOKENS")} hint={draft.maxOutputTokens.toLocaleString()}>
              <input type="range" min={256} max={32000} step={256} value={draft.maxOutputTokens}
                onChange={(e) => upd({ maxOutputTokens: Number(e.target.value) })}
                className="w-full accent-[var(--color-blue)]" />
            </Field>
            <Field label={T("CONTEXT BUDGET")} hint={draft.contextBudget.toLocaleString()}>
              <input type="range" min={8000} max={1000000} step={4000} value={draft.contextBudget}
                onChange={(e) => upd({ contextBudget: Number(e.target.value) })}
                className="w-full accent-[var(--color-blue)]" />
            </Field>
          </Section>

          <Section title={T("Instructions")} code="AGT-INS">
            <Field label={T("SYSTEM PROMPT")} className="md:col-span-2">
              <TextArea rows={5} value={draft.systemPrompt} onChange={(e) => upd({ systemPrompt: e.target.value })} />
            </Field>
            <Field label={T("CUSTOM INSTRUCTIONS")} className="md:col-span-2">
              <TextArea rows={3} value={draft.customInstructions} onChange={(e) => upd({ customInstructions: e.target.value })} />
            </Field>
            <Field label={T("OBJECTIVES")}><TextArea rows={3} value={draft.objectives} onChange={(e) => upd({ objectives: e.target.value })} /></Field>
            <Field label={T("CONSTRAINTS")}><TextArea rows={3} value={draft.constraints} onChange={(e) => upd({ constraints: e.target.value })} /></Field>
            <Field label={T("OUTPUT FORMAT")}>
              <Select value={draft.outputFormat} onChange={(e) => upd({ outputFormat: e.target.value })}>
                {['markdown', 'json', 'bullets', 'diff', 'table', 'prose'].map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            </Field>
          </Section>

          <Section title={T("Tools")} code="AGT-TLS">
            <div className="md:col-span-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {TOOL_IDS.map((id) => {
                const meta = s.tools.find((x) => x.id === id);
                const on = draft.tools.includes(id);
                return (
                  <label key={id} className={cx('flex items-center gap-2 border px-2 py-1.5', on ? 'border-blue bg-bluep' : 'border-rule bg-panel2')}>
                    <Toggle checked={on} label={id} onChange={(v) => upd({ tools: v ? [...draft.tools, id] : draft.tools.filter((x) => x !== id) })} />
                    <span className="min-w-0 flex-1">
                      <span className="mono block truncate text-[0.72rem]">{id}</span>
                      <span className="mlabel">{meta?.availability || 'native'}{meta?.sensitive ? ' · SENSITIVE' : ''}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="md:col-span-2 border border-warn/50 bg-warn/8 p-2.5 text-[0.75rem] leading-relaxed text-inks">
              Tool permissions are independent of this agent’s instructions: output from a model can never grant itself execution rights.
              Sensitive tools always require explicit operator approval.
            </div>
          </Section>

          <Section title={T("Memory & execution")} code="AGT-MEM">
            <Field label={T("MEMORY MODE")}>
              <Select value={draft.memory} onChange={(e) => upd({ memory: e.target.value as AgentConfig['memory'] })}>
                <option value="none">{T("no memory")}</option>
                <option value="conversation">{T("conversation memory")}</option>
                <option value="project">{T("project memory")}</option>
                <option value="persistent">{T("persistent local memory")}</option>
              </Select>
            </Field>
            <Field label={T("EXECUTION MODE")}>
              <Select value={draft.execution} onChange={(e) => upd({ execution: e.target.value as AgentConfig['execution'] })}>
                <option value="manual">{T("manual")}</option>
                <option value="automatic">{T("automatic")}</option>
                <option value="session">{T("scheduled within active session")}</option>
                <option value="ondemand">{T("on-demand")}</option>
                <option value="trigger">{T("trigger-based")}</option>
              </Select>
            </Field>
            <Field label={T("MEMORY RULES")} className="md:col-span-2">
              <TextArea rows={2} value={draft.memoryRules} onChange={(e) => upd({ memoryRules: e.target.value })} placeholder={T("What to keep, what to forget, what never to store")} />
            </Field>
          </Section>

          <Section title={T("Limits")} code="AGT-LIM">
            {([
              ['tokenBudget', 'TOKEN BUDGET', 1000, 2_000_000, 1000],
              ['maxIterations', 'MAX ITERATIONS', 1, 50, 1],
              ['maxToolCalls', 'MAX TOOL CALLS', 1, 200, 1],
              ['timeoutMs', 'TIMEOUT (MS)', 5000, 600_000, 5000],
              ['maxRetries', 'MAX RETRIES', 0, 8, 1],
              ['priority', 'PRIORITY (1=HIGH)', 1, 10, 1],
              ['concurrency', 'CONCURRENCY LIMIT', 1, 16, 1],
            ] as const).map(([k, label, min, max, step]) => (
              <Field key={k} label={label} hint={String(draft.limits[k])}>
                <input type="range" min={min} max={max} step={step} value={draft.limits[k]}
                  onChange={(e) => upd({ limits: { ...draft.limits, [k]: Number(e.target.value) } })}
                  className="w-full accent-[var(--color-blue)]" />
              </Field>
            ))}
          </Section>

          <Section title={T("Permissions")} code="AGT-PER">
            <Field label={T("PERMISSION MODE")}>
              <Select value={draft.permissions} onChange={(e) => upd({ permissions: e.target.value as AgentConfig['permissions'] })}>
                <option value="readonly">{T("read only")}</option>
                <option value="approval">{T("approval required")}</option>
                <option value="authorized">{T("authorized actions")}</option>
                <option value="restricted">{T("restricted tools")}</option>
              </Select>
            </Field>
            <div className="text-[0.75rem] leading-relaxed text-inks">
              {draft.permissions === 'readonly' && 'This agent can read context and produce text. No tool with side effects will run.'}
              {draft.permissions === 'approval' && 'Every sensitive tool call pauses and waits for the operator to approve it.'}
              {draft.permissions === 'authorized' && 'Pre-authorized actions run without pausing; destructive ones still ask.'}
              {draft.permissions === 'restricted' && 'Only the explicitly allowed tools below are available.'}
            </div>
            <div className="md:col-span-2 flex flex-wrap gap-1.5">
              {TOOL_IDS.map((id) => {
                const on = draft.restrictedTools.includes(id);
                return (
                  <button key={id} onClick={() => upd({ restrictedTools: on ? draft.restrictedTools.filter((x) => x !== id) : [...draft.restrictedTools, id] })}
                    className={cx('mono border px-1.5 py-0.5 text-[0.64rem]', on ? 'border-signal bg-signal text-white' : 'border-rule text-inks hover:border-blue hover:text-blue')}>
                    {id}
                  </button>
                );
              })}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

export default function AgentsView() {
  const T = useT();
  const { s, set, upsertAgent } = useWorkspace();
  const [limit, setLimit] = useState(60);
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');

  const categories = useMemo(() => ['all', ...Array.from(new Set(s.agents.map((a) => a.category)))], [s.agents]);
  const list = useMemo(() => s.agents.filter((a) =>
    (cat === 'all' || a.category === cat) && (a.name + a.role + a.description).toLowerCase().includes(q.toLowerCase())),
  [s.agents, cat, q]);

  const editing = s.ui.editingAgentId;
  const editingAgent = editing === '__new__'
    ? blankAgent(s.providers[0]?.id || 'openai', s.models[0]?.id || 'gpt-6.3-astra', s.agents.length)
    : s.agents.find((a) => a.id === editing);

  if (editingAgent) {
    return <Editor key={editingAgent.id} agent={editingAgent} onClose={() => set((p) => ({ ...p, ui: { ...p.ui, editingAgentId: null } }))} />;
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
        <div>
          <div className="mlabel">{T("STUDIO")}</div>
          <h1 className="cond text-[1.02rem] font-bold uppercase tracking-[0.04em]">{tr(s.settings.lang, 'view.agents')}</h1>
        </div>
        <span className="mono text-[0.72rem] text-inks">{s.agents.length} agents configured</span>
        <span className="flex-1" />
        <div className="flex items-center gap-2 border border-rule bg-panel2 px-2 py-1">
          <Icon d={ICONS.search} size={13} className="text-inkf" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(60); }} placeholder={T("Filter agents…")}
            className="w-full min-w-0 flex-1 bg-transparent text-[0.78rem] placeholder:text-inkf focus:outline-none sm:w-40 sm:flex-none" />
        </div>
        <Select value={cat} onChange={(e) => { setCat(e.target.value); setLimit(60); }} className="w-full py-1 text-[0.75rem] sm:w-40">
          {categories.map((c) => <option key={c} value={c}>{c === 'all' ? 'All categories' : c}</option>)}
        </Select>
        <Btn variant="primary" onClick={() => set((p) => ({ ...p, ui: { ...p.ui, editingAgentId: '__new__' } }))}>
          <Icon d={ICONS.plus} size={13} />{T("NEW AGENT")}
        </Btn>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="table-scroll">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-panel2">
            <tr className="border-b border-rule">
              {['ID', 'AGENT', 'ROLE', 'MODEL', 'TOOLS', 'MEM', 'LIMIT', 'PERM', ''].map((h) => (
                <th key={h} className="mlabel px-3 py-2 text-start font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((a, i) => (
              <tr key={a.id} className="group border-b border-rule/70 transition-colors duration-150 hover:bg-panel2">
                <td className="mono px-3 py-2 text-[0.66rem] text-inkf">AGT-{String(s.agents.indexOf(a) + 1).padStart(3, '0')}</td>
                <td className="px-3 py-2">
                  <button onClick={() => set((p) => ({ ...p, ui: { ...p.ui, editingAgentId: a.id } }))}
                    className="flex items-center gap-2 text-start hover:text-blue">
                    <span className="mono flex h-6 w-6 items-center justify-center text-[0.58rem] font-semibold text-white" style={{ background: a.color }}>{a.avatar}</span>
                    <span className="text-[0.82rem]">{T(a.name)}</span>
                  </button>
                </td>
                <td className="px-3 py-2 text-[0.75rem] text-inks">{a.role}</td>
                <td className="mono px-3 py-2 text-[0.7rem]">{a.modelId}</td>
                <td className="mono px-3 py-2 text-[0.7rem] text-inks">{a.tools.length}</td>
                <td className="mono px-3 py-2 text-[0.7rem] text-inks">{a.memory}</td>
                <td className="mono px-3 py-2 text-[0.7rem] text-inks">{Math.round(a.limits.tokenBudget / 1000)}K · {a.limits.maxIterations}it</td>
                <td className="px-3 py-2"><Chip tone={a.permissions === 'readonly' ? 'ok' : a.permissions === 'approval' ? 'warn' : 'blue'}>{a.permissions}</Chip></td>
                <td className="px-3 py-2 text-end">
                  <span className="flex justify-end gap-1 transition-opacity duration-150 lg:opacity-0 lg:group-hover:opacity-100">
                    <button title={T("Duplicate")} className="mlabel px-1 hover:text-blue"
                      onClick={() => { const c = { ...a, id: `${a.id}-copy${i}`, name: `${a.name} copy`, createdAt: Date.now() }; upsertAgent(c); }}>
                      {T("DUP")}
                    </button>
                    <button title={T("Delete")} className="mlabel px-1 hover:text-signal"
                      onClick={() => set((p) => ({ ...p, agents: p.agents.filter((x) => x.id !== a.id) }))}>{T("DEL")}</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        {!list.length && <div className="px-4 py-10 text-center text-[0.85rem] text-inkf">{T("No agents match this filter.")}</div>}

        {limit < list.length && (
          <div className="flex items-center justify-center gap-3 px-4 py-4">
            <span className="mlabel">SHOWING {limit} OF {list.length}</span>
            <Btn onClick={() => setLimit((l) => l + 120)}>{T("LOAD 120 MORE")}</Btn>
            <Btn onClick={() => setLimit(list.length)}>{T("ALL")}</Btn>
          </div>
        )}
        <div className="border-t border-rule px-4 py-3 text-[0.72rem] text-inks">
          Rows render incrementally — adding another thousand agents does not render a thousand rows at once.
          Templates: {TEMPLATES.length} seeded · limits default {JSON.stringify(defaultLimits()).slice(0, 60)}…
        </div>
      </div>
    </div>
  );
}
