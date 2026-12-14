import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  // the sandbox preview serves the dev server under a proxied host name
  server: { allowedHosts: [".e2b.app"] },
  // `test` is only understood by the vitest config type; plain vite ignores it.
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "backend/**"],
  } as never,
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
