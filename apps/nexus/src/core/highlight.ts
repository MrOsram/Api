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

export function highlight(code: string, language = ""): string {
  const lang = ALIAS[language.toLowerCase()] ?? language.toLowerCase();
  const words = KEYWORDS[lang] ?? [];
  const lines = code.split(/\r?\n/);
  const width = String(lines.length).length;
  const mark = (line: string) => {
    let out = line.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
    if (!words.length) return out;
    out = out
      .replace(/(\/\/.*|#.*|--.*)$/g, '<span class="tok-comment">$1</span>')
      .replace(/("([^"\\]|\\.)*"|'([^'\\]|\\.)*'|`([^`\\]|\\.)*`)/g, '<span class="tok-string">$1</span>')
      .replace(new RegExp(`\\b(${words.join("|")})\\b`, "g"), '<span class="tok-keyword">$1</span>')
      .replace(/\b(\d+(\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
    return out;
  };
  return lines.map((l, i) => `${String(i + 1).padStart(width, " ")} │ ${mark(l)}`).join("\n");
}
