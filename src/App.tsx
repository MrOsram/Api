import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import masthead from "@/assets/masthead.jpg";
import Chat from "@/components/Chat";
import KeyLedger from "@/components/KeyLedger";
import RouterMap from "@/components/RouterMap";
import {
  AgentError,
  DEFAULT_MODEL,
  estimateTokens,
  faNum,
  fmtTime,
  loadChat,
  loadKeys,
  loadSettings,
  maskKey,
  pickKey,
  saveChat,
  saveKeys,
  saveSettings,
  streamChat,
  testKey,
  uid,
  wipeEverything,
  type KeyEntry,
  type KeyMode,
  type Settings,
  type Turn,
} from "@/lib/agent";

export default function App() {
  const [keys, setKeys] = useState<KeyEntry[]>(() => loadKeys());
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [turns, setTurns] = useState<Turn[]>(() => loadChat());
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const roundRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const accRef = useRef("");

  useEffect(() => saveKeys(keys), [keys]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveChat(turns), [turns]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4200);
    return () => clearTimeout(t);
  }, [notice]);

  const patchSettings = useCallback(
    (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })),
    [],
  );

  /* ----------------------------- key ledger ----------------------------- */

  const addKey = (label: string, key: string) => {
    const entry: KeyEntry = {
      id: uid(),
      label,
      key: key.trim(),
      createdAt: Date.now(),
      lastUsed: null,
      status: "unknown",
      note: "",
      uses: 0,
    };
    setKeys((k) => [...k, entry]);
    if (!settings.activeKeyId) patchSettings({ activeKeyId: entry.id });
    setNotice(`کلید «${label}» در دفترچه ثبت شد.`);
  };

  const updateKey = (id: string, patch: Partial<KeyEntry>) =>
    setKeys((list) => list.map((k) => (k.id === id ? { ...k, ...patch, status: "unknown", note: "" } : k)));

  const removeKey = (id: string) => {
    setKeys((list) => list.filter((k) => k.id !== id));
    if (settings.activeKeyId === id) patchSettings({ activeKeyId: null });
  };

  const runTest = async (id: string) => {
    const target = keys.find((k) => k.id === id);
    if (!target) return;
    setTestingId(id);
    setKeys((l) => l.map((k) => (k.id === id ? { ...k, status: "checking", note: "" } : k)));
    const res = await testKey(settings.baseUrl, target.key);
    setKeys((l) =>
      l.map((k) =>
        k.id === id
          ? {
              ...k,
              status: res.ok ? "ok" : "error",
              note: res.ok ? `${res.ms} ms · ${res.models.length} مدل` : (res.hint || res.message).slice(0, 90),
            }
          : k,
      ),
    );
    if (res.ok && res.models.length) {
      setModels((m) => Array.from(new Set([...m, ...res.models])).sort());
      setNotice(res.message);
    } else if (!res.ok) {
      setNotice(`${res.message}${res.hint ? " — " + res.hint : ""}`);
    }
    setTestingId(null);
  };

  const exportConfig = () => {
    const blob = new Blob(
      [JSON.stringify({ app: "miarouter-console", version: 1, exportedAt: Date.now(), keys, settings }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "miarouter-config.json";
    a.click();
    URL.revokeObjectURL(url);
    setNotice("پیکربندی برون‌بری شد.");
  };

  const importConfig = (file: File) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(String(r.result));
        if (Array.isArray(j.keys)) setKeys(j.keys as KeyEntry[]);
        if (j.settings) setSettings({ ...settings, ...(j.settings as Settings) });
        setNotice("پیکربندی درون‌ریزی شد.");
      } catch {
        setNotice("پرونده خوانده نشد؛ فایل JSON معتبر نیست.");
      }
    };
    r.readAsText(file);
  };

  const wipe = () => {
    wipeEverything();
    setKeys([]);
    setTurns([]);
    setSettings((s) => ({ ...s, activeKeyId: null }));
    setNotice("همهٔ داده‌ها پاک شد.");
  };

  /* -------------------------------- chat -------------------------------- */

  const activeKey = useMemo(
    () => pickKey(keys, settings.keyMode, settings.activeKeyId, roundRef.current),
    [keys, settings.keyMode, settings.activeKeyId],
  );

  const sendWith = async (text: string, prior: Turn[]) => {
    if (busy) return;
    const key = pickKey(keys, settings.keyMode, settings.activeKeyId, roundRef.current);
    if (!key) {
      setNotice("نخست یک کلید در دفترچهٔ کلید ثبت کنید.");
      document.getElementById("ledger")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    roundRef.current += 1;

    const userTurn: Turn = { id: uid(), role: "user", content: text, ts: Date.now() };
    const history = [...prior, userTurn];
    const placeholder: Turn = {
      id: uid(),
      role: "assistant",
      content: "",
      ts: Date.now(),
      model: settings.model,
    };
    accRef.current = "";
    setTurns([...history, placeholder]);
    setBusy(true);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const messages = [
        ...(settings.system.trim() ? [{ role: "system" as const, content: settings.system }] : []),
        ...history
          .filter((t) => !t.error && t.content.trim())
          .map((t) => ({ role: t.role as "user" | "assistant", content: t.content })),
      ];

      const res = await streamChat({
        baseUrl: settings.baseUrl,
        apiKey: key.key,
        model: settings.model,
        messages,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        signal: ac.signal,
        onDelta: (chunk) => {
          accRef.current += chunk;
          const snapshot = accRef.current;
          setTurns((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last && last.role === "assistant" && !last.error)
              next[next.length - 1] = { ...last, content: snapshot };
            return next;
          });
        },
      });

      setTurns((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last && last.role === "assistant")
          next[next.length - 1] = { ...last, ms: res.ms, usage: res.usage, model: settings.model };
        return next;
      });
      bumpKey(key.id);
    } catch (err) {
      const aborted = (err as Error).name === "AbortError";
      if (aborted) {
        setTurns((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant")
            next[next.length - 1] = { ...last, content: accRef.current || "— متوقف شد —" };
          return next;
        });
      } else {
        const ae = err as AgentError;
        const msg = ae instanceof AgentError ? `${ae.message}${ae.hint ? "\n" + ae.hint : ""}` : "خطای ناشناخته";
        setTurns((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant")
            next[next.length - 1] = { ...last, content: "", error: msg, ts: Date.now() };
          return next;
        });
        if (ae instanceof AgentError && (ae.status === 401 || ae.status === 403))
          setKeys((l) =>
            l.map((k) => (k.id === key.id ? { ...k, status: "error", note: ae.message } : k)),
          );
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const send = (text: string) => void sendWith(text, turns);

  const bumpKey = (id: string) =>
    setKeys((l) =>
      l.map((k) => (k.id === id ? { ...k, lastUsed: Date.now(), uses: k.uses + 1, status: "ok" } : k)),
    );

  const stop = () => abortRef.current?.abort();

  const regenerate = () => {
    if (busy) return;
    const lastUser = [...turns].reverse().find((t) => t.role === "user");
    if (!lastUser) return;
    const idx = turns.findIndex((t) => t.id === lastUser.id);
    void sendWith(lastUser.content, turns.slice(0, idx));
  };

  const clearChat = () => {
    if (busy) stop();
    setTurns([]);
  };

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1400);
    } catch {
      setNotice("کپی ممکن نشد؛ متن را دستی انتخاب کنید.");
    }
  };

  const totalTokens = turns.reduce((n, t) => n + estimateTokens(t.content), 0);
  const verified = keys.some((k) => k.status === "ok");

  return (
    <div className="grain min-h-screen bg-paper">
      {/* ------------------------------ top bar ------------------------------ */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/70 px-4 py-2 sm:px-8">
        <div className="flex items-baseline gap-3">
          <span className="font-naskh text-[17px] font-bold">دفترچهٔ کلید</span>
          <span className="label">mia router · client console</span>
        </div>
        <div className="flex items-center gap-5">
          <a href="#ledger" className="font-mono text-[11px] tracking-widest text-ink-2 hover:text-lajvard">
            KEYS
          </a>
          <a href="#chat" className="font-mono text-[11px] tracking-widest text-ink-2 hover:text-lajvard">
            CHAT
          </a>
          <span className="hidden font-mono text-[11px] text-warm sm:inline">
            {keys.length} key{keys.length === 1 ? "" : "s"} · {verified ? "verified" : "untested"}
          </span>
        </div>
      </div>

      {/* ------------------------------ masthead ----------------------------- */}
      <header className="relative">
        <div className="relative h-[clamp(300px,44vh,420px)] overflow-hidden">
          <img
            src={masthead}
            alt="میز کار با دفترچهٔ فنی، کلیدهای برنجی و خودنویس مرکبی"
            className="absolute inset-0 h-full w-full object-cover"
            style={{ filter: "saturate(0.82) contrast(1.03)" }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(to left, #f3ede1 0%, rgba(243,237,225,0.94) 34%, rgba(243,237,225,0.55) 66%, rgba(243,237,225,0.18) 100%)",
            }}
          />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-paper to-transparent" />

          <div className="relative flex h-full flex-col justify-center px-4 sm:px-8">
            <div className="max-w-[760px]">
              <div className="label">post · client-side only · no backend</div>
              <h1 className="mt-2 font-naskh text-[clamp(30px,5.4vw,60px)] leading-[1.22] font-bold">
                کلیدهایت را خودت بنویس،
                <br />
                <span className="text-lajvard">با gpt-6.3-astra</span> حرف بزن.
              </h1>
              <p className="mt-3 max-w-[560px] text-[14.5px] leading-8 text-ink-2">
                یک کنسول کاملاً فرانت‌اند برای API های MiaRouter. کلیدها را خودت ثبت می‌کنی، همه‌چیز
                در مرورگرت می‌ماند و درخواست‌ها مستقیم به{" "}
                <span className="font-mono text-[13px]">miarouter.online/v1</span> می‌روند.
              </p>
            </div>
          </div>
        </div>

        {/* meta strip */}
        <div className="grid grid-cols-2 border-y border-ink/70 bg-paper-2/60 md:grid-cols-4">
          {[
            { k: "base url", v: "miarouter.online/v1" },
            { k: "model", v: settings.model || DEFAULT_MODEL },
            { k: "keys", v: `${keys.length} ثبت شده` },
            { k: "strategy", v: settings.keyMode === "round" ? "گردشی" : settings.keyMode === "manual" ? "دستی" : "تصادفی" },
          ].map((m, i) => (
            <div
              key={m.k}
              className={`px-4 py-3 sm:px-8 ${i % 2 === 0 ? "border-l border-rule" : ""} ${
                i === 1 ? "md:border-l md:border-rule" : ""
              } ${i > 1 ? "border-t border-rule md:border-t-0" : ""}`}
            >
              <div className="label">{m.k}</div>
              <div dir="ltr" className="truncate text-right font-mono text-[13px] text-ink" style={{ direction: "ltr", textAlign: "right" }}>
                {m.v}
              </div>
            </div>
          ))}
        </div>
      </header>

      {/* --------------------------- router diagram -------------------------- */}
      <RouterMap
        busy={busy}
        keyLabel={activeKey ? maskKey(activeKey.key) : "no key"}
        model={settings.model}
        verified={verified}
      />

      {/* ------------------------------ ledger ------------------------------ */}
      <KeyLedger
        keys={keys}
        mode={settings.keyMode}
        activeId={settings.activeKeyId}
        testingId={testingId}
        onAdd={addKey}
        onUpdate={updateKey}
        onRemove={removeKey}
        onTest={runTest}
        onMode={(m: KeyMode) => patchSettings({ keyMode: m })}
        onSelect={(id) => patchSettings({ activeKeyId: id, keyMode: "manual" })}
        onImport={importConfig}
        onExport={exportConfig}
        onWipe={wipe}
      />

      {/* --------------------------- work surface --------------------------- */}
      <div className="grid grid-cols-1 border-t border-ink/70 lg:grid-cols-[310px_1fr]">
        {/* sticky margin rail (right side in RTL) */}
        <aside className="order-2 border-t border-rule bg-paper-2/50 lg:order-1 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <div className="px-4 py-6 sm:px-6">
            <div className="label">route settings</div>
            <h3 className="mt-1 font-naskh text-[22px] font-bold">حاشیهٔ مسیریاب</h3>

            <label className="mt-5 block">
              <span className="label">base url</span>
              <input
                dir="ltr"
                value={settings.baseUrl}
                onChange={(e) => patchSettings({ baseUrl: e.target.value })}
                spellCheck={false}
                className="mt-1 w-full border border-rule bg-paper px-3 py-2 font-mono text-[12.5px] outline-none focus:border-lajvard"
              />
            </label>

            <label className="mt-4 block">
              <span className="label">model</span>
              <input
                dir="ltr"
                list="model-list"
                value={settings.model}
                onChange={(e) => patchSettings({ model: e.target.value })}
                spellCheck={false}
                className="mt-1 w-full border border-rule bg-paper px-3 py-2 font-mono text-[13px] outline-none focus:border-lajvard"
              />
              <datalist id="model-list">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>

            {models.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {models.slice(0, 14).map((m) => (
                  <button
                    key={m}
                    onClick={() => patchSettings({ model: m })}
                    className={`border px-2 py-1 font-mono text-[10.5px] transition ${
                      m === settings.model
                        ? "border-lajvard bg-lajvard text-paper"
                        : "border-rule text-warm hover:border-ink hover:text-ink"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-5 border-t border-rule pt-4">
              <div className="flex items-baseline justify-between">
                <span className="label">temperature</span>
                <span className="tnum font-mono text-[12.5px] text-lajvard">
                  {settings.temperature.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={settings.temperature}
                onChange={(e) => patchSettings({ temperature: Number(e.target.value) })}
                className="mt-2 w-full accent-lajvard"
              />
            </div>

            <label className="mt-4 block">
              <span className="flex items-baseline justify-between">
                <span className="label">max tokens</span>
                <span className="tnum font-mono text-[11px] text-warm">
                  {settings.maxTokens > 0 ? faNum(settings.maxTokens) : "خودکار"}
                </span>
              </span>
              <input
                type="number"
                min={0}
                max={128000}
                step={64}
                value={settings.maxTokens}
                onChange={(e) => patchSettings({ maxTokens: Math.max(0, Number(e.target.value) || 0) })}
                className="tnum mt-1 w-full border border-rule bg-paper px-3 py-2 font-mono text-[13px] outline-none focus:border-lajvard"
              />
              <span className="mt-1 block text-[11px] leading-5 text-warm">
                صفر یعنی بدون محدودیت؛ در صورت خطای ۴۰۰ همین‌جا را روی صفر بگذارید.
              </span>
            </label>

            {/* which key is in play */}
            <div className="mt-5 border-t border-rule pt-4">
              <div className="label">active key</div>
              <div className="mt-1.5 border border-rule bg-paper px-3 py-2">
                <div className="truncate text-[13px] font-medium">
                  {activeKey ? activeKey.label : "هیچ کلیدی در دسترس نیست"}
                </div>
                <div dir="ltr" className="truncate text-right font-mono text-[11.5px] text-warm">
                  {activeKey ? maskKey(activeKey.key) : "—"}
                </div>
              </div>
              <a
                href="https://miarouter.online/keys"
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block font-mono text-[11px] tracking-widest text-lajvard underline decoration-lajvard/40 underline-offset-4 hover:decoration-lajvard"
              >
                OPEN /KEYS ↗
              </a>
            </div>

            {/* session stats */}
            <div className="mt-5 border-t border-rule pt-4">
              <div className="label">session</div>
              <dl className="mt-2 text-[13px]">
                {[
                  ["پیام‌ها", faNum(turns.length)],
                  ["توکن تخمینی", faNum(totalTokens)],
                  ["کلیدهای تأییدشده", faNum(keys.filter((k) => k.status === "ok").length)],
                  ["آخرین درخواست", turns.length ? fmtTime(turns[turns.length - 1].ts).slice(0, 5) : "—"],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between border-b border-rule/70 py-1.5">
                    <dt className="text-warm">{k}</dt>
                    <dd className="tnum font-mono text-[12.5px]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <p className="mt-5 text-[11.5px] leading-6 text-warm">
              این صفحه هیچ بک‌اندی ندارد؛ کلیدها در localStorage مرورگر شما هستند و پاک‌سازی کامل با
              یک کلیک ممکن است.
            </p>
          </div>
        </aside>

        {/* conversation */}
        <main id="chat" className="order-1 min-w-0 px-4 py-6 sm:px-8 lg:order-2">
          <div className="mx-auto w-full max-w-[860px]">
            <Chat
              turns={turns}
              busy={busy}
              error={notice && turns.length === 0 ? notice : null}
              model={settings.model}
              system={settings.system}
              onSystem={(v) => patchSettings({ system: v })}
              onSend={send}
              onStop={stop}
              onRegenerate={regenerate}
              onClear={clearChat}
              onCopy={copy}
              copiedId={copiedId}
            />
          </div>
        </main>
      </div>

      {/* ------------------------------- footer ------------------------------ */}
      <footer className="border-t border-ink/70 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <span className="font-naskh text-[15px]">
            دفترچهٔ کلید — کنسول شخصی برای MiaRouter و مدل <span className="font-mono text-[13px]">gpt-6.3-astra</span>
          </span>
          <span className="label">no backend · localStorage only · v1.0</span>
        </div>
      </footer>

      {/* notice toast */}
      {notice && (
        <div className="rise fixed bottom-5 left-1/2 z-50 w-[min(92vw,520px)] -translate-x-1/2 border-2 border-ink bg-paper px-4 py-3 text-[13.5px] leading-7 shadow-[6px_6px_0_rgba(23,21,18,0.18)]">
          <span className="label">notice</span>
          <div className="whitespace-pre-wrap">{notice}</div>
        </div>
      )}
    </div>
  );
}
