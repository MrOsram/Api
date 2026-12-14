/**
 * Persian coverage check for the Aroman dictionary.
 *
 *   node scripts/i18n-check.mjs
 *
 * Fails when a `t("…")`/`tp("…", …)` key used anywhere in `src` has no entry in
 * the Persian dictionary, and lists raw JSX text that can never be translated
 * because it is not wrapped in a translator call. Exits non-zero on gaps so it
 * can be wired into CI.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");

const dictSrc = fs.readFileSync(path.join(SRC, "core/i18n.ts"), "utf8");
const dict = new Set();
for (const m of dictSrc.matchAll(/^\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_$][\w$]*))\s*:/gm)) {
  dict.add(m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2]);
}

const used = new Map();
const raw = [];
const walk = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) { if (name !== "__tests__") walk(p); continue; }
    if (!/\.tsx?$/.test(name)) continue;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(/\b(?:t|tp|toast|toastT)\(\s*("(?:[^"\\]|\\.)*")/g)) {
      const k = JSON.parse(m[1]);
      if (!used.has(k)) used.set(k, p);
    }
    if (!/\.[jt]sx$/.test(name)) continue;
    // raw JSX text that a translator call would have to own
    for (const m of src.matchAll(/>([^<>{}`\n]*[A-Za-z][A-Za-z ]{2,}[^<>{}`\n]*)</g)) {
      const txt = m[1].trim();
      if (!/^[A-Za-z][A-Za-z0-9 ,.!?'"\/&%$#@()\-–—…·|+*=]*$/.test(txt)) continue;
      if (/["?&]|=/.test(txt)) continue;
      if (ALLOWED.some((re) => re.test(txt))) continue;
      raw.push(`${path.relative(ROOT, p)} :: ${JSON.stringify(txt)}`);
    }
  }
};
// brand names, shortcuts and protocol words stay Latin on purpose
const ALLOWED = [/^(Aroman|Nexus|Ctrl [A-Z])$/, /^(GET|POST|DELETE|CORS|Promise|x-api-key)$/];
walk(SRC);

const missing = [...used.keys()].filter((k) => !dict.has(k)).sort();
console.log(`keys used: ${used.size}, dictionary: ${dict.size}`);
if (missing.length) console.log("untranslated:\n" + missing.map((k) => `  - ${k}  (${path.relative(ROOT, used.get(k))})`).join("\n"));
if (raw.length) console.log("raw JSX text (wrap in t()):\n" + raw.map((r) => `  - ${r}`).join("\n"));
if (!missing.length && !raw.length) console.log("Persian coverage: complete");
process.exit(missing.length || raw.length ? 1 : 0);
