import assert from "node:assert/strict";
import { test } from "node:test";
import { compilerProgram, convertLiterateHaskell } from "../lhs";
import { getRenderer } from "../render";

test("bird-style code becomes a fenced haskell block", () => {
  const source = ["# Title", "", "> main :: IO ()", ">", "> main = pure ()", "", "Done."];
  const { markdown, sourceLines } = convertLiterateHaskell(source.join("\n"));
  assert.deepEqual(markdown.split("\n"), [
    "# Title",
    "",
    "```haskell",
    "main :: IO ()",
    "",
    "main = pure ()",
    "```",
    "",
    "Done.",
  ]);
  assert.deepEqual(sourceLines, [0, 1, 2, 2, 3, 4, 4, 5, 6]);
});

test("LaTeX-style code and spec blocks become fenced haskell blocks", () => {
  const source = ["Intro", "\\begin{code}", "x = 1", "\\end{code}", "\\begin{spec}", "y = 2", "\\end{spec}"];
  const { markdown, sourceLines } = convertLiterateHaskell(source.join("\n"));
  assert.deepEqual(markdown.split("\n"), [
    "Intro",
    "```haskell",
    "x = 1",
    "```",
    "```haskell",
    "y = 2",
    "```",
  ]);
  assert.deepEqual(sourceLines, [0, 1, 2, 3, 4, 5, 6]);
});

test("existing fenced blocks are untouched, including '>' lines inside them", () => {
  const source = "```haskell\n>>= x\n```\n> y = 1";
  const { markdown } = convertLiterateHaskell(source);
  assert.equal(markdown, "```haskell\n>>= x\n```\n```haskell\ny = 1\n```");
});

test("a mermaid fence keeps its arrows and is tagged as a diagram", async () => {
  const source = [
    "## Flow",
    "",
    "```mermaid",
    "flowchart TB",
    '  site["Embedding website"]',
    '  page["Agent page, in an iframe"]',
    '  server["Agent server, this package"]',
    '  host["Haskell host"]',
    '  site -->|"loads"| page',
    '  site <-->|"postMessage"| page',
    '  page <-->|"session WebSocket"| server',
    '  host -->|"mounts"| server',
    '  host -->|"storage and server-side tools"| server',
    "```",
  ].join("\n");
  const { markdown } = convertLiterateHaskell(source);
  assert.ok(markdown.includes('site -->|"loads"| page'));
  assert.ok(markdown.includes('site <-->|"postMessage"| page'));

  const renderer = await getRenderer();
  const html = renderer.render(source, {
    resolveResource: (path) => path,
    imports: "collapsed",
  });
  assert.match(html, /<div class="mermaid-diagram" data-line="2">/);
  assert.match(html, /<pre class="mermaid-source" hidden>flowchart TB\n/);
  assert.match(html, /site --&gt;\|&quot;loads&quot;\| page/);
  assert.match(html, /site &lt;--&gt;\|&quot;postMessage&quot;\| page/);
  assert.match(html, /session WebSocket/);
  assert.match(html, /<div class="mermaid-canvas"><\/div>/);
  assert.doesNotMatch(html, /class="shiki/);
});

test("a sequence diagram fence stays a diagram, including branches", async () => {
  const source = [
    "```mermaid",
    "sequenceDiagram",
    "  Site->>Page: postMessage, tools this site supports",
    "  alt Tool returns a value",
    "    Note over Server,Agent: Agent waits for the result",
    "  else Tool has no output",
    "    Site->>Site: Run the tool",
    "  end",
    "```",
  ].join("\n");
  const { markdown } = convertLiterateHaskell(source);
  assert.equal(markdown, source);

  const renderer = await getRenderer();
  const html = renderer.render(source, {
    resolveResource: (path) => path,
    imports: "collapsed",
  });
  assert.match(html, /<div class="mermaid-diagram" data-line="0">/);
  assert.match(html, /Site-&gt;&gt;Page: postMessage, tools this site supports/);
  assert.match(html, /Note over Server,Agent: Agent waits for the result/);
  assert.match(html, /Site-&gt;&gt;Site: Run the tool/);
  assert.doesNotMatch(html, /class="shiki/);
});

test("the fence is longer than any backtick run in the code", () => {
  const { markdown } = convertLiterateHaskell("> s = \"```\"");
  assert.equal(markdown, "````haskell\ns = \"```\"\n````");
});

test("each code line records the source line under that row", async () => {
  const renderer = await getRenderer();
  const bird = await renderer.render(
    ["# Title", "", "> main :: IO ()", ">", "> main = pure ()"].join("\n"),
    { resolveResource: (path) => path, imports: "expanded" },
  );
  assert.match(bird, /data-source-line="2"/);
  assert.match(bird, /data-source-line="3"/);
  assert.match(bird, /data-source-line="4"/);

  const latex = await renderer.render("\\begin{code}\nx = 1\ny = 2\n\\end{code}\n", {
    resolveResource: (path) => path,
    imports: "expanded",
  });
  assert.match(latex, /data-source-line="1"/);
  assert.match(latex, /data-source-line="2"/);
  assert.doesNotMatch(latex, /data-source-line="0"/);

  const fence = await renderer.render("```haskell\nfirst\nsecond\n```\n", {
    resolveResource: (path) => path,
    imports: "expanded",
  });
  assert.match(fence, /data-source-line="1"/);
  assert.match(fence, /data-source-line="2"/);
  assert.doesNotMatch(fence, /data-source-line="0"/);

  const plain = await renderer.render("```python\nprint(1)\nprint(2)\n```\n", {
    resolveResource: (path) => path,
    imports: "expanded",
  });
  assert.match(plain, /class="language-python"/);
  assert.match(plain, /data-source-line="1"[^>]*>print\(1\)/);
  assert.match(plain, /data-source-line="2"[^>]*>print\(2\)/);
});

test("rendering highlights Haskell and tags blocks with source lines", async () => {
  const renderer = await getRenderer();
  const html = renderer.render("# Hi\n\n> main :: IO ()\n\n![pic](img.png)", {
    resolveResource: (path) => `resolved:${path}`,
    imports: "collapsed",
  });
  assert.match(html, /^<div class="view-switch" role="tablist" aria-label="View">/);
  assert.match(
    html,
    /<div class="view-panel" data-view-panel="document" role="tabpanel">\n<nav class="toc" aria-label="Table of contents">/,
  );
  assert.match(html, /data-view-panel="code" role="tabpanel" hidden>/);
  assert.match(viewPanel(html, "code"), /main/);
  assert.match(viewPanel(html, "code"), /IO/);
  assert.doesNotMatch(viewPanel(html, "code"), /<h1/);
  assert.match(html, /<a href="#hi">Hi<\/a>/);
  assert.match(
    html,
    /<\/nav>\n<div class="section-controls"><button type="button" class="section-control" data-action="expand">Expand all<\/button><button type="button" class="section-control" data-action="collapse">Collapse all<\/button><\/div>/,
  );
  assert.match(
    html,
    /<h1 data-line="0" id="hi"><button type="button" class="section-toggle" aria-expanded="true" aria-label="Collapse section" title="Collapse section"><\/button>Hi<\/h1>/,
  );
  assert.match(
    html,
    /<div class="md-section" data-section="hi" style="--depth: 0">/,
  );
  assert.match(
    html,
    /<div class="scope-stick"><a class="scope-line" href="#hi"># Hi<\/a><\/div>/,
  );
  assert.match(
    html,
    /<details class="collapsed-code" open data-line="2"><summary>1 line of code<\/summary><div class="code-block"><pre class="shiki/,
  );
  assert.match(html, /--shiki-dark:/);
  assert.match(html, /src="resolved:img.png"/);
});

test("the table of contents lists headings six levels deep and links to them", async () => {
  const renderer = await getRenderer();
  const html = renderer.render(
    [
      "# One",
      "## Two",
      "### Three",
      "#### Four",
      "##### Five",
      "###### Six",
      "###### Six",
      "## The `main` function & more",
      "```haskell",
      "# not a heading",
      "```",
    ].join("\n\n"),
    { resolveResource: (path) => path, imports: "collapsed" },
  );
  const toc = html.slice(0, html.indexOf("</nav>"));
  assert.match(toc, /<a href="#one">One<\/a>/);
  assert.match(toc, /<a href="#two">Two<\/a>/);
  assert.match(toc, /<a href="#three">Three<\/a>/);
  assert.match(toc, /<a href="#four">Four<\/a>/);
  assert.match(toc, /<a href="#five">Five<\/a>/);
  assert.match(toc, /<a href="#six">Six<\/a>/);
  assert.match(toc, /<a href="#six-1">Six<\/a>/);
  assert.match(
    toc,
    /<a href="#the-main-function-more">The <code>main<\/code> function &amp; more<\/a>/,
  );
  assert.equal(toc.match(/<ul>/g)?.length, 6);
  assert.doesNotMatch(toc, /not a heading/);
  assert.match(html, /<h6[^>]*id="six"/);
  assert.match(html, /<h6[^>]*id="six-1"/);
  assert.match(html, /<h2[^>]*id="the-main-function-more"/);
});

/** The outer HTML of the section whose heading id is `id`. */
function sectionOuter(html: string, id: string): string {
  const marker = `data-section="${id}"`;
  const markerAt = html.indexOf(marker);
  assert.notEqual(markerAt, -1, `missing section ${id}`);
  const start = html.lastIndexOf("<div", markerAt);
  assert.notEqual(start, -1, `missing section ${id}`);
  const tag = /<div\b|<\/div>/g;
  tag.lastIndex = start;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(html)) !== null) {
    depth += match[0] === "</div>" ? -1 : 1;
    if (depth === 0) {
      return html.slice(start, tag.lastIndex);
    }
  }
  assert.fail(`unclosed section ${id}`);
}

test("top-level headings wrap their sections and start expanded", async () => {
  const renderer = await getRenderer();
  const html = renderer.render(
    [
      "Before",
      "# One",
      "intro",
      "## Two",
      "nested",
      "still two",
      "## Three",
      "after two",
      "# Four",
      "end",
      "- # Also not a section",
    ].join("\n\n"),
    { resolveResource: (path) => path, imports: "collapsed" },
  );

  const before = html.search(/<p[^>]*>Before<\/p>/);
  assert.ok(before !== -1 && before < html.indexOf('data-section="one"'));
  assert.doesNotMatch(html, /class="md-section collapsed"/);
  assert.doesNotMatch(html, /data-section="also-not-a-section"/);

  const one = sectionOuter(html, "one");
  assert.match(one, /<p[^>]*>intro<\/p>/);
  assert.match(one, /data-section="two"/);
  assert.match(one, /data-section="three"/);
  assert.doesNotMatch(one, /data-section="four"/);
  assert.doesNotMatch(one, /<p[^>]*>end<\/p>/);

  const two = sectionOuter(one, "two");
  assert.match(two, /<p[^>]*>nested<\/p>/);
  assert.match(two, /<p[^>]*>still two<\/p>/);
  assert.doesNotMatch(two, /data-section="three"/);
  assert.doesNotMatch(two, /<p[^>]*>after two<\/p>/);

  const three = sectionOuter(one, "three");
  assert.match(three, /<p[^>]*>after two<\/p>/);
  const four = sectionOuter(html, "four");
  assert.match(four, /<p[^>]*>end<\/p>/);
  assert.match(four, /aria-expanded="true"/);
});

test("scope lines name each heading and follow its nesting", async () => {
  const renderer = await getRenderer();
  const html = renderer.render(
    [
      "# One",
      "intro",
      "## The `main` function & more",
      "nested",
      "## Three",
      "after",
      "# Four",
      "end",
    ].join("\n\n"),
    { resolveResource: (path) => path, imports: "collapsed" },
  );

  const one = sectionOuter(html, "one");
  assert.match(one, /style="--depth: 0"/);
  assert.match(one, /<a class="scope-line" href="#one"># One<\/a>/);
  const two = sectionOuter(one, "the-main-function-more");
  assert.match(two, /style="--depth: 1"/);
  assert.match(
    two,
    /<a class="scope-line" href="#the-main-function-more">## The main function &amp; more<\/a>/,
  );
  assert.doesNotMatch(two, /data-section="three"/);
  const three = sectionOuter(one, "three");
  assert.match(three, /style="--depth: 1"/);
  assert.match(three, /href="#three">## Three<\/a>/);
  const four = sectionOuter(html, "four");
  assert.match(four, /style="--depth: 0"/);
  assert.doesNotMatch(four, /href="#three"|href="#one"/);
});

/** The inner HTML of the Document or Code panel. */
function viewPanel(html: string, name: "document" | "code"): string {
  const marker = `<div class="view-panel" data-view-panel="${name}"`;
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, name);
  const from = html.indexOf(">", start);
  const next = html.indexOf('<div class="view-panel"', from);
  return html.slice(from + 1, next === -1 ? html.length : next);
}

test("the compiler program keeps bird and code blocks", () => {
  const source = [
    "# Title",
    "",
    "> main = do",
    ">   pure ()",
    ">",
    "> done = True",
    "",
    "A note.",
    "",
    "\\begin{code}",
    "  answer :: Int",
    "answer = 42",
    "\\end{code}",
    "",
    "\\begin{spec}",
    "specOnly = 0",
    "\\end{spec}",
    "",
    "```haskell",
    "fenceOnly = 1",
    "```",
    "",
    "```mermaid",
    "A --> B",
    "```",
  ].join("\n");
  assert.deepEqual(
    compilerProgram(source).map((line) => line.text),
    ["main = do", "  pure ()", "", "done = True", "", "  answer :: Int", "answer = 42"],
  );
});

test("prose between blocks becomes one blank line, and source lines stay", () => {
  const lines = compilerProgram("# T\n\n> a = 1\n\nNote.\n\n> b = 2\n");
  assert.deepEqual(
    lines.map((line) => [line.text, line.sourceLine]),
    [
      ["a = 1", 2],
      ["", undefined],
      ["b = 2", 6],
    ],
  );
});

test("a fence-only file uses its Haskell fences and skips spec", () => {
  const source = [
    "Intro",
    "",
    "\\begin{spec}",
    "specOnly = 0",
    "\\end{spec}",
    "",
    "```haskell",
    "main = pure ()",
    "",
    "answer = 1",
    "```",
    "",
    "```hs",
    "later = 2",
    "```",
  ].join("\n");
  assert.deepEqual(
    compilerProgram(source).map((line) => line.text),
    ["main = pure ()", "", "answer = 1", "", "later = 2"],
  );
});

test("a preprocessor directive stays and a heading does not", () => {
  const source = ["# Title", "", "#if defined(FOO)", "> value = 1", "#endif"].join("\n");
  assert.deepEqual(
    compilerProgram(source).map((line) => line.text),
    ["#if defined(FOO)", "value = 1", "#endif"],
  );
});

test("the code view highlights the program and hides commentary", async () => {
  const renderer = await getRenderer();
  const html = renderer.render(
    [
      "# Hi",
      "",
      "> main = pure ()",
      "",
      "A note.",
      "",
      "\\begin{spec}",
      "specOnly = 0",
      "\\end{spec}",
    ].join("\n"),
    { resolveResource: (path) => path, imports: "collapsed" },
  );
  const code = viewPanel(html, "code");
  assert.match(code, /<div class="code-block compiler-code"><pre class="shiki/);
  assert.match(code, /data-source-line="2"/);
  assert.match(code, /main/);
  assert.match(code, /pure/);
  assert.doesNotMatch(code, /specOnly/);
  assert.doesNotMatch(code, /A note/);
  assert.match(viewPanel(html, "document"), /A note/);
  assert.match(viewPanel(html, "document"), /specOnly/);
});

test("a prose-only file offers an empty code view", async () => {
  const renderer = await getRenderer();
  const html = renderer.render("Just prose.\n", {
    resolveResource: (path) => path,
    imports: "expanded",
  });
  assert.match(html, /data-view="code"/);
  assert.match(viewPanel(html, "code"), /This file has no program code/);
  assert.doesNotMatch(viewPanel(html, "code"), /class="shiki/);
});

test("a document with no headings has no table of contents", async () => {
  const renderer = await getRenderer();
  const html = renderer.render("Just prose.\n\n> x = 1\n", {
    resolveResource: (path) => path,
    imports: "expanded",
  });
  assert.doesNotMatch(html, /<nav class="toc"/);
  assert.doesNotMatch(html, /section-controls/);
});

test("rendering the same source again re-resolves images", async () => {
  const renderer = await getRenderer();
  const text = "# Hi\n\n> main :: IO ()\n\n![pic](img.png)";
  const first = renderer.render(text, {
    resolveResource: (path) => `first:${path}`,
    imports: "collapsed",
  });
  const second = renderer.render(text, {
    resolveResource: (path) => `second:${path}&q=1`,
    imports: "collapsed",
  });
  assert.match(first, /src="first:img.png"/);
  assert.match(second, /src="second:img.png&amp;q=1"/);
  assert.match(second, /<pre class="shiki/);
  assert.equal(
    second.replace('src="second:img.png&amp;q=1"', 'src="first:img.png"'),
    first,
  );
});
