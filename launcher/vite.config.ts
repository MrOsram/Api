import { defineConfig } from "vite";

// The launcher is a tiny, dependency-free static page. It is served from the
// site root; each workspace is emitted as its own single-file app in a subfolder.
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2020",
  },
});
