import { randomBytes } from "node:crypto";
import type * as vscode from "vscode";

export interface WebviewScripts {
  /** Self-contained Mermaid bundle. It publishes `globalThis.mermaid`. */
  readonly mermaid: vscode.Uri;
  /** Page behavior: sections, scroll sync, and diagram drawing. */
  readonly client: vscode.Uri;
}

export function webviewHtml(webview: vscode.Webview, scripts: WebviewScripts): string {
  const nonce = randomBytes(16).toString("base64");
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} https: data:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource}`,
    `script-src 'nonce-${nonce}' ${webview.cspSource}`,
  ].join("; ");
  const mermaidSrc = escapeAttribute(scripts.mermaid.toString());
  const clientSrc = escapeAttribute(scripts.client.toString());

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>${styles}</style>
</head>
<body>
<main id="content"></main>
<script nonce="${nonce}" src="${mermaidSrc}"></script>
<script nonce="${nonce}" src="${clientSrc}"></script>
</body>
</html>`;
}

function escapeAttribute(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const styles = `
body {
  --scope-h: 1.75rem;
  --view-switch-h: 2.75rem;
  font-family: var(--vscode-markdown-font-family, var(--vscode-font-family));
  font-size: var(--vscode-markdown-font-size, 14px);
  line-height: var(--vscode-markdown-line-height, 1.6);
  color: var(--vscode-editor-foreground);
  background: var(--vscode-editor-background);
  padding: 0 26px 0 32px;
  max-width: 900px;
  margin: 0 auto;
  word-wrap: break-word;
}
.view-switch {
  position: sticky;
  top: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  min-height: var(--view-switch-h);
  gap: 2px;
  margin: 0 -26px 16px -32px;
  padding: 8px 32px;
  background: var(--vscode-editor-background);
  border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.35));
}
.view-switch-button {
  border: 0;
  border-radius: 4px;
  margin: 0;
  padding: 2px 10px;
  background: transparent;
  font: inherit;
  color: var(--vscode-foreground);
  cursor: pointer;
}
.view-switch-button[aria-selected="true"] {
  background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.35));
  font-weight: 600;
}
.view-switch-button:focus-visible {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: 1px;
}
.view-panel[hidden] { display: none; }
.code-empty { color: var(--vscode-descriptionForeground); }
.compiler-code pre { margin: 0; }
h1, h2, h3, h4, h5, h6 {
  position: relative;
  font-weight: 600;
  margin: 1.2em 0 0.5em;
  scroll-margin-top: 0.6em;
}
.md-section > :is(h1, h2, h3, h4, h5, h6) {
  cursor: pointer;
  scroll-margin-top: calc(var(--view-switch-h) + var(--depth) * var(--scope-h) + 0.6em);
}
/* The scope line is pinned while its section contains the viewport.
   The negative margin keeps it from opening a gap. It stays hidden
   until it sticks, then covers the text scrolling under it. The same
   rules are in the exported page. */
.scope-stick {
  position: sticky;
  top: calc(var(--view-switch-h) + var(--depth) * var(--scope-h));
  z-index: calc(30 - var(--depth));
  height: var(--scope-h);
  margin-bottom: calc(var(--scope-h) * -1);
  container-type: scroll-state;
}
a.scope-line,
span.scope-line {
  display: block;
  box-sizing: border-box;
  height: 100%;
  padding: 0 8px;
  overflow: hidden;
  color: var(--vscode-editor-foreground);
  background: var(--vscode-editor-background);
  border-bottom: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.35));
  font-size: 13px;
  font-weight: 600;
  line-height: var(--scope-h);
  white-space: nowrap;
  text-overflow: ellipsis;
  text-decoration: none;
  visibility: hidden;
}
a.scope-line:hover,
a.scope-line:focus-visible {
  color: var(--vscode-editor-foreground);
  text-decoration: underline;
}
a.scope-line:focus-visible {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: -2px;
}
@container scroll-state(stuck: top) {
  a.scope-line,
  span.scope-line { visibility: visible; }
}
@supports not (container-type: scroll-state) {
  .scope-stick { display: none; }
  .md-section > :is(h1, h2, h3, h4, h5, h6) {
    position: sticky;
    top: calc(var(--view-switch-h) + var(--depth) * 2.75rem);
    z-index: calc(30 - var(--depth));
    background: var(--vscode-editor-background);
  }
}
.section-toggle {
  position: absolute;
  right: calc(100% + 4px);
  top: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 1.6em;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  font: inherit;
  color: var(--vscode-icon-foreground, var(--vscode-descriptionForeground));
  cursor: pointer;
  user-select: none;
}
.section-toggle:hover {
  color: var(--vscode-foreground);
  background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.25));
}
.section-toggle:focus-visible {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: 1px;
}
.section-toggle::before {
  content: "";
  box-sizing: border-box;
  width: 6px;
  height: 6px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: translateY(-1px) rotate(45deg);
}
.md-section.collapsed > :is(h1, h2, h3, h4, h5, h6) > .section-toggle::before {
  transform: translateX(-1px) rotate(-45deg);
}
.md-section.collapsed > .md-section-body {
  display: none;
}
nav.toc {
  margin: 0 0 0.35em;
  padding: 0.2em 1em 0.7em;
  border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.35));
  border-radius: 4px;
}
.toc-title { margin: 0.6em 0 0.2em; font-weight: 600; }
nav.toc ul { margin: 0.2em 0 0.2em 1.25em; padding: 0; }
nav.toc li { margin: 0.1em 0; }
nav.toc a { text-decoration: none; }
nav.toc a:hover { text-decoration: underline; }
.section-controls {
  margin: 0 0 1.3em;
  text-align: right;
}
.section-control {
  border: 0;
  padding: 0;
  background: none;
  font: inherit;
  color: var(--vscode-textLink-foreground);
  cursor: pointer;
}
.section-control:hover {
  color: var(--vscode-textLink-activeForeground);
  text-decoration: underline;
}
.section-control:focus-visible {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: 2px;
}
.section-control + .section-control { margin-left: 1em; }
h1 { font-size: 2em; padding-bottom: 0.3em; }
h2 { font-size: 1.5em; padding-bottom: 0.3em; }
h1, h2 { border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.35)); }
a { color: var(--vscode-textLink-foreground); }
a:hover { color: var(--vscode-textLink-activeForeground); }
blockquote {
  margin: 0;
  padding: 0 16px;
  border-left: 5px solid var(--vscode-textBlockQuote-border);
  background: var(--vscode-textBlockQuote-background);
}
code {
  font-family: var(--vscode-editor-font-family);
  font-size: 0.9em;
}
:not(pre) > code {
  padding: 0.1em 0.3em;
  border-radius: 3px;
  background: var(--vscode-textCodeBlock-background);
}
pre {
  padding: 12px 16px;
  border-radius: 4px;
  overflow-x: auto;
  background: var(--vscode-textCodeBlock-background) !important;
  font-size: var(--vscode-editor-font-size);
  line-height: 1.4;
}
/* The webview stylesheet paints every code element like inline code.
   Inside pre, that background is drawn again on each line. */
pre code {
  display: block;
  font-size: inherit;
  color: inherit;
  background-color: transparent;
  padding: 0;
  border-radius: 0;
}
details.collapsed-code {
  margin: 16px 0;
  border-radius: 4px;
  background: var(--vscode-textCodeBlock-background);
}
details.collapsed-code > summary {
  padding: 6px 16px;
  cursor: pointer;
  user-select: none;
  font-family: var(--vscode-editor-font-family);
  font-size: var(--vscode-editor-font-size);
  color: var(--vscode-descriptionForeground);
}
details.collapsed-code > summary:hover { color: var(--vscode-editor-foreground); }
details.collapsed-code pre { margin: 0; padding-top: 0; }
table { border-collapse: collapse; }
th, td {
  padding: 5px 10px;
  border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.35));
}
img { max-width: 100%; }
.mermaid-diagram { margin: 16px 0; overflow-x: auto; }
.mermaid-canvas svg { max-width: 100%; height: auto; }
.mermaid-error {
  margin: 0 0 8px;
  color: var(--vscode-errorForeground);
  white-space: pre-wrap;
}
.mermaid-source { margin-top: 0; }
hr { border: 0; height: 1px; background: var(--vscode-panel-border, rgba(128,128,128,0.35)); }

body.vscode-light .shiki span,
body.vscode-high-contrast-light .shiki span {
  color: var(--shiki-light);
  font-style: var(--shiki-light-font-style);
  font-weight: var(--shiki-light-font-weight);
}
body.vscode-dark .shiki span,
body.vscode-high-contrast:not(.vscode-high-contrast-light) .shiki span {
  color: var(--shiki-dark);
  font-style: var(--shiki-dark-font-style);
  font-weight: var(--shiki-dark-font-weight);
}
`;
