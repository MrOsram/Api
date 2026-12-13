export interface DiffLine { type: "add" | "del" | "ctx"; text: string }

/** Line diff via LCS on the trimmed middle section (common prefix/suffix removed first). */
export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length, eb = B.length;
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const out: DiffLine[] = A.slice(0, s).map((text) => ({ type: "ctx", text }));
  const x = A.slice(s, ea), y = B.slice(s, eb);
  if (x.length * y.length > 4_000_000) {
    x.forEach((text) => out.push({ type: "del", text })); y.forEach((text) => out.push({ type: "add", text }));
  } else {
    const dp: Uint32Array[] = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) { out.push({ type: "ctx", text: x[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ type: "del", text: x[i++] });
      else out.push({ type: "add", text: y[j++] });
    }
    while (i < x.length) out.push({ type: "del", text: x[i++] });
    while (j < y.length) out.push({ type: "add", text: y[j++] });
  }
  A.slice(ea).forEach((text) => out.push({ type: "ctx", text }));
  return out;
}

export function unifiedDiff(a: string, b: string, path: string, context = 3): string {
  const d = diffLines(a, b);
  if (!d.some((l) => l.type !== "ctx")) return "";
  const out = [`--- a/${path}`, `+++ b/${path}`];
  const keep = new Array(d.length).fill(false);
  d.forEach((l, i) => { if (l.type !== "ctx") for (let k = Math.max(0, i - context); k <= Math.min(d.length - 1, i + context); k++) keep[k] = true; });
  let gap = false;
  d.forEach((l, i) => {
    if (!keep[i]) { gap = true; return; }
    if (gap) { out.push("@@ …"); gap = false; }
    out.push((l.type === "add" ? "+" : l.type === "del" ? "-" : " ") + l.text);
  });
  return out.join("\n");
}
export const diffStats = (a: string, b: string) => { const d = diffLines(a, b); return { added: d.filter((l) => l.type === "add").length, removed: d.filter((l) => l.type === "del").length }; };
