/**
 * Builds the whole GitHub Pages site into ./site:
 *
 *   site/            -> launcher (choose a workspace)
 *   site/nexus/      -> Nexus   (single-file app)
 *   site/astra/      -> Astra   (single-file app + image assets)
 *
 * Each app is built with base "./" so it works from a sub-path on Pages.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(root, "site");

const run = (cmd, args, cwd) => {
  process.stdout.write(`\n▸ ${cmd} ${args.join(" ")}  (${cwd.replace(root + "/", "")})\n`);
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
};

const ensureDeps = (dir) => {
  if (!existsSync(join(dir, "node_modules"))) run("npm", ["ci", "--no-audit", "--no-fund"], dir);
};

const assertBuilt = (file) => {
  if (!existsSync(file)) throw new Error(`Expected build output missing: ${file}`);
  const kb = Math.round(statSync(file).size / 1024);
  process.stdout.write(`  ✓ ${file.replace(root + "/", "")} (${kb} kB)\n`);
};

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });

// 1. launcher -----------------------------------------------------------------
const launcher = join(root, "launcher");
ensureDeps(launcher);
run("npx", ["vite", "build", "--base", "./", "--outDir", "dist", "--emptyOutDir"], launcher);
cpSync(join(launcher, "dist"), site, { recursive: true });
assertBuilt(join(site, "index.html"));

// 2. nexus --------------------------------------------------------------------
const nexus = join(root, "apps", "nexus");
ensureDeps(nexus);
run("npx", ["vite", "build", "--base", "./", "--outDir", "dist", "--emptyOutDir"], nexus);
mkdirSync(join(site, "nexus"), { recursive: true });
cpSync(join(nexus, "dist"), join(site, "nexus"), { recursive: true });
assertBuilt(join(site, "nexus", "index.html"));

// 3. astra --------------------------------------------------------------------
const astra = join(root, "apps", "astra");
ensureDeps(astra);
run("npx", ["vite", "build", "--base", "./", "--outDir", "dist", "--emptyOutDir"], astra);
mkdirSync(join(site, "astra"), { recursive: true });
cpSync(join(astra, "dist"), join(site, "astra"), { recursive: true });
assertBuilt(join(site, "astra", "index.html"));

// sub-path hosting can't answer extensionless deep links; give Pages a 404 that
// bounces back to the launcher instead of GitHub's default page.
const redirect = `<!doctype html><meta charset="utf-8"><title>Redirecting…</title><script>location.replace("./")</script>`;
execFileSync("node", ["-e", `require('fs').writeFileSync(${JSON.stringify(join(site, "404.html"))}, ${JSON.stringify(redirect)})`]);

process.stdout.write("\n✓ site/ ready\n");
