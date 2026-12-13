import { useEffect, useRef, useState } from "react";
import type { Turn } from "@/lib/agent";
import { estimateTokens, faNum, fmtTime } from "@/lib/agent";

interface Props {
  turns: Turn[];
  busy: boolean;
  error: string | null;
  model: string;
  system: string;
  onSystem: (v: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onRegenerate: () => void;
  onClear: () => void;
  onCopy: (text: string, id: string) => void;
  copiedId: string | null;
}

const STARTERS = [
  "یک برنامهٔ هفتگی یادگیری فارسی برایم بنویس؛ روزی ۳۰ دقیقه.",
  "این متن را رسمی، فنی و بدون اضافه‌گویی بازنویسی کن:",
  "تفاوت REST و GraphQL را در پنج بند برای یک تازه‌کار توضیح بده.",
];

export default function Chat(p: Props) {
  const [draft, setDraft] = useState("");
  const [sysOpen, setSysOpen] = useState(false);
  const [sysDraft, setSysDraft] = useState(p.system);
  const boxRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setSysDraft(p.system);
  }, [p.system]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [p.turns, p.busy]);

  const send = () => {
    const t = draft.trim();
    if (!t || p.busy) return;
    p.onSend(t);
    setDraft("");
    if (taRef.current) taRef.current.style.height = "auto";
  };

  const lastAssistant = [...p.turns].reverse().find((t) => t.role === "assistant" && !t.error);

  return (
    <div className="flex min-h-[60vh] flex-col">
      {/* system prompt strip */}
      <div className="border-b border-rule">
        <button
          onClick={() => setSysOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-right transition hover:bg-paper-2/60"
        >
          <span className="label">system prompt</span>
          <span className="flex items-center gap-3">
            <span className="max-w-[36ch] truncate text-[12.5px] text-warm">{p.system}</span>
            <span className="font-mono text-[13px] text-lajvard">{sysOpen ? "−" : "+"}</span>
          </span>
        </button>
        {sysOpen && (
          <div className="rise pb-4">
            <textarea
              value={sysDraft}
              onChange={(e) => setSysDraft(e.target.value)}
              rows={4}
              className="w-full resize-y border border-rule bg-paper-2/50 px-3 py-2 text-[13.5px] leading-7 outline-none focus:border-lajvard"
            />
            <div className="mt-2 flex items-center gap-2">
              <button
                onClick={() => {
                  p.onSystem(sysDraft);
                  setSysOpen(false);
                }}
                className="border border-ink bg-ink px-3 py-1.5 text-[12.5px] text-paper transition hover:border-lajvard hover:bg-lajvard"
              >
                ذخیرهٔ پرامپت
              </button>
              <button
                onClick={() => setSysDraft("")}
                className="border border-rule px-3 py-1.5 text-[12.5px] text-sanguine transition hover:border-sanguine"
              >
                خالی کردن
              </button>
            </div>
          </div>
        )}
      </div>

      {/* transcript */}
      <div ref={boxRef} className="flex-1 overflow-y-auto py-6 pr-1" style={{ maxHeight: "min(62vh, 720px)" }}>
        {p.turns.length === 0 && (
          <div className="rise">
            <p className="font-naskh text-[22px] leading-9 font-bold">
              میز گفتگو آماده است؛ مدل <span className="font-mono text-[17px] text-lajvard">{p.model}</span>.
            </p>
            <p className="mt-2 max-w-[60ch] text-[13.5px] leading-7 text-ink-2">
              پیش از نخستین پرسش، دست‌کم یک کلید در دفترچهٔ کلید ثبت و آزمایش کنید. پاسخ‌ها لحظه‌ای
              می‌آیند و می‌توانید وسط کار متوقفشان کنید.
            </p>
            <ul className="mt-6 border-t border-rule">
              {STARTERS.map((s, i) => (
                <li key={i} className="border-b border-rule">
                  <button
                    onClick={() => {
                      setDraft(s);
                      taRef.current?.focus();
                    }}
                    className="flex w-full items-baseline gap-4 py-3 text-right transition hover:bg-paper-2/70"
                  >
                    <span className="tnum font-mono text-[11px] text-warm">{String(i + 1).padStart(2, "0")}</span>
                    <span className="text-[14px] leading-7 text-ink-2">{s}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {p.turns.map((t, i) => (
          <article key={t.id} className="rise mb-7 grid grid-cols-[auto_1fr] gap-x-4">
            {/* margin column — like a critical edition */}
            <div className="w-14 shrink-0 border-l border-rule pl-2 text-right">
              <div className="tnum font-mono text-[11px] text-warm">{String(i + 1).padStart(2, "0")}</div>
              <div
                className={`mt-1 font-mono text-[10px] tracking-[0.14em] ${
                  t.role === "user" ? "text-ink-2" : "text-lajvard"
                }`}
              >
                {t.role === "user" ? "USER" : "ASTRA"}
              </div>
              {t.ts && <div className="tnum mt-1 font-mono text-[10px] text-warm">{fmtTime(t.ts).slice(0, 5)}</div>}
            </div>

            <div className="min-w-0">
              {t.role === "assistant" && (
                <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="label">{t.model ?? p.model}</span>
                  {t.ms !== undefined && <span className="tnum font-mono text-[10px] text-warm">{t.ms} ms</span>}
                  {t.usage?.total !== undefined && (
                    <span className="tnum font-mono text-[10px] text-warm">
                      {faNum(t.usage.total)} tok
                    </span>
                  )}
                </div>
              )}

              {t.error ? (
                <div className="border-r-2 border-sanguine bg-sanguine/[0.06] px-3 py-2.5 text-[13.5px] leading-7">
                  <span className="font-bold text-sanguine">{t.error}</span>
                </div>
              ) : (
                <div
                  className={`whitespace-pre-wrap break-words text-[15px] leading-[2.05] ${
                    t.role === "user"
                      ? "border-r-2 border-lajvard bg-paper-2/70 px-3 py-2 text-ink"
                      : "text-ink"
                  }`}
                >
                  {t.content}
                  {p.busy && i === p.turns.length - 1 && t.role === "assistant" && (
                    <span className="caret" />
                  )}
                </div>
              )}

              {t.role === "assistant" && !t.error && t.content && (
                <div className="mt-2 flex gap-3">
                  <button
                    onClick={() => p.onCopy(t.content, t.id)}
                    className="font-mono text-[10.5px] tracking-widest text-warm transition hover:text-lajvard"
                  >
                    {p.copiedId === t.id ? "COPIED ✓" : "COPY"}
                  </button>
                  <span className="tnum font-mono text-[10.5px] text-warm">
                    ≈{faNum(estimateTokens(t.content))} tok
                  </span>
                </div>
              )}
            </div>
          </article>
        ))}

        {p.error && (
          <div className="rise mt-2 border border-sanguine/60 bg-sanguine/[0.07] px-4 py-3 text-[13.5px] leading-7">
            <span className="font-bold text-sanguine">{p.error}</span>
          </div>
        )}
      </div>

      {/* composer */}
      <div className="sticky bottom-0 border-t border-ink/70 bg-paper pt-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const el = e.target;
              el.style.height = "auto";
              el.style.height = Math.min(el.scrollHeight, 220) + "px";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            placeholder="پرسشت را بنویس… (Enter برای ارسال، Shift+Enter برای سطر نو)"
            className="min-h-[64px] flex-1 resize-none border border-rule bg-paper-2/40 px-4 py-3 text-[15px] leading-8 outline-none transition focus:border-lajvard focus:bg-paper"
          />
          <div className="flex flex-row flex-wrap gap-2 sm:flex-col">
            {p.busy ? (
              <button
                onClick={p.onStop}
                className="border-2 border-sanguine bg-paper px-5 py-3 text-[13.5px] font-bold text-sanguine transition hover:bg-sanguine hover:text-paper"
              >
                توقف ■
              </button>
            ) : (
              <button
                onClick={send}
                disabled={!draft.trim()}
                className="border-2 border-ink bg-ink px-6 py-3 text-[13.5px] font-bold text-paper transition hover:border-lajvard hover:bg-lajvard disabled:cursor-not-allowed disabled:opacity-35"
              >
                ارسال ↵
              </button>
            )}
            <button
              onClick={p.onRegenerate}
              disabled={p.busy || !lastAssistant}
              className="border border-rule px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-ink hover:bg-paper-2 disabled:opacity-40"
            >
              بازتولید
            </button>
            <button
              onClick={p.onClear}
              disabled={p.busy || p.turns.length === 0}
              className="border border-rule px-3 py-1.5 text-[12px] text-sanguine transition hover:border-sanguine disabled:opacity-40"
            >
              پاک‌کردن
            </button>
          </div>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 pb-2">
          <span className="label">
            {p.busy ? "receiving stream…" : "idle"} · {estimateTokens(draft)} tok in draft
          </span>
          <span className="text-[11.5px] text-warm">
            درخواست مستقیم از مرورگر به miarouter.online ارسال می‌شود؛ هیچ واسطه‌ای در میان نیست.
          </span>
        </div>
      </div>
    </div>
  );
}
