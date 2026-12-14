import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import type { Attachment, Message, RunMode } from '../lib/types';
import { mdToHtml, esc } from '../lib/md';
import { cx, Btn, Chip, Icon, ICONS, Select } from './primitives';
import { fmtTokens, estimateTokens } from '../lib/tokens';
import { localeOf, tr } from '../lib/i18n';
import { notify } from './feedback';

const MODES: { id: RunMode; label: string }[] = [
  { id: 'ask', label: 'ASK' }, { id: 'think', label: 'THINK' }, { id: 'plan', label: 'PLAN' },
  { id: 'agent', label: 'AGENT' }, { id: 'research', label: 'RESEARCH' }, { id: 'code', label: 'CODE' },
  { id: 'creative', label: 'CREATIVE' },
];

const SLASH = [
  { cmd: '/model', arg: '<id>', desc: 'Switch the model for this session' },
  { cmd: '/agent', arg: '<name>', desc: 'Bind an agent to this session' },
  { cmd: '/budget', arg: '<tokens>', desc: 'Set the context budget' },
  { cmd: '/mode', arg: '<ask|think|plan|agent|research|code|creative>', desc: 'Change operating mode' },
  { cmd: '/clear', arg: '', desc: 'Clear this conversation' },
];

function Trace({ m }: { m: Message }) {
  const T = useT();
  const loc = localeOf(useWorkspace().s.settings.lang);
  if (!m.trace?.length) return null;
  return (
    <details className="mt-2 border border-rule bg-panel2">
      <summary className="mlabel cursor-pointer list-none px-2 py-1.5 hover:text-blue">
        {T("EXECUTION TRACE")} · {m.trace.length} {T(m.trace.length > 1 ? 'EVENTS' : 'EVENT')}
      </summary>
      <ol className="border-t border-rule">
        {m.trace.map((e, i) => (
          <li key={e.id} className="flex gap-2 border-b border-rule/70 px-2 py-1.5 last:border-0">
            <span className="mono w-12 shrink-0 text-[0.62rem] text-inkf">{new Date(e.at).toLocaleTimeString(loc)}</span>
            <span className={cx('mono w-16 shrink-0 text-[0.62rem] uppercase',
              e.kind === 'error' ? 'text-signal' : e.kind === 'route' ? 'text-blue' : e.kind === 'model' ? 'text-ok' : 'text-inkf')}>
              {e.kind}
            </span>
            <span className="min-w-0 flex-1 text-[0.74rem] leading-snug">
              {e.label}
              {e.detail && <span className="mt-0.5 block text-[0.68rem] text-inks">{e.detail}</span>}
            </span>
            <span className="mono shrink-0 text-[0.66rem] text-inks">{i === m.trace!.length - 1 && m.usage ? `${m.usage.input + m.usage.output} tok` : ''}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Bubble({ m, onEdit, onRegen, onRetry }: { m: Message; onEdit: () => void; onRegen: () => void; onRetry: (text: string) => void }) {
  const T = useT();
  const loc = localeOf(useWorkspace().s.settings.lang);
  const html = useMemo(() => (m.content ? mdToHtml(m.content) : ''), [m.content]);
  const isUser = m.role === 'user';
  return (
    <article className={cx('group relative border-b border-rule px-4 py-5 transition-colors duration-150', isUser ? 'bg-panel2/60' : 'bg-panel')}>
      <header className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={cx('mono text-[0.66rem] uppercase tracking-[0.14em]', isUser ? 'text-signal' : 'text-blue')}>
          {isUser ? 'OPERATOR' : (m.model ? 'MODEL' : 'SYSTEM')}
        </span>
        {m.model && <span className="mono text-[0.66rem] text-inks">{m.model}</span>}
        {m.mode && <span className="mlabel">MODE · {m.mode}</span>}
        <span className="mono text-[0.66rem] text-inkf">{new Date(m.createdAt).toLocaleTimeString(loc)}</span>
        {m.usage && (
          <span className="mono text-[0.66rem] text-inks" title={m.usage.estimated ? T('Local estimate — provider returned no usage') : T('Reported by the provider')}>
            {m.usage.estimated ? '≈' : ''}{m.usage.input.toLocaleString(loc)}▲ / {m.usage.output.toLocaleString(loc)}▼
            {m.usage.cached ? ` · ${m.usage.cached} cache` : ''}
          </span>
        )}
        <span className="flex-1" />
        <span className="flex gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
          <button onClick={() => void navigator.clipboard?.writeText(m.content)} title={T("Copy")} className="mlabel px-1 hover:text-blue">{T("COPY")}</button>
          {isUser && <button onClick={onEdit} title={T("Edit")} className="mlabel px-1 hover:text-blue">{T("EDIT")}</button>}
          {!isUser && <button onClick={onRegen} title={T("Regenerate")} className="mlabel px-1 hover:text-blue">{T("REGEN")}</button>}
        </span>
      </header>

      {m.attachments?.length ? (
        <div className="mb-2 flex flex-wrap gap-2">
          {m.attachments.map((a) => (
            <span key={a.id} className="flex items-center gap-1.5 border border-rule bg-panel2 px-2 py-1">
              <Icon d={ICONS.file} size={13} className="text-inks" />
              <span className="mono max-w-[180px] truncate text-[0.68rem]">{T(a.name)}</span>
              <span className="mlabel">{Math.round(a.size / 1024)}KB</span>
              {a.data?.startsWith('data:image') && <img src={a.data} alt="" className="h-6 w-6 object-cover" />}
            </span>
          ))}
        </div>
      ) : null}

      {m.error ? (
        <div className="border border-signal/50 bg-signal/8 p-3">
          <div className="mb-1 flex items-center gap-2 text-signal"><Icon d={ICONS.alert} size={14} /><span className="mono text-[0.7rem] uppercase tracking-[0.12em]">{T("Request failed")}</span></div>
          <p className="text-[0.82rem] leading-relaxed text-ink">{m.error}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Btn variant="primary" onClick={() => onRetry(m.retryOf || '')} title={T("Send the same request again")}>
              <Icon d={ICONS.undo} size={12} />{T("RETRY")}
            </Btn>
            <Btn onClick={() => onRetry('')} title={T("Ask the model what happened")}>
              {T("DIAGNOSE")}
            </Btn>
            <Btn onClick={() => {
              void navigator.clipboard?.writeText(m.error || '');
              notify('Error copied — paste it wherever you need', 'ok');
            }}>
              <Icon d={ICONS.copy} size={12} />{T("COPY")}
            </Btn>
          </div>
        </div>
      ) : isUser ? (
        <div className="prose-msg whitespace-pre-wrap text-ink">{m.content}</div>
      ) : m.content ? (
        <div className="prose-msg" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="mono text-[0.78rem] text-inkf"><span className="blink">▌</span> {T("awaiting first token…")}</div>
      )}

      <Trace m={m} />
    </article>
  );
}

export default function ChatView() {
  const T = useT();
  const { s, set, send, stop, regenerate, newConversation } = useWorkspace();
  const lang = s.settings.lang;
  const loc = localeOf(lang);
  const t = (k: string) => tr(lang, k);
  const conv = s.conversations.find((c) => c.id === s.ui.activeConversationId);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<RunMode>(conv?.mode || 'ask');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [menu, setMenu] = useState<'slash' | 'mention' | null>(null);
  const [menuIdx, setMenuIdx] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (conv?.mode) setMode(conv.mode); }, [conv?.mode, conv?.id]);

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conv?.messages.length, conv?.messages[conv.messages.length - 1]?.content]);

  const models = s.models.filter((m) => m.providerId === (conv?.providerId || s.providers.find((p) => p.enabled)?.id) && !m.disabled);
  const boundAgent = s.agents.find((a) => a.id === conv?.agentId);

  const slashHits = useMemo(() => (menu === 'slash'
    ? SLASH.filter((x) => x.cmd.startsWith(text.split(/\s/)[0])) : []), [menu, text]);
  const mentionHits = useMemo(() => {
    if (menu !== 'mention') return [];
    const q = (/@(\w*)$/.exec(text)?.[1] || '').toLowerCase();
    return s.agents.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 7);
  }, [menu, text, s.agents]);
  const hits = menu === 'slash' ? slashHits.map((h) => ({ k: h.cmd, d: h.desc })) : mentionHits.map((a) => ({ k: `@${a.name}`, d: a.description }));

  function onChange(v: string) {
    setText(v);
    if (/^\/\w*$/.test(v.trim())) { setMenu('slash'); setMenuIdx(0); }
    else if (/@\w*$/.test(v)) { setMenu('mention'); setMenuIdx(0); }
    else setMenu(null);
  }

  function applyHit(k: string) {
    if (menu === 'slash') {
      setText(`${k} `);
      if (k === '/clear') { setMenu(null); setText(''); }
    } else {
      const agent = s.agents.find((a) => `@${a.name}` === k);
      if (agent) {
        set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === conv?.id ? { ...c, agentId: agent.id } : c)) }));
        setText((prev) => prev.replace(/@\w*$/, ''));
      }
    }
    setMenu(null);
    taRef.current?.focus();
  }

  async function submit() {
    const raw = text.trim();
    if (!raw) return;
    if (raw.startsWith('/')) {
      const [cmd, ...rest] = raw.split(/\s+/);
      const arg = rest.join(' ');
      if (cmd === '/clear') {
        if (conv) set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === conv.id ? { ...c, messages: [] } : c)) }));
        setText(''); return;
      }
      if (cmd === '/mode') {
        if (MODES.some((m) => m.id === arg)) { setMode(arg as RunMode); setText(''); notify('Mode set to {mode}'.replace('{mode}', arg.toUpperCase()), 'ok'); return; }
        notify('/mode needs one of: {modes}'.replace('{modes}', MODES.map((m) => m.id).join(', ')), 'error');
        return;
      }
      if (cmd === '/budget') {
        const n = Number(arg.replace(/[^0-9]/g, ''));
        if (n >= 1000) {
          if (conv) set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === conv.id ? { ...c, budgetTokens: n } : c)) }));
          setText(''); notify('Context budget set to {n} tokens'.replace('{n}', n.toLocaleString(loc)), 'ok'); return;
        }
        notify('/budget needs a token count of at least 1000 (e.g. /budget 32000)', 'error');
        return;
      }
      if (cmd === '/model') {
        const needle = arg.trim().toLowerCase();
        if (!needle) { notify('Usage: /model <model id>', 'error'); return; }
        const mm = s.models.find((x) => x.id.toLowerCase() === needle)
          || s.models.find((x) => x.label.toLowerCase() === needle)
          || s.models.find((x) => x.id.toLowerCase().includes(needle));
        if (mm && conv) {
          set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === conv.id ? { ...c, modelId: mm.id, providerId: mm.providerId } : c)) }));
          setText(''); notify('Model set to {id}'.replace('{id}', mm.id), 'ok'); return;
        }
        const available = [...new Set(s.models.map((m) => m.id))].slice(0, 4).join(', ') || 'none configured';
        notify('No model matches “{arg}”. Available: {list}'.replace('{arg}', arg).replace('{list}', available), 'error');
        return;
      }
      if (cmd === '/agent') {
        const needle = arg.trim().toLowerCase();
        if (!needle) { notify('Usage: /agent <name>', 'error'); return; }
        const a = s.agents.find((x) => x.name.toLowerCase() === needle)
          || s.agents.find((x) => x.name.toLowerCase().includes(needle));
        if (a && conv) {
          set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === conv.id ? { ...c, agentId: a.id, providerId: a.providerId, modelId: a.modelId } : c)) }));
          setText(''); notify('Bound to agent {name}'.replace('{name}', a.name), 'ok'); return;
        }
        notify('No agent matches “{arg}”. {n} agent(s) defined — create one under Agents.'.replace('{arg}', arg).replace('{n}', String(s.agents.length)), 'error');
        return;
      }
      notify('Unknown command “{cmd}”. Try {list}'.replace('{cmd}', cmd).replace('{list}', SLASH.map((x) => x.cmd).join(', ')), 'error');
      return;
    }
    const textFiles = files.filter((f) => f.mime.startsWith('text') || f.mime === 'application/json')
      .map((f) => `--- ${f.name} ---\n${f.data || ''}`).join('\n\n');
    const payload = textFiles ? `${raw}\n\n${textFiles}` : raw;
    const staged = files.length ? [...files] : undefined;
    setText(''); setMenu(null); setFiles([]);
    await send(payload, { mode, attachments: staged });
  }

  async function onFiles(list: FileList | null) {
    if (!list) return;
    const out: Attachment[] = [];
    for (const f of Array.from(list).slice(0, 6)) {
      const data = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result));
        r.onerror = () => res('');
        if (f.size < 900_000) r.readAsDataURL(f); else res('');
      });
      out.push({ id: `att-${Math.random().toString(36).slice(2)}`, name: f.name, mime: f.type || 'text/plain', size: f.size, data: f.size < 900_000 ? data : '' });
    }
    setFiles((p) => [...p, ...out]);
  }

  const estIn = estimateTokens(text);

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      {/* header */}
      <header className="z-10 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule bg-panel px-3 py-2 sm:px-4">
        <div className="min-w-0 max-sm:w-full">
          <div className="mlabel">SESSION · {conv?.id.slice(-6) || 'NEW'}</div>
          <h1 className="cond truncate text-[1.02rem] font-bold uppercase tracking-[0.04em]">{conv?.title || T("Untitled session")}</h1>
        </div>
        <span className="hidden flex-1 sm:block" />
        <Btn onClick={() => set((p) => ({ ...p, ui: { ...p.ui, rightOpen: !p.ui.rightOpen } }))}
          title={T("Toggle the instrument strip")} className="hidden xl:inline-flex">
          {s.ui.rightOpen ? T("HIDE STRIP") : T("SHOW STRIP")}
        </Btn>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:flex-none scrollbar-none">
          {MODES.map((m) => (
            <button key={m.id} onClick={() => setMode(m.id)}
              className={cx('mono shrink-0 border px-2 py-1 text-[0.64rem] tracking-[0.1em] transition-colors duration-150',
                mode === m.id ? 'border-signal bg-signal text-white' : 'border-rule text-inks hover:border-blue hover:text-blue')}>
              {m.label}
            </button>
          ))}
        </div>
        <Select
          aria-label={T("Agent")}
          value={conv?.agentId || ''}
          onChange={(e) => {
            const a = s.agents.find((x) => x.id === e.target.value);
            if (!conv) return;
            set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === conv.id
              ? { ...c, agentId: a?.id || undefined, providerId: a ? a.providerId : c.providerId, modelId: a ? a.modelId : c.modelId } : c)) }));
          }}
          className="w-[42%] min-w-0 py-1 text-[0.72rem] sm:w-[160px]"
        >
          <option value="">{T("— no agent —")}</option>
          {s.agents.map((a) => <option key={a.id} value={a.id}>{T(a.name)}</option>)}
        </Select>
        <Select
          aria-label={T("Model")} value={conv?.modelId || ''}
          onChange={(e) => {
            const mm = s.models.find((x) => x.id === e.target.value);
            if (!mm) return;
            const id = conv?.id ?? newConversation(mode);
            set((p) => ({ ...p, conversations: p.conversations.map((c) => (c.id === id ? { ...c, modelId: mm.id, providerId: mm.providerId } : c)) }));
          }}
          className="mono w-[52%] min-w-0 py-1 text-[0.72rem] sm:w-[190px]"
        >
          {!conv && <option value="">{T("— select —")}</option>}
          {models.map((m) => <option key={m.id + m.providerId} value={m.id}>{m.id}</option>)}
          {conv?.modelId && !models.some((m) => m.id === conv.modelId) && <option value={conv.modelId}>{conv.modelId}</option>}
        </Select>
      </header>

      {/* messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {!conv || conv.messages.length === 0 ? (
          <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
            <section className="flex flex-col overflow-hidden border border-rule bg-panel md:flex-row">
              <div className="flex flex-1 flex-col justify-center gap-3 p-6">
                <div className="mlabel">{T("ASTRA WORKBENCH · LOCAL-FIRST · ZERO BACKEND")}</div>
                <h2 className="cond text-[clamp(2.1rem,5vw,3.6rem)] font-bold uppercase leading-[0.92] tracking-[-0.03em]">
                  {T("Multi-agent")}<br />{T("control console")}
                </h2>
                <p className="max-w-md text-[0.86rem] leading-relaxed text-inks">{t('chat.empty.body')}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Btn variant="primary" onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'providers' } }))}>{T("ADD API KEY")}</Btn>
                  <Btn onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'agents' } }))}>{T("BROWSE AGENTS")}</Btn>
                  <Btn onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'graph' } }))}>{T("OPEN GRAPH")}</Btn>
                </div>
              </div>
              <div className="relative w-full shrink-0 md:w-[44%]">
                <img src="images/console.jpg" alt="" loading="lazy" className="h-56 w-full object-cover md:h-full"
                  onError={(e) => { const el = e.currentTarget; el.style.display = 'none'; if (el.parentElement) el.parentElement.style.background = 'var(--color-panel2)'; }} />
                <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(to right, var(--color-panel), transparent 45%)' }} />
                <span className="mlabel absolute bottom-2 end-3 text-ink">{T("FIG. 01 — OPERATIONS CONSOLE")}</span>
              </div>
            </section>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {[
                ['01 · PROVIDERS', 'Bring your own keys', 'OpenAI, Anthropic, Gemini, DeepSeek, Mistral, xAI, Qwen, OpenRouter, MiraRouter, Coarena and any custom REST endpoint. Keys stay in session memory.'],
                ['02 · AGENTS', 'No artificial ceiling', 'Eighteen templates, full per-agent configuration of model, tools, memory, limits and permissions — create a thousand without hitting a wall.'],
                ['03 · GRAPHS', 'Typed orchestration', 'Wire agents with sequential, parallel, conditional, review, supervisor and approval edges; run them with bounded parallelism and a live trace.'],
              ].map(([k, h, b]) => (
                <article key={k} className="border border-rule bg-panel p-4">
                  <div className="mlabel mb-2">{T(k)}</div>
                  <h3 className="cond mb-1.5 text-[1.05rem] font-bold uppercase tracking-[0.03em]">{T(h)}</h3>
                  <p className="text-[0.8rem] leading-relaxed text-inks">{T(b)}</p>
                </article>
              ))}
            </div>
          </div>
        ) : conv.messages.map((m) => (
          <Bubble key={m.id} m={m}
            onEdit={() => { setText(m.content); taRef.current?.focus(); }}
            onRegen={() => void regenerate()}
            onRetry={(text) => {
              if (!text) {
                notify('Ask the assistant what went wrong, then retry once the cause is clear.', 'info');
                return;
              }
              void send(text, { editId: m.id });
            }} />
        ))}
        <div className="h-6" />
      </div>

      {/* composer */}
      <div className="relative shrink-0 border-t border-rule bg-panel px-4 pb-3 pt-2">
        {menu && hits.length > 0 && (
          <div className="absolute bottom-full left-4 right-4 z-20 mb-1 max-h-56 overflow-y-auto border border-rule2 bg-panel shadow-[0_-10px_30px_-18px_rgba(0,0,0,.5)]">
            {hits.map((h, i) => (
              <button key={h.k} onMouseEnter={() => setMenuIdx(i)} onMouseDown={(e) => { e.preventDefault(); applyHit(h.k); }}
                className={cx('flex w-full items-baseline gap-3 px-3 py-1.5 text-start', i === menuIdx ? 'bg-bluep' : 'hover:bg-panel2')}>
                <span className="mono shrink-0 text-[0.76rem] text-blue">{h.k}</span>
                <span className="truncate text-[0.74rem] text-inks">{h.d}</span>
              </button>
            ))}
          </div>
        )}

        <div className="border border-rule bg-panel2 focus-within:border-blue">
          <textarea
            ref={taRef} rows={1} value={text} onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (menu && hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                setMenuIdx((i) => (e.key === 'ArrowDown' ? (i + 1) % hits.length : (i - 1 + hits.length) % hits.length));
                return;
              }
              if (menu && hits.length && e.key === 'Tab') { e.preventDefault(); applyHit(hits[menuIdx].k); return; }
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); }
              if (e.key === 'Escape') setMenu(null);
            }}
            placeholder={t('chat.placeholder')}
            className="max-h-[220px] w-full resize-none bg-transparent px-3 py-2.5 text-[0.9rem] leading-relaxed placeholder:text-inkf focus:outline-none"
            aria-label={T("Composer")}
            onPaste={(e) => {
              const imgs = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
              if (!imgs.length) return;
              e.preventDefault();
              void (async () => {
                const out: Attachment[] = [];
                for (const f of imgs.slice(0, 4)) {
                  const data = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(''); r.readAsDataURL(f); });
                  out.push({ id: `att-${Math.random().toString(36).slice(2)}`, name: f.name || 'pasted-image.png', mime: f.type, size: f.size, data });
                }
                setFiles((p) => [...p, ...out]);
              })();
            }}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule px-2 py-1.5">
            <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
            <button onClick={() => fileRef.current?.click()} title={T("Attach files")} className="flex items-center gap-1 text-inks hover:text-blue">
              <Icon d={ICONS.file} size={15} /><span className="mlabel">{T("ATTACH")}</span>
            </button>
            <span className="mlabel hidden sm:inline">{T("/ COMMANDS · @ AGENTS")}</span>
            <span className="flex-1" />
            {files.length > 0 && <span className="mlabel text-blue">{files.length} FILE(S) STAGED</span>}
            <span className="mono text-[0.66rem] text-inkf" title={T("Local token estimate")}>≈{fmtTokens(estIn)} IN</span>
            {boundAgent && <Chip tone="blue" className="max-sm:hidden">{T(boundAgent.name)}</Chip>}
            {conv && <span className="mono hidden text-[0.66rem] text-inkf sm:inline">{conv.contextTokens.toLocaleString(loc)}/{conv.budgetTokens.toLocaleString(loc)}</span>}
            {s.settings.autoRoute && <Chip tone="ok" className="max-sm:hidden">{T("AUTO-ROUTE")}</Chip>}
            <Btn variant="quiet" onClick={stop} title={T("Stop generation")} className="max-sm:hidden"><Icon d={ICONS.stop} size={13} />{T("STOP")}</Btn>
            <Btn variant="signal" onClick={() => void submit()} disabled={!text.trim()}>
              {T("SEND")}<Icon d={ICONS.chev} size={13} />
            </Btn>
          </div>
        </div>
        <div className="mlabel mt-1.5 flex flex-wrap gap-x-4 gap-y-1 max-sm:hidden">
          <span>{T("ENTER SENDS · SHIFT+ENTER NEWLINE")}</span>
          <span>{esc(mode.toUpperCase())} MODE</span>
          <span className="text-warn">{conv?.messages.some((m) => m.error) ? T("LAST REQUEST FAILED — RETRY AVAILABLE") : T("LOCAL STORAGE ONLY")}</span>
        </div>
      </div>
    </div>
  );
}
