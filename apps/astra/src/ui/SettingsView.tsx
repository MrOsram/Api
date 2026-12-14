import { useRef, useState } from 'react';
import { useT } from '../lib/useT';
import { useWorkspace } from '../store';
import { KeyVault } from '../lib/storage';
import { cx, Btn, Chip, Field, Icon, ICONS, Input, Label, Modal, Panel, Toggle } from './primitives';
import { tr } from '../lib/i18n';

const ACCENTS = ['#D2451E', '#12457A', '#2F6B4F', '#B0761A', '#7A2E6B', '#15120D'];

export default function SettingsView() {
  const T = useT();
  const { s, updateSettings, exportWorkspace, importWorkspace } = useWorkspace();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [modal, setModal] = useState<'persist' | 'unlock' | 'export' | null>(null);
  const [withKeys, setWithKeys] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const doPersist = async () => {
    if (pass.length < 8) { setMsg('Passphrase must be at least 8 characters.'); return; }
    if (pass !== pass2) { setMsg('Passphrases do not match.'); return; }
    await KeyVault.enablePersist(pass);
    updateSettings({ persistKeys: true });
    setMsg('Keys encrypted with a PBKDF2-derived AES-GCM key and stored in IndexedDB.');
    setPass(''); setPass2(''); setModal(null);
  };

  const doUnlock = async () => {
    const ok = await KeyVault.loadAll(pass);
    setMsg(ok ? `Unlocked — ${KeyVault.count()} keys restored into memory.` : 'Could not decrypt with that passphrase.');
    setPass(''); if (ok) setModal(null);
  };

  return (
    <div className="flex h-full min-w-0 flex-col bg-panel">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rule px-4 py-2">
        <div>
          <div className="mlabel">{T("CONFIGURATION")}</div>
          <h1 className="cond text-[1.02rem] font-bold uppercase tracking-[0.04em]">{tr(s.settings.lang, 'view.settings')}</h1>
        </div>
        <span className="flex-1" />
        <Chip tone="ok">{T("LOCAL-FIRST")}</Chip>
        <Chip tone="ok">{T("NO TELEMETRY")}</Chip>
        <Chip tone={s.settings.persistKeys ? 'warn' : 'ok'}>{s.settings.persistKeys ? 'KEYS ENCRYPTED AT REST' : 'KEYS SESSION-ONLY'}</Chip>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-3 lg:grid-cols-2">
          <Panel title={T("Appearance")} code="SET-APP">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[0.85rem]">{T("Surface")}</div>
                  <div className="text-[0.73rem] text-inks">{T("Drafting vellum (light) or ink board (dark).")}</div>
                </div>
                <div className="flex gap-1.5">
                  {(['vellum', 'board'] as const).map((t) => (
                    <button key={t} onClick={() => updateSettings({ theme: t })}
                      className={cx('mono border px-2.5 py-1.5 text-[0.7rem] uppercase', s.settings.theme === t ? 'border-blue bg-blue text-white' : 'border-rule text-inks hover:border-blue')}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label className="mb-1.5">{T("ACCENT")}</Label>
                <div className="flex gap-2">
                  {ACCENTS.map((c) => (
                    <button key={c} onClick={() => updateSettings({ accent: c })} aria-label={c}
                      className={cx('h-7 w-7 border-2', s.settings.accent === c ? 'border-ink' : 'border-rule')}
                      style={{ background: c }} />
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <Label>{T("FONT SCALE")}</Label><span className="mono text-[0.72rem]">{Math.round(s.settings.fontScale * 100)}%</span>
                </div>
                <input type="range" min={0.85} max={1.3} step={0.05} value={s.settings.fontScale}
                  onChange={(e) => updateSettings({ fontScale: Number(e.target.value) })}
                  className="w-full accent-[var(--color-blue)]" />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[0.85rem]">{T("Compact density")}</div>
                  <div className="text-[0.73rem] text-inks">{T("Tighter rows for high information density.")}</div>
                </div>
                <Toggle checked={s.settings.density === 'compact'} label={T("density")} onChange={(v) => updateSettings({ density: v ? 'compact' : 'normal' })} />
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[0.85rem]">{T("Reduce motion")}</div>
                  <div className="text-[0.73rem] text-inks">{T("Kills the execution pulse and all transitions.")}</div>
                </div>
                <Toggle checked={s.settings.reduceMotion} label={T("reduce motion")} onChange={(v) => updateSettings({ reduceMotion: v })} />
              </div>
            </div>
          </Panel>

          <Panel title={T("Behaviour")} code="SET-BEH">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[0.85rem]">{T("Smart model routing")}</div>
                  <div className="text-[0.73rem] text-inks">{T("Choose the cheapest capable model per task; every decision is logged in the trace.")}</div>
                </div>
                <Toggle checked={s.settings.autoRoute} label={T("routing")} onChange={(v) => updateSettings({ autoRoute: v })} />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[0.85rem]">{T("Stream responses")}</div>
                  <div className="text-[0.73rem] text-inks">{T("Off buffers the reply and renders it once, saving nothing but showing less motion.")}</div>
                </div>
                <Toggle checked={s.settings.streaming} label={T("streaming")} onChange={(v) => updateSettings({ streaming: v })} />
              </div>
              <div className="border border-rule bg-panel2 p-2.5">
                <Label className="mb-1.5">{T("Keyboard")}</Label>
                <ul className="mono space-y-1 text-[0.72rem] text-inks">
                  <li>{T("ENTER — send · SHIFT+ENTER — newline")}</li>
                  <li>{T("/ — commands · @ — mention an agent")}</li>
                  <li>{T("CTRL+Z / CTRL+SHIFT+Z — graph undo / redo")}</li>
                  <li>{T("DELETE — remove the selected graph node")}</li>
                  <li>{T("TAB — complete a suggestion · ESC — dismiss")}</li>
                </ul>
              </div>
            </div>
          </Panel>

          <Panel title={T("Key security")} code="SET-SEC"
            right={<Chip tone={KeyVault.count() ? 'warn' : 'idle'}>{KeyVault.count()} IN MEMORY</Chip>}>
            <div className="space-y-3">
              <p className="text-[0.78rem] leading-relaxed text-inks">
                Keys are held in a runtime map and are dropped when you lock or close the tab. Nothing is written to localStorage or
                sessionStorage. Opt into encrypted-at-rest storage only if you accept the trade-off: decryption happens in this tab, so a
                malicious script with access to the page could still read it.
              </p>
              <div className="flex flex-wrap gap-2">
                <Btn variant="primary" onClick={() => setModal('persist')} disabled={s.settings.persistKeys}>{T("ENCRYPT & STORE KEYS")}</Btn>
                <Btn onClick={() => setModal('unlock')}>{T("UNLOCK STORED KEYS")}</Btn>
                <Btn variant="danger" onClick={() => { KeyVault.wipe(); updateSettings({ locked: true, persistKeys: false }); setMsg('All keys wiped from memory and storage.'); }}>
                  {T("WIPE ALL KEYS")}
                </Btn>
                <Btn onClick={() => { KeyVault.wipe(); updateSettings({ locked: true }); setMsg('Workspace locked — runtime key material cleared.'); }}>
                  <Icon d={ICONS.lock} size={13} />{T("LOCK NOW")}
                </Btn>
              </div>
              {msg && <div className="border border-blue bg-bluep p-2.5 text-[0.78rem] text-blue">{msg}</div>}
            </div>
          </Panel>

          <Panel title={T("Import / export")} code="SET-IO">
            <div className="space-y-3">
              <p className="text-[0.78rem] leading-relaxed text-inks">
                Your workspace — projects, providers, models, agents, graphs, conversations, skills and usage — exports as a single JSON
                file. Keys are excluded unless you explicitly opt in, and are never written to a server because there is no server.
              </p>
              <div className="flex flex-wrap gap-2">
                <Btn variant="primary" onClick={() => setModal('export')}>{T("EXPORT WORKSPACE")}</Btn>
                <Btn onClick={() => fileRef.current?.click()}><Icon d={ICONS.file} size={13} />{T("IMPORT")}</Btn>
                <input ref={fileRef} type="file" accept="application/json" className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const okp = await importWorkspace(await f.text());
                    setMsg(okp ? 'Workspace imported.' : 'Import failed — invalid JSON.');
                    e.target.value = '';
                  }} />
              </div>
              <div className="mono space-y-1 border border-rule bg-panel2 p-2.5 text-[0.72rem]">
                <div className="flex justify-between"><span className="mlabel">{T("PROJECTS")}</span><span>{s.projects.length}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("PROVIDERS")}</span><span>{s.providers.length}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("MODELS")}</span><span>{s.models.length}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("AGENTS")}</span><span>{s.agents.length}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("GRAPHS")}</span><span>{s.graphs.length}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("SESSIONS")}</span><span>{s.conversations.length}</span></div>
                <div className="flex justify-between"><span className="mlabel">{T("USAGE RECORDS")}</span><span>{s.usage.length}</span></div>
              </div>
            </div>
          </Panel>

          <Panel title={T("Keyboard")} code="SET-KEY">
            <p className="mb-2 text-[0.76rem] leading-snug text-inks">
              Astra is usable entirely by keyboard. These work from anywhere except while typing in a field.
            </p>
            <ul className="divide-y divide-rule border-y border-rule">
              {[
                ['⌘K / Ctrl K', 'Command palette — jump anywhere'],
                ['?', 'Open the palette from a search'],
                ['⌘↵ / Ctrl ↵', 'New session'],
                ['⌘Z / Ctrl Z', 'Undo the last graph edit'],
                ['⇧⌘Z', 'Redo'],
                ['⌘↵ in a list', 'Confirm the highlighted item'],
                ['Esc', 'Close a sheet, modal or the palette'],
              ].map(([k, v]) => (
                <li key={k} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="mono shrink-0 border border-rule bg-panel2 px-1.5 py-0.5 text-[0.66rem]">{k}</span>
                  <span className="text-end text-[0.74rem] text-inks">{v}</span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title={T("Architecture")} code="SET-ARCH" className="lg:col-span-2">
            <div className="grid grid-cols-1 gap-3 text-[0.78rem] leading-relaxed text-inks md:grid-cols-3">
              <div>
                <Label className="mb-1">{T("WHAT RUNS WHERE")}</Label>
                Every byte of state lives in IndexedDB on this device. Requests go straight from your browser to the provider you configured.
                There is no application backend, no account system, no telemetry.
              </div>
              <div>
                <Label className="mb-1">{T("WHAT THAT COSTS")}</Label>
                No cross-device sync (use export/import), CORS limits on some providers, and browser-visible keys while unlocked. Those are
                stated rather than hidden.
              </div>
              <div>
                <Label className="mb-1">{T("HONEST UNAVAILABLE")}</Label>
                Chromium tab control, shell execution and arbitrary page scraping are marked unavailable in the tool registry because a web
                page cannot do them — not simulated behind a button.
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <Modal open={modal === 'persist'} onClose={() => setModal(null)} title={T("Encrypt keys at rest")} code="SEC-01">
        <p className="mb-3 text-[0.8rem] leading-relaxed text-inks">
          A passphrase derives an AES-GCM key through PBKDF2 (310,000 iterations). Forgetting it means the stored keys are unrecoverable.
        </p>
        <div className="space-y-3">
          <Field label={T("PASSPHRASE")}><Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" /></Field>
          <Field label={T("CONFIRM")}><Input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" /></Field>
          <div className="flex justify-end gap-2"><Btn onClick={() => setModal(null)}>{T("CANCEL")}</Btn><Btn variant="primary" onClick={() => void doPersist()}>{T("ENCRYPT")}</Btn></div>
        </div>
      </Modal>

      <Modal open={modal === 'unlock'} onClose={() => setModal(null)} title={T("Unlock workspace")} code="SEC-02">
        <div className="space-y-3">
          <Field label={T("PASSPHRASE")}><Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" /></Field>
          <div className="flex justify-end gap-2"><Btn onClick={() => setModal(null)}>{T("CANCEL")}</Btn><Btn variant="primary" onClick={() => void doUnlock()}>{T("UNLOCK")}</Btn></div>
        </div>
      </Modal>

      <Modal open={modal === 'export'} onClose={() => setModal(null)} title={T("Export workspace")} code="IO-01">
        <div className="space-y-3">
          <label className="flex items-center gap-3 border border-rule bg-panel2 p-3">
            <Toggle checked={withKeys} label={T("include keys")} onChange={setWithKeys} />
            <span>
              <span className="block text-[0.82rem]">{T("Include API keys in the file")}</span>
              <span className="block text-[0.73rem] text-inks">{withKeys ? 'The file will contain plaintext keys — store it like a password.' : 'Recommended: keys stay on this device.'}</span>
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setModal(null)}>{T("CANCEL")}</Btn>
            <Btn variant="primary" onClick={() => { exportWorkspace(withKeys); setModal(null); }}>
              <Icon d={ICONS.file} size={13} />{T("DOWNLOAD JSON")}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
