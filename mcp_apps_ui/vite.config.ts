import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

const entry = process.env.MCP_APP_ENTRY;
const entryMap: Record<string, string> = {
  search: "search.html",
  passages: "passages.html",
  answer: "answer.html",
  "commerce-search": "commerce-search.html"
};

if (!entry || !entryMap[entry]) {
  throw new Error("Set MCP_APP_ENTRY to one of: search, passages, answer, commerce-search");
}

export default defineConfig({
  base: "./",
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: `dist/${entry}`,
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, entryMap[entry])
    }
  }
});
