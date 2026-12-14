import React from 'react';
import { useT } from '../lib/useT';
import { clsx } from 'clsx';

export const cx = clsx;

export function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cx('mlabel', className)}>{children}</div>;
}

export function Panel({
  title, code, right, children, className, bodyClass, flush,
}: {
  title?: React.ReactNode; code?: string; right?: React.ReactNode;
  children: React.ReactNode; className?: string; bodyClass?: string; flush?: boolean;
}) {
  return (
    <section className={cx('border border-rule bg-panel', className)}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-rule px-3 py-2">
          <div className="flex min-w-0 items-baseline gap-3">
            {title && <h2 className="cond truncate text-[0.94rem] font-bold uppercase tracking-[0.06em]">{title}</h2>}
            {code && <span className="mlabel shrink-0">{code}</span>}
          </div>
          {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
        </header>
      )}
      <div className={cx(flush ? '' : 'p-3', bodyClass)}>{children}</div>
    </section>
  );
}

type BtnVariant = 'primary' | 'ghost' | 'quiet' | 'danger' | 'signal';

export function Btn({
  children, variant = 'ghost', className, ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  const base = 'inline-flex items-center justify-center gap-1.5 border px-2.5 py-1.5 text-[0.78rem] font-medium transition-[background-color,border-color,color,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-40 active:translate-y-px';
  const v = {
    primary: 'border-blue bg-blue text-white hover:bg-blued hover:border-blued',
    ghost: 'border-rule bg-panel text-ink hover:border-blue hover:text-blue',
    quiet: 'border-transparent bg-transparent text-inks hover:text-ink hover:border-rule',
    danger: 'border-signal/50 bg-transparent text-signal hover:bg-signal hover:text-white hover:border-signal',
    signal: 'border-signal bg-signal text-white hover:brightness-110',
  }[variant];
  return <button className={cx(base, v, className)} {...rest}>{children}</button>;
}

export function Field({
  label, hint, children, className,
}: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="mlabel">{label}</span>
        {hint && <span className="mono text-[0.65rem] text-inkf">{hint}</span>}
      </div>
      {children}
    </label>
  );
}

const inputCls =
  'w-full border border-rule bg-panel px-2.5 py-1.5 text-[0.85rem] text-ink placeholder:text-inkf transition-colors duration-150 focus:border-blue focus:outline-none';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(inputCls, 'resize-y leading-relaxed', props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputCls, 'appearance-none pe-7', props.className)} />;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-[18px] w-9 shrink-0 border transition-colors duration-150',
        checked ? 'border-blue bg-blue' : 'border-rule bg-panel2')}
    >
      <span className={cx('absolute top-[1px] h-[14px] w-[14px] bg-panel transition-all duration-150',
        checked ? 'left-[21px]' : 'left-[1px]')} />
    </button>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: 'ok' | 'warn' | 'signal' | 'blue' }) {
  const c = tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'signal' ? 'text-signal' : tone === 'blue' ? 'text-blue' : 'text-ink';
  return (
    <div className="min-w-0">
      <div className="mlabel mb-1">{label}</div>
      <div className={cx('mono truncate text-lg leading-none font-medium', c)}>{value}</div>
      {sub && <div className="mono mt-1 truncate text-[0.65rem] text-inkf">{sub}</div>}
    </div>
  );
}

const dotTone: Record<string, string> = {
  ok: 'bg-ok', warn: 'bg-warn', signal: 'bg-signal', blue: 'bg-blue', idle: 'bg-inkf',
};

export function Chip({ tone = 'idle', children, className }: { tone?: 'ok' | 'warn' | 'signal' | 'blue' | 'idle'; children: React.ReactNode; className?: string }) {
  return (
    <span className={cx('mono inline-flex items-center gap-1.5 border border-rule bg-panel2 px-1.5 py-0.5 text-[0.62rem] uppercase tracking-[0.1em] text-inks', className)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', dotTone[tone])} />
      {children}
    </span>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string; badge?: string }[]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="flex items-end gap-0 border-b border-rule">
      {tabs.map((t) => (
        <button
          key={t.id} onClick={() => onChange(t.id)}
          className={cx('cond relative -mb-px border-b-2 px-3 py-2 text-[0.8rem] font-semibold uppercase tracking-[0.06em] transition-colors duration-150',
            active === t.id ? 'border-signal text-ink' : 'border-transparent text-inkf hover:text-ink')}
        >
          {t.label}
          {t.badge && <span className="mono ms-1.5 text-[0.62rem] text-inkf">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, code, children, width = 'max-w-lg' }: { open: boolean; onClose: () => void; title: string; code?: string; children: React.ReactNode; width?: string }) {
  const T = useT();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/35 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-[1px] sm:p-4 sm:pt-[8vh]" onClick={onClose}>
      <div className={cx('rise w-full border border-rule2 bg-panel shadow-[0_18px_50px_-20px_rgba(0,0,0,0.5)]', width)} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <header className="flex items-center justify-between border-b border-rule px-4 py-2.5">
          <div className="flex items-baseline gap-3">
            <h2 className="cond text-base font-bold uppercase tracking-[0.05em]">{title}</h2>
            {code && <span className="mlabel">{code}</span>}
          </div>
          <button onClick={onClose} className="mlabel hover:text-signal" aria-label={T("Close")}>ESC ✕</button>
        </header>
        <div className="max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain p-4 sm:max-h-[72vh]">{children}</div>
      </div>
    </div>
  );
}

export function Bool3({ v }: { v: true | false | 'unknown' }) {
  const T = useT();
  if (v === true) return <span className="mono text-ok">{T("YES")}</span>;
  if (v === false) return <span className="mono text-inkf">{T("NO")}</span>;
  return <span className="mono text-warn">?</span>;
}

export function Empty({ title, body, action, image = true }: { title: string; body: string; action?: React.ReactNode; image?: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 px-6 py-12 text-center">
      {image && (
        <div className="relative h-40 w-full max-w-md overflow-hidden border border-rule bg-panel2">
          <img src="images/plate.jpg" alt="" className="h-full w-full object-cover opacity-80 mix-blend-multiply" loading="lazy"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
          <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(to top, var(--color-panel), transparent 55%)' }} />
        </div>
      )}
      <div className="max-w-sm">
        <div className="cond text-lg font-bold uppercase tracking-[0.05em]">{title}</div>
        <p className="mt-1.5 text-[0.85rem] leading-relaxed text-inks">{body}</p>
      </div>
      {action}
    </div>
  );
}

export function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-rule/70 py-1.5 last:border-0">
      <span className="mlabel shrink-0">{k}</span>
      <span className="mono min-w-0 truncate text-[0.78rem] text-ink">{v}</span>
    </div>
  );
}

/** Tiny inline SVG icon set — no icon font, no emoji. */
export function Icon({ d, className, size = 16 }: { d: string; className?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const ICONS = {
  chat: 'M4 5h16v11H8l-4 4V5z',
  agents: 'M12 4a3 3 0 110 6 3 3 0 010-6zM5 20c0-3.3 3.1-6 7-6s7 2.7 7 6',
  graph: 'M4 6h5v5H4V6zm11 7h5v5h-5v-5zM9 8.5h4a2 2 0 012 2v3',
  plug: 'M9 3v6M15 3v6M6 9h12v3a6 6 0 01-12 0V9zM12 18v3',
  ops: 'M4 19V9m5 10V5m5 14v-7m5 7V7',
  link: 'M10 13a5 5 0 007 0l2-2a5 5 0 00-7-7l-1 1M14 11a5 5 0 00-7 0l-2 2a5 5 0 007 7l1-1',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7 1.1V21a2 2 0 11-4 0v-.1A1.6 1.6 0 007.5 19.4l-.1.1a2 2 0 11-2.8-2.8l.1-.1A1.6 1.6 0 003 15H3a2 2 0 110-4h.1A1.6 1.6 0 004.6 8.5l-.1-.1a2 2 0 112.8-2.8l.1.1A1.6 1.6 0 0010 4.6V4a2 2 0 114 0v.1a1.6 1.6 0 002.7 1.1l.1-.1a2 2 0 112.8 2.8l-.1.1A1.6 1.6 0 0021 11h.1a2 2 0 110 4H21',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 4l13 8-13 8V4z',
  stop: 'M6 6h12v12H6z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  copy: 'M8 8h12v12H8V8zM4 16V4h12',
  key: 'M14.5 4a5.5 5.5 0 10-4.2 9.1L4 19.4V21h2.5v-2H8v-2h2l1.4-1.4A5.5 5.5 0 0014.5 4z',
  chev: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  check: 'M5 13l4 4L19 7',
  alert: 'M12 3l9 17H3L12 3zM12 9v5M12 17.5v.5',
  github: 'M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.3 4.3 0 00-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 00-6 0C6.2 2.6 5.1 2.9 5.1 2.9a4.3 4.3 0 00-.1 3.2A4.6 4.6 0 003.7 9.3c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4.2-4.2',
  img: 'M4 5h16v14H4V5zm3 10l3.5-4 2.5 3 2-2.5L20 16M8.5 9.5h.01',
  video: 'M3 6h13v12H3V6zm13 4l5-3v10l-5-3',
  file: 'M6 3h8l4 4v14H6V3zm8 0v4h4',
  undo: 'M9 14L4 9l5-5M4 9h9a7 7 0 010 14h-3',
  redo: 'M15 14l5-5-5-5M20 9h-9a7 7 0 000 14h3',
  lock: 'M6 11h12v10H6V11zm3 0V7a3 3 0 016 0v4',
  sun: 'M12 7a5 5 0 100 10 5 5 0 000-10zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
};
