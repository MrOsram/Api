import React, { useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace, type ViewId } from '../store';
import { cx, Icon, ICONS, Label, Chip } from './primitives';
import { tp, tr } from '../lib/i18n';
import { KeyVault } from '../lib/storage';
import { fmtTokens, fmtUsd } from '../lib/tokens';
import type { PaletteAction } from './feedback';

export const VIEWS: { id: ViewId; icon: string; key: string; short: string }[] = [
  { id: 'chat', icon: ICONS.chat, key: 'nav.chat', short: 'CHAT' },
  { id: 'agents', icon: ICONS.agents, key: 'nav.agents', short: 'AGENTS' },
  { id: 'graph', icon: ICONS.graph, key: 'nav.graph', short: 'GRAPH' },
  { id: 'providers', icon: ICONS.plug, key: 'nav.providers', short: 'MODELS' },
  { id: 'ops', icon: ICONS.ops, key: 'nav.ops', short: 'OPS' },
  { id: 'connect', icon: ICONS.link, key: 'nav.connect', short: 'GIT' },
  { id: 'settings', icon: ICONS.gear, key: 'nav.settings', short: 'CONF' },
];

/** The mark: a graph node with three typed edges, drawn as vector. */
export function Mark({ size = 26, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path d="M16 6.5 L25.5 12 L25.5 22 L16 27.5 L6.5 22 L6.5 12 Z" stroke="currentColor" strokeWidth="1.3" />
      <path d="M16 6.5 L16 15 M16 15 L25.5 22 M16 15 L6.5 22" stroke="currentColor" strokeWidth="1.1" opacity=".75" />
      <circle cx="16" cy="6.5" r="2.6" fill="currentColor" />
      <circle cx="25.5" cy="22" r="2.1" fill="currentColor" opacity=".7" />
      <circle cx="6.5" cy="22" r="2.1" fill="currentColor" opacity=".7" />
      <circle cx="16" cy="15" r="1.7" fill="var(--color-signal)" />
    </svg>
  );
}

export function Rail() {
  const T = useT();
  const { s, set, updateSettings } = useWorkspace();
  const lang = s.settings.lang;
  const t = (k: string) => tr(lang, k);
  return (
    <nav className="z-30 flex w-14 shrink-0 flex-col items-center border-e border-rule bg-panel2 py-2" aria-label={T("Primary")}>
      <div className="mb-3 text-blue" title={T("Astra Workbench")}><Mark /></div>
      <div className="flex flex-1 flex-col gap-0.5">
        {VIEWS.map((v) => (
          <button
            key={v.id} title={t(v.key)} aria-label={t(v.key)} aria-current={s.ui.view === v.id}
            onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: v.id } }))}
            className={cx('group relative flex h-10 w-10 items-center justify-center border transition-colors duration-150',
              s.ui.view === v.id ? 'border-blue bg-blue text-white' : 'border-transparent text-inks hover:border-rule hover:text-ink')}
          >
            <Icon d={v.icon} size={17} />
            {s.ui.view === v.id && <span className="absolute -end-[1px] top-1/2 h-5 w-[2px] -translate-y-1/2 bg-signal" />}
          </button>
        ))}
      </div>
      <button
        title={s.settings.lang === 'en' ? 'فارسی' : 'English'}
        onClick={() => updateSettings({ lang: s.settings.lang === 'en' ? 'fa' : 'en' })}
        className="mono mb-1 flex h-9 w-10 items-center justify-center border border-rule text-[0.68rem] text-inks hover:border-blue hover:text-blue"
      >{s.settings.lang === 'en' ? 'فا' : 'EN'}</button>
      <button
        title={T("Toggle theme")}
        onClick={() => updateSettings({ theme: s.settings.theme === 'vellum' ? 'board' : 'vellum' })}
        className="flex h-9 w-10 items-center justify-center border border-rule text-inks hover:border-blue hover:text-blue"
      ><Icon d={s.settings.theme === 'vellum' ? ICONS.sun : ICONS.lock} size={15} /></button>
    </nav>
  );
}

/* ------------------------------ bottom ticker ----------------------------- */

export function Ticker() {
  const T = useT();
  const { s } = useWorkspace();
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const i = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(i);
  }, []);

  const totals = useMemo(() => {
    let input = 0, output = 0, cached = 0, cost = 0, est = 0, fails = 0;
    for (const u of s.usage) { input += u.input; output += u.output; cached += u.cached; cost += u.costUsd; if (u.estimated) est++; if (!u.ok) fails++; }
    return { input, output, cached, cost, est, fails };
  }, [s.usage]);

  const keysInMemory = KeyVault.count();
  const providersOk = s.providers.filter((p) => p.enabled && p.keys.length).length;
  const conv = s.conversations.find((c) => c.id === s.ui.activeConversationId);
  const ctxPct = conv && conv.budgetTokens ? Math.min(100, Math.round((conv.contextTokens / conv.budgetTokens) * 100)) : 0;

  const cell = (label: string, value: React.ReactNode, tone?: string) => (
    <div className="flex shrink-0 items-baseline gap-2 border-e border-rule px-3 py-1">
      <span className="mlabel">{label}</span>
      <span className={cx('mono text-[0.72rem] font-medium', tone || 'text-ink')}>{value}</span>
    </div>
  );

  return (
    <footer className="z-30 flex h-8 shrink-0 items-stretch overflow-x-auto border-t border-rule bg-panel2" aria-label={T("Status")}>
      <div className="flex shrink-0 items-center gap-2 border-e border-rule px-3">
        <span className={cx('h-1.5 w-1.5 rounded-full', totals.fails ? 'bg-signal blink' : 'bg-ok')} />
        <span className="mlabel text-inks">{totals.fails ? `${totals.fails} ${T("FAILED")}` : T("NOMINAL")}</span>
      </div>
      {cell(T('TOK IN'), fmtTokens(totals.input))}
      {cell(T('TOK OUT'), fmtTokens(totals.output), 'text-blue')}
      {cell(T('CACHED'), fmtTokens(totals.cached), 'text-ok')}
      {cell(T('COST'), fmtUsd(totals.cost), 'text-signal')}
      {cell(T('CTX'), `${ctxPct}%`, ctxPct > 85 ? 'text-warn' : undefined)}
      {cell(T('AGENTS'), s.agents.length)}
      {cell(T('GRAPH NODES'), s.graphs.reduce((a, g) => a + g.nodes.length, 0))}
      {cell(T('PROVIDERS LIVE'), `${providersOk}/${s.providers.length}`, providersOk ? 'text-ok' : 'text-warn')}
      {cell(T('KEYS IN RAM'), keysInMemory, keysInMemory ? 'text-warn' : 'text-inkf')}
      {cell(T('MODE'), (conv?.mode || 'ask').toUpperCase())}
      <div className="flex-1" />
      <div className="flex shrink-0 items-center gap-3 border-s border-rule px-3">
        <SaveState />
        <span className="mlabel hidden xl:inline">{T("LOCAL-FIRST · NO BACKEND")}</span>
        <span className="mono text-[0.72rem]">{clock.toTimeString().slice(0, 8)}</span>
      </div>
    </footer>
  );
}

/* --------------------------- right instrument strip ------------------------ */

export function InstrumentStrip() {
  const T = useT();
  const { s, stop, regenerate } = useWorkspace();
  const lang = s.settings.lang;
  const t = (k: string) => tr(lang, k);
  const conv = s.conversations.find((c) => c.id === s.ui.activeConversationId);
  const provider = s.providers.find((p) => p.id === (conv?.providerId || s.providers.find((x) => x.enabled)?.id));
  const models = s.models.filter((m) => m.providerId === provider?.id);
  const model = models.find((m) => m.id === conv?.modelId) || models[0];
  const agent = s.agents.find((a) => a.id === conv?.agentId);
  const last = conv?.messages[conv.messages.length - 1];
  const pct = conv && conv.budgetTokens ? Math.min(100, Math.round((conv.contextTokens / conv.budgetTokens) * 100)) : 0;

  const caps = model ? ([
    ['CTX', model.caps.contextWindow ? fmtTokens(model.caps.contextWindow) : '—'],
    ['MAX OUT', model.caps.maxOutput ? fmtTokens(model.caps.maxOutput) : '—'],
    ['IN $/1M', model.caps.inputPrice ?? '—'],
    ['OUT $/1M', model.caps.outputPrice ?? '—'],
    ['STREAM', model.caps.streaming === true ? 'YES' : model.caps.streaming === false ? 'NO' : '?'],
    ['TOOLS', model.caps.tools === true ? 'YES' : model.caps.tools === false ? 'NO' : '?'],
    ['REASON', model.caps.reasoning === true ? 'YES' : model.caps.reasoning === false ? 'NO' : '?'],
    ['SRC', model.source],
  ] as const) : [];

  return (
    <aside className="flex w-full flex-col gap-2 overflow-y-auto border-s border-rule bg-panel2 p-3" aria-label={T("Instruments")}>
      <div className="flex items-baseline justify-between">
        <span className="cond text-[0.82rem] font-bold uppercase tracking-[0.08em]">{T("Instrument strip")}</span>
        <span className="mlabel">{T("PNL-01")}</span>
      </div>

      <section className="border border-rule bg-panel p-2.5">
        <Label className="mb-1.5">{T("Selected model")}</Label>
        <div className="mono truncate text-[0.82rem] font-medium">{model?.id || T("— none —")}</div>
        <div className="mt-0.5 truncate text-[0.7rem] text-inks">{provider?.name}{model?.source === 'unknown' ? ' · specs unverified' : ''}</div>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
          {caps.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-1 border-b border-rule/60 pb-0.5">
              <dt className="mlabel">{k}</dt>
              <dd className="mono truncate text-[0.7rem]">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border border-rule bg-panel p-2.5">
        <div className="mb-1.5 flex items-baseline justify-between">
          <Label>{T("Context budget")}</Label>
          <span className="mono text-[0.7rem]">{conv?.contextTokens.toLocaleString() ?? 0} / {(conv?.budgetTokens ?? 0).toLocaleString()}</span>
        </div>
        <div className="h-2 w-full border border-rule bg-panel2">
          <div className={cx('h-full transition-[width] duration-300', pct > 85 ? 'bg-signal' : 'bg-blue')} style={{ width: `${pct}%` }} />
        </div>
        <div className="mlabel mt-1.5">{pct > 85 ? T("OVER BUDGET — CONTEXT WILL BE PRUNED") : T("SLIDING WINDOW ACTIVE")}</div>
      </section>

      <section className="border border-rule bg-panel p-2.5">
        <Label className="mb-1.5">{T("Active agent")}</Label>
        {agent ? (
          <div className="flex items-center gap-2">
            <span className="mono flex h-7 w-7 items-center justify-center text-[0.62rem] font-semibold text-white" style={{ background: agent.color }}>{agent.avatar}</span>
            <div className="min-w-0">
              <div className="truncate text-[0.8rem] font-medium">{agent.name}</div>
              <div className="mlabel">{agent.role} · {agent.permissions}</div>
            </div>
          </div>
        ) : <div className="text-[0.75rem] text-inkf">{T("Direct chat — no agent bound. Pick one from Agents.")}</div>}
        <div className="mt-2 flex flex-wrap gap-1">
          {agent?.tools.slice(0, 6).map((tl) => <Chip key={tl}>{tl}</Chip>)}
          {agent && agent.tools.length > 6 && <Chip>+{agent.tools.length - 6}</Chip>}
        </div>
      </section>

      <section className="border border-rule bg-panel p-2.5">
        <Label className="mb-1.5">{T("Last exchange")}</Label>
        {last?.usage ? (
          <div className="grid grid-cols-3 gap-2">
            <div><div className="mlabel">{T("IN")}</div><div className="mono text-[0.8rem]">{last.usage.input || '≈'}{last.usage.estimated ? '~' : ''}</div></div>
            <div><div className="mlabel">{T("OUT")}</div><div className="mono text-[0.8rem]">{last.usage.output || '≈'}{last.usage.estimated ? '~' : ''}</div></div>
            <div><div className="mlabel">{T("CACHE")}</div><div className="mono text-[0.8rem]">{last.usage.cached}</div></div>
          </div>
        ) : <div className="text-[0.75rem] text-inkf">{T("No completion yet.")}</div>}
        {last?.error && <div className="mt-2 border border-signal/50 bg-signal/8 p-2 text-[0.72rem] leading-snug text-signal">{last.error}</div>}
        <div className="mt-2 flex gap-1.5">
          <button onClick={() => void regenerate()} disabled={!conv?.messages.length} className="mlabel border border-rule px-2 py-1 hover:border-blue hover:text-blue disabled:opacity-40">{t('chat.regenerate')}</button>
          <button onClick={stop} className="mlabel border border-rule px-2 py-1 hover:border-signal hover:text-signal">{t('ui.stop')}</button>
        </div>
      </section>

      <section className="border border-rule bg-panel p-2.5">
        <Label className="mb-1.5">{T("Provider health")}</Label>
        <ul className="space-y-1">
          {s.providers.slice(0, 6).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-[0.72rem]">{p.name}</span>
              <span className={cx('mono text-[0.62rem]', p.lastOkAt && !p.lastError ? 'text-ok' : p.lastError ? 'text-signal' : 'text-inkf')}>
                {p.lastError ? 'ERR' : p.lastOkAt ? 'OK' : p.keys.length ? 'TESTED?' : 'IDLE'}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

/* ------------------------------ phone chrome ----------------------------- */
/* On a phone the rail and ticker are replaced by a slim top bar that opens the
   same tools as bottom sheets, plus a five-tab nav. Everything here is lg:hidden. */

export function MobileBar({ onMenu, onContext, onStrip, showContext, showStrip }: {
  onMenu: () => void;
  onContext: () => void;
  onStrip: () => void;
  showContext: boolean;
  showStrip: boolean;
}) {
  const T = useT();
  const { s, set } = useWorkspace();
  const lang = s.settings.lang;
  const t = (k: string) => tr(lang, k);
  const current = VIEWS.find((v) => v.id === s.ui.view);
  const conv = s.conversations.find((c) => c.id === s.ui.activeConversationId);

  return (
    <header className="z-20 flex shrink-0 items-center gap-1 border-b border-rule bg-panel2 px-2 py-1.5 pt-[calc(0.375rem+env(safe-area-inset-top))] lg:hidden">
      <button onClick={onMenu} aria-label={T("Open navigation")} aria-haspopup="dialog"
        className="flex h-9 w-9 items-center justify-center border border-rule text-inks active:bg-panel">
        <Icon d={ICONS.menu} size={16} />
      </button>
      <div className="min-w-0 flex-1 ps-1">
        <div className="mlabel truncate">{current ? t(current.key) : 'ASTRA'}</div>
        <div className="truncate text-[0.78rem] leading-tight">
          {s.ui.view === 'chat' ? (conv?.title || T("Untitled session")) : 'Astra Workbench'}
        </div>
      </div>

      {showContext && (
        <button onClick={onContext} aria-label={T("Open context column")}
          className="flex h-9 w-9 items-center justify-center border border-rule text-inks active:bg-panel">
          <Icon d={ICONS.chat} size={16} />
        </button>
      )}
      {showStrip && (
        <button onClick={onStrip} aria-label={T("Open instrument strip")}
          className="flex h-9 w-9 items-center justify-center border border-rule text-inks active:bg-panel">
          <Icon d={ICONS.ops} size={16} />
        </button>
      )}
      <button
        onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'settings' } }))}
        aria-label={t('nav.settings')} aria-current={s.ui.view === 'settings'}
        className={cx('flex h-9 w-9 items-center justify-center border',
          s.ui.view === 'settings' ? 'border-blue bg-blue text-white' : 'border-rule text-inks active:bg-panel')}>
        <Icon d={ICONS.gear} size={16} />
      </button>
    </header>
  );
}

export function MobileNav() {
  const T = useT();
  const { s, set } = useWorkspace();
  const lang = s.settings.lang;
  const t = (k: string) => tr(lang, k);
  const items = VIEWS.filter((v) => v.id !== 'settings');
  return (
    <nav className="z-20 flex shrink-0 items-stretch border-t border-rule bg-panel2 pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label={T("Primary")}>
      {items.map((v) => {
        const active = s.ui.view === v.id;
        return (
          <button key={v.id} title={t(v.key)} aria-label={t(v.key)} aria-current={active}
            onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: v.id } }))}
            className={cx('relative flex flex-1 flex-col items-center gap-1 py-2 transition-colors duration-150 active:bg-panel',
              active ? 'text-blue' : 'text-inks')}>
            <Icon d={v.icon} size={19} />
            <span className="mono text-[0.56rem] uppercase tracking-[0.08em]">{T(v.short)}</span>
            {active && <span className="absolute inset-x-3 top-0 h-[2px] bg-signal" />}
          </button>
        );
      })}
    </nav>
  );
}

/* --------------------------- command palette actions --------------------- */

export function usePaletteActions(open: () => void): PaletteAction[] {
  const { s, set, newConversation, undo, redo, pushUsage: _p } = useWorkspace();
  const lang = s.settings.lang;
  void _p;
  return useMemo(() => {
    const go = (view: ViewId) => set((p) => ({ ...p, ui: { ...p.ui, view } }));
    const tr2 = (k: string) => tp(lang, k, {});
    const out: PaletteAction[] = [
      { id: 'new-session', group: tr2('Action'), label: tr2('New session'), hint: '⌘⏎', run: () => { newConversation(); go('chat'); } },
      { id: 'undo', group: tr2('Action'), label: tr2('Undo graph edit'), hint: '⌘Z', run: () => undo() },
      { id: 'redo', group: tr2('Action'), label: tr2('Redo graph edit'), hint: '⇧⌘Z', run: () => redo() },
      { id: 'theme', group: tr2('Action'), label: tr2(s.settings.theme === 'board' ? 'Switch to vellum theme' : 'Switch to ink board theme'), run: () => set((p) => ({ ...p, settings: { ...p.settings, theme: p.settings.theme === 'board' ? 'vellum' : 'board' } })) },
      { id: 'lang', group: tr2('Action'), label: s.settings.lang === 'en' ? 'تغییر زبان به فارسی' : tr2('Switch language to English'), run: () => set((p) => ({ ...p, settings: { ...p.settings, lang: p.settings.lang === 'en' ? 'fa' : 'en' } })) },
    ];
    for (const v of VIEWS) out.push({ id: `view-${v.id}`, group: tr2('View'), label: tr(lang, v.key), hint: tr2(v.short), run: () => go(v.id) });
    for (const c of s.conversations.slice(0, 60)) out.push({ id: `conv-${c.id}`, group: tr2('Session'), label: c.title, hint: `${c.messages.length} ${tr2('MSG')}`, run: () => set((p) => ({ ...p, ui: { ...p.ui, view: 'chat', activeConversationId: c.id } })) });
    for (const a of s.agents.slice(0, 60)) out.push({ id: `agent-${a.id}`, group: tr2('Agent'), label: tp(lang, a.name, {}), hint: tr2(a.role), run: () => set((p) => ({ ...p, ui: { ...p.ui, view: 'agents', editingAgentId: a.id } })) });
    return out;
  }, [s.settings.theme, s.settings.lang, s.conversations, s.agents, set, newConversation, undo, redo, open]);
}

/* ------------------------------ side drawer ------------------------------ */
/* The rail's ten destinations don't fit a phone's bottom bar, so the bar has
   five tabs and this drawer holds the rest plus search. */

export function NavDrawer({ open, onClose, onPalette }: { open: boolean; onClose: () => void; onPalette: () => void }) {
  const T = useT();
  const { s, set, updateSettings } = useWorkspace();
  const lang = s.settings.lang;
  const t = (k: string) => tr(lang, k);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={T("Navigation")}>
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="rise absolute inset-y-0 start-0 flex w-[84vw] max-w-xs flex-col border-e border-rule2 bg-panel2 pb-[env(safe-area-inset-bottom)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-rule px-3 py-2.5">
          <span className="flex items-center gap-2"><span className="text-blue"><Mark size={18} /></span><span className="cond text-[0.9rem] font-bold uppercase tracking-[0.08em]">{T("Workspace")}</span></span>
          <button onClick={onClose} aria-label={T("Close")} className="mlabel border border-rule px-2 py-1 hover:border-signal hover:text-signal">{T("CLOSE")}</button>
        </div>
        <button onClick={() => { onClose(); onPalette(); }}
          className="mx-3 mt-3 flex items-center gap-2 border border-rule bg-panel px-2.5 py-2 text-start text-[0.8rem] text-inks hover:border-blue hover:text-blue">
          <Icon d={ICONS.search} size={14} /><span className="flex-1">{T("Search everything")}</span><kbd className="mono border border-rule px-1 text-[0.6rem]">⌘K</kbd>
        </button>
        <nav className="mt-2 min-h-0 flex-1 overflow-y-auto px-2 py-1" aria-label={T("All views")}>
          {VIEWS.map((v) => {
            const active = s.ui.view === v.id;
            return (
              <button key={v.id} onClick={() => { set((p) => ({ ...p, ui: { ...p.ui, view: v.id } })); onClose(); }}
                aria-current={active}
                className={cx('flex w-full items-center gap-2.5 border border-transparent px-2.5 py-2 text-start text-[0.84rem]',
                  active ? 'border-rule2 bg-panel font-semibold text-blue' : 'text-inks hover:bg-panel')}>
                <Icon d={v.icon} size={16} />{t(v.key)}
                {active && <span className="ml-auto h-4 w-[2px] bg-signal" />}
              </button>
            );
          })}
        </nav>
        <div className="grid grid-cols-2 gap-1.5 border-t border-rule p-3">
          <button onClick={() => updateSettings({ lang: lang === 'en' ? 'fa' : 'en' })} className="mlabel border border-rule bg-panel px-2 py-2 hover:border-blue hover:text-blue">{lang === 'en' ? 'فارسی' : 'ENGLISH'}</button>
          <button onClick={() => updateSettings({ theme: s.settings.theme === 'vellum' ? 'board' : 'vellum' })} className="mlabel border border-rule bg-panel px-2 py-2 hover:border-blue hover:text-blue">{s.settings.theme === 'vellum' ? 'INK BOARD' : 'VELLUM'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------- saving indicator --------------------------- */
/* IndexedDB writes are debounced; without a signal people assume nothing is
   saved and reload defensively. This is a one-word answer to that worry. */

export function SaveState() {
  const T = useT();
  const { s } = useWorkspace();
  const [flash, setFlash] = useState(false);
  const prev = React.useRef(s);
  useEffect(() => {
    if (prev.current === s) return;
    prev.current = s;
    setFlash(true);
    const id = window.setTimeout(() => setFlash(false), 900);
    return () => window.clearTimeout(id);
  }, [s]);
  return (
    <span className="mlabel inline-flex items-center gap-1.5" title={T("Everything is stored in this browser only")}>
      <span className={cx('h-1.5 w-1.5 rounded-full transition-colors', flash ? 'bg-ok' : 'bg-inkf/60')} />
      {flash ? T("SAVED") : T("LOCAL")}
    </span>
  );
}
