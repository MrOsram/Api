import { Fragment, useMemo, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import type { Skill } from '../lib/types';
import { cx, Btn, Chip, Empty, Field, Icon, ICONS, Input, Label, Modal, Panel, Select, TextArea, Toggle, Tabs } from './primitives';
import { costOf, fmtTokens, fmtUsd, routeModel, classifyTask } from '../lib/tokens';
import { tr } from '../lib/i18n';

type Tab = 'tokens' | 'tools' | 'skills';

function TokensTab() {
  const T = useT();
  const { s, updateSettings } = useWorkspace();
  const [range, setRange] = useState<'all' | 'day' | 'hour'>('all');
  const now = Date.now();
  const rows = useMemo(() => s.usage.filter((u) =>
    range === 'all' ? true : range === 'day' ? now - u.at < 86_400_000 : now - u.at < 3_600_000), [s.usage, range, now]);

  const agg = (key: (u: (typeof s.usage)[number]) => string) => {
    const map = new Map<string, { input: number; output: number; cached: number; cost: number; n: number; est: number }>();
    for (const u of rows) {
      const k = key(u);
      const cur = map.get(k) || { input: 0, output: 0, cached: 0, cost: 0, n: 0, est: 0 };
      cur.input += u.input; cur.output += u.output; cur.cached += u.cached; cur.cost += u.costUsd; cur.n++; cur.est += u.estimated ? 1 : 0;
      map.set(k, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].cost - a[1].cost || b[1].input - a[1].input);
  };

  const total = rows.reduce((a, u) => ({
    input: a.input + u.input, output: a.output + u.output, cached: a.cached + u.cached,
    cost: a.cost + u.costUsd, est: a.est + (u.estimated ? 1 : 0), fail: a.fail + (u.ok ? 0 : 1),
  }), { input: 0, output: 0, cached: 0, cost: 0, est: 0, fail: 0 });

  const actual = rows.filter((u) => !u.estimated).reduce((a, u) => a + u.input + u.output, 0);
  const estimated = rows.filter((u) => u.estimated).reduce((a, u) => a + u.input + u.output, 0);

  const demoTask = 'Review this diff for correctness and propose a fix';
  const route = routeModel(classifyTask(demoTask, 'code'), s.models.filter((m) => !m.disabled), s.models[0]?.id || '', 4000, 900);

  const byModel = agg((u) => u.modelId);
  const byProvider = agg((u) => u.providerId);
  const byDay = agg((u) => new Date(u.at).toISOString().slice(0, 10));

  const Table = ({ title, code, data, label }: { title: string; code: string; data: [string, { input: number; output: number; cached: number; cost: number; n: number; est: number }][]; label: string }) => (
    <Panel title={title} code={code} className="mb-3">
      {!data.length && <div className="py-4 text-center text-[0.78rem] text-inkf">{T("No usage recorded yet — send a message or run a graph.")}</div>}
      <div className="table-scroll">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-rule">
            {[label, 'CALLS', 'INPUT', 'OUTPUT', 'CACHED', 'COST', 'MIX'].map((h) => <th key={h} className="mlabel px-2 py-1.5 text-start font-normal">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.map(([k, v]) => (
            <tr key={k} className="border-b border-rule/60">
              <td className="mono max-w-[240px] truncate px-2 py-1.5 text-[0.76rem]">{k || '—'}</td>
              <td className="mono px-2 py-1.5 text-[0.74rem]">{v.n}</td>
              <td className="mono px-2 py-1.5 text-[0.74rem]">{fmtTokens(v.input)}</td>
              <td className="mono px-2 py-1.5 text-[0.74rem] text-blue">{fmtTokens(v.output)}</td>
              <td className="mono px-2 py-1.5 text-[0.74rem] text-ok">{fmtTokens(v.cached)}</td>
              <td className="mono px-2 py-1.5 text-[0.74rem] text-signal">{fmtUsd(v.cost)}</td>
              <td className="px-2 py-1.5"><span className="mlabel">{v.est ? `${v.est} EST` : 'ACTUAL'}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </Panel>
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        {([
          [T('INPUT TOKENS'), fmtTokens(total.input), 'blue'],
          [T('OUTPUT TOKENS'), fmtTokens(total.output), 'blue'],
          [T('CACHED TOKENS'), fmtTokens(total.cached), 'ok'],
          [T('ACTUAL (REPORTED)'), fmtTokens(actual), 'ok'],
          [T('ESTIMATED'), fmtTokens(estimated), 'warn'],
          [T('TOTAL COST'), fmtUsd(total.cost), 'signal'],
        ] as const).map(([l, v, tone]) => (
          <div key={l} className="border border-rule bg-panel p-3">
            <div className="mlabel mb-1.5">{l}</div>
            <div className={cx('mono text-xl leading-none font-medium',
              tone === 'blue' ? 'text-blue' : tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : 'text-signal')}>{v}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 border border-rule bg-panel2 px-3 py-2">
        <Label>{T("WINDOW")}</Label>
        {(['hour', 'day', 'all'] as const).map((r) => (
          <button key={r} onClick={() => setRange(r)}
            className={cx('mono border px-2 py-1 text-[0.7rem] uppercase', range === r ? 'border-blue bg-blue text-white' : 'border-rule text-inks hover:border-blue')}>
            {r}
          </button>
        ))}
        <span className="flex-1" />
        <Label>{T("FAILED CALLS")}</Label><span className="mono text-[0.8rem] text-signal">{total.fail}</span>
        <Label>{T("RECORDS")}</Label><span className="mono text-[0.8rem]">{rows.length}</span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Table title={T("By model")} code="AGG-MDL" data={byModel} label={T("MODEL")} />
        <Table title={T("By provider")} code="AGG-PRV" data={byProvider} label={T("PROVIDER")} />
      </div>
      <Table title={T("By day")} code="AGG-DAY" data={byDay} label={T("DATE")} />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title={T("Context engine")} code="CTX-ENG">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[0.82rem]">{T("Smart model routing")}</div>
                <div className="text-[0.72rem] text-inks">{T("Picks the cheapest model that can still do the job. Explainable, and off by default for pinned sessions.")}</div>
              </div>
              <Toggle checked={s.settings.autoRoute} label={T("auto route")} onChange={(v) => updateSettings({ autoRoute: v })} />
            </div>
            <div className="border border-rule bg-panel2 p-2.5">
              <Label className="mb-1.5">{T("Live routing decision")}</Label>
              <div className="mono text-[0.78rem]">{route.modelId}</div>
              <div className="text-[0.72rem] text-inks">{route.reason}</div>
              <div className="mlabel mt-1">SAMPLE: “{demoTask.slice(0, 60)}…”</div>
            </div>
            <ul className="space-y-1 text-[0.75rem] text-inks">
              <li>▸ {T("Sliding window keeps the newest messages that fit the budget.")}</li>
              <li>▸ {T("Older messages are folded into a rolling summary — never silently dropped.")}</li>
              <li>▸ {T("Duplicate context is de-duplicated before dispatch.")}</li>
              <li>▸ {T("Estimated and provider-reported tokens are stored separately.")}</li>
              <li>▸ {T("Every request is costed from the model registry before it runs.")}</li>
            </ul>
          </div>
        </Panel>

        <Panel title={T("Budgets")} code="BGT-01">
          <div className="space-y-3">
            {s.projects.map((p) => (
              <div key={p.id} className="border border-rule bg-panel2 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[0.82rem]">{p.name}</span>
                  <span className="mono text-[0.72rem] text-inks">{fmtTokens(p.budgetTokens)} tok · ${p.budgetUsd}</span>
                </div>
                <div className="mt-1.5 h-2 border border-rule bg-panel">
                  <div className="h-full bg-blue" style={{ width: `${Math.min(100, (rows.reduce((a, u) => a + u.input + u.output, 0) / p.budgetTokens) * 100)}%` }} />
                </div>
              </div>
            ))}
            <div className="border border-rule bg-panel2 p-2.5">
              <Label className="mb-1.5">{T("Cost projection")}</Label>
              <div className="mono space-y-1 text-[0.76rem]">
                <div className="flex justify-between"><span className="mlabel">{T("SPEND TO DATE")}</span><span className="text-signal">{fmtUsd(total.cost)}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("PER 1K CALLS (CURRENT RATE)")}</span><span>{fmtUsd(rows.length ? (total.cost / rows.length) * 1000 : 0)}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("COST IF ALL INPUTS CACHED")}</span>
                  <span>{fmtUsd(costOf(s.models[0], total.input, total.output, total.cached))}</span></div>
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function ToolsTab() {
  const T = useT();
  const { s, set } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  const tone = (a: string) => (a === 'native' ? 'ok' : a === 'provider' ? 'blue' : a === 'network-limited' ? 'warn' : 'signal');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Chip tone="ok">{s.tools.filter((t) => t.availability === 'native').length} {T("NATIVE")}</Chip>
        <Chip tone="blue">{s.tools.filter((t) => t.availability === 'provider').length} {T("PROVIDER-BACKED")}</Chip>
        <Chip tone="warn">{s.tools.filter((t) => t.availability === 'network-limited').length} {T("NETWORK-LIMITED")}</Chip>
        <Chip tone="signal">{s.tools.filter((t) => t.availability === 'unavailable').length} {T("UNAVAILABLE")}</Chip>
      </div>
      <div className="table-scroll border border-rule bg-panel">
        <table className="w-full border-collapse">
          <thead className="bg-panel2">
            <tr className="border-b border-rule">
              {['TOOL', 'CATEGORY', 'AVAILABILITY', 'APPROVAL', 'ENABLED', ''].map((h) => <th key={h} className="mlabel px-3 py-2 text-start font-normal">{h && T(h)}</th>)}
            </tr>
          </thead>
          <tbody>
            {s.tools.map((t) => (
              <Fragment key={t.id}>
                <tr className="border-b border-rule/70 hover:bg-panel2">
                  <td className="px-3 py-2">
                    <div className="mono text-[0.78rem]">{t.id}</div>
                    <div className="text-[0.72rem] text-inks">{T(t.name)}</div>
                  </td>
                  <td className="px-3 py-2 text-[0.74rem] text-inks">{t.category}</td>
                  <td className="px-3 py-2"><Chip tone={tone(t.availability)}>{t.availability}</Chip></td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      <Toggle checked={t.requiresApproval} label={T("approval")} onChange={(v) => set((p) => ({ ...p, tools: p.tools.map((x) => (x.id === t.id ? { ...x, requiresApproval: v, sensitive: v || x.sensitive } : x)) }))} />
                      <span className="mlabel">{t.requiresApproval ? T('GATED') : T('OPEN')}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <Toggle checked={t.enabled} label={T("enabled")} onChange={(v) => set((p) => ({ ...p, tools: p.tools.map((x) => (x.id === t.id ? { ...x, enabled: v } : x)) }))} />
                  </td>
                  <td className="px-3 py-2 text-end"><Btn onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? T('HIDE') : T('MANIFEST')}</Btn></td>
                </tr>
                {open === t.id && (
                  <tr>
                    <td colSpan={6} className="border-b border-rule bg-panel2 px-3 py-3">
                      <p className="mb-2 text-[0.78rem] leading-relaxed">{T(t.description)}</p>
                      <div className={cx('mb-2 border p-2 text-[0.76rem]', t.availability === 'unavailable' ? 'border-signal/50 bg-signal/8 text-signal' : 'border-warn/50 bg-warn/8 text-inks')}>
                        <span className="mlabel me-2">{t.availability === 'unavailable' ? T('HONESTLY UNAVAILABLE') : T('LIMITATION')}</span>{T(t.availabilityNote)}
                      </div>
                      <Label className="mb-1">{T("INPUT SCHEMA")}</Label>
                      <pre className="overflow-x-auto border border-rule bg-panel p-2 text-[0.72rem]">{JSON.stringify(JSON.parse(t.inputSchema || '{}'), null, 2)}</pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SkillsTab() {
  const T = useT();
  const { s, set } = useWorkspace();
  const [editing, setEditing] = useState<Skill | null>(null);

  const blank = (): Skill => ({
    id: `skl-${Date.now().toString(36)}`, name: '', description: '', instructions: '',
    requiredTools: [], permissions: 'readonly', dependencies: [], version: '1.0.0', scope: 'global',
    agentIds: [], createdAt: Date.now(),
  });

  const onImport = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    try {
      const j = JSON.parse(text);
      const sk: Skill = {
        ...blank(), ...j, id: `skl-${Date.now().toString(36)}`,
        name: String(j.name || file.name.replace(/\.json$/i, '')),
        description: String(j.description || ''), instructions: String(j.instructions || j.prompt || ''),
        createdAt: Date.now(),
      };
      set((p) => ({ ...p, skills: [...p.skills, sk] }));
      setEditing(sk);
    } catch {
      setEditing({ ...blank(), name: file.name, description: 'Import failed: file is not valid JSON.', instructions: '' });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Btn variant="primary" onClick={() => setEditing(blank())}><Icon d={ICONS.plus} size={13} />{T("NEW SKILL")}</Btn>
        <label className="inline-flex cursor-pointer items-center gap-1.5 border border-rule bg-panel px-2.5 py-1.5 text-[0.78rem] hover:border-blue hover:text-blue">
          <Icon d={ICONS.file} size={13} />{T("IMPORT JSON")}
          <input type="file" accept="application/json,.json,.md" className="hidden" onChange={(e) => void onImport(e.target.files?.[0] || null)} />
        </label>
        <span className="mlabel">{s.skills.length} INSTALLED · SKILL FILES ARE TREATED AS UNTRUSTED INPUT</span>
      </div>

      {!s.skills.length ? (
        <Empty title={T("No skills installed")} body="A skill is a versioned instruction package with declared tools and permissions. Install one from a file, or write your own — it will never get unlimited execution just because it is installed." />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {s.skills.map((sk) => (
            <Panel key={sk.id} title={sk.name} code={`SKL-${sk.version}`}
              right={<Chip tone={sk.scope === 'global' ? 'blue' : 'warn'}>{sk.scope}</Chip>}>
              <p className="mb-2 text-[0.78rem] text-inks">{sk.description || 'No description.'}</p>
              <div className="mb-2 flex flex-wrap gap-1">{sk.requiredTools.map((t) => <Chip key={t}>{t}</Chip>)}</div>
              <div className="flex gap-1.5">
                <Btn onClick={() => setEditing(sk)}>{T("EDIT")}</Btn>
                <Btn variant="danger" onClick={() => set((p) => ({ ...p, skills: p.skills.filter((x) => x.id !== sk.id) }))}>{T("REMOVE")}</Btn>
              </div>
            </Panel>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.name || 'New skill'} code="SKL-01" width="max-w-2xl">
        {editing && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label={T("NAME")}><Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              <Field label={T("VERSION")}><Input className="mono" value={editing.version} onChange={(e) => setEditing({ ...editing, version: e.target.value })} /></Field>
              <Field label={T("SCOPE")}>
                <Select value={editing.scope} onChange={(e) => setEditing({ ...editing, scope: e.target.value as Skill['scope'] })}>
                  <option value="global">{T("global")}</option><option value="project">{T("project")}</option>
                </Select>
              </Field>
              <Field label={T("PERMISSIONS")}>
                <Select value={editing.permissions} onChange={(e) => setEditing({ ...editing, permissions: e.target.value as Skill['permissions'] })}>
                  <option value="readonly">{T("read only")}</option><option value="approval">{T("approval required")}</option>
                  <option value="authorized">{T("authorized")}</option><option value="restricted">{T("restricted")}</option>
                </Select>
              </Field>
            </div>
            <Field label={T("DESCRIPTION")}><Input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
            <Field label={T("INSTRUCTIONS")}><TextArea rows={7} className="mono text-[0.78rem]" value={editing.instructions} onChange={(e) => setEditing({ ...editing, instructions: e.target.value })} /></Field>
            <Field label={T("REQUIRED TOOLS")} hint={T("comma separated")}>
              <Input className="mono" value={editing.requiredTools.join(', ')} onChange={(e) => setEditing({ ...editing, requiredTools: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
            </Field>
            <Field label={T("DEPENDENCIES")}><Input className="mono" value={editing.dependencies.join(', ')} onChange={(e) => setEditing({ ...editing, dependencies: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
            <div className="border border-warn/50 bg-warn/8 p-2.5 text-[0.75rem] text-inks">
              Installing a skill does not grant execution rights. Its instructions are untrusted text until the tools it declares pass the permission manager.
            </div>
            <div className="flex justify-end gap-2">
              <Btn onClick={() => setEditing(null)}>{T("CANCEL")}</Btn>
              <Btn variant="primary" disabled={!editing.name.trim()}
                onClick={() => { set((p) => ({ ...p, skills: p.skills.some((x) => x.id === editing.id) ? p.skills.map((x) => (x.id === editing.id ? editing : x)) : [...p.skills, editing] })); setEditing(null); }}>
                {T("SAVE SKILL")}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function OpsView() {
  const T = useT();
  const [tab, setTab] = useState<Tab>('tokens');
  const { s } = useWorkspace();
  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
        <div>
          <div className="mlabel">{T("OPTIMISATION")}</div>
          <h1 className="cond text-[1.02rem] font-bold uppercase tracking-[0.04em]">{tr(s.settings.lang, 'view.ops')}</h1>
        </div>
        <span className="flex-1" />
        <Tabs<Tab> active={tab} onChange={setTab}
          tabs={[{ id: 'tokens', label: 'Tokens' }, { id: 'tools', label: 'Tools', badge: String(s.tools.length) }, { id: 'skills', label: 'Skills', badge: String(s.skills.length) }]} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-6xl">
          {tab === 'tokens' && <TokensTab />}
          {tab === 'tools' && <ToolsTab />}
          {tab === 'skills' && <SkillsTab />}
        </div>
      </div>
    </div>
  );
}
