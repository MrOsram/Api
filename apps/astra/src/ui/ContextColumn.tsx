import { useMemo, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import { cx, Btn, Chip, Icon, ICONS, Label } from './primitives';
import { TEMPLATES } from '../lib/agents';
import { validateGraph } from '../lib/graph';
import { tr } from '../lib/i18n';
import { fmtTokens } from '../lib/tokens';
import { notify } from './feedback';

export default function ContextColumn({ onClose }: { onClose?: () => void } = {}) {
  const T = useT();
  const { s, set, newConversation, removeConversation, addFromTemplate } = useWorkspace();
  const lang = s.settings.lang;
  const t = (k: string) => tr(lang, k);
  const [q, setQ] = useState('');
  const view = s.ui.view;

  const project = s.projects.find((p) => p.id === s.activeProjectId) || s.projects[0];

  const conversations = useMemo(
    () => s.conversations.filter((c) => c.title.toLowerCase().includes(q.toLowerCase())).slice(0, 200),
    [s.conversations, q],
  );
  const agents = useMemo(
    () => s.agents.filter((a) => (a.name + a.role + a.category).toLowerCase().includes(q.toLowerCase())),
    [s.agents, q],
  );

  const head = (
    <div className="border-b border-rule px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="mlabel">{T("PROJECT")}</span>
        <button onClick={() => onClose?.()} aria-label={T("Close")}
          className="mlabel ms-auto border border-rule px-1.5 py-0.5 hover:border-signal hover:text-signal lg:hidden">✕</button>
        <select
          value={s.activeProjectId} aria-label={T("Active project")}
          onChange={(e) => set((p) => ({ ...p, activeProjectId: e.target.value }))}
          className="mono max-w-[140px] truncate border border-rule bg-panel2 px-1 py-0.5 text-[0.66rem] focus:border-blue focus:outline-none"
        >
          {s.projects.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
        </select>
        <button
          onClick={() => set((p) => {
            const pr = { id: `prj-${Date.now().toString(36)}`, name: `Project ${p.projects.length + 1}`, instructions: '', memory: [], budgetTokens: 200_000, budgetUsd: 20, createdAt: Date.now() };
            return { ...p, projects: [...p.projects, pr], activeProjectId: pr.id };
          })}
          className="mlabel border border-rule px-1.5 py-0.5 hover:border-blue hover:text-blue" title={T("New project")}>＋</button>
      </div>
      <div className="cond mt-1 truncate text-[0.95rem] font-bold uppercase tracking-[0.04em]">{project?.name}</div>
      <div className="mlabel mt-1">{s.agents.length} {T("AGENTS")} · {s.graphs.length} {T("GRAPHS")} · {s.conversations.length} {T("SESSIONS")}</div>
      {project?.instructions && <div className="mt-1.5 border-s-2 border-blue ps-2 text-[0.7rem] leading-snug text-inks">{project.instructions.slice(0, 140)}</div>}
    </div>
  );

  const searchBox = (
    <div className="border-b border-rule px-3 py-2">
      <div className="flex items-center gap-2 border border-rule bg-panel px-2 py-1.5 focus-within:border-blue">
        <Icon d={ICONS.search} size={14} className="text-inkf" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ui.search')}
          className="w-full bg-transparent text-[0.8rem] placeholder:text-inkf focus:outline-none" aria-label={T("Search")} />
        {q && <button onClick={() => setQ('')} className="mlabel hover:text-signal">{T("CLR")}</button>}
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-panel">
      {head}
      {view !== 'settings' && view !== 'ops' && view !== 'connect' && searchBox}

      {view === 'chat' && (
        <>
          <div className="flex gap-1.5 border-b border-rule px-3 py-2">
            <Btn variant="primary" className="flex-1" onClick={() => newConversation()}>{t('ui.new')} SESSION</Btn>
          </div>
          <ul className="flex-1">
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => set((p) => ({ ...p, ui: { ...p.ui, activeConversationId: c.id } }))}
                  className={cx('group flex w-full items-start gap-2 border-b border-rule/70 px-3 py-2 text-start transition-colors duration-150',
                    s.ui.activeConversationId === c.id ? 'bg-bluep' : 'hover:bg-panel2')}
                >
                  <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', c.messages.some((m) => m.error) ? 'bg-signal' : c.messages.length ? 'bg-blue' : 'bg-inkf')} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.8rem]">{c.title}</span>
                    <span className="mlabel mt-0.5 block">{c.mode.toUpperCase()} · {c.messages.length} MSG · {fmtTokens(c.contextTokens)}</span>
                  </span>
                  <span onClick={(e) => {
                    e.stopPropagation();
                    const snapshot = s.conversations;
                    const wasActive = s.ui.activeConversationId === c.id;
                    removeConversation(c.id);
                    notify('Session “{title}” deleted'.replace('{title}', c.title), 'info', () => set((p) => ({
                      ...p,
                      conversations: snapshot,
                      ui: { ...p.ui, activeConversationId: wasActive ? c.id : p.ui.activeConversationId },
                    })));
                  }}
                    className="p-1 opacity-100 transition-opacity hover:text-signal lg:opacity-0 lg:group-hover:opacity-100" role="button" aria-label={T("Delete")}>
                    <Icon d={ICONS.trash} size={13} className="text-signal" />
                  </span>
                </button>
              </li>
            ))}
            {!conversations.length && <li className="px-3 py-6 text-center text-[0.78rem] text-inkf">{T("No sessions match.")}</li>}
          </ul>
        </>
      )}

      {view === 'agents' && (
        <>
          <div className="grid grid-cols-2 gap-1.5 border-b border-rule px-3 py-2">
            <Btn variant="primary" onClick={() => addFromTemplate('coding')}>{T("FROM TEMPLATE")}</Btn>
            <Btn onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'agents', editingAgentId: '__new__' } }))}>{T("BLANK")}</Btn>
          </div>
          <div className="border-b border-rule px-3 py-2">
            <Label className="mb-1.5">{T("Templates")}</Label>
            <div className="flex flex-wrap gap-1">
              {TEMPLATES.map((tp) => (
                <button key={tp.id} onClick={() => addFromTemplate(tp.id)} title={tp.description}
                  className="mono border border-rule px-1.5 py-0.5 text-[0.62rem] text-inks transition-colors duration-150 hover:border-blue hover:text-blue">
                  {tp.name.replace(' Agent', '').replace(' Developer', ' Dev').toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <ul className="flex-1">
            {agents.slice(0, 300).map((a) => (
              <li key={a.id}>
                <button onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'agents', editingAgentId: a.id } }))}
                  className={cx('flex w-full items-center gap-2 border-b border-rule/70 px-3 py-2 text-start hover:bg-panel2',
                    s.ui.editingAgentId === a.id && 'bg-bluep')}>
                  <span className="mono flex h-6 w-6 shrink-0 items-center justify-center text-[0.58rem] font-semibold text-white" style={{ background: a.color }}>{a.avatar}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.79rem]">{T(a.name)}</span>
                    <span className="mlabel block">{a.role} · {a.modelId}</span>
                  </span>
                </button>
              </li>
            ))}
            {!agents.length && <li className="px-3 py-6 text-center text-[0.78rem] text-inkf">{T("No agents match.")}</li>}
          </ul>
          {agents.length > 300 && <div className="mlabel border-t border-rule px-3 py-2">SHOWING 300 OF {agents.length} — NARROW THE SEARCH</div>}
        </>
      )}

      {view === 'graph' && (
        <>
          <ul className="border-b border-rule">
            {s.graphs.map((g) => {
              const v = validateGraph(g);
              return (
                <li key={g.id}>
                  <button onClick={() => set((p) => ({ ...p, ui: { ...p.ui, activeGraphId: g.id } }))}
                    className={cx('w-full border-b border-rule/70 px-3 py-2 text-start hover:bg-panel2',
                      s.ui.activeGraphId === g.id && 'bg-bluep')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[0.8rem]">{g.name}</span>
                      <span className={cx('mono text-[0.62rem]', v.ok ? 'text-ok' : 'text-signal')}>{v.ok ? 'VALID' : 'ISSUES'}</span>
                    </div>
                    <div className="mlabel mt-0.5">{g.nodes.length} NODES · {g.edges.length} EDGES</div>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="px-3 py-2">
            <Label className="mb-1.5">{T("Add node")}</Label>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {s.agents.slice(0, 120).map((a) => (
                <button key={a.id}
                  onClick={() => {
                    const g = s.graphs.find((x) => x.id === s.ui.activeGraphId);
                    if (!g) return;
                    set((p) => ({ ...p, graphs: p.graphs.map((x) => x.id === g.id ? {
                      ...x, nodes: [...x.nodes, { id: `n${Date.now().toString(36)}`, agentId: a.id, x: 60 + (x.nodes.length % 6) * 150, y: 60 + Math.floor(x.nodes.length / 6) * 120 }],
                    } : x) }));
                  }}
                  className="flex w-full items-center gap-2 border border-rule px-2 py-1 text-start hover:border-blue">
                  <span className="h-2 w-2 shrink-0" style={{ background: a.color }} />
                  <span className="truncate text-[0.74rem]">{T(a.name)}</span>
                  <span className="mlabel ms-auto">{a.category.slice(0, 8).toUpperCase()}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {view === 'providers' && (
        <ul className="flex-1">
          {s.providers.map((p) => (
            <li key={p.id}>
              <button onClick={() => set((st) => ({ ...st, ui: { ...st.ui, selectedProviderId: p.id } }))}
                className={cx('w-full border-b border-rule/70 px-3 py-2 text-start hover:bg-panel2',
                  s.ui.selectedProviderId === p.id && 'bg-bluep')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[0.8rem]">{p.name}</span>
                  <span className={cx('mono text-[0.6rem]', p.lastError ? 'text-signal' : p.keys.length ? 'text-ok' : 'text-inkf')}>
                    {p.lastError ? 'ERR' : p.keys.length ? 'KEY' : '—'}
                  </span>
                </div>
                <div className="mlabel mt-0.5 truncate">{p.baseUrl.replace(/^https?:\/\//, '')}</div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {view === 'ops' && (
        <div className="space-y-3 px-3 py-3">
          <div className="border border-rule bg-panel2 p-2.5">
            <Label className="mb-1.5">{T("Session usage")}</Label>
            <div className="mono space-y-1 text-[0.74rem]">
              <div className="flex justify-between"><span className="mlabel">{T("RECORDS")}</span><span>{s.usage.length}</span></div>
              <div className="flex justify-between"><span className="mlabel">{T("TOOLS")}</span><span>{s.tools.filter((x) => x.enabled).length}/{s.tools.length}</span></div>
              <div className="flex justify-between"><span className="mlabel">{T("SKILLS")}</span><span>{s.skills.length}</span></div>
            </div>
          </div>
          <div className="border border-rule bg-panel2 p-2.5">
            <Label className="mb-1.5">{T("Honest availability")}</Label>
            <ul className="space-y-1.5">
              {s.tools.filter((x) => x.availability !== 'native').slice(0, 8).map((tool) => (
                <li key={tool.id} className="text-[0.7rem] leading-snug">
                  <span className="mono text-inks">{tool.id}</span>
                  <span className={cx('mlabel ms-1', tool.availability === 'unavailable' ? 'text-signal' : 'text-warn')}>{tool.availability}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {view === 'connect' && (
        <div className="space-y-3 px-3 py-3">
          <div className="border border-rule bg-panel2 p-2.5">
            <Label className="mb-1.5">GitHub</Label>
            <p className="text-[0.72rem] leading-snug text-inks">{t('cn.ro')} Uses your personal access token against api.github.com, read-only by default.</p>
          </div>
          <div className="border border-rule bg-panel2 p-2.5">
            <Label className="mb-1.5">{T("Browser automation")}</Label>
            <p className="text-[0.72rem] leading-snug text-inks">{T("A web page cannot reach Chromium tabs or CDP. Shown as unavailable until an extension or automation provider is connected.")}</p>
          </div>
          <div className="border border-rule bg-panel2 p-2.5">
            <Label className="mb-1.5">{T("Research")}</Label>
            <p className="text-[0.72rem] leading-snug text-inks">{T("Runs through your model’s native web-search tool or your own search API key. No fabricated results.")}</p>
          </div>
        </div>
      )}

      {view === 'settings' && (
        <div className="space-y-3 px-3 py-3">
          <div className="flex items-center justify-between border border-rule bg-panel2 px-2.5 py-2">
            <span className="mlabel">{T("THEME")}</span>
            <button onClick={() => set((p) => ({ ...p, settings: { ...p.settings, theme: p.settings.theme === 'vellum' ? 'board' : 'vellum' } }))}
              className="mono border border-rule px-2 py-0.5 text-[0.68rem] hover:border-blue hover:text-blue">
              {s.settings.theme.toUpperCase()}
            </button>
          </div>
          <div className="flex items-center justify-between border border-rule bg-panel2 px-2.5 py-2">
            <span className="mlabel">{T("LANGUAGE")}</span>
            <button onClick={() => set((p) => ({ ...p, settings: { ...p.settings, lang: p.settings.lang === 'en' ? 'fa' : 'en' } }))}
              className="mono border border-rule px-2 py-0.5 text-[0.68rem] hover:border-blue hover:text-blue">
              {s.settings.lang === 'en' ? 'ENGLISH' : 'فارسی'}
            </button>
          </div>
          <div className="border border-rule bg-panel2 p-2.5">
            <Label className="mb-1.5">{T("Security status")}</Label>
            <div className="space-y-1.5">
              <Chip tone={s.settings.persistKeys ? 'warn' : 'ok'}>{s.settings.persistKeys ? 'KEYS ENCRYPTED AT REST' : 'KEYS SESSION-ONLY'}</Chip>
              <Chip tone="ok">{T("NO TELEMETRY")}</Chip>
              <Chip tone="ok">{T("NO BACKEND")}</Chip>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
