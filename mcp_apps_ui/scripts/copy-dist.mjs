import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const workspaceDirectory = resolve(scriptDirectory, "..");
const distDirectory = resolve(workspaceDirectory, "dist");
const targetDirectory = resolve(workspaceDirectory, "..", "src", "coveo_mcp_server", "mcp_apps");

const appFiles = [
  { app: "search", file: "search.html" },
  { app: "passages", file: "passages.html" },
  { app: "answer", file: "answer.html" },
  { app: "commerce-search", file: "commerce-search.html" }
];

await mkdir(targetDirectory, { recursive: true });

for (const { app, file } of appFiles) {
  await copyFile(resolve(distDirectory, app, file), resolve(targetDirectory, file));
  console.log(`Copied ${file} to ${targetDirectory}`);
}
