import { useMemo, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import type { ModelSpec, ProviderConfig } from '../lib/types';
import { PROVIDER_PRESETS, presetToProvider, CAP_KEYS, CAP_LABELS } from '../lib/catalog';
import { KeyVault } from '../lib/storage';
import { localeOf, tr } from '../lib/i18n';
import { cx, Btn, Chip, Field, Input, Bool3, Empty, Icon, ICONS, Label, Modal, Panel, Select, TextArea, Toggle, Tabs } from './primitives';
import { fmtTokens } from '../lib/tokens';

type Tab = 'registry' | 'models' | 'custom';

function KeyRow({ p, kid, label, hint }: { p: ProviderConfig; kid: string; label: string; hint: string }) {
  const T = useT();
  const { removeKey } = useWorkspace();
  const present = KeyVault.has(p.id, kid);
  return (
    <div className="flex items-center gap-2 border border-rule bg-panel2 px-2 py-1.5">
      <Icon d={ICONS.key} size={13} className={present ? 'text-ok' : 'text-inkf'} />
      <span className="mono truncate text-[0.74rem]">{label}</span>
      <span className="mono text-[0.7rem] text-inkf">{hint}</span>
      <span className="flex-1" />
      <span className={cx('mlabel', present ? 'text-ok' : 'text-warn')}>{present ? 'IN MEMORY' : 'NOT LOADED'}</span>
      <button onClick={() => removeKey(p.id, kid)} className="mlabel hover:text-signal">{T("REMOVE")}</button>
    </div>
  );
}

function ProviderEditor({ p }: { p: ProviderConfig }) {
  const T = useT();
  const { s, upsertProvider, removeProvider, addKey, testProvider, syncModels } = useWorkspace();
  const loc = localeOf(s.settings.lang);
  const [secret, setSecret] = useState('');
  const [label, setLabel] = useState('default');
  const [test, setTest] = useState<{ busy?: boolean; ok?: boolean; detail?: string }>({});
  const [showRaw, setShowRaw] = useState(false);
  const models = s.models.filter((m) => m.providerId === p.id);
  const upd = (patch: Partial<ProviderConfig>) => upsertProvider({ ...p, ...patch });

  const runTest = async () => {
    setTest({ busy: true });
    const r = await testProvider(p.id);
    setTest({ ok: r.ok, detail: r.detail });
  };

  return (
    <div className="space-y-3">
      {p.retentionNotice && (
        <div className="flex gap-2 border border-warn/60 bg-warn/10 p-3">
          <Icon d={ICONS.alert} size={16} className="mt-0.5 shrink-0 text-warn" />
          <div>
            <div className="mlabel mb-1 text-warn">DATA RETENTION — {p.name}</div>
            <p className="text-[0.8rem] leading-relaxed text-inks">{p.retentionNotice}</p>
          </div>
        </div>
      )}

      <Panel title={p.name} code={`PRV-${p.kind.slice(0, 6).toUpperCase()}`}
        right={
          <>
            <Chip tone={p.enabled ? 'ok' : 'idle'}>{p.enabled ? 'ENABLED' : 'DISABLED'}</Chip>
            <Toggle checked={p.enabled} label={T("enable")} onChange={(v) => upd({ enabled: v })} />
          </>
        }>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label={T("DISPLAY NAME")}><Input value={p.name} onChange={(e) => upd({ name: e.target.value })} /></Field>
          <Field label={T("BASE URL")} hint={T("verified against provider docs")}>
            <Input className="mono" value={p.baseUrl} onChange={(e) => upd({ baseUrl: e.target.value.trim() })} />
          </Field>
          <Field label={T("REQUEST FORMAT")}>
            <Select value={p.format} onChange={(e) => upd({ format: e.target.value as ProviderConfig['format'] })}>
              <option value="openai-chat">{T("OpenAI Chat Completions")}</option>
              <option value="openai-responses">{T("OpenAI Responses")}</option>
              <option value="anthropic-messages">{T("Anthropic Messages")}</option>
            </Select>
          </Field>
          <Field label={T("AUTHENTICATION")}>
            <Select value={p.auth} onChange={(e) => upd({ auth: e.target.value as ProviderConfig['auth'] })}>
              <option value="bearer">{T("Authorization: Bearer")}</option>
              <option value="x-api-key">{T("x-api-key")}</option>
              <option value="header">{T("custom header")}</option>
              <option value="none">{T("none")}</option>
            </Select>
          </Field>
          {p.auth === 'header' && (
            <Field label={T("HEADER NAME")}><Input className="mono" value={p.authHeader || ''} onChange={(e) => upd({ authHeader: e.target.value })} placeholder={T("X-API-Key")} /></Field>
          )}
          <Field label={T("TIMEOUT (MS)")}><Input type="number" className="mono" value={p.timeoutMs} onChange={(e) => upd({ timeoutMs: Number(e.target.value) || 60000 })} /></Field>
          <Field label={T("RETRIES")} hint={`backoff ${p.retry.baseMs}→${p.retry.maxMs}ms`}>
            <Input type="number" className="mono" min={0} max={8} value={p.retry.maxRetries}
              onChange={(e) => upd({ retry: { ...p.retry, maxRetries: Number(e.target.value) || 0 } })} />
          </Field>
          <Field label={T("DEFAULT MODEL")}>
            <Select value={p.defaultModel || ''} onChange={(e) => upd({ defaultModel: e.target.value })}>
              <option value="">{T("— none —")}</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
            </Select>
          </Field>
          <Field label={T("FALLBACK MODEL")}>
            <Select value={p.fallbackModel || ''} onChange={(e) => upd({ fallbackModel: e.target.value || undefined })}>
              <option value="">{T("— none —")}</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
            </Select>
          </Field>
          <Field label={T("MONTHLY BUDGET (USD)")}><Input type="number" className="mono" value={p.budgetUsd ?? ''} onChange={(e) => upd({ budgetUsd: Number(e.target.value) || undefined })} /></Field>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => void runTest()} disabled={test.busy}>
            {test.busy ? T('TESTING…') : T('TEST CONNECTION')}
          </Btn>
          <Btn onClick={() => void syncModels(p.id)} disabled={!KeyVault.get(p.id)}>SYNC MODELS ({models.length})</Btn>
          <Btn onClick={() => setShowRaw((v) => !v)}>{showRaw ? 'HIDE ENDPOINTS' : 'ENDPOINTS & HEADERS'}</Btn>
          <Btn variant="danger" onClick={() => removeProvider(p.id)}><Icon d={ICONS.trash} size={13} />DELETE</Btn>
        </div>

        {test.detail && (
          <div className={cx('mt-2 border p-2.5 text-[0.8rem]', test.ok ? 'border-ok/50 bg-ok/8 text-ok' : 'border-signal/50 bg-signal/8 text-signal')}>
            <span className="mlabel me-2">{test.ok ? 'PASS' : 'FAIL'}</span>{test.detail}
            {!test.ok && /cors|failed to fetch|network/i.test(test.detail) && (
              <p className="mt-1 text-[0.75rem] text-inks">{T("Browser-level call blocked. The provider must permit cross-origin requests from this page — this app has no proxy by design.")}</p>
            )}
          </div>
        )}
        {p.lastError && !test.detail && <div className="mt-2 border border-signal/50 bg-signal/8 p-2.5 text-[0.8rem] text-signal">Last error: {p.lastError}</div>}
        {p.lastOkAt && <div className="mlabel mt-2">{T("LAST SUCCESS")} {new Date(p.lastOkAt).toLocaleString(loc)}</div>}

        {showRaw && (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label={T("CHAT ENDPOINT")}><Input className="mono" value={p.endpoints.chat || ''} onChange={(e) => upd({ endpoints: { ...p.endpoints, chat: e.target.value } })} placeholder="/chat/completions" /></Field>
            <Field label={T("RESPONSES ENDPOINT")}><Input className="mono" value={p.endpoints.responses || ''} onChange={(e) => upd({ endpoints: { ...p.endpoints, responses: e.target.value } })} placeholder="/responses" /></Field>
            <Field label={T("MESSAGES ENDPOINT")}><Input className="mono" value={p.endpoints.messages || ''} onChange={(e) => upd({ endpoints: { ...p.endpoints, messages: e.target.value } })} placeholder="/v1/messages" /></Field>
            <Field label={T("MODELS ENDPOINT")}><Input className="mono" value={p.endpoints.models || ''} onChange={(e) => upd({ endpoints: { ...p.endpoints, models: e.target.value } })} placeholder="/models" /></Field>
            <Field label={T("IMAGE ENDPOINT")}><Input className="mono" value={p.endpoints.images || ''} onChange={(e) => upd({ endpoints: { ...p.endpoints, images: e.target.value } })} placeholder="/images/generations" /></Field>
            <Field label={T("VIDEO ENDPOINT")}><Input className="mono" value={p.endpoints.videos || ''} onChange={(e) => upd({ endpoints: { ...p.endpoints, videos: e.target.value } })} placeholder="/videos" /></Field>
            <Field label={T("CUSTOM HEADERS (JSON)")} className="md:col-span-2">
              <TextArea rows={3} className="mono text-[0.75rem]" value={JSON.stringify(p.headers, null, 2)}
                onChange={(e) => { try { upd({ headers: JSON.parse(e.target.value) }); } catch { /* keep typing */ } }} />
            </Field>
          </div>
        )}
        {p.note && <p className="mt-3 border-s-2 border-blue ps-2 text-[0.75rem] leading-relaxed text-inks">{T(p.note)}</p>}
      </Panel>

      <Panel title={T("Credentials")} code="KEY-VAULT"
        right={<span className="mlabel">{p.keys.length} REGISTERED</span>}>
        <div className="space-y-1.5">
          {p.keys.map((k) => <KeyRow key={k.id} p={p} kid={k.id} label={k.label} hint={k.hint} />)}
          {!p.keys.length && <div className="border border-dashed border-rule2 p-3 text-center text-[0.78rem] text-inkf">{T("No key registered. Keys live in session memory only — never in localStorage.")}</div>}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label={T("LABEL")} className="w-32"><Input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Field label={T("API KEY")} className="min-w-[240px] flex-1">
            <Input type="password" className="mono" value={secret} autoComplete="off" spellCheck={false}
              onChange={(e) => setSecret(e.target.value)} placeholder={T("sk-…")} />
          </Field>
          <Btn variant="primary" disabled={!secret.trim()}
            onClick={() => { void addKey(p.id, label, secret.trim()); setSecret(''); }}>{T("ADD KEY")}</Btn>
        </div>
        <p className="mlabel mt-2">{T("THE FULL KEY IS NEVER RENDERED, LOGGED, OR EXPORTED — ONLY ITS LAST FOUR CHARACTERS ARE KEPT IN STATE.")}</p>
      </Panel>
    </div>
  );
}

function ModelsTable() {
  const T = useT();
  const { s, upsertModel, removeModel } = useWorkspace();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<ModelSpec | null>(null);
  const [only, setOnly] = useState(false);

  const rows = useMemo(() => s.models.filter((m) => {
    if (only && m.source !== 'unknown') return false;
    if (!q) return true;
    const hay = `${m.id} ${m.label} ${m.providerId} ${m.notes || ''}`.toLowerCase();
    return hay.includes(q.toLowerCase()) ||
      (q === 'tools' && m.caps.tools === true) || (q === 'image' && m.caps.imageIn === true) ||
      (q === 'reasoning' && m.caps.reasoning === true);
  }), [s.models, q, only]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-rule px-4 py-2">
        <div className="flex items-center gap-2 border border-rule bg-panel2 px-2 py-1">
          <Icon d={ICONS.search} size={13} className="text-inkf" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={T("Filter: id, provider, tools, image, reasoning…")}
            className="w-72 bg-transparent text-[0.78rem] placeholder:text-inkf focus:outline-none" />
        </div>
        <Btn onClick={() => setOnly((v) => !v)} variant={only ? 'primary' : 'ghost'}>{T("UNVERIFIED ONLY")}</Btn>
        <span className="mlabel">{rows.length} / {s.models.length} MODELS</span>
        <span className="flex-1" />
        <Btn variant="primary" onClick={() => setEditing({
          id: '', providerId: s.providers[0]?.id || 'openai', label: '', source: 'user',
          caps: {
            contextWindow: null, maxOutput: null, inputPrice: null, outputPrice: null,
            streaming: 'unknown', tools: 'unknown', structured: 'unknown', imageIn: 'unknown', imageOut: 'unknown',
            audioIn: 'unknown', audioOut: 'unknown', videoIn: 'unknown', videoOut: 'unknown',
            reasoning: 'unknown', embeddings: 'unknown', files: 'unknown', webSearch: 'unknown',
          },
        })}><Icon d={ICONS.plus} size={13} />{T("ADD MODEL")}</Btn>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="table-scroll">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-panel2">
            <tr className="border-b border-rule">
              {['MODEL', 'PROVIDER', 'CTX', 'MAX OUT', 'IN $/1M', 'OUT $/1M', 'STREAM', 'TOOLS', 'REASON', 'IMG', 'WEB', 'SRC'].map((h) => (
                <th key={h} className="mlabel whitespace-nowrap px-3 py-2 text-start font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const prov = s.providers.find((p) => p.id === m.providerId);
              return (
                <tr key={m.providerId + m.id} className="group cursor-pointer border-b border-rule/70 hover:bg-panel2"
                  onClick={() => setEditing(m)}>
                  <td className="px-3 py-2">
                    <div className="mono text-[0.78rem]">{m.id}</div>
                    <div className="text-[0.7rem] text-inks">{m.label}</div>
                  </td>
                  <td className="px-3 py-2 text-[0.74rem] text-inks">{prov?.name || m.providerId}</td>
                  <td className="mono px-3 py-2 text-[0.72rem]">{m.caps.contextWindow ? fmtTokens(m.caps.contextWindow) : <span className="text-warn">?</span>}</td>
                  <td className="mono px-3 py-2 text-[0.72rem]">{m.caps.maxOutput ? fmtTokens(m.caps.maxOutput) : <span className="text-warn">?</span>}</td>
                  <td className="mono px-3 py-2 text-[0.72rem]">{m.caps.inputPrice ?? <span className="text-warn">?</span>}</td>
                  <td className="mono px-3 py-2 text-[0.72rem]">{m.caps.outputPrice ?? <span className="text-warn">?</span>}</td>
                  <td className="px-3 py-2"><Bool3 v={m.caps.streaming} /></td>
                  <td className="px-3 py-2"><Bool3 v={m.caps.tools} /></td>
                  <td className="px-3 py-2"><Bool3 v={m.caps.reasoning} /></td>
                  <td className="px-3 py-2"><Bool3 v={m.caps.imageIn} /></td>
                  <td className="px-3 py-2"><Bool3 v={m.caps.webSearch} /></td>
                  <td className="px-3 py-2">
                    <span className={cx('mlabel', m.source === 'documented' ? 'text-ok' : m.source === 'user' ? 'text-blue' : 'text-warn')}>
                      {m.source === 'documented' ? 'DOC' : m.source === 'user' ? 'USER' : 'UNKNOWN'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {!rows.length && <Empty title={T("No models match")} body="Adjust the filter, sync models from a provider, or add one manually." image={false} />}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit model' : 'Add model'} code="MDL-01" width="max-w-3xl">
        {editing && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Field label={T("WIRE ID")} hint={T("exactly as sent in `model`")}>
                <Input className="mono" value={editing.id} onChange={(e) => setEditing({ ...editing, id: e.target.value })} />
              </Field>
              <Field label={T("PROVIDER")}>
                <Select value={editing.providerId} onChange={(e) => setEditing({ ...editing, providerId: e.target.value })}>
                  {s.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              <Field label={T("LABEL")}><Input value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} /></Field>
              <Field label={T("CONTEXT WINDOW")}><Input type="number" className="mono" value={editing.caps.contextWindow ?? ''} onChange={(e) => setEditing({ ...editing, caps: { ...editing.caps, contextWindow: e.target.value ? Number(e.target.value) : null } })} /></Field>
              <Field label={T("MAX OUTPUT")}><Input type="number" className="mono" value={editing.caps.maxOutput ?? ''} onChange={(e) => setEditing({ ...editing, caps: { ...editing.caps, maxOutput: e.target.value ? Number(e.target.value) : null } })} /></Field>
              <Field label={T("INPUT $/1M")}><Input type="number" step="0.01" className="mono" value={editing.caps.inputPrice ?? ''} onChange={(e) => setEditing({ ...editing, caps: { ...editing.caps, inputPrice: e.target.value ? Number(e.target.value) : null } })} /></Field>
              <Field label={T("OUTPUT $/1M")}><Input type="number" step="0.01" className="mono" value={editing.caps.outputPrice ?? ''} onChange={(e) => setEditing({ ...editing, caps: { ...editing.caps, outputPrice: e.target.value ? Number(e.target.value) : null } })} /></Field>
              <Field label={T("DATA SOURCE")}>
                <Select value={editing.source} onChange={(e) => setEditing({ ...editing, source: e.target.value as ModelSpec['source'] })}>
                  <option value="documented">{T("documented")}</option>
                  <option value="user">{T("user")}</option>
                  <option value="unknown">{T("unknown")}</option>
                </Select>
              </Field>
            </div>

            <div>
              <Label className="mb-1.5">{T("CAPABILITIES — toggle cycles yes → no → unknown")}</Label>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                {CAP_KEYS.map((k) => {
                  const v = editing.caps[k];
                  return (
                    <button key={k}
                      onClick={() => setEditing({ ...editing, caps: { ...editing.caps, [k]: v === true ? false : v === false ? 'unknown' : true } })}
                      className={cx('flex items-center justify-between border px-2 py-1.5',
                        v === true ? 'border-ok bg-ok/10' : v === false ? 'border-rule bg-panel2' : 'border-warn/60 bg-warn/8')}>
                      <span className="mlabel">{CAP_LABELS[k]}</span>
                      <span className={cx('mono text-[0.7rem]', v === true ? 'text-ok' : v === false ? 'text-inkf' : 'text-warn')}>
                        {v === true ? 'YES' : v === false ? 'NO' : '?'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Field label={T("NOTES / SOURCE OF TRUTH")}>
              <TextArea rows={3} value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                placeholder={T("Where this data came from, and what still needs verifying")} />
            </Field>

            <div className="flex justify-end gap-2">
              {s.models.some((m) => m.id === editing.id && m.providerId === editing.providerId) && (
                <Btn variant="danger" onClick={() => { removeModel(editing.providerId, editing.id); setEditing(null); }}>DELETE</Btn>
              )}
              <Btn onClick={() => setEditing(null)}>{T("CANCEL")}</Btn>
              <Btn variant="primary" disabled={!editing.id.trim()}
                onClick={() => { upsertModel({ ...editing, source: editing.source === 'documented' ? 'user' : editing.source }); setEditing(null); }}>
                {T("SAVE MODEL")}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function Presets() {
  const T = useT();
  const { s, upsertProvider } = useWorkspace();
  const have = new Set(s.providers.map((p) => p.kind));
  const missing = PROVIDER_PRESETS.filter((p) => !have.has(p.kind));
  if (!missing.length) return null;
  return (
    <Panel title={T("Add from preset")} code="PRV-PRE" className="mb-3">
      <div className="flex flex-wrap gap-1.5">
        {missing.map((p) => (
          <button key={p.kind}
            onClick={() => upsertProvider(presetToProvider(p, s.providers.length))}
            className="mono border border-rule px-2 py-1 text-[0.72rem] text-inks hover:border-blue hover:text-blue">
            ＋ {p.name}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[0.74rem] text-inks">{T("Endpoints are pre-filled from each provider’s documentation. Keys are never shared between presets.")}</p>
    </Panel>
  );
}

function CustomProvider() {
  const T = useT();
  const { upsertProvider } = useWorkspace();
  const [f, setF] = useState({
    name: '', baseUrl: '', format: 'openai-chat' as ProviderConfig['format'], auth: 'bearer' as ProviderConfig['auth'],
    authHeader: '', chat: '/chat/completions', messages: '/v1/messages', responses: '', models: '/models',
    timeoutMs: 60000, retries: 2, defaultModel: '',
  });
  const [done, setDone] = useState('');

  return (
    <Panel title={T("Universal custom provider")} code="PRV-NEW">
      <p className="mb-3 text-[0.8rem] leading-relaxed text-inks">
        Any REST endpoint that speaks OpenAI Chat Completions, OpenAI Responses or Anthropic Messages can be added here.
        Nothing is guessed: you provide every path yourself, then run a connection test.
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Field label={T("PROVIDER NAME")}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={T("My gateway")} /></Field>
        <Field label={T("BASE URL")}><Input className="mono" value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} placeholder="https://api.example.com/v1" /></Field>
        <Field label={T("DEFAULT MODEL")}><Input className="mono" value={f.defaultModel} onChange={(e) => setF({ ...f, defaultModel: e.target.value })} /></Field>
        <Field label={T("REQUEST FORMAT")}>
          <Select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as ProviderConfig['format'] })}>
            <option value="openai-chat">{T("OpenAI Chat Completions")}</option>
            <option value="openai-responses">{T("OpenAI Responses")}</option>
            <option value="anthropic-messages">{T("Anthropic Messages")}</option>
          </Select>
        </Field>
        <Field label={T("AUTH TYPE")}>
          <Select value={f.auth} onChange={(e) => setF({ ...f, auth: e.target.value as ProviderConfig['auth'] })}>
            <option value="bearer">{T("Bearer")}</option><option value="x-api-key">{T("x-api-key")}</option>
            <option value="header">{T("custom header")}</option><option value="none">{T("none")}</option>
          </Select>
        </Field>
        {f.auth === 'header' && <Field label={T("HEADER NAME")}><Input className="mono" value={f.authHeader} onChange={(e) => setF({ ...f, authHeader: e.target.value })} /></Field>}
        <Field label={T("CHAT PATH")}><Input className="mono" value={f.chat} onChange={(e) => setF({ ...f, chat: e.target.value })} /></Field>
        <Field label={T("MESSAGES PATH")}><Input className="mono" value={f.messages} onChange={(e) => setF({ ...f, messages: e.target.value })} /></Field>
        <Field label={T("RESPONSES PATH")}><Input className="mono" value={f.responses} onChange={(e) => setF({ ...f, responses: e.target.value })} /></Field>
        <Field label={T("MODELS PATH")}><Input className="mono" value={f.models} onChange={(e) => setF({ ...f, models: e.target.value })} /></Field>
        <Field label={T("TIMEOUT (MS)")}><Input type="number" className="mono" value={f.timeoutMs} onChange={(e) => setF({ ...f, timeoutMs: Number(e.target.value) })} /></Field>
        <Field label={T("RETRIES")}><Input type="number" className="mono" value={f.retries} onChange={(e) => setF({ ...f, retries: Number(e.target.value) })} /></Field>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Btn variant="primary" disabled={!f.name.trim() || !/^https?:\/\//.test(f.baseUrl)}
          onClick={() => {
            const id = `custom-${Date.now().toString(36)}`;
            upsertProvider({
              id, name: f.name, kind: 'custom', baseUrl: f.baseUrl.replace(/\/+$/, ''), format: f.format,
              auth: f.auth, authHeader: f.authHeader, headers: f.format === 'anthropic-messages'
                ? { 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : {},
              endpoints: { chat: f.chat, messages: f.messages, responses: f.responses || undefined, models: f.models || undefined },
              timeoutMs: f.timeoutMs, retry: { maxRetries: f.retries, baseMs: 700, maxMs: 8000 },
              enabled: true, defaultModel: f.defaultModel || undefined, keys: [], custom: true,
            });
            setDone(`Added ${f.name}. Register a key, then test the connection.`);
          }}>
          <Icon d={ICONS.plus} size={13} />{T("ADD PROVIDER")}
        </Btn>
        {done && <span className="text-[0.78rem] text-ok">{done}</span>}
      </div>
    </Panel>
  );
}

export default function ProvidersView() {
  const T = useT();
  const { s, set } = useWorkspace();
  const [tab, setTab] = useState<Tab>('registry');
  const selected = s.providers.find((p) => p.id === s.ui.selectedProviderId) || s.providers[0];
  const builtins = s.providers.filter((p) => !p.custom);
  const customs = s.providers.filter((p) => p.custom);

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
        <div>
          <div className="mlabel">{T("INTEGRATION")}</div>
          <h1 className="cond text-[1.02rem] font-bold uppercase tracking-[0.04em]">{tr(s.settings.lang, 'view.providers')}</h1>
        </div>
        <span className="mono text-[0.72rem] text-inks">{s.providers.length} providers · {s.providers.filter((p) => p.keys.length).length} with keys</span>
        <span className="flex-1" />
        <Tabs<Tab>
          active={tab} onChange={setTab}
          tabs={[{ id: 'registry', label: 'Registry' }, { id: 'models', label: 'Models', badge: String(s.models.length) }, { id: 'custom', label: 'Custom' }]}
        />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-5xl">
          {tab === 'registry' && !selected && (
            <Empty
              title={T("No providers yet")}
              body="Add a provider to give Astra a model to call. The key stays in this tab unless you switch on the encrypted vault under Settings."
              image={false}
              action={<Btn variant="primary" onClick={() => setTab('custom')}><Icon d={ICONS.plus} size={13} />{T("ADD A PROVIDER")}</Btn>}
            />
          )}
          {tab === 'registry' && selected && (
            <>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {[...builtins, ...customs].map((p) => (
                  <button key={p.id} onClick={() => set((st) => ({ ...st, ui: { ...st.ui, selectedProviderId: p.id } }))}
                    className={cx('mono border px-2 py-1 text-[0.7rem] transition-colors duration-150',
                      selected.id === p.id ? 'border-blue bg-blue text-white' : 'border-rule text-inks hover:border-blue hover:text-blue')}>
                    {p.name}{p.keys.length ? ' ·' : ''}
                  </button>
                ))}
                <span className="mlabel self-center ms-2">{PROVIDER_PRESETS.length} PRESETS AVAILABLE</span>
              </div>
              <ProviderEditor key={selected.id} p={selected} />
            </>
          )}
          {tab === 'models' && <ModelsTable />}
          {tab === 'custom' && (<><Presets /><CustomProvider /></>)}
        </div>
      </div>
    </div>
  );
}
