import { memo, useState, type ReactNode } from "react";
import type { Citation } from "../core/types";
import { diffLines } from "../core/diff";
import { stripMarkup } from "../core/tools";
import { Icon, useT } from "./kit";
import { cn } from "../utils/cn";

const KW = new Set("const let var function return if else for while switch case break continue class extends new import export from default async await try catch throw typeof instanceof interface type enum implements public private protected static void null undefined true false def lambda None True False self pass yield with as in is not and or fn pub mut impl struct use mod match loop go func package defer chan select SELECT FROM WHERE INSERT UPDATE DELETE JOIN GROUP BY ORDER".split(" "));
const TOK = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$]*)/g;

function highlight(code: string, lang: string): ReactNode[] {
  if (lang === "diff" || lang === "patch") {
    return code.split("\n").map((l, i) => <div key={i} className={cn("px-1", l.startsWith("+") && !l.startsWith("+++") && "bg-emerald-500/15 text-emerald-400", l.startsWith("-") && !l.startsWith("---") && "bg-red-500/15 text-red-400", l.startsWith("@@") && "text-sky-400")}>{l || " "}</div>);
  }
  if (code.length > 30_000) return [code];
  const out: ReactNode[] = [];
  let last = 0, m: RegExpExecArray | null, k = 0;
  TOK.lastIndex = 0;
  const hash = lang === "python" || lang === "py" || lang === "bash" || lang === "sh" || lang === "yaml" || lang === "yml";
  while ((m = TOK.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [t, com, str, num, id] = m;
    if (com) out.push(com.startsWith("#") && !hash ? t : <span key={k++} className="tk-c">{t}</span>);
    else if (str) out.push(<span key={k++} className="tk-s">{t}</span>);
    else if (num) out.push(<span key={k++} className="tk-n">{t}</span>);
    else if (id && KW.has(id)) out.push(<span key={k++} className="tk-k">{t}</span>);
    else if (id && /^[A-Z][a-z]/.test(id)) out.push(<span key={k++} className="tk-t">{t}</span>);
    else out.push(t);
    last = m.index + t.length;
  }
  out.push(code.slice(last));
  return out;
}

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const t = useT();
  const [ok, setOk] = useState(false);
  return (
    <div dir="ltr" className="group my-3 overflow-hidden rounded-xl border border-line bg-bg/70 text-left">
      <div className="flex items-center justify-between border-b border-line bg-panel2/60 px-3 py-1.5 text-[11px] text-muted">
        <span className="font-mono">{lang || "text"}</span>
        <button className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-line hover:text-fg" onClick={() => { void navigator.clipboard?.writeText(code); setOk(true); setTimeout(() => setOk(false), 1200); }}>
          <Icon n={ok ? "check" : "copy"} className="size-3" />{ok ? t("Copied") : t("Copy")}
        </button>
      </div>
      <pre className="max-h-[28rem] overflow-y-auto overflow-x-hidden p-3 font-mono text-[12.5px] leading-relaxed"><code>{highlight(code, lang.toLowerCase())}</code></pre>
    </div>
  );
}

const safeUrl = (u: string) => (/^(https?:\/\/|mailto:)/i.test(u) ? u : null);
const safeImg = (u: string) => (/^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)/i.test(u) ? u : null);

function inline(text: string, cites?: Citation[], keyBase = ""): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`)|(!\[[^\]]*\]\([^)\s]+\))|(\[[^\]]+\]\([^)\s]+\))|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|(\[(\d{1,3})\])|(https?:\/\/[^\s<)]+)/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = keyBase + i++;
    const t = m[0];
    if (m[1]) out.push(<code key={k} className="inl">{t.slice(1, -1)}</code>);
    else if (m[2]) { const mm = /!\[([^\]]*)\]\(([^)\s]+)\)/.exec(t)!; const u = safeImg(mm[2]); out.push(u ? <img key={k} src={u} alt={mm[1]} loading="lazy" className="my-2 max-h-96 rounded-lg border border-line" /> : mm[1]); }
    else if (m[3]) { const mm = /\[([^\]]+)\]\(([^)\s]+)\)/.exec(t)!; const u = safeUrl(mm[2]); out.push(u ? <a key={k} href={u} target="_blank" rel="noopener noreferrer nofollow">{mm[1]}</a> : mm[1]); }
    else if (m[4]) out.push(<strong key={k}>{inline(t.slice(2, -2), cites, k)}</strong>);
    else if (m[5]) out.push(<del key={k}>{t.slice(2, -2)}</del>);
    else if (m[6]) out.push(<em key={k}>{t.slice(1, -1)}</em>);
    else if (m[7]) {
      const n = Number(m[8]), c = cites?.find((x) => x.n === n);
      out.push(c && safeUrl(c.url) ? <a key={k} href={c.url} target="_blank" rel="noopener noreferrer nofollow" title={c.title} className="mx-0.5 rounded bg-accent/15 px-1 text-[0.8em] no-underline">{n}</a> : t);
    } else if (m[9]) { const u = safeUrl(t.replace(/[.,;]+$/, "")); out.push(u ? <a key={k} href={u} target="_blank" rel="noopener noreferrer nofollow">{t}</a> : t); }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function render(src: string, cites?: Citation[]): ReactNode[] {
  const lines = src.replace(/\r/g, "").split("\n");
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    const fence = /^\s*```(\S*)\s*$/.exec(l);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(<CodeBlock key={k++} code={buf.join("\n")} lang={fence[1]} />);
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) { const Tag = (`h${h[1].length}`) as "h1"; out.push(<Tag key={k++}>{inline(h[2], cites)}</Tag>); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) { out.push(<hr key={k++} />); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(<blockquote key={k++}>{render(buf.join("\n"), cites)}</blockquote>);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const row = (s: string) => s.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = row(l);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(row(lines[i++]));
      out.push(<table key={k++}><thead><tr>{head.map((c, j) => <th key={j}>{inline(c, cites)}</th>)}</tr></thead><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c, cites)}</td>)}</tr>)}</tbody></table>);
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(l);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m || m[1].length > li[1].length + 1) { if (m) { /* nested */ } else break; }
        if (m && m[1].length <= li[1].length + 1) { items.push(<li key={items.length}>{inline(m[3], cites)}</li>); i++; }
        else {
          const nest: string[] = [];
          while (i < lines.length && /^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) && lines[i].search(/\S/) > li[1].length + 1) nest.push(lines[i++].slice(li[1].length + 2));
          items.push(<li key={items.length} className="list-none">{render(nest.join("\n"), cites)}</li>);
        }
      }
      out.push(ordered ? <ol key={k++}>{items}</ol> : <ul key={k++}>{items}</ul>);
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|>|[-*+]\s|\d+[.)]\s|\|.*\|)/.test(lines[i])) buf.push(lines[i++]);
    if (!buf.length) { buf.push(lines[i++]); }
    out.push(<p key={k++}>{buf.map((b, j) => <span key={j}>{j > 0 && <br />}{inline(b, cites, `p${j}`)}</span>)}</p>);
  }
  return out;
}

export const Markdown = memo(function Markdown({ text, citations, className }: { text: string; citations?: Citation[]; className?: string }) {
  return <div dir="auto" className={cn("prose-msg", className)}>{render(stripMarkup(text), citations)}</div>;
});

export function DiffView({ before, after, path }: { before: string; after: string; path?: string }) {
  const d = diffLines(before, after);
  const changed = d.filter((l) => l.type !== "ctx").length;
  return (
    <div dir="ltr" className="overflow-hidden rounded-xl border border-line bg-bg/70 text-left font-mono text-[12px]">
      {path && <div className="border-b border-line bg-panel2/60 px-3 py-1.5 text-[11px] text-muted">{path} · {changed} changed lines</div>}
      <div className="max-h-96 overflow-auto py-1">
        {d.map((l, i) => (
          <div key={i} className={cn("flex whitespace-pre-wrap break-all px-2 leading-5", l.type === "add" && "bg-emerald-500/15 text-emerald-400", l.type === "del" && "bg-red-500/15 text-red-400", l.type === "ctx" && "text-muted")}>
            <span className="w-4 shrink-0 select-none">{l.type === "add" ? "+" : l.type === "del" ? "-" : " "}</span><span>{l.text || " "}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
