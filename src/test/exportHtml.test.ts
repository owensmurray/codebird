import assert from "node:assert/strict";
import { test } from "node:test";
import type * as vscode from "vscode";
import { mimeTypeFor, standaloneHtml, toDataUrl } from "../exportHtml";
import { getRenderer } from "../render";
import { webviewHtml } from "../webviewHtml";

const document = [
  "# Hi",
  "",
  "> module Main where",
  "> import Data.List",
  "",
  ">",
  "> answer = 42",
  "",
  "See ![pic](images/pic.png).",
  "",
  "```mermaid",
  "flowchart LR",
  "  A --> B",
  "```",
  "",
  "```mermaid",
  "sequenceDiagram",
  "  A->>B: a < b & c",
  "```",
].join("\n");

test("an exported fragment keeps sections and omits source line markers", async () => {
  const renderer = await getRenderer();
  const html = renderer.render(document, {
    imports: "collapsed",
    interactive: false,
    resolveResource: (resource) => `resolved:${resource}`,
  });
  assert.match(html, /<nav class="toc" aria-label="Table of contents">/);
  assert.match(html, /<a href="#hi">Hi<\/a>/);
  assert.match(html, /<h1 id="hi"><button type="button" class="section-toggle"/);
  assert.match(
    html,
    /<div class="md-section" data-section="hi" style="--depth: 0">/,
  );
  assert.match(
    html,
    /<div class="scope-stick"><a class="scope-line" href="#hi"># Hi<\/a><\/div>/,
  );
  assert.match(html, /class="section-control" data-action="collapse"/);
  assert.doesNotMatch(html, /data-line/);
  assert.doesNotMatch(html, /data-source-line/);
  assert.match(html, /<details class="collapsed-code"><summary>1 import<\/summary>/);
  assert.match(html, /answer/);
  assert.match(html, /src="resolved:images\/pic.png"/);
  assert.match(html, /<pre class="mermaid-source" hidden>flowchart LR\n {2}A --&gt; B<\/pre>/);
  assert.match(html, /a &lt; b &amp; c/);
  assert.match(html, /class="shiki/);
  assert.match(html, /--shiki-dark:/);
  assert.match(html, /--shiki-light:/);
});

test("the editor rendering still has section controls", async () => {
  const renderer = await getRenderer();
  const html = renderer.render("# Hi\n", {
    imports: "collapsed",
    interactive: true,
    resolveResource: (resource) => resource,
  });
  assert.match(html, /section-toggle/);
  assert.match(html, /section-control/);
  assert.match(html, /data-line="0"/);
});

test("export resolves each image once and escapes the data url", async () => {
  const renderer = await getRenderer();
  let reads = 0;
  const html = await renderer.renderForExport("![one](a.png)\n\n![two](a.png)", {
    imports: "expanded",
    resolveResource: async (resource) => {
      reads += 1;
      return `data:image/png;base64,${resource}&ok`;
    },
  });
  assert.equal(reads, 1);
  assert.equal(html.match(/src="data:image\/png;base64,a.png&amp;ok"/g)?.length, 2);
  assert.doesNotMatch(html, /section-toggle/);
});

test("remote images stay remote", async () => {
  const renderer = await getRenderer();
  const html = await renderer.renderForExport("![pic](https://example.com/a.png)", {
    imports: "expanded",
    resolveResource: () => {
      throw new Error("local only");
    },
  });
  assert.match(html, /src="https:\/\/example.com\/a.png"/);
});

test("mime types follow the file extension", () => {
  assert.equal(mimeTypeFor("images/pic.PNG"), "image/png");
  assert.equal(mimeTypeFor("photo.jpeg?raw=1"), "image/jpeg");
  assert.equal(mimeTypeFor("dir.name/picture"), "application/octet-stream");
  assert.equal(mimeTypeFor(".svg"), "application/octet-stream");
  assert.equal(toDataUrl(Uint8Array.of(1, 2, 3), "image/png"), "data:image/png;base64,AQID");
});

test("a standalone page embeds both diagram themes and escapes the title", async () => {
  const renderer = await getRenderer();
  const fragment = renderer.render(document, {
    imports: "collapsed",
    interactive: false,
    resolveResource: (resource) => resource,
  });
  const html = await standaloneHtml(fragment, {
    title: `A <guide> & "more"`,
    renderDiagrams: (sources) => {
      assert.deepEqual(sources, ["flowchart LR\n  A --> B", "sequenceDiagram\n  A->>B: a < b & c"]);
      return Promise.resolve(
        sources.map((source) => ({
          light: `<?xml version="1.0"?><svg id="d"><script>bad()</script><path marker-end="url(#d)" d="M0 0"/>${source}</svg>`,
          dark: `<svg id="d" href="#d"></svg>`,
        })),
      );
    },
  });
  assert.match(html, /<title>A &lt;guide&gt; &amp; &quot;more&quot;<\/title>/);
  assert.match(html, /@media \(prefers-color-scheme: dark\)/);
  assert.match(html, /\.md-section\.collapsed > \.md-section-body/);
  assert.match(html, /\.scope-stick \{/);
  assert.match(html, /container-type: scroll-state/);
  assert.match(html, /@container scroll-state\(stuck: top\)/);
  assert.match(html, /top: calc\(var\(--view-switch-h\) \+ var\(--depth\) \* var\(--scope-h\)\)/);
  assert.match(html, /<script>[\s\S]*\.section-toggle[\s\S]*<\/script>/);
  assert.match(html, /<script>[\s\S]*view-switch-button[\s\S]*<\/script>/);
  assert.match(html, /class="view-switch" role="tablist"/);
  assert.match(html, /data-view-panel="code" role="tabpanel" hidden>/);
  assert.match(html, /var\(--shiki-light\)/);
  assert.match(html, /var\(--shiki-dark\)/);
  assert.equal(html.match(/class="mermaid-light"/g)?.length, 2);
  assert.equal(html.match(/class="mermaid-dark"/g)?.length, 2);
  assert.match(html, /id="cbl0-d"/);
  assert.match(html, /url\(#cbl0-d\)/);
  assert.match(html, /id="cbd1-d"/);
  assert.match(html, /href="#cbd1-d"/);
  const beforeScript = html.split("<script>", 1)[0] ?? html;
  assert.doesNotMatch(beforeScript, /<script|class="mermaid-source"|<\?xml/);
  assert.match(html, /<details class="collapsed-code">/);
});

test("the rendered view stylesheet pins scope lines the same way", () => {
  const uri = { toString: () => "https://example.test/app.js" };
  const html = webviewHtml({ cspSource: "https://example.test" } as vscode.Webview, {
    mermaid: uri as unknown as vscode.Uri,
    client: uri as unknown as vscode.Uri,
  });
  assert.match(html, /\.scope-stick \{/);
  assert.match(html, /container-type: scroll-state/);
  assert.match(html, /@container scroll-state\(stuck: top\)/);
  assert.match(html, /top: calc\(var\(--view-switch-h\) \+ var\(--depth\) \* var\(--scope-h\)\)/);
});

test("a failed diagram keeps its source and error", async () => {
  const html = await standaloneHtml(
    `<div class="mermaid-diagram"><pre class="mermaid-source" hidden>A --&gt; B</pre><div class="mermaid-canvas"></div></div>`,
    {
      title: "Notes",
      renderDiagrams: async () => [{ error: `bad <svg>` }],
    },
  );
  assert.match(html, /<p class="mermaid-error">bad &lt;svg&gt;<\/p>/);
  assert.match(html, /<pre class="mermaid-source">A --&gt; B<\/pre>/);
  assert.doesNotMatch(html, /class="mermaid-light"|class="mermaid-canvas"/);
});

test("prefixed diagram styles stay bound to the svg and keep color values", async () => {
  const html = await standaloneHtml(
    `<div class="mermaid-diagram"><pre class="mermaid-source" hidden>graph</pre><div class="mermaid-canvas"></div></div>`,
    {
      title: "Notes",
      renderDiagrams: async () => [
        {
          light: [
            `<svg id="diagram">`,
            `<style>#diagram .node{fill:#fff}#diagram .edge{fill:none;stroke:#333}`,
            `#node-1{fill:#111}#abc{fill:#abc}</style>`,
            `<path id="node-1" marker-end="url(#diagram)" href="#node-1"/>`,
            `<rect id="abc"/>`,
            `</svg>`,
          ].join(""),
          dark: `<svg id="diagram" aria-labelledby="diagram"></svg>`,
        },
      ],
    },
  );
  assert.match(html, /#cbl0-diagram \.node\{fill:#fff\}/);
  assert.match(html, /#cbl0-diagram \.edge\{fill:none;stroke:#333\}/);
  assert.match(html, /#cbl0-node-1\{fill:#111\}/);
  assert.match(html, /#cbl0-abc\{fill:#abc\}/);
  assert.match(html, /id="cbl0-node-1"/);
  assert.match(html, /id="cbl0-abc"/);
  assert.match(html, /url\(#cbl0-diagram\)/);
  assert.match(html, /href="#cbl0-node-1"/);
  assert.match(html, /id="cbd0-diagram"/);
  assert.match(html, /aria-labelledby="cbd0-diagram"/);
  assert.doesNotMatch(html, /#diagram[\s.{]|#node-1[\s{]|#abc[\s{]/);
});

test("one successful theme is kept when the other fails", async () => {
  const html = await standaloneHtml(
    `<div class="mermaid-diagram"><pre class="mermaid-source" hidden>graph</pre><div class="mermaid-canvas"></div></div>`,
    {
      title: "Notes",
      renderDiagrams: async () => [{ light: `<svg id="only"></svg>` }],
    },
  );
  assert.match(html, /<svg id="cbl0-only"><\/svg>/);
  assert.doesNotMatch(html, /class="mermaid-light"|class="mermaid-error"/);
});
