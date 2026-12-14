/**
 * Persian coverage check for the Astra console.
 *
 *   node scripts/i18n-check.mjs
 *
 * Astra keys its dictionary by the English literal, so the check is: every
 * `T("…")`/`tr(lang, "…")`/`tp(lang, "…")` literal in `src` must exist in `D`,
 * and no JSX text may sit outside a translator call. Exit code 1 on a gap.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");

const dictSrc = fs.readFileSync(path.join(SRC, "lib/i18n.ts"), "utf8");
const dict = new Set();
for (const m of dictSrc.matchAll(/^\s*'((?:[^'\\]|\\.)*)'\s*:\s*\[/gm)) dict.add(m[1].replace(/\\(['\\])/g, "$1"));

const used = new Map();
const raw = [];
const ALLOWED = [/^(DELETE|GitHub|ESC ✕|Promise)$/];
const walk = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) { if (name !== "__tests__") walk(p); continue; }
    if (!/\.tsx?$/.test(name)) continue;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(/\b(?:T\(|tr\(\s*\w+\s*,|tp\(\s*\w+\s*,)\s*(['"])((?:[^'"\\]|\\.)*)\1/g)) {
      if (!used.has(m[1] === "'" ? m[2] : m[2])) used.set(m[2], p);
    }
    if (!/\.tsx$/.test(name)) continue;
    for (const m of src.matchAll(/>([^<>{}`\n]*[A-Za-z][A-Za-z ]{2,}[^<>{}`\n]*)</g)) {
      const txt = m[1].trim();
      if (!/^[A-Za-z][A-Za-z0-9 ,.!?'"\/&%$#@()\-–—…·|+*=✕]*$/.test(txt)) continue;
      if (/["?&]|=/.test(txt)) continue;
      if (ALLOWED.some((re) => re.test(txt))) continue;
      raw.push(`${path.relative(ROOT, p)} :: ${JSON.stringify(txt)}`);
    }
  }
};
walk(SRC);

const missing = [...used.keys()].filter((k) => !dict.has(k)).sort();
console.log(`keys used: ${used.size}, dictionary: ${dict.size}`);
if (missing.length) console.log("untranslated:\n" + missing.map((k) => `  - ${k}  (${path.relative(ROOT, used.get(k))})`).join("\n"));
if (raw.length) console.log("raw JSX text (wrap in T()):\n" + raw.map((r) => `  - ${r}`).join("\n"));
if (!missing.length && !raw.length) console.log("Persian coverage: complete");
process.exit(missing.length || raw.length ? 1 : 0);
