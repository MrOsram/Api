/**
 * Builds the whole GitHub Pages site into ./site:
 *
 *   site/            -> Aroman (single-file app), served directly at the site root
 *
 * There is no landing/banner page: visitors land straight in the workspace.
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

// Aroman ---------------------------------------------------------------------
const app = join(root, "apps", "nexus");
ensureDeps(app);
run("npx", ["vite", "build", "--base", "./", "--outDir", "dist", "--emptyOutDir"], app);
cpSync(join(app, "dist"), site, { recursive: true });
assertBuilt(join(site, "index.html"));

// sub-path hosting can't answer extensionless deep links; give Pages a 404 that
// bounces back to the workspace instead of GitHub's default page.
const redirect = `<!doctype html><meta charset="utf-8"><title>Redirecting…</title><script>location.replace("./")</script>`;
execFileSync("node", ["-e", `require('fs').writeFileSync(${JSON.stringify(join(site, "404.html"))}, ${JSON.stringify(redirect)})`]);

process.stdout.write("\n✓ site/ ready\n");
