/* Minimal, XSS-safe markdown renderer.
   Content is HTML-escaped first; only tags we emit can appear. Links are
   restricted to http/https/mailto. No raw HTML passthrough, ever. */

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

function inline(s: string): string {
  return s
    .replace(/`([^`]+)`/g, (_m, c) => `<code>${c}</code>`)
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, href) => {
      const h = String(href).trim();
      if (!/^(https?:|mailto:|#)/i.test(h)) return t;
      const ext = /^https?:/i.test(h);
      return `<a href="${esc(h)}"${ext ? ' target="_blank" rel="noreferrer noopener nofollow"' : ''}>${t}</a>`;
    });
}

export function mdToHtml(src: string): string {
  const blocks: string[] = [];
  let text = esc(src ?? '').replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    blocks.push(`<pre data-lang="${lang || ''}"><code>${code.replace(/\n$/, '')}</code></pre>`);
    return `\u0000B${blocks.length - 1}\u0000`;
  });

  const lines = text.split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  let table: string[] = [];

  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushTable = () => {
    if (!table.length) return;
    const rows = table.map((r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
    const head = rows[0];
    const body = rows.slice(2);
    out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
      body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    table = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\u0000B\d+\u0000$/.test(line.trim())) { flushPara(); closeList(); flushTable(); out.push(line.trim()); continue; }
    if (!line.trim()) { flushPara(); closeList(); flushTable(); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) { flushPara(); closeList(); table.push(line); continue; } else flushTable();

    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { flushPara(); closeList(); const lvl = h[1].length; out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flushPara(); closeList(); out.push('<hr/>'); continue; }
    if (/^\s*&gt;\s?/.test(line)) { flushPara(); closeList(); out.push(`<blockquote>${inline(line.replace(/^\s*&gt;\s?/, ''))}</blockquote>`); continue; }

    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((ul || ol)![1])}</li>`);
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara(); closeList(); flushTable();

  return out.join('\n').replace(/\u0000B(\d+)\u0000/g, (_m, i) => blocks[Number(i)]);
}
