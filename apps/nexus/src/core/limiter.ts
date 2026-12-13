// Per-key concurrency limiter (providers, agents). FIFO, abortable.
interface Slot { n: number; q: { go: () => void }[] }
const slots = new Map<string, Slot>();

export function acquire(key: string, max: number, signal?: AbortSignal): Promise<() => void> {
  const s = slots.get(key) ?? { n: 0, q: [] };
  slots.set(key, s);
  return new Promise((resolve, reject) => {
    let released = false;
    const release = () => { if (released) return; released = true; s.n--; const next = s.q.shift(); if (next) next.go(); };
    const go = () => { s.n++; resolve(release); };
    if (signal?.aborted) return reject(new Error("aborted"));
    if (s.n < Math.max(1, max)) return go();
    const entry = { go };
    s.q.push(entry);
    signal?.addEventListener("abort", () => { const i = s.q.indexOf(entry); if (i >= 0) { s.q.splice(i, 1); reject(new Error("aborted")); } }, { once: true });
  });
}
export const activeCount = (key: string) => slots.get(key)?.n ?? 0;
