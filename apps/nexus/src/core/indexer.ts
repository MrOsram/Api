// Local code index: chunking + BM25-lite + symbol boost. Runs inside a Blob Web Worker (falls back to main thread).
// `createIndexer` MUST stay self-contained (it is serialised into the worker source).
export interface IndexHit { path: string; start: number; end: number; score: number; text: string }
export interface Indexer {
  add(files: { path: string; text: string }[]): number;
  remove(paths: string[]): void;
  search(q: string, k: number): IndexHit[];
  stats(): { files: number; chunks: number };
  clear(): void;
}

export function createIndexer(): Indexer {
  type Chunk = { id: number; path: string; start: number; end: number; text: string; len: number; symbols: string };
  let chunks = new Map<number, Chunk>();
  let inv = new Map<string, Map<number, number>>();
  let byPath = new Map<string, number[]>();
  let nextId = 1;
  const tok = (s: string): string[] =>
    (s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9_\u0600-\u06ff]{2,}/g) ?? []);
  const symRe = /(?:function|class|interface|type|enum|def|fn|struct|const|let|var)\s+([A-Za-z_][\w]*)/g;
  function remove(paths: string[]) {
    for (const p of paths) {
      for (const id of byPath.get(p) ?? []) {
        const c = chunks.get(id);
        if (c) for (const t of new Set(tok(c.text + " " + c.path))) { inv.get(t)?.delete(id); }
        chunks.delete(id);
      }
      byPath.delete(p);
    }
  }
  function add(files: { path: string; text: string }[]) {
    remove(files.map((f) => f.path));
    let n = 0;
    for (const f of files) {
      const lines = f.text.split("\n");
      const ids: number[] = [];
      for (let s = 0; s < lines.length; s += 50) {
        const end = Math.min(lines.length, s + 60);
        const text = lines.slice(s, end).join("\n");
        if (!text.trim()) continue;
        const symbols: string[] = [];
        let m: RegExpExecArray | null;
        symRe.lastIndex = 0;
        while ((m = symRe.exec(text))) symbols.push(m[1]);
        const id = nextId++;
        const terms = tok(text + " " + f.path + " " + symbols.join(" "));
        chunks.set(id, { id, path: f.path, start: s + 1, end, text, len: terms.length, symbols: symbols.join(" ").toLowerCase() });
        const tf = new Map<string, number>();
        terms.forEach((t) => tf.set(t, (tf.get(t) ?? 0) + 1));
        tf.forEach((c, t) => { let p = inv.get(t); if (!p) inv.set(t, (p = new Map())); p.set(id, c); });
        ids.push(id); n++;
        if (end >= lines.length) break;
      }
      byPath.set(f.path, ids);
    }
    return n;
  }
  function search(q: string, k: number): IndexHit[] {
    const terms = [...new Set(tok(q))];
    if (!terms.length) return [];
    const N = chunks.size || 1;
    let avg = 0;
    chunks.forEach((c) => (avg += c.len));
    avg = avg / N || 1;
    const score = new Map<number, number>();
    for (const t of terms) {
      const p = inv.get(t);
      if (!p) continue;
      const idf = Math.log(1 + (N - p.size + 0.5) / (p.size + 0.5));
      p.forEach((tf, id) => {
        const c = chunks.get(id)!;
        let s = idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (c.len / avg))));
        if (c.symbols.includes(t)) s *= 1.8;
        if (c.path.toLowerCase().includes(t)) s *= 1.4;
        score.set(id, (score.get(id) ?? 0) + s);
      });
    }
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id, s]) => {
      const c = chunks.get(id)!;
      return { path: c.path, start: c.start, end: c.end, score: Math.round(s * 100) / 100, text: c.text };
    });
  }
  return {
    add, remove, search,
    stats: () => ({ files: byPath.size, chunks: chunks.size }),
    clear: () => { chunks = new Map(); inv = new Map(); byPath = new Map(); },
  };
}

type Req = { id: number; op: "add" | "remove" | "search" | "stats" | "clear"; a?: any; b?: any };
export class IndexClient {
  private w?: Worker;
  private local?: Indexer;
  private pending = new Map<number, { res: (v: any) => void; fallback: any }>();
  private n = 0;
  constructor() {
    try {
      const src = `const ix=(${createIndexer.toString()})();onmessage=(e)=>{const{id,op,a,b}=e.data;let r;try{r=op==='add'?ix.add(a):op==='remove'?ix.remove(a):op==='search'?ix.search(a,b):op==='stats'?ix.stats():ix.clear()}catch(err){r=null}postMessage({id,r})}`;
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      this.w = new Worker(url);
      this.w.onmessage = (e) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        // The worker posts r=null when its try/catch swallowed an error — hand
        // the caller the op's empty value instead: search hits and stats are
        // read straight into render paths, where null crashes the view.
        p.res(e.data.r ?? p.fallback);
        this.pending.delete(e.data.id);
      };
      this.w.onerror = () => {
        // A dead worker must not hang its callers either: answer every
        // in-flight op with its empty value, then use the local index.
        this.w = undefined;
        this.local = createIndexer();
        this.pending.forEach(({ res, fallback }) => res(fallback));
        this.pending.clear();
      };
    } catch { this.local = createIndexer(); }
  }
  get usesWorker() { return !!this.w; }
  private call<T>(op: Req["op"], a?: any, b?: any): Promise<T> {
    if (!this.w) {
      this.local ??= createIndexer();
      const ix = this.local;
      return Promise.resolve((op === "add" ? ix.add(a) : op === "remove" ? ix.remove(a) : op === "search" ? ix.search(a, b) : op === "stats" ? ix.stats() : ix.clear()) as T);
    }
    const fallback = op === "add" ? 0 : op === "search" ? [] : op === "stats" ? { files: 0, chunks: 0 } : undefined;
    return new Promise((res) => { const id = ++this.n; this.pending.set(id, { res, fallback }); this.w!.postMessage({ id, op, a, b }); });
  }
  add = (files: { path: string; text: string }[]) => this.call<number>("add", files);
  remove = (paths: string[]) => this.call<void>("remove", paths);
  search = (q: string, k = 8) => this.call<IndexHit[]>("search", q, k);
  stats = () => this.call<{ files: number; chunks: number }>("stats");
  clear = () => this.call<void>("clear");
}
