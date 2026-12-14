import { copyFile, mkdir } from "node:fs/promises";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const tests = process.argv.includes("--tests");

const common = {
  bundle: true,
  sourcemap: true,
  logLevel: "info",
};

const extension = {
  ...common,
  platform: "node",
  format: "cjs",
  target: "node18",
  external: ["vscode"],
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  minify: !watch,
};

const webview = {
  ...common,
  platform: "browser",
  format: "iife",
  target: "es2022",
  entryPoints: ["src/webview.ts"],
  outfile: "dist/webview.js",
  minify: !watch,
};

const exportDiagrams = {
  ...common,
  platform: "browser",
  format: "iife",
  target: "es2022",
  entryPoints: ["src/exportDiagrams.ts"],
  outfile: "dist/exportDiagrams.js",
  minify: !watch,
};

// The published extension excludes node_modules. Ship Mermaid's self-contained
// bundle so the webview can draw diagrams without loading extra chunks.
async function copyMermaid() {
  await mkdir("dist", { recursive: true });
  await copyFile("node_modules/mermaid/dist/mermaid.min.js", "dist/mermaid.js");
}

if (tests) {
  await esbuild.build({
    ...common,
    platform: "node",
    format: "cjs",
    target: "node18",
    external: ["vscode"],
    entryPoints: ["src/test/*.test.ts"],
    outdir: "out/test",
  });
} else if (watch) {
  await copyMermaid();
  const extensionContext = await esbuild.context(extension);
  const webviewContext = await esbuild.context(webview);
  const diagramsContext = await esbuild.context(exportDiagrams);
  await Promise.all([
    extensionContext.watch(),
    webviewContext.watch(),
    diagramsContext.watch(),
  ]);
} else {
  await copyMermaid();
  await Promise.all([
    esbuild.build(extension),
    esbuild.build(webview),
    esbuild.build(exportDiagrams),
  ]);
}
