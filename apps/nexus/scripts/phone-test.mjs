/**
 * Phone-layout regression harness.
 *
 * Astra is a separate project with its own node_modules. Vite happily bundles two
 * React copies, but React itself does not — a component from one copy cannot be
 * rendered by the other's root. So the shared phone suite is executed twice:
 *
 *   pass 1 — in place (nexus)                 : Nexus at 375 × 812
 *   pass 2 — a temporary src/_astra copy      : Astra at 375 × 812
 *
 * The copy lives inside nexus/src for the duration of the run (so it resolves the
 * same react/react-dom) and is always removed afterwards.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const nexus = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const astraSrc = join(nexus, "..", "astra", "src");
const mirror = join(nexus, "src", "_astra");
const suites = ["src/__tests__/phone.test.tsx", "src/__tests__/phone.astra.test.tsx", "src/__tests__/i18n.astra.test.tsx"];

const run = (label) => {
  process.stdout.write(`\n▸ phone layout — ${label}\n`);
  execFileSync(join(nexus, "node_modules", ".bin", "vitest"), ["run", ...suites], {
    cwd: nexus, stdio: "inherit", env: { ...process.env, PHONE_ASTRA_STAGED: "1" },
  });
};

try {
  if (existsSync(mirror)) rmSync(mirror, { recursive: true, force: true });
  // mirrors Astra's source next to Nexus's so both use one React instance
  cpSync(astraSrc, mirror, { recursive: true, filter: (src) => !src.endsWith(".test.tsx") });
  run("Nexus + Astra");
} finally {
  rmSync(mirror, { recursive: true, force: true });
}
