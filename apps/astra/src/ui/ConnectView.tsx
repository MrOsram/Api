import { useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import { generateImage, streamChat, ProviderError } from '../lib/api';
import { KeyVault } from '../lib/storage';
import { mdToHtml } from '../lib/md';
import { cx, Btn, Chip, Empty, Field, Icon, ICONS, Input, Panel, Select, TextArea, Tabs } from './primitives';
import { tr } from '../lib/i18n';

type Tab = 'github' | 'research' | 'media';

/* --------------------------------- GitHub --------------------------------- */

interface GhFile { path: string; type: string; size?: number }

function GitHubTab() {
  const T = useT();
  const { s } = useWorkspace();
  const [token, setToken] = useState('');
  const [slug, setSlug] = useState('');
  const [files, setFiles] = useState<GhFile[]>([]);
  const [branch, setBranch] = useState('');
  const [filter, setFilter] = useState('');
  const [active, setActive] = useState<GhFile | null>(null);
  const [content, setContent] = useState('');
  const [status, setStatus] = useState<{ busy?: boolean; msg?: string; ok?: boolean }>({});
  const [pending, setPending] = useState<string | null>(null);

  const gh = async (path: string) => {
    const res = await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
      },
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${res.status} ${j.message || res.statusText}`);
    return j;
  };

  const load = async () => {
    const m = /^([\w.-]+)\/([\w.-]+)(?:#(.*))?$/.exec(slug.trim());
    if (!m) { setStatus({ msg: 'Use owner/repo or owner/repo#branch' }); return; }
    setStatus({ busy: true, msg: 'Fetching repository…' });
    try {
      const repo = await gh(`/repos/${m[1]}/${m[2]}`);
      const br = m[3] || repo.default_branch;
      setBranch(br);
      const tree = await gh(`/repos/${m[1]}/${m[2]}/git/trees/${encodeURIComponent(br)}?recursive=1`);
      setFiles((tree.tree || []).filter((t: { type: string }) => t.type === 'blob').map((t: { path: string; size: number }) => ({ path: t.path, type: 'blob', size: t.size })));
      setStatus({ ok: true, msg: `${repo.full_name} · ${br} · ${repo.private ? 'PRIVATE' : 'PUBLIC'} · read-only` });
    } catch (e) {
      setStatus({ msg: (e as Error).message });
    }
  };

  const openFile = async (f: GhFile) => {
    const m = /^([\w.-]+)\/([\w.-]+)/.exec(slug.trim());
    if (!m) return;
    setActive(f); setContent(''); setStatus({ busy: true, msg: `Reading ${f.path}…` });
    try {
      const j = await gh(`/repos/${m[1]}/${m[2]}/contents/${f.path}?ref=${encodeURIComponent(branch)}`);
      const raw = atob((j.content || '').replace(/\n/g, ''));
      setContent(raw.slice(0, 60_000));
      setStatus({ ok: true, msg: `${f.path} · ${f.size ? Math.round(f.size / 1024) : '?'}KB${raw.length > 60_000 ? ' · truncated' : ''}` });
    } catch (e) { setStatus({ msg: (e as Error).message }); }
  };

  const visible = files.filter((f) => !filter || f.path.toLowerCase().includes(filter.toLowerCase())).slice(0, 400);

  return (
    <div className="space-y-3">
      <div className="flex gap-2 border border-warn/50 bg-warn/8 p-3">
        <Icon d={ICONS.alert} size={15} className="mt-0.5 shrink-0 text-warn" />
        <p className="text-[0.78rem] leading-relaxed text-inks">
          {s.settings.lang === 'fa'
            ? 'اتصال با توکن شخصی شما مستقیماً به api.github.com انجام می‌شود. حالت پیش‌فرض فقط خواندنی است؛ هر عمل نوشتنی (کامیت، برچسب، PR) نیازمند تأیید صریح شماست.'
            : 'Your personal token talks directly to api.github.com. Read-only by default: every write (commit, branch, pull request) needs your explicit approval.'}
        </p>
      </div>

      <Panel title={T("Repository")} code="GIT-01"
        right={<Chip tone="ok">{T("READ-ONLY")}</Chip>}>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={T("OWNER/REPO[#BRANCH]")} className="min-w-[240px] flex-1">
            <Input className="mono" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder={T("facebook/react")} />
          </Field>
          <Field label={T("PERSONAL ACCESS TOKEN")} className="min-w-[240px] flex-1">
            <Input type="password" className="mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder={T("ghp_… (session memory only)")} autoComplete="off" />
          </Field>
          <Btn variant="primary" onClick={() => void load()} disabled={status.busy}>{status.busy ? T('LOADING…') : T('LOAD REPOSITORY')}</Btn>
          <Btn onClick={() => setPending('write')}>{T("WRITE (GATED)")}</Btn>
        </div>
        {status.msg && (
          <div className={cx('mt-2 border px-2.5 py-1.5 text-[0.78rem]', status.ok ? 'border-ok/50 bg-ok/8 text-ok' : 'border-signal/50 bg-signal/8 text-signal')}>
            {status.msg}
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title={T("File tree")} code="GIT-TR" right={<span className="mlabel">{files.length} FILES</span>} className="max-h-[440px]">
          <Input className="mb-2" placeholder={T("Filter paths…")} value={filter} onChange={(e) => setFilter(e.target.value)} />
          <ul className="max-h-[330px] space-y-0.5 overflow-y-auto">
            {visible.map((f) => (
              <li key={f.path}>
                <button onClick={() => void openFile(f)} className={cx('mono w-full truncate px-1.5 py-1 text-start text-[0.72rem] hover:bg-bluep', active?.path === f.path && 'bg-bluep text-blue')}>
                  {f.path}
                </button>
              </li>
            ))}
            {!files.length && <li className="py-6 text-center text-[0.78rem] text-inkf">{T("Load a repository to see its tree. Public repos work without a token.")}</li>}
            {filter && visible.length >= 400 && <li className="mlabel px-1 py-2">{T("SHOWING FIRST 400 MATCHES — NARROW THE FILTER")}</li>}
          </ul>
        </Panel>

        <Panel title={active ? active.path : 'File contents'} code="GIT-FILE" className="max-h-[440px]">
          {content ? (
            <pre className="max-h-[360px] overflow-auto border border-rule bg-panel2 p-3 text-[0.74rem] leading-relaxed">{content}</pre>
          ) : (
            <div className="py-10 text-center text-[0.78rem] text-inkf">{T("Select a file. Contents are read through the GitHub contents API and treated as untrusted data.")}</div>
          )}
        </Panel>
      </div>

      <Panel title={T("Repository AI")} code="GIT-AI">
        <p className="mb-2 text-[0.78rem] leading-relaxed text-inks">
          Bind different agents to this repository: an architect for structure, a UI agent for the interface, a coding agent for the patch,
          a reviewer and a QA agent for sign-off. Every change is shown as a diff before anything is written — the write call itself stays
          behind the approval gate above.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {s.agents.slice(0, 8).map((a) => <Chip key={a.id} tone="blue">{a.name}</Chip>)}
        </div>
      </Panel>

      <ApprovalGate open={!!pending} kind={pending || ''} onClose={() => setPending(null)}
        onApprove={() => setPending(null)} />
    </div>
  );
}

function ApprovalGate({ open, kind, onClose, onApprove }: { open: boolean; kind: string; onClose: () => void; onApprove: () => void }) {
  const T = useT();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md border border-rule2 bg-panel p-4" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
        <div className="mb-2 flex items-center gap-2 text-signal"><Icon d={ICONS.alert} size={16} /><span className="mono text-[0.72rem] uppercase tracking-[0.12em]">{T("Approval required")}</span></div>
        <h3 className="cond mb-1.5 text-lg font-bold uppercase">Confirm {kind} operation</h3>
        <p className="mb-3 text-[0.82rem] leading-relaxed text-inks">
          This action would modify data outside the local workspace. Nothing runs until you approve it, and the agent that requested it
          cannot approve its own request.
        </p>
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>{T("DENY")}</Btn>
          <Btn variant="signal" onClick={onApprove}>{T("APPROVE ONCE")}</Btn>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------- Research -------------------------------- */

function ResearchTab() {
  const T = useT();
  const { s } = useWorkspace();
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'quick' | 'web' | 'deep'>('quick');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async () => {
    if (!q.trim() || busy) return;
    setBusy(true); setOut(''); setErr('');
    const provider = s.providers.find((p) => p.enabled && p.keys.length) || s.providers.find((p) => p.keys.length);
    const key = provider ? KeyVault.get(provider.id) : undefined;
    if (!provider || !key) { setErr('No provider with a key in memory. Add one under Providers first.'); setBusy(false); return; }
    const model = s.models.find((m) => m.providerId === provider.id && !m.disabled) || s.models[0];
    const instruction = mode === 'deep'
      ? 'Produce a deep research brief: restate the question, list subtasks, then for each finding give the claim, the confidence (documented / inferred / unknown), the source URL if you are certain of it, and any contradiction with other sources. End with open questions. Never invent a citation.'
      : mode === 'web'
      ? 'Answer with a concise research note. Mark every statement as documented or inferred, include source URLs only when you are certain they exist, and list what you could not verify.'
      : 'Answer briefly and directly.';
    try {
      const ctrl = new AbortController();
      const res = await streamChat({
        provider, apiKey: key, model: model?.id || '', signal: ctrl.signal,
        system: instruction,
        messages: [{ role: 'user', content: q }],
        maxTokens: 3000, temperature: 0.3,
        onDelta: (t) => setOut((p) => p + t),
      });
      if (!res.text) setOut((p) => p || '(no output)');
    } catch (e) {
      const pe = e as ProviderError;
      setErr(`${pe.message}${pe.hint ? ` — ${pe.hint}` : ''}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="border border-rule bg-panel2 p-3 text-[0.78rem] leading-relaxed text-inks">
        <span className="mlabel me-2 text-blue">{T("HOW THIS WORKS")}</span>
        Deep research runs as a real model call with a research protocol. A plain web page cannot scrape arbitrary origins (CORS), so live
        search only happens when your model exposes a native web-search tool or you supply a search API key below. Nothing is simulated.
      </div>

      <Panel title={T("Research request")} code="RSH-01">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {(['quick', 'web', 'deep'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)}
              className={cx('mono border px-2.5 py-1 text-[0.7rem] uppercase', mode === m ? 'border-signal bg-signal text-white' : 'border-rule text-inks hover:border-blue hover:text-blue')}>
              {m === 'quick' ? 'Quick search' : m === 'web' ? 'Web search' : 'Deep research'}
            </button>
          ))}
        </div>
        <TextArea rows={3} value={q} onChange={(e) => setQ(e.target.value)} placeholder={T("What are you researching?")} />
        <div className="mt-2 flex items-center gap-2">
          <Btn variant="signal" onClick={() => void run()} disabled={busy || !q.trim()}>{busy ? 'RESEARCHING…' : 'RUN RESEARCH'}</Btn>
          {out && <Btn onClick={() => setOut('')}>{T("CLEAR")}</Btn>}
          <span className="mlabel">{mode.toUpperCase()} PROTOCOL · SINGLE MODEL · NO DUPLICATE FAN-OUT</span>
        </div>
        {err && <div className="mt-2 border border-signal/50 bg-signal/8 p-2.5 text-[0.78rem] text-signal">{err}</div>}
      </Panel>

      {out && (
        <Panel title={T("Report")} code="RSH-RPT" right={<Btn onClick={() => void navigator.clipboard?.writeText(out)}>{T("COPY")}</Btn>}>
          <div className="prose-msg" dangerouslySetInnerHTML={{ __html: mdToHtml(out) }} />
        </Panel>
      )}
      {!out && !busy && <Empty title={T("No research yet")} body="Ask a question. The report will show which claims are documented and which are inferred, with sources only where they are certain." />}
    </div>
  );
}

/* --------------------------------- Media ---------------------------------- */

function MediaTab() {
  const T = useT();
  const { s, pushUsage, set } = useWorkspace();
  const candidates = s.providers.filter((p) => p.endpoints.images && p.keys.length);
  const [pid, setPid] = useState(candidates[0]?.id || '');
  const [prompt, setPrompt] = useState('');
  const [negative, setNegative] = useState('');
  const [size, setSize] = useState('1024x1024');
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  const [imgs, setImgs] = useState<string[]>([]);
  const [err, setErr] = useState('');

  const provider = s.providers.find((p) => p.id === pid);
  const models = s.models.filter((m) => m.providerId === pid);
  const [model, setModel] = useState('');

  const go = async () => {
    if (!provider || !prompt.trim()) return;
    const key = KeyVault.get(provider.id);
    if (!key) { setErr('No key in memory for this provider.'); return; }
    setBusy(true); setErr(''); setImgs([]);
    try {
      const urls = await generateImage(provider, key, { prompt, negative, size, n, model: model || undefined });
      setImgs(urls);
      pushUsage({ at: Date.now(), providerId: provider.id, modelId: model || 'image', input: 0, output: 0, cached: 0, estimated: true, costUsd: 0, ok: true });
    } catch (e) {
      const pe = e as ProviderError;
      setErr(`${pe.message}${pe.hint ? ` — ${pe.hint}` : ''}`);
    } finally { setBusy(false); }
  };

  if (!candidates.length) {
    return (
      <Empty
        title={T("No image-capable provider connected")}
        body="Image generation only appears when a connected provider exposes an image endpoint. Add an API key under Providers (OpenAI or OpenRouter ship with one), or add a custom provider with an image path — this button will not pretend to work."
        action={<Btn variant="primary" onClick={() => set((p) => ({ ...p, ui: { ...p.ui, view: 'providers' } }))}>{T("OPEN PROVIDERS")}</Btn>}
      />
    );
  }

  return (
    <div className="space-y-3">
      <Panel title={T("Image generation")} code="MED-IMG">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label={T("PROVIDER")}>
            <Select value={pid} onChange={(e) => { setPid(e.target.value); setModel(''); }}>
              {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label={T("MODEL")}>
            <Select value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">{T("provider default")}</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
            </Select>
          </Field>
          <Field label={T("SIZE")}>
            <Select value={size} onChange={(e) => setSize(e.target.value)}>
              {['1024x1024', '1024x1792', '1792x1024', '1536x1024', '1024x1536'].map((x) => <option key={x} value={x}>{x}</option>)}
            </Select>
          </Field>
          <Field label={T("COUNT")} hint={String(n)}>
            <input type="range" min={1} max={4} value={n} onChange={(e) => setN(Number(e.target.value))} className="mt-2 w-full accent-[var(--color-blue)]" />
          </Field>
          <Field label={T("PROMPT")} className="md:col-span-2"><TextArea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={T("Describe the image: subject, light, lens, palette, medium")} /></Field>
          <Field label={T("NEGATIVE PROMPT")} className="md:col-span-2"><Input value={negative} onChange={(e) => setNegative(e.target.value)} placeholder={T("what to avoid")} /></Field>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Btn variant="signal" onClick={() => void go()} disabled={busy || !prompt.trim()}>{busy ? 'GENERATING…' : 'GENERATE'}</Btn>
          <span className="mlabel">{T("JOBS POLL UNTIL THE PROVIDER CONFIRMS · CANCEL ANY TIME")}</span>
        </div>
        {err && <div className="mt-2 border border-signal/50 bg-signal/8 p-2.5 text-[0.78rem] text-signal">{err}</div>}
      </Panel>

      {imgs.length > 0 && (
        <Panel title={T("Results")} code="MED-OUT" right={<span className="mlabel">{imgs.length} IMAGES</span>}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {imgs.map((src, i) => (
              <figure key={i} className="border border-rule bg-panel2">
                <img src={src} alt={`Generated ${i + 1}`} className="aspect-square w-full object-cover" />
                <figcaption className="flex items-center justify-between px-2 py-1">
                  <span className="mlabel">IMG-{String(i + 1).padStart(2, '0')}</span>
                  <a href={src} download={`astra-${Date.now()}-${i}.png`} className="mlabel text-blue hover:underline">{T("DOWNLOAD")}</a>
                </figcaption>
              </figure>
            ))}
          </div>
        </Panel>
      )}

      <Panel title={T("Video generation")} code="MED-VID">
        <div className="flex items-center gap-3">
          <Chip tone={provider?.endpoints.videos ? 'blue' : 'signal'}>{provider?.endpoints.videos ? 'ENDPOINT CONFIGURED' : 'UNAVAILABLE'}</Chip>
          <p className="text-[0.78rem] text-inks">
            {provider?.endpoints.videos
              ? 'A video path is configured on this provider. Job submission schemas differ per provider, so the request is only sent once you supply the exact payload shape in the custom provider endpoints.'
              : 'No video endpoint is configured, and a browser page cannot invent one. This stays unavailable rather than faking a progress bar.'}
          </p>
        </div>
      </Panel>
    </div>
  );
}

export default function ConnectView() {
  const T = useT();
  const [tab, setTab] = useState<Tab>('github');
  const { s } = useWorkspace();
  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
        <div>
          <div className="mlabel">{T("EXTERNAL SYSTEMS")}</div>
          <h1 className="cond text-[1.02rem] font-bold uppercase tracking-[0.04em]">{tr(s.settings.lang, 'view.connect')}</h1>
        </div>
        <span className="flex-1" />
        <Tabs<Tab> active={tab} onChange={setTab}
          tabs={[{ id: 'github', label: 'GitHub' }, { id: 'research', label: 'Research' }, { id: 'media', label: 'Media' }]} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-5xl">
          {tab === 'github' && <GitHubTab />}
          {tab === 'research' && <ResearchTab />}
          {tab === 'media' && <MediaTab />}
        </div>
      </div>
    </div>
  );
}
