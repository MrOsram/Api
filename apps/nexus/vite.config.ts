import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
// The Astra half of the phone suite needs `src/_astra` staged by
// scripts/phone-test.mjs. It is excluded from a plain `npm test` run so the
// suite never fails for a missing temp folder.
const staged = process.env.PHONE_ASTRA_STAGED === "1";

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  // `test` is only understood by the vitest config type; plain vite ignores it.
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", ...(staged ? [] : ["src/__tests__/phone.astra.test.tsx", "src/__tests__/i18n.astra.test.tsx"])],
  } as never,
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
