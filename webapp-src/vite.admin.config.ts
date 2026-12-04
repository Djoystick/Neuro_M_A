import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    target: "es2018",
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    outDir: "../backend/webapp",
    emptyOutDir: false,
    rollupOptions: { input: resolve(__dirname, "index-admin.html"), output: { inlineDynamicImports: true, entryFileNames: "admin.js" } },
  },
});
