/**
 * A standalone HTML document for a rendered literate Haskell file.
 *
 * The fragment comes from the renderer with source line markers omitted.
 * Diagrams are still source blocks; this module replaces them with SVG
 * and wraps the result in a page that follows the system color scheme.
 * Headings fold the sections under them.
 */

export interface RenderedDiagram {
  /** SVG for a light page. */
  readonly light?: string;
  /** SVG for a dark page. */
  readonly dark?: string;
  /** Shown with the diagram source when neither SVG was produced. */
  readonly error?: string;
}

const mimeTypes: Readonly<Record<string, string>> = {
  ".apng": "image/apng",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function diagramPattern(): RegExp {
  return /<div class="mermaid-diagram"><pre class="mermaid-source" hidden>([\s\S]*?)<\/pre><div class="mermaid-canvas"><\/div><\/div>/g;
}

export function mimeTypeFor(filePath: string): string {
  const slash = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  const base = (filePath.slice(slash + 1).split(/[?#]/, 1)[0] ?? "").toLowerCase();
  const dot = base.lastIndexOf(".");
  if (dot <= 0) {
    return "application/octet-stream";
  }
  return mimeTypes[base.slice(dot)] ?? "application/octet-stream";
}

export function toDataUrl(bytes: Uint8Array, mime: string): string {
  const encoded = Buffer.from(bytes).toString("base64");
  return `data:${mime};base64,${encoded}`;
}

export async function standaloneHtml(
  fragment: string,
  options: {
    readonly title: string;
    readonly renderDiagrams: (
      sources: readonly string[],
    ) => Promise<readonly RenderedDiagram[]>;
  },
): Promise<string> {
  const body = await embedDiagrams(fragment, options.renderDiagrams);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(options.title)}</title>
<style>${exportStyles}</style>
</head>
<body>
<main>
${body}
</main>
<script>${sectionScript}</script>
</body>
</html>
`;
}

async function embedDiagrams(
  fragment: string,
  renderDiagrams: (sources: readonly string[]) => Promise<readonly RenderedDiagram[]>,
): Promise<string> {
  const sources = mermaidSources(fragment);
  if (sources.length === 0) {
    return fragment;
  }
  const rendered = await renderDiagrams(sources);
  if (rendered.length !== sources.length) {
    throw new Error("Diagram rendering returned the wrong number of results.");
  }
  let index = 0;
  return fragment.replace(diagramPattern(), () => {
    const source = sources[index];
    const diagram = rendered[index];
    const diagramIndex = index;
    index += 1;
    if (source === undefined || diagram === undefined) {
      return "";
    }
    return diagramBlock(source, diagram, diagramIndex);
  });
}

function mermaidSources(fragment: string): string[] {
  return [...fragment.matchAll(diagramPattern())].map((match) =>
    unescapeHtml(match[1] ?? ""),
  );
}

function diagramBlock(
  source: string,
  rendered: RenderedDiagram,
  index: number,
): string {
  const light =
    rendered.light === undefined
      ? undefined
      : prefixSvgIds(safeSvg(rendered.light), `cbl${index}-`);
  const dark =
    rendered.dark === undefined
      ? undefined
      : prefixSvgIds(safeSvg(rendered.dark), `cbd${index}-`);
  if (light !== undefined && dark !== undefined) {
    return (
      `<div class="mermaid-diagram">` +
      `<div class="mermaid-light">${light}</div>` +
      `<div class="mermaid-dark">${dark}</div>` +
      `</div>`
    );
  }
  const svg = light ?? dark;
  if (svg !== undefined) {
    return `<div class="mermaid-diagram">${svg}</div>`;
  }
  const error = rendered.error ?? "The diagram could not be rendered.";
  return (
    `<div class="mermaid-diagram">` +
    `<p class="mermaid-error">${escapeHtml(error)}</p>` +
    `<pre class="mermaid-source">${escapeHtml(source)}</pre>` +
    `</div>`
  );
}

/**
 * Keep both color schemes in one file without colliding SVG id references.
 * Mermaid scopes its palette with `#diagramId` selectors in the SVG, so
 * those selectors have to move with the id or every shape falls back to black.
 */
function prefixSvgIds(svg: string, prefix: string): string {
  const ids = [
    ...new Set(
      [...svg.matchAll(/\bid=(["'])([^"']+)\1/g)]
        .map((match) => match[2] ?? "")
        .filter((id) => id !== ""),
    ),
  ].sort((left, right) => right.length - left.length);
  let prefixed = svg;
  for (const id of ids) {
    const pattern = new RegExp(
      `(?<!:)#${escapeRegExp(id)}(?![A-Za-z0-9_-])`,
      "g",
    );
    prefixed = prefixed.replace(pattern, `#${prefix}${id}`);
  }
  return prefixed
    .replace(
      /\bid=(["'])([^"']+)\1/g,
      (_match, quote: string, id: string) => `id=${quote}${prefix}${id}${quote}`,
    )
    .replace(
      /\b(aria-labelledby|aria-describedby)=(["'])([^"'\s]+)\2/g,
      (_match, name: string, quote: string, id: string) =>
        `${name}=${quote}${prefix}${id}${quote}`,
    );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function safeSvg(svg: string): string {
  return svg
    .replace(/^\s*<\?xml[^>]*>\s*/i, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "");
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function unescapeHtml(text: string): string {
  return text
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

const exportStyles = `
:root {
  color-scheme: light dark;
  --fg: #1f1f1f;
  --bg: #ffffff;
  --muted: #6e6e6e;
  --border: #d0d7de;
  --code-bg: #f6f8fa;
  --link: #0b63ce;
  --link-hover: #0a58b4;
  --quote-border: #d0d7de;
  --quote-bg: #f6f8fa;
  --error: #c72e0f;
}
@media (prefers-color-scheme: dark) {
  :root {
    --fg: #d4d4d4;
    --bg: #1e1e1e;
    --muted: #9d9d9d;
    --border: #3c3c3c;
    --code-bg: #252526;
    --link: #4daafc;
    --link-hover: #79b8ff;
    --quote-border: #454545;
    --quote-bg: #252526;
    --error: #f48771;
  }
}
body {
  --scope-h: 1.75rem;
  --view-switch-h: 2.75rem;
  font-family: "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  font-size: 16px;
  line-height: 1.6;
  color: var(--fg);
  background: var(--bg);
  padding: 0 26px 40px 32px;
  max-width: 900px;
  margin: 0 auto;
  overflow-wrap: break-word;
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
  background: var(--bg);
  border-bottom: 1px solid var(--border);
}
.view-switch-button {
  border: 0;
  border-radius: 4px;
  margin: 0;
  padding: 2px 10px;
  background: transparent;
  font: inherit;
  color: var(--fg);
  cursor: pointer;
}
.view-switch-button[aria-selected="true"] {
  background: var(--code-bg);
  font-weight: 600;
}
.view-switch-button:focus-visible {
  outline: 1px solid var(--link);
  outline-offset: 1px;
}
.view-panel[hidden] { display: none; }
.code-empty { color: var(--muted); }
.compiler-code pre { margin: 0; }
h1, h2, h3, h4, h5, h6 {
  position: relative;
  font-weight: 600;
  margin: 1.2em 0 0.5em;
  line-height: 1.25;
  scroll-margin-top: 0.6em;
}
.md-section > :is(h1, h2, h3, h4, h5, h6) {
  cursor: pointer;
  scroll-margin-top: calc(var(--view-switch-h) + var(--depth) * var(--scope-h) + 0.6em);
}
/* The scope line is pinned while its section contains the viewport.
   The negative margin keeps it from opening a gap. It stays hidden
   until it sticks, then covers the text scrolling under it. The same
   rules are in the rendered view. */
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
  color: var(--fg);
  background: var(--bg);
  border-bottom: 1px solid var(--border);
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
  color: var(--fg);
  text-decoration: underline;
}
a.scope-line:focus-visible {
  outline: 1px solid var(--link);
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
    background: var(--bg);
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
  color: var(--muted);
  cursor: pointer;
  user-select: none;
}
.section-toggle:hover {
  color: var(--fg);
  background: rgba(128, 128, 128, 0.25);
}
.section-toggle:focus-visible {
  outline: 1px solid var(--link);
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
h1 { font-size: 2em; padding-bottom: 0.3em; }
h2 { font-size: 1.5em; padding-bottom: 0.3em; }
h1, h2 { border-bottom: 1px solid var(--border); }
nav.toc {
  margin: 1.2em 0 0.35em;
  padding: 0.2em 1em 0.7em;
  border: 1px solid var(--border);
  border-radius: 6px;
}
.section-controls {
  margin: 0 0 1.4em;
  text-align: right;
}
.section-control {
  border: 0;
  padding: 0;
  background: none;
  font: inherit;
  color: var(--link);
  cursor: pointer;
}
.section-control:hover {
  color: var(--link-hover);
  text-decoration: underline;
}
.section-control:focus-visible {
  outline: 1px solid var(--link);
  outline-offset: 2px;
}
.section-control + .section-control { margin-left: 1em; }
.toc-title { margin: 0.6em 0 0.2em; font-weight: 600; }
nav.toc ul { margin: 0.2em 0 0.2em 1.25em; padding: 0; }
nav.toc li { margin: 0.1em 0; }
a { color: var(--link); }
a:hover { color: var(--link-hover); }
nav.toc a { text-decoration: none; }
nav.toc a:hover { text-decoration: underline; }
blockquote {
  margin: 0 0 1em;
  padding: 0 16px;
  border-left: 5px solid var(--quote-border);
  background: var(--quote-bg);
}
code {
  font-family: ui-monospace, "SFMono-Regular", "Cascadia Code", Menlo, Consolas, monospace;
  font-size: 0.9em;
}
:not(pre) > code {
  padding: 0.1em 0.3em;
  border-radius: 3px;
  background: var(--code-bg);
}
pre {
  padding: 12px 16px;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow-x: auto;
  background: var(--code-bg);
  font-size: 0.9em;
  line-height: 1.45;
}
pre.shiki {
  color: var(--shiki-light);
  background-color: var(--shiki-light-bg) !important;
}
pre code {
  display: block;
  font-size: inherit;
  color: inherit;
  background-color: transparent;
  padding: 0;
  border-radius: 0;
}
.shiki span {
  color: var(--shiki-light);
  font-style: var(--shiki-light-font-style);
  font-weight: var(--shiki-light-font-weight);
  text-decoration: var(--shiki-light-text-decoration);
}
@media (prefers-color-scheme: dark) {
  pre.shiki {
    color: var(--shiki-dark);
    background-color: var(--shiki-dark-bg) !important;
  }
  .shiki span {
    color: var(--shiki-dark);
    font-style: var(--shiki-dark-font-style);
    font-weight: var(--shiki-dark-font-weight);
    text-decoration: var(--shiki-dark-text-decoration);
  }
}
details.collapsed-code {
  margin: 16px 0;
  border-radius: 6px;
  background: var(--code-bg);
}
details.collapsed-code > summary {
  padding: 6px 16px;
  cursor: pointer;
  user-select: none;
  font-family: ui-monospace, "SFMono-Regular", "Cascadia Code", Menlo, Consolas, monospace;
  font-size: 0.9em;
  color: var(--muted);
}
details.collapsed-code > summary:hover { color: var(--fg); }
details.collapsed-code pre { margin: 0; padding-top: 0; }
table { border-collapse: collapse; }
th, td {
  padding: 5px 10px;
  border: 1px solid var(--border);
}
img { max-width: 100%; }
.mermaid-diagram { margin: 16px 0; overflow-x: auto; }
.mermaid-diagram svg { max-width: 100%; height: auto; }
.mermaid-dark { display: none; }
@media (prefers-color-scheme: dark) {
  .mermaid-light { display: none; }
  .mermaid-dark { display: block; }
}
.mermaid-error {
  margin: 0 0 8px;
  color: var(--error);
  white-space: pre-wrap;
}
.mermaid-source { margin-top: 0; }
hr { border: 0; height: 1px; background: var(--border); }
`;

const sectionScript = `
(function () {
  var content = document.querySelector("main");
  if (content === null) {
    return;
  }

  var applyView = function (view) {
    var buttons = content.querySelectorAll(".view-switch-button");
    var panels = content.querySelectorAll(".view-panel");
    var index;
    for (index = 0; index < buttons.length; index += 1) {
      var selected = buttons[index].dataset.view === view;
      buttons[index].setAttribute(
        "aria-selected",
        selected ? "true" : "false"
      );
    }
    for (index = 0; index < panels.length; index += 1) {
      panels[index].hidden = panels[index].dataset.viewPanel !== view;
    }
  };

  var toggleButton = function (section) {
    return section.querySelector(
      ":scope > :is(h1, h2, h3, h4, h5, h6) > .section-toggle"
    );
  };

  var setCollapsed = function (section, collapsed) {
    section.classList.toggle("collapsed", collapsed);
    var button = toggleButton(section);
    if (button === null) {
      return;
    }
    var label = collapsed ? "Expand section" : "Collapse section";
    button.setAttribute("aria-expanded", collapsed ? "false" : "true");
    button.setAttribute("aria-label", label);
    button.title = label;
  };

  var expandTo = function (element) {
    var body = element.closest(".md-section-body");
    while (body !== null) {
      var section = body.parentElement;
      if (
        section instanceof HTMLElement &&
        section.classList.contains("md-section")
      ) {
        setCollapsed(section, false);
      }
      body =
        section === null
          ? null
          : section.parentElement === null
            ? null
            : section.parentElement.closest(".md-section-body");
    }
  };

  var expandSection = function (id) {
    var heading = document.getElementById(id);
    if (heading === null) {
      return;
    }
    var section = heading.closest(".md-section");
    if (section instanceof HTMLElement) {
      setCollapsed(section, false);
    }
    expandTo(heading);
  };

  var selectingText = function (element) {
    var selection = window.getSelection();
    return (
      selection !== null &&
      !selection.isCollapsed &&
      selection.anchorNode !== null &&
      element.contains(selection.anchorNode)
    );
  };

  document.addEventListener("click", function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (target === null) {
      return;
    }
    var viewButton = target.closest(".view-switch-button");
    if (viewButton !== null && content.contains(viewButton)) {
      applyView(viewButton.dataset.view === "code" ? "code" : "document");
      event.preventDefault();
      return;
    }
    var heading = target.closest("h1, h2, h3, h4, h5, h6");
    var section = heading === null ? null : heading.parentElement;
    if (
      heading !== null &&
      section instanceof HTMLElement &&
      section.classList.contains("md-section") &&
      content.contains(heading) &&
      target.closest("a") === null &&
      !selectingText(heading)
    ) {
      setCollapsed(section, !section.classList.contains("collapsed"));
      event.preventDefault();
      return;
    }
    var control = target.closest(".section-control");
    if (control !== null && content.contains(control)) {
      var collapsed = control.dataset.action === "collapse";
      var items = content.querySelectorAll(".md-section");
      for (var index = 0; index < items.length; index += 1) {
        setCollapsed(items[index], collapsed);
      }
      event.preventDefault();
      return;
    }
    var link = target.closest("a");
    if (link === null || !content.contains(link)) {
      return;
    }
    var href = link.getAttribute("href");
    if (href === null || href.charAt(0) !== "#") {
      return;
    }
    var id = href.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch (error) {
      // Keep the raw fragment when it is not valid percent-encoding.
    }
    expandSection(id);
  });
})();
`;
