import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/useT';
import { cx, Icon, ICONS } from './primitives';
import { activeLangOf, tp } from '../lib/i18n';

/* ---------------------------------------------------------------------------
   Toasts + an undo slot.

   The console previously performed destructive edits (delete a session, remove
   an edge, drop an agent) with no confirmation and no way back. Instead of a
   modal in the way of every action, we surface a short toast that carries an
   "UNDO" affordance for the duration of its life. The action is only committed
   to the store immediately — undo simply restores the previous state — so the
   UI never blocks on a dialog.
--------------------------------------------------------------------------- */

export type ToastTone = 'ok' | 'info' | 'warn' | 'error';

interface Entry {
  id: number;
  text: string;
  tone: ToastTone;
  undo?: () => void;
  ms: number;
}

type Listener = () => void;
let seq = 0;
let entries: Entry[] = [];
const listeners = new Set<Listener>();
const emit = () => { for (const l of listeners) l(); };

/** Fire a toast. `undo` is offered as a button and also bound to Ctrl/⌘+Z. */
export function notify(text: string, tone: ToastTone = 'info', undo?: () => void, ms = 5200) {
  // callers pass English source copy; the toast resolves it in the active
  // language so Persian users never see a stray English line in the corner
  const entry: Entry = { id: ++seq, text: tp(activeLangOf(), text, {}), tone, undo, ms };
  entries = [...entries.slice(-2), entry];
  emit();
  window.setTimeout(() => dismiss(entry.id), ms);
  return entry.id;
}

export function dismiss(id: number) {
  entries = entries.filter((e) => e.id !== id);
  emit();
}

/** The most recent toast that still has an undo action, if any. */
export function latestUndo() {
  return [...entries].reverse().find((e) => e.undo);
}

/** Wire the last undoable action to a keyboard shortcut. */
export function useUndoShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (e.key.toLowerCase() !== 'z') return;
      const last = latestUndo();
      if (!last?.undo) return;
      e.preventDefault();
      last.undo();
      dismiss(last.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function Toasts() {
  const T = useT();
  const [items, setItems] = useState<Entry[]>(entries);
  useEffect(() => {
    const l = () => setItems(entries);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  const icons: Record<ToastTone, string> = useMemo(() => ({
    ok: ICONS.check, info: ICONS.chev, warn: ICONS.alert, error: ICONS.alert,
  }), []);

  if (!items.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:items-end lg:pe-4">
      {items.map((t) => (
        <div key={t.id} role="status"
          className={cx('pointer-events-auto flex w-full max-w-md items-start gap-2.5 border px-3 py-2.5 shadow-[0_16px_40px_-20px_rgba(0,0,0,.55)]',
            t.tone === 'ok' && 'border-ok/50 bg-ok text-white',
            t.tone === 'info' && 'border-rule2 bg-panel text-ink',
            t.tone === 'warn' && 'border-warn/60 bg-warn text-white',
            t.tone === 'error' && 'border-signal/60 bg-signal text-white')}>
          <span className="mt-0.5 shrink-0"><Icon d={icons[t.tone]} size={14} /></span>
          <span className="min-w-0 flex-1 text-[0.8rem] leading-snug">{t.text}</span>
          {t.undo && (
            <button onClick={() => { t.undo!(); dismiss(t.id); }}
              className="mono shrink-0 border border-current/40 px-1.5 py-0.5 text-[0.62rem] uppercase tracking-[0.1em] hover:bg-white/15">
              {T("undo")}
            </button>
          )}
          <button onClick={() => dismiss(t.id)} aria-label={T("Dismiss")}
            className="shrink-0 opacity-70 hover:opacity-100"><Icon d={ICONS.close} size={12} /></button>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Command palette — one keystroke to anywhere.

   ⌘K / Ctrl-K opens it. It searches views, sessions and agents, and runs the
   handful of actions that used to need hunting through a column.
--------------------------------------------------------------------------- */

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

export function CommandPalette({ open, onClose, actions }: { open: boolean; onClose: () => void; actions: PaletteAction[] }) {
  const T = useT();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const scored = actions
      .map((a) => {
        const hay = `${a.label} ${a.group} ${a.hint ?? ''}`.toLowerCase();
        if (!needle) return { a, s: 1 };
        const idx = hay.indexOf(needle);
        if (idx < 0) return null;
        // prefix matches on the label rank first, then anything else
        return { a, s: a.label.toLowerCase().startsWith(needle) ? 3 : idx === 0 ? 2 : 1 };
      })
      .filter((x): x is { a: PaletteAction; s: number } => x !== null)
      .sort((x, y) => y.s - x.s);
    return scored.slice(0, 40).map((x) => x.a);
  }, [actions, q]);

  useEffect(() => { if (open) { setQ(''); setI(0); } }, [open]);
  useEffect(() => { setI(0); }, [q]);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector('input')?.focus();
  }, [open, list.length]);

  const run = useCallback((a?: PaletteAction) => {
    if (!a) return;
    onClose();
    // let the palette unmount before the action moves focus
    window.setTimeout(() => a.run(), 0);
  }, [onClose]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setI((n) => Math.min(list.length - 1, n + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setI((n) => Math.max(0, n - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(list[i]); }
  };

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink/45 p-3 pt-[max(3rem,10vh)] backdrop-blur-[2px] sm:p-6 sm:pt-[12vh]"
      onClick={onClose} role="dialog" aria-modal="true" aria-label={T("Command palette")}>
      <div ref={box} onKeyDown={onKey} onClick={(e) => e.stopPropagation()}
        className="rise w-full max-w-xl border border-rule2 bg-panel shadow-[0_30px_70px_-30px_rgba(0,0,0,.6)]">
        <div className="flex items-center gap-2 border-b border-rule px-3">
          <Icon d={ICONS.search} size={15} className="text-inkf" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={T("Jump to a view, session, agent or action…")}
            aria-label={T("Search commands")}
            className="h-11 w-full bg-transparent text-[0.9rem] placeholder:text-inkf focus:outline-none" />
          <kbd className="mono hidden shrink-0 border border-rule px-1.5 py-0.5 text-[0.6rem] text-inkf sm:block">{T("ESC")}</kbd>
        </div>
        <ul className="max-h-[min(60vh,26rem)] overflow-y-auto py-1" role="listbox">
          {!list.length && <li className="px-4 py-8 text-center text-[0.82rem] text-inkf">Nothing matches “{q}”.</li>}
          {list.map((a, n) => {
            const header = a.group !== lastGroup ? a.group : '';
            lastGroup = a.group;
            return (
              <li key={a.id}>
                {header && <div className="mlabel px-3 pb-1 pt-2.5">{header}</div>}
                <button role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => run(a)}
                  className={cx('flex w-full items-center gap-2 px-3 py-2 text-start text-[0.85rem]',
                    n === i ? 'bg-bluep text-ink' : 'text-inks hover:bg-panel2')}>
                  <span className="min-w-0 flex-1 truncate">{a.label}</span>
                  {a.hint && <span className="mono shrink-0 text-[0.64rem] text-inkf">{a.hint}</span>}
                  {n === i && <span className="mono shrink-0 text-[0.6rem] text-inkf">↵</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <footer className="flex items-center justify-between border-t border-rule px-3 py-1.5">
          <span className="mlabel">{T("↑↓ MOVE · ↵ RUN")}</span>
          <span className="mlabel">{list.length} RESULT{list.length === 1 ? '' : 'S'}</span>
        </footer>
      </div>
    </div>
  );
}

/** Global ⌘K / Ctrl-K binding, plus "/" for search when nothing is focused. */
export function usePaletteHotkey(onOpen: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || Boolean(el?.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); onOpen(); return; }
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); onOpen(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpen]);
}
