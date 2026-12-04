import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// Один самодостаточный index.html на выходе: сервер отдаёт статику без сборки,
// деплой остаётся простым (scp файла). Цель es2018 — WebView Telegram Desktop старый.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    target: "es2018",
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    outDir: "../backend/webapp",
    emptyOutDir: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});