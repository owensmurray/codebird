import { randomBytes } from "node:crypto";
import MarkdownIt from "markdown-it";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import haskell from "shiki/langs/haskell.mjs";
import darkPlus from "shiki/themes/dark-plus.mjs";
import lightPlus from "shiki/themes/light-plus.mjs";
import { describeImports, describePreamble, findPreamble } from "./header";
import { headingSymbolName } from "./headings";
import {
  compilerProgram,
  convertLiterateHaskell,
  type ProgramLine,
} from "./lhs";

/** How imports at the top of a code block are shown. The module header stays visible. */
export type ImportsMode = "collapsed" | "expanded" | "hidden";

/** An author's request, made in the prose, for how to show the next block. */
type BlockDirective = "collapse" | "expand";

export interface RenderOptions {
  /** Maps a relative or absolute image path to a URL the webview can load. */
  readonly resolveResource: (path: string) => string;
  readonly imports: ImportsMode;
  /**
   * When true, blocks carry the source line used to open the text editor.
   * A standalone document sets this to false. Defaults to true.
   */
  readonly interactive?: boolean;
}

interface RenderEnv extends RenderOptions {
  readonly sourceLines: readonly number[];
  headings: TocEntry[];
}

/** A Markdown heading included in the table of contents. Levels run from 1 to 6. */
interface TocEntry {
  readonly level: number;
  readonly id: string;
  /** Escaped HTML for the link text. Inline code is kept. */
  readonly label: string;
}

const maxHeadingDepth = 6;

/** Highlighted HTML with image paths still to be resolved for a webview. */
interface CachedRender {
  readonly nonce: string;
  readonly resources: readonly string[];
  readonly template: string;
}

/** Enough to cover a few open documents, in the editor and as an export. */
const renderCacheLimit = 16;

export interface Renderer {
  render(text: string, options: RenderOptions): string;
  /**
   * Render a document without editor controls. Image paths are resolved
   * asynchronously so the caller can read them from the workspace.
   */
  renderForExport(
    text: string,
    options: {
      readonly imports: ImportsMode;
      readonly resolveResource: (path: string) => Promise<string>;
    },
  ): Promise<string>;
}

const haskellLanguages = new Set(["haskell", "hs", "lhs"]);
const mermaidLanguages = new Set(["mermaid"]);

const directivePattern = /^\s*<!--\s*codebird:\s*(collapse|expand)\s*-->\s*$/;

const sectionToggleButton =
  `<button type="button" class="section-toggle" aria-expanded="true" aria-label="Collapse section" title="Collapse section"></button>`;

let rendererPromise: Promise<Renderer> | undefined;

export function getRenderer(): Promise<Renderer> {
  rendererPromise ??= createRenderer();
  return rendererPromise;
}

async function createRenderer(): Promise<Renderer> {
  const highlighter = await createHighlighterCore({
    themes: [lightPlus, darkPlus],
    langs: [haskell],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const md = createMarkdownIt(highlighter);
  const cache = new Map<string, CachedRender>();

  const templateFor = (
    text: string,
    imports: ImportsMode,
    interactive: boolean,
  ): CachedRender => {
    const key = `${imports}\0${interactive ? "1" : "0"}\0${text}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }
    const entry = renderTemplate(md, highlighter, text, imports, interactive);
    cache.set(key, entry);
    if (cache.size > renderCacheLimit) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }
    return entry;
  };

  return {
    render(text: string, options: RenderOptions): string {
      const entry = templateFor(text, options.imports, options.interactive !== false);
      return substituteResources(entry, options.resolveResource);
    },

    async renderForExport(text, options): Promise<string> {
      const entry = templateFor(text, options.imports, false);
      const unique = [...new Set(entry.resources)];
      const resolved = new Map<string, string>();
      await Promise.all(
        unique.map(async (resource) => {
          resolved.set(resource, await options.resolveResource(resource));
        }),
      );
      return substituteResources(
        entry,
        (resource) => resolved.get(resource) ?? resource,
      );
    },
  };
}

/**
 * Highlight `text`, leaving a placeholder where each local image path was.
 * Highlighting is the slow part; each webview fills in its own image URLs.
 */
function renderTemplate(
  md: MarkdownIt,
  highlighter: HighlighterCore,
  text: string,
  imports: ImportsMode,
  interactive: boolean,
): CachedRender {
  const resources: string[] = [];
  const nonce = randomBytes(8).toString("hex");
  const { markdown, sourceLines } = convertLiterateHaskell(text);
  const env: RenderEnv = {
    imports,
    interactive,
    sourceLines,
    headings: [],
    resolveResource: (path) => {
      const placeholder = `codebird-resource-${nonce}-${resources.length}:`;
      resources.push(path);
      return placeholder;
    },
  };
  const html = md.render(markdown, env);
  const documentHtml = tableOfContents(env.headings) + html;
  const codeHtml = compilerCodeHtml(
    highlighter,
    compilerProgram(text),
    interactive,
  );
  return {
    nonce,
    resources,
    template: viewFrames(documentHtml, codeHtml),
  };
}

function substituteResources(
  entry: CachedRender,
  resolveResource: (path: string) => string,
): string {
  if (entry.resources.length === 0) {
    return entry.template;
  }
  const resolved = entry.resources.map((path) =>
    escapeHtml(resolveResource(path)),
  );
  const pattern = new RegExp(
    `codebird-resource-${entry.nonce}-(\\d+):`,
    "g",
  );
  return entry.template.replace(pattern, (match, index: string) => {
    return resolved[Number(index)] ?? match;
  });
}

function highlightHaskell(
  highlighter: HighlighterCore,
  code: string,
  lineAt: (index: number) => string | null,
): string {
  return highlighter.codeToHtml(code, {
    lang: "haskell",
    themes: { light: "light-plus", dark: "dark-plus" },
    defaultColor: false,
    transformers: [
      {
        line(node, line) {
          const sourceLine = lineAt(line - 1);
          if (sourceLine !== null) {
            node.properties = {
              ...node.properties,
              dataSourceLine: sourceLine,
            } as typeof node.properties;
          }
        },
      },
    ],
  });
}

function createMarkdownIt(highlighter: HighlighterCore): MarkdownIt {
  const highlight = (
    code: string,
    lineAt: (index: number) => string | null,
  ): string => highlightHaskell(highlighter, code, lineAt);

  const md: MarkdownIt = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
    highlight: (code: string, language: string): string =>
      haskellLanguages.has(language.toLowerCase())
        ? highlight(code.replace(/\n$/, ""), () => null)
        : "",
  });

  md.core.ruler.push("codebird_source_lines", (state) => {
    const env = state.env as RenderEnv;
    if (env.interactive === false) {
      return;
    }
    const { sourceLines } = env;
    for (const token of state.tokens) {
      if (token.map !== null && token.nesting >= 0) {
        const sourceLine = sourceLines[token.map[0]];
        if (sourceLine !== undefined) {
          token.attrSet("data-line", String(sourceLine));
        }
      }
    }
  });

  md.core.ruler.push("codebird_headings", (state) => {
    const headings: TocEntry[] = [];
    const used: Set<string> = new Set();
    const tokens = state.tokens;
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index]!;
      if (token.type !== "heading_open") {
        continue;
      }
      const inline = tokens[index + 1];
      if (inline === undefined || inline.type !== "inline") {
        continue;
      }
      const level = Number(token.tag.slice(1));
      if (!Number.isInteger(level) || level < 1 || level > maxHeadingDepth) {
        continue;
      }
      const text = headingPlainText(inline).trim();
      const id = uniqueSlug(slugify(text), used);
      token.attrSet("id", id);
      const label = headingLabel(inline).trim();
      headings.push({
        level,
        id,
        label: label === "" ? escapeHtml(id) : label,
      });
    }
    (state.env as RenderEnv).headings = headings;
  });

  md.core.ruler.push("codebird_directives", (state) => {
    let pending: BlockDirective | undefined;
    for (const token of state.tokens) {
      const directive =
        token.type === "html_block"
          ? directivePattern.exec(token.content)?.[1]
          : undefined;
      if (directive !== undefined) {
        pending = directive as BlockDirective;
      } else if (token.type === "fence") {
        token.meta = { ...token.meta, directive: pending };
        pending = undefined;
      } else if (token.block && token.nesting >= 0) {
        pending = undefined;
      }
    }
  });

  // Group each top-level heading with the blocks that belong to it, through
  // the next heading of the same or higher level. Nested headings become
  // nested sections. The section starts expanded. A scope line at the
  // start of the body sticks for as long as that section contains the
  // viewport, which is the rendered form of the code view's sticky
  // heading path. The line is in the HTML, so an export keeps it.
  md.core.ruler.push("codebird_sections", (state) => {
    const tokens = state.tokens;
    const wrapped: typeof tokens = [];
    const openLevels: number[] = [];

    const pushHtml = (content: string): void => {
      const token = new state.Token("html_block", "", 0);
      token.content = content;
      token.block = true;
      wrapped.push(token);
    };

    const closeThrough = (headingLevel: number): void => {
      while (
        openLevels.length > 0 &&
        openLevels[openLevels.length - 1]! >= headingLevel
      ) {
        pushHtml("</div>\n</div>\n");
        openLevels.pop();
      }
    };

    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index]!;
      const inline = tokens[index + 1];
      const close = tokens[index + 2];
      if (
        token.type !== "heading_open" ||
        token.level !== 0 ||
        inline === undefined ||
        inline.type !== "inline" ||
        close === undefined ||
        close.type !== "heading_close"
      ) {
        wrapped.push(token);
        continue;
      }

      const headingLevel = Number(token.tag.slice(1));
      closeThrough(headingLevel);
      const id = token.attrGet("id");
      const attribute =
        id === null || id === "" ? "" : ` data-section="${escapeHtml(id)}"`;
      const depth = openLevels.length;
      pushHtml(
        `<div class="md-section"${attribute} style="--depth: ${depth}">\n`,
      );

      const plain = headingPlainText(inline).trim();
      const button = new state.Token("html_inline", "", 0);
      button.content = sectionToggleButton;
      const children = inline.children ?? [];
      children.unshift(button);
      inline.children = children;

      wrapped.push(token, inline, close);
      pushHtml(
        `<div class="md-section-body">\n` +
          `<div class="scope-stick">${scopeLine(id, headingLevel, plain)}</div>\n`,
      );
      openLevels.push(headingLevel);
      index += 2;
    }

    closeThrough(1);
    state.tokens = wrapped;
  });

  md.renderer.rules.fence = (tokens, index, _options, env, _self): string => {
    const token = tokens[index]!;
    const renderEnv = env as RenderEnv;
    const line =
      renderEnv.interactive === false ? null : token.attrGet("data-line");
    const language = token.info.trim().split(/\s+/)[0] ?? "";
    const content = token.content.replace(/\n$/, "");
    if (mermaidLanguages.has(language.toLowerCase())) {
      return mermaidBlock(content, line);
    }

    const { imports, sourceLines } = renderEnv;
    const firstContentLine = token.map === null ? 0 : token.map[0] + 1;
    const sourceLineOf = (offset: number): string | null => {
      if (renderEnv.interactive === false || token.map === null) {
        return null;
      }
      const sourceLine = sourceLines[firstContentLine + offset];
      return sourceLine === undefined ? null : String(sourceLine);
    };
    const highlighted = (text: string, offset: number): string =>
      highlight(text, (row) => sourceLineOf(offset + row));

    if (!haskellLanguages.has(language.toLowerCase()) || token.map === null) {
      const html = haskellLanguages.has(language.toLowerCase())
        ? highlighted(content, 0)
        : plainCode(content, language, sourceLineOf);
      return codeBlock(html, line, content);
    }

    const directive = token.meta?.directive as BlockDirective | undefined;
    const lines = content.split("\n");

    if (directive === "expand") {
      return codeBlock(highlighted(content, 0), line, content);
    }
    if (directive === "collapse") {
      const preamble = findPreamble(lines);
      const end = Math.max(preamble.headerEnd, preamble.importEnd);
      const summary =
        end === lines.length && end > 0
          ? describePreamble(preamble)
          : describeCodeLines(lines.length);
      return collapsedBlock(summary, highlighted(content, 0), line);
    }

    const preamble = findPreamble(lines);
    if (imports === "expanded" || preamble.imports === 0) {
      return codeBlock(highlighted(content, 0), line, content);
    }

    const parts: string[] = [];
    const header = sliceSection(lines, 0, preamble.headerEnd);
    if (header !== undefined) {
      parts.push(
        codeBlock(
          highlighted(header.text, header.offset),
          sourceLineOf(header.offset),
          header.text,
        ),
      );
    }
    if (imports !== "hidden") {
      const importSection = sliceSection(
        lines,
        preamble.headerEnd,
        preamble.importEnd,
      );
      if (importSection !== undefined) {
        parts.push(
          collapsedBlock(
            describeImports(preamble.imports),
            highlighted(importSection.text, importSection.offset),
            sourceLineOf(importSection.offset),
          ),
        );
      }
    }
    let restStart = preamble.importEnd;
    while (restStart < lines.length && lines[restStart]!.trim() === "") {
      restStart += 1;
    }
    if (restStart < lines.length) {
      const rest = lines.slice(restStart).join("\n");
      parts.push(
        codeBlock(highlighted(rest, restStart), sourceLineOf(restStart), rest),
      );
    }
    return parts.join("");
  };

  const defaultImage = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, index, options, env, self): string => {
    const token = tokens[index]!;
    const source = token.attrGet("src");
    if (source !== null && isLocalPath(source)) {
      token.attrSet("src", (env as RenderEnv).resolveResource(source));
    }
    return defaultImage(tokens, index, options, env, self);
  };

  return md;
}

/** The lines from `start` to `end`, without surrounding blank lines. */
function sliceSection(
  lines: readonly string[],
  start: number,
  end: number,
): { readonly text: string; readonly offset: number } | undefined {
  let from = start;
  let to = end;
  while (from < to && lines[from]!.trim() === "") {
    from += 1;
  }
  while (to > from && lines[to - 1]!.trim() === "") {
    to -= 1;
  }
  if (from >= to) {
    return undefined;
  }
  return { text: lines.slice(from, to).join("\n"), offset: from };
}

function lineAttribute(line: string | null): string {
  return line === null ? "" : ` data-line="${line}"`;
}

/**
 * A code block that starts open. It uses the same summary row as a folded
 * block. The summary names the line count.
 */
function codeBlock(html: string, line: string | null, source: string): string {
  const count = source === "" ? 0 : source.split("\n").length;
  return foldedBlock(describeCodeLines(count), html, line, true);
}

/** The label used when a block is identified by its length. */
function describeCodeLines(count: number): string {
  const noun = count === 1 ? "line" : "lines";
  return `${count} ${noun} of code`;
}

/** A fence markdown-it does not highlight. Each row keeps its source line. */
function plainCode(
  code: string,
  language: string,
  lineAt: (index: number) => string | null,
): string {
  const classAttr =
    language === "" ? "" : ` class="language-${escapeHtml(language)}"`;
  const body = code
    .split("\n")
    .map((text, index) => {
      const sourceLine = lineAt(index);
      const attr =
        sourceLine === null ? "" : ` data-source-line="${sourceLine}"`;
      return `<span class="line"${attr}>${escapeHtml(text)}</span>`;
    })
    .join("\n");
  return `<pre><code${classAttr}>${body}</code></pre>\n`;
}

/** A mermaid fence. The webview reads the source and draws the diagram. */
function mermaidBlock(source: string, line: string | null): string {
  return (
    `<div class="mermaid-diagram"${lineAttribute(line)}>` +
    `<pre class="mermaid-source" hidden>${escapeHtml(source)}</pre>` +
    `<div class="mermaid-canvas"></div>` +
    `</div>\n`
  );
}

function collapsedBlock(summary: string, html: string, line: string | null): string {
  return foldedBlock(summary, html, line, false);
}

/** The disclosure used for every code block. `open` starts it expanded. */
function foldedBlock(
  summary: string,
  html: string,
  line: string | null,
  open: boolean,
): string {
  const state = open ? " open" : "";
  return (
    `<details class="collapsed-code"${state}${lineAttribute(line)}>` +
    `<summary>${escapeHtml(summary)}</summary>` +
    `<div class="code-block">${html}</div>` +
    `</details>\n`
  );
}

function isLocalPath(source: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:/i.test(source) && !source.startsWith("#");
}

/**
 * The label pinned while this section contains the viewport.
 * The words match the code view's heading breadcrumb, marks included.
 */
function scopeLine(id: string | null, level: number, text: string): string {
  const label = escapeHtml(headingSymbolName(level, text).trim());
  if (id === null || id === "") {
    return `<span class="scope-line">${label}</span>`;
  }
  return `<a class="scope-line" href="#${escapeHtml(id)}">${label}</a>`;
}

/** Document and Code panels. Code starts hidden; the page script switches them. */
function viewFrames(documentHtml: string, codeHtml: string): string {
  return (
    `<div class="view-switch" role="tablist" aria-label="View">` +
    `<button type="button" class="view-switch-button" role="tab" ` +
    `data-view="document" aria-selected="true" title="Rendered document">` +
    `Document</button>` +
    `<button type="button" class="view-switch-button" role="tab" ` +
    `data-view="code" aria-selected="false" title="Program the compiler keeps">` +
    `Code</button>` +
    `</div>\n` +
    `<div class="view-panel" data-view-panel="document" role="tabpanel">\n` +
    `${documentHtml}` +
    `</div>\n` +
    `<div class="view-panel" data-view-panel="code" role="tabpanel" hidden>\n` +
    `${codeHtml}` +
    `</div>\n`
  );
}

/** The compiler program as one highlighted listing, with no import folding. */
function compilerCodeHtml(
  highlighter: HighlighterCore,
  lines: readonly ProgramLine[],
  interactive: boolean,
): string {
  if (lines.length === 0) {
    return `<p class="code-empty">This file has no program code.</p>\n`;
  }
  const code = lines.map((line) => line.text).join("\n");
  const html = highlightHaskell(highlighter, code, (index) => {
    if (!interactive) {
      return null;
    }
    const sourceLine = lines[index]?.sourceLine;
    return sourceLine === undefined ? null : String(sourceLine);
  });
  return `<div class="code-block compiler-code">${html}</div>\n`;
}

/** A nested list of links to headings, placed at the start of the rendered view. */
function tableOfContents(entries: readonly TocEntry[]): string {
  if (entries.length === 0) {
    return "";
  }

  let html: string =
    `<nav class="toc" aria-label="Table of contents">\n` +
    `<p class="toc-title">Contents</p>\n`;
  const levels: number[] = [];

  for (const entry of entries) {
    while (levels.length > 0 && levels[levels.length - 1]! > entry.level) {
      html += `</li>\n</ul>\n`;
      levels.pop();
    }
    if (levels.length > 0 && levels[levels.length - 1] === entry.level) {
      html += `</li>\n`;
    } else {
      html += `<ul>\n`;
      levels.push(entry.level);
    }
    html += `<li><a href="#${escapeHtml(entry.id)}">${entry.label}</a>`;
  }

  while (levels.length > 0) {
    html += `</li>\n</ul>\n`;
    levels.pop();
  }
  html += `</nav>\n`;
  return (
    `${html}` +
    `<div class="section-controls">` +
    `<button type="button" class="section-control" data-action="expand">Expand all</button>` +
    `<button type="button" class="section-control" data-action="collapse">Collapse all</button>` +
    `</div>\n`
  );
}

interface InlineToken {
  readonly type: string;
  readonly content: string;
  readonly children: readonly InlineToken[] | null;
}

function headingPlainText(token: InlineToken): string {
  return inlinePieces(token, (piece) => piece.content);
}

/** Link text. Inline code stays in a code element; other markup is dropped. */
function headingLabel(token: InlineToken): string {
  return inlinePieces(token, (piece) =>
    piece.type === "code_inline"
      ? `<code>${escapeHtml(piece.content)}</code>`
      : escapeHtml(piece.content),
  );
}

function inlinePieces(
  token: InlineToken,
  render: (piece: InlineToken) => string,
): string {
  const children = token.children;
  if (children === null || children.length === 0) {
    return token.type === "inline" ? "" : render(token);
  }
  let text: string = "";
  for (const child of children) {
    if (
      child.type === "text" ||
      child.type === "text_special" ||
      child.type === "code_inline"
    ) {
      text += render(child);
    } else if (child.type === "softbreak" || child.type === "hardbreak") {
      text += " ";
    } else {
      text += inlinePieces(child, render);
    }
  }
  return text;
}

function slugify(text: string): string {
  const slug: string = text
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug === "" ? "section" : slug;
}

function uniqueSlug(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix: number = 1;
  let candidate: string = `${base}-${suffix}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
