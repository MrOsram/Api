import { useRef, useState } from "react";
import type { KeyEntry, KeyMode } from "@/lib/agent";
import { fmtDate, fmtTime, maskKey } from "@/lib/agent";

interface Props {
  keys: KeyEntry[];
  mode: KeyMode;
  activeId: string | null;
  testingId: string | null;
  onAdd: (label: string, key: string) => void;
  onUpdate: (id: string, patch: Partial<KeyEntry>) => void;
  onRemove: (id: string) => void;
  onTest: (id: string) => void;
  onMode: (m: KeyMode) => void;
  onSelect: (id: string) => void;
  onImport: (file: File) => void;
  onExport: () => void;
  onWipe: () => void;
}

const MODES: { id: KeyMode; title: string; sub: string }[] = [
  { id: "manual", title: "دستی", sub: "یک کلید ثابت" },
  { id: "round", title: "گردشی", sub: "نوبت به نوبت" },
  { id: "random", title: "تصادفی", sub: "در هر درخواست" },
];

export default function KeyLedger(p: Props) {
  const [form, setForm] = useState<{ id: string | null; label: string; key: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const submit = () => {
    if (!form) return;
    const key = form.key.trim();
    if (!key) return;
    if (form.id) p.onUpdate(form.id, { label: form.label.trim() || "بدون برچسب", key });
    else p.onAdd(form.label.trim() || `کلید ${p.keys.length + 1}`, key);
    setForm(null);
  };

  const th = "py-2.5 text-right align-bottom font-normal whitespace-nowrap";
  const td = "py-3 align-top text-[13.5px]";

  return (
    <section id="ledger" className="border-t border-ink/15 bg-paper">
      {/* section head */}
      <div className="flex flex-wrap items-end justify-between gap-4 px-4 pt-8 pb-4 sm:px-8">
        <div>
          <div className="label">ledger · 01</div>
          <h2 className="font-naskh text-[30px] leading-[1.25] font-bold sm:text-[38px]">
            دفترچهٔ کلید
          </h2>
          <p className="mt-1 max-w-[58ch] text-[13.5px] leading-7 text-ink-2">
            هر کس کلیدهای خودش را اینجا ثبت می‌کند؛ همه‌چیز فقط در مرورگر خودش می‌ماند و به هیچ
            سروری فرستاده نمی‌شود. نشانی پایه:{" "}
            <span className="font-mono text-[12.5px] text-lajvard">miarouter.online/v1</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setForm({ id: null, label: "", key: "" })}
            className="border border-ink bg-ink px-4 py-2 text-[13px] font-medium text-paper transition hover:bg-lajvard hover:border-lajvard"
          >
            + ثبت کلید تازه
          </button>
          <button
            onClick={p.onExport}
            className="border border-rule px-3 py-2 text-[12.5px] text-ink-2 transition hover:border-ink hover:bg-paper-2"
          >
            برون‌بری JSON
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="border border-rule px-3 py-2 text-[12.5px] text-ink-2 transition hover:border-ink hover:bg-paper-2"
          >
            درون‌ریزی
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) p.onImport(f);
              e.target.value = "";
            }}
          />
          <button
            onClick={() => {
              if (confirm("همهٔ کلیدها، تنظیمات و گفتگوها پاک شوند؟")) p.onWipe();
            }}
            className="border border-rule px-3 py-2 text-[12.5px] text-sanguine transition hover:border-sanguine hover:bg-sanguine/5"
          >
            پاک‌سازی کامل
          </button>
        </div>
      </div>

      {/* key picking mode */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-rule bg-paper-2/60 px-4 py-3 sm:px-8">
        <span className="label">strategy</span>
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => {
            const on = p.mode === m.id;
            return (
              <button
                key={m.id}
                onClick={() => p.onMode(m.id)}
                className={`border px-3 py-1.5 text-right transition ${
                  on
                    ? "border-lajvard bg-lajvard text-paper"
                    : "border-rule bg-paper text-ink-2 hover:border-ink"
                }`}
              >
                <span className="block text-[13px] leading-4 font-medium">{m.title}</span>
                <span className={`block font-mono text-[10px] leading-4 ${on ? "text-paper/70" : "text-warm"}`}>
                  {m.sub}
                </span>
              </button>
            );
          })}
        </div>
        <span className="text-[12.5px] text-warm">
          {p.keys.length === 0
            ? "هنوز کلیدی ثبت نشده است."
            : `در حال حاضر ${p.keys.filter((k) => k.status === "ok").length} کلید تأیید شده از ${p.keys.length} کلید.`}
        </span>
      </div>

      {/* inline editor */}
      {form && (
        <div className="rise border-b border-lajvard/40 bg-lajvard/[0.05] px-4 py-4 sm:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex-1">
              <span className="label">label</span>
              <input
                autoFocus
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="مثلاً: کلید اصلی من"
                className="mt-1 w-full border border-rule bg-paper px-3 py-2 text-[14px] outline-none focus:border-lajvard"
              />
            </label>
            <label className="flex-[2]">
              <span className="label">api key</span>
              <input
                dir="ltr"
                value={form.key}
                onChange={(e) => setForm({ ...form, key: e.target.value })}
                placeholder="sk-..."
                spellCheck={false}
                className="mt-1 w-full border border-rule bg-paper px-3 py-2 font-mono text-[13px] outline-none focus:border-lajvard"
              />
            </label>
            <div className="flex gap-2">
              <button
                onClick={submit}
                disabled={!form.key.trim()}
                className="border border-ink bg-ink px-5 py-2 text-[13px] text-paper transition hover:border-lajvard hover:bg-lajvard disabled:opacity-40"
              >
                {form.id ? "ذخیره" : "ثبت در دفتر"}
              </button>
              <button
                onClick={() => setForm(null)}
                className="border border-rule px-4 py-2 text-[13px] text-ink-2 transition hover:border-ink"
              >
                انصراف
              </button>
            </div>
          </div>
          <p className="mt-2 text-[12px] text-warm">
            کلید شما فقط در localStorage همین مرورگر ذخیره می‌شود؛ صفحه را ببندید، دوباره باز کنید
            سر جایش است.
          </p>
        </div>
      )}

      {/* the table */}
      <div className="overflow-x-auto px-4 pb-10 sm:px-8">
        <table className="w-full min-w-[820px] border-collapse">
          <thead>
            <tr className="border-b border-ink/70">
              <th className={`${th} w-10`}>
                <span className="label">#</span>
              </th>
              <th className={th}>
                <span className="label">label</span>
                <span className="mr-2 text-[11.5px] tracking-normal text-ink-2">برچسب</span>
              </th>
              <th className={th}>
                <span className="label">key</span>
                <span className="mr-2 text-[11.5px] tracking-normal text-ink-2">کلید</span>
              </th>
              <th className={`${th} w-[190px]`}>
                <span className="label">status</span>
                <span className="mr-2 text-[11.5px] tracking-normal text-ink-2">وضعیت</span>
              </th>
              <th className={`${th} w-[110px]`}>
                <span className="label">registered</span>
              </th>
              <th className={`${th} w-[120px]`}>
                <span className="label">last use</span>
              </th>
              <th className={`${th} w-[260px] text-left`}>
                <span className="label">actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {p.keys.map((k, i) => {
              const active = p.activeId === k.id && p.mode === "manual";
              const testing = p.testingId === k.id;
              return (
                <tr
                  key={k.id}
                  className={`group border-b border-rule transition-colors ${
                    active ? "bg-lajvard/[0.05]" : "hover:bg-paper-2/80"
                  }`}
                >
                  <td className={`${td} tnum font-mono text-warm`}>
                    <span className="inline-flex items-center gap-1.5">
                      {active && <span className="inline-block h-2 w-2 bg-lajvard" />}
                      {String(i + 1).padStart(2, "0")}
                    </span>
                  </td>
                  <td className={`${td} pl-3 font-medium`}>
                    {k.label}
                    {p.mode === "round" && (
                      <span className="mr-2 font-mono text-[10px] text-warm">
                        #{p.keys.filter((x) => x.key).indexOf(k) + 1}
                      </span>
                    )}
                  </td>
                  <td className={`${td} pl-3`} dir="ltr">
                    <span className="font-mono text-[12.5px] tracking-tight text-ink-2 select-all">
                      {maskKey(k.key)}
                    </span>
                  </td>
                  <td className={`${td} pl-3`}>
                    {k.status === "ok" && (
                      <span className="stamp inline-block border-2 border-lajvard px-2 py-0.5 text-[12px] font-bold text-lajvard">
                        تأیید
                      </span>
                    )}
                    {k.status === "error" && (
                      <span className="inline-block border-2 border-sanguine px-2 py-0.5 text-[12px] font-bold text-sanguine">
                        خطا
                      </span>
                    )}
                    {k.status === "unknown" && (
                      <span className="text-[12.5px] text-warm">آزمون نشده</span>
                    )}
                    {k.status === "checking" && (
                      <span className="font-mono text-[12px] text-lajvard">testing…</span>
                    )}
                    {k.note && (
                      <span className="mt-1 block max-w-[220px] truncate text-[11.5px] text-warm" title={k.note}>
                        {k.note}
                      </span>
                    )}
                    {testing && <span className="mt-1 block h-px w-16 animate-pulse bg-lajvard" />}
                  </td>
                  <td className={`${td} tnum font-mono text-[12px] text-warm`}>{fmtDate(k.createdAt)}</td>
                  <td className={`${td} tnum font-mono text-[12px] text-warm`}>
                    {k.lastUsed ? `${fmtDate(k.lastUsed)} · ${fmtTime(k.lastUsed).slice(0, 5)}` : "—"}
                    <span className="mr-2 text-ink-2">{k.uses ? `${k.uses}×` : ""}</span>
                  </td>
                  <td className={`${td} text-left`}>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button
                        onClick={() => p.onTest(k.id)}
                        disabled={testing}
                        className="border border-rule px-2.5 py-1 text-[12px] transition hover:border-lajvard hover:text-lajvard disabled:opacity-50"
                      >
                        {testing ? "…" : "آزمون"}
                      </button>
                      <button
                        onClick={() => p.onSelect(k.id)}
                        className={`border px-2.5 py-1 text-[12px] transition ${
                          active
                            ? "border-lajvard bg-lajvard text-paper"
                            : "border-rule hover:border-ink hover:bg-paper-2"
                        }`}
                      >
                        {active ? "فعال" : "انتخاب"}
                      </button>
                      <button
                        onClick={() => setForm({ id: k.id, label: k.label, key: k.key })}
                        className="border border-rule px-2.5 py-1 text-[12px] transition hover:border-ink hover:bg-paper-2"
                      >
                        ویرایش
                      </button>
                      <button
                        onClick={() => p.onRemove(k.id)}
                        className="border border-rule px-2.5 py-1 text-[12px] text-sanguine transition hover:border-sanguine"
                      >
                        حذف
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            {p.keys.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10">
                  <div className="ruled mx-auto max-w-[62ch] border border-dashed border-warm/70 bg-paper-2/40 px-6 py-6 text-center">
                    <p className="font-naskh text-[19px] font-bold">صفحهٔ دفتر خالی است.</p>
                    <p className="mt-2 text-[13.5px] leading-7 text-ink-2">
                      کلید API خود را از{" "}
                      <a
                        href="https://miarouter.online/keys"
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-lajvard underline decoration-lajvard/40 underline-offset-4 hover:decoration-lajvard"
                      >
                        miarouter.online/keys
                      </a>{" "}
                      بردارید، اینجا ثبت کنید و با مدل <span className="font-mono">gpt-6.3-astra</span>{" "}
                      کار کنید.
                    </p>
                    <button
                      onClick={() => setForm({ id: null, label: "", key: "" })}
                      className="mt-4 border border-ink bg-ink px-4 py-2 text-[13px] text-paper transition hover:border-lajvard hover:bg-lajvard"
                    >
                      ثبت نخستین کلید
                    </button>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
