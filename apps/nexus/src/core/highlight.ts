/**
 * Lightweight code formatter.
 *
 * A real grammar highlighter needs a 300 kB+ bundle and a WASM or a worker. What
 * an agent actually needs is line numbers and enough marking to read a diff, so
 * this tokeniser does comments, strings, numbers and a per-language keyword set,
 * and says plainly that it is not a parser.
 */
const KEYWORDS: Record<string, string[]> = {
  ts: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "class", "interface", "type", "import", "export", "from", "await", "async", "new", "throw", "try", "catch", "extends", "implements", "readonly", "public", "private"],
  js: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "class", "import", "export", "from", "await", "async", "new", "throw", "try", "catch"],
  py: ["def", "class", "return", "if", "elif", "else", "for", "while", "import", "from", "as", "with", "try", "except", "raise", "lambda", "yield", "None", "True", "False"],
  go: ["func", "package", "import", "return", "if", "else", "for", "range", "struct", "type", "var", "const", "defer", "go", "chan"],
  rust: ["fn", "let", "mut", "pub", "struct", "enum", "impl", "trait", "match", "return", "use", "mod", "self", "Self"],
  sql: ["select", "from", "where", "join", "left", "right", "inner", "group", "order", "by", "having", "insert", "update", "delete", "create", "table", "values"],
  sh: ["if", "then", "else", "fi", "for", "do", "done", "case", "esac", "function", "export", "local", "return"],
};

const ALIAS: Record<string, string> = { typescript: "ts", javascript: "js", tsx: "ts", jsx: "js", python: "py", golang: "go", shell: "sh", bash: "sh", psql: "sql", rustlang: "rust" };

/** Very small tokenizer for code cards. Not a parser — it must never throw. */
export function highlight(code: string, language = ""): string {
  const lang = ALIAS[language.toLowerCase()] ?? language.toLowerCase();
  const words = KEYWORDS[lang] ?? [];
  const lines = code.split(/\r?\n/);
  const width = String(lines.length).length;
  // Comment or string first, in one left-to-right scan: replacing in separate
  // passes let the keyword pass rewrite `class` inside the `class="tok-…"`
  // attributes the earlier passes had just inserted, so every line with a
  // string or a comment came out with mangled markup.
  const segRx = /(\/\/.*|#.*|--.*)$|("([^"\\]|\\.)*"|'([^'\\]|\\.)*'|`([^`\\]|\\.)*`)/g;
  const kwRx = words.length ? new RegExp(`\\b(${words.join("|")})\\b`, "g") : null;
  const mark = (line: string) => {
    const esc = line.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
    if (!words.length) return esc;
    // Inside a plain segment only: keyword first (its markup carries no
    // digits), then numbers — neither can re-match the other's attributes.
    const decorate = (seg: string) =>
      kwRx ? seg.replace(kwRx, '<span class="tok-keyword">$1</span>').replace(/\b(\d+(\.\d+)?)\b/g, '<span class="tok-number">$1</span>') : seg;
    let out = "";
    let last = 0;
    for (const m of esc.matchAll(segRx)) {
      if (m.index === undefined) continue;
      out += decorate(esc.slice(last, m.index));
      out += m[1] !== undefined ? `<span class="tok-comment">${m[1]}</span>` : `<span class="tok-string">${m[0]}</span>`;
      last = m.index + m[0].length;
    }
    return out + decorate(esc.slice(last));
  };
  return lines.map((l, i) => `${String(i + 1).padStart(width, " ")} │ ${mark(l)}`).join("\n");
}
