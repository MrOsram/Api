import { useEffect, useState, type ReactNode } from 'react';
import { useT } from './lib/useT';
import { WorkspaceProvider, useWorkspace, type ViewId } from './store';
import { Rail, MobileBar, Ticker, InstrumentStrip, MobileNav, NavDrawer, usePaletteActions } from './ui/Shell';
import { CommandPalette, Toasts, usePaletteHotkey, useUndoShortcut } from './ui/feedback';
import ContextColumn from './ui/ContextColumn';
import ChatView from './ui/ChatView';
import AgentsView from './ui/AgentsView';
import GraphView from './ui/GraphView';
import ProvidersView from './ui/ProvidersView';
import OpsView from './ui/OpsView';
import ConnectView from './ui/ConnectView';
import SettingsView from './ui/SettingsView';
import { cx, Icon, ICONS } from './ui/primitives';
import { dirOf, setActiveLang } from './lib/i18n';
import { ErrorBoundary } from './ui/ErrorBoundary';

const VIEWS_MAP: Record<ViewId, () => ReactNode> = {
  chat: ChatView, agents: AgentsView, graph: GraphView,
  providers: ProvidersView, ops: OpsView, connect: ConnectView, settings: SettingsView,
};

type Sheet = null | 'context' | 'strip';


function Body() {
  const T = useT();
  const { s, set, ready, newConversation, undo, redo } = useWorkspace();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [nav, setNav] = useState(false);
  const [palette, setPalette] = useState(false);
  const paletteActions = usePaletteActions(() => setPalette(true));
  usePaletteHotkey(() => setPalette(true));
  useUndoShortcut();

  /* global accelerators that don't belong to a single view */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || Boolean(el?.isContentEditable);
      if (mod && e.key === 'Enter') { e.preventDefault(); newConversation(); set((p) => ({ ...p, ui: { ...p.ui, view: 'chat' } })); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'z') { if (!typing) { e.preventDefault(); redo(); } }
      else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { if (!typing) { e.preventDefault(); undo(); } }
      else if (e.key === '?' && !typing && !mod) { e.preventDefault(); setPalette(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newConversation, redo, undo, set]);

  /* theme, direction, density and font scale are applied at the document root */
  useEffect(() => {
    const root = document.documentElement;
    setActiveLang(s.settings.lang);
    root.lang = s.settings.lang;
    root.dir = dirOf(s.settings.lang);
    root.style.setProperty('--fs', String(s.settings.fontScale));
    root.style.setProperty('--color-signal', s.settings.accent);
    root.classList.toggle('board', s.settings.theme === 'board');
    root.classList.toggle('reduce-motion', s.settings.reduceMotion);
    root.classList.toggle('density-compact', s.settings.density === 'compact');
  }, [s.settings.lang, s.settings.fontScale, s.settings.accent, s.settings.theme, s.settings.reduceMotion, s.settings.density]);

  /* responsive defaults: the context column starts closed on small screens */
  useEffect(() => {
    const apply = () => {
      if (window.innerWidth < 1024) set((p) => ({ ...p, ui: { ...p.ui, leftOpen: false, rightOpen: window.innerWidth >= 1280 } }));
    };
    apply();
    window.addEventListener('resize', apply, { passive: true });
    return () => window.removeEventListener('resize', apply);
  }, [set]);

  /* a phone sheet can't outlive a rotation into desktop width */
  useEffect(() => {
    const onResize = () => { if (window.innerWidth >= 1024) setSheet(null); };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /* Escape closes the sheet; body scroll stays locked while it is open */
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-paper">
        <div className="mono text-[0.8rem] tracking-[0.2em] text-inks">{T("OPENING WORKSPACE…")}</div>
      </div>
    );
  }

  const View = VIEWS_MAP[s.ui.view];
  const showLeft = s.ui.view !== 'settings';
  const showRight = s.ui.view === 'chat' || s.ui.view === 'graph';
  const stripAvailable = s.ui.view === 'chat';

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-paper">
      {/* vellum fibre — the surface the whole console is printed on */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-40 hidden opacity-[0.42] mix-blend-multiply lg:block"
        style={{ backgroundImage: 'url(images/vellum.jpg)', backgroundSize: '640px' }} />

      {/* ---------------- phone top bar (replaces the rail + ticker) ---------------- */}
      <MobileBar
        onMenu={() => setNav(true)}
        onContext={() => setSheet('context')}
        onStrip={() => setSheet('strip')}
        showContext={showLeft}
        showStrip={stripAvailable}
      />

      <div className="relative z-10 flex min-h-0 flex-1">
        {/* desktop rail */}
        <div className="hidden lg:block"><Rail /></div>

        {showLeft && (
          <>
            {s.ui.leftOpen && (
              <div className="fixed inset-0 z-20 bg-ink/30 backdrop-blur-[1px] lg:hidden" onClick={() => set((p) => ({ ...p, ui: { ...p.ui, leftOpen: false } }))} />
            )}
            <aside
              style={{ width: s.ui.leftWidth }}
              className={cx('z-20 shrink-0 border-e border-rule bg-panel transition-transform duration-150 max-lg:fixed max-lg:inset-y-0 max-lg:start-0 max-lg:z-30 max-lg:w-[86vw] max-lg:max-w-sm max-lg:shadow-2xl',
                s.ui.leftOpen ? 'max-lg:translate-x-0' : 'max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full')}
            >
              <ContextColumn />
            </aside>
          </>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            {showLeft && (
              <button
                onClick={() => set((p) => ({ ...p, ui: { ...p.ui, leftOpen: !p.ui.leftOpen } }))}
                title={T("Toggle context column")}
                aria-label={T("Toggle context column")}
                aria-expanded={s.ui.leftOpen}
                className="mlabel sticky top-0 z-10 hidden h-full w-6 shrink-0 items-start justify-center border-e border-rule bg-panel2 pt-3 hover:text-blue lg:flex"
              >{s.ui.leftOpen ? '‹' : '›'}</button>
            )}
            <div className="min-w-0 flex-1"><View /></div>
            {showRight && s.ui.rightOpen && (
              <div className="hidden shrink-0 xl:block" style={{ width: s.ui.rightWidth }}>
                <InstrumentStrip />
              </div>
            )}
          </div>
        </main>
      </div>

      {/* status ticker: desktop only — on a phone the same numbers live in the sheets */}
      <div className="hidden shrink-0 lg:block"><Ticker /></div>

      {/* bottom tab bar: the only navigation a phone gets */}
      <MobileNav />

      <NavDrawer open={nav} onClose={() => setNav(false)} onPalette={() => setPalette(true)} />
      <CommandPalette open={palette} onClose={() => setPalette(false)} actions={paletteActions} />
      <Toasts />

      {/* phone sheets ------------------------------------------------------------- */}
      {sheet && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true"
          aria-label={sheet === 'context' ? 'Context column' : 'Instrument strip'}>
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={() => setSheet(null)} />
          <div className={cx('rise absolute inset-x-0 bottom-0 flex max-h-[86dvh] flex-col border-t border-rule2 bg-panel2 shadow-[0_-20px_50px_-20px_rgba(0,0,0,.45)]',
            'pb-[env(safe-area-inset-bottom)]')}>
            <div className="flex shrink-0 items-center justify-between border-b border-rule px-4 py-2.5">
              <span className="cond text-[0.9rem] font-bold uppercase tracking-[0.08em]">
                {sheet === 'context' ? 'Context' : 'Instrument strip'}
              </span>
              <button onClick={() => setSheet(null)} className="mlabel flex items-center gap-1.5 border border-rule px-2 py-1 hover:border-signal hover:text-signal" aria-label={T("Close")}>
                {T("CLOSE")} <Icon d={ICONS.close} size={11} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {sheet === 'context' ? <ContextColumn /> : <InstrumentStrip />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Inside the provider so the fallback speaks the selected language. */
function Guarded() {
  const T = useT();
  return (
    <ErrorBoundary labels={{
      title: T('Something broke in this view'),
      body: T('Your workspace and keys are untouched — nothing was lost. Reload to continue.'),
      reload: T('Reload'),
      details: T('Error details'),
    }}>
      <Body />
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <Guarded />
    </WorkspaceProvider>
  );
}
