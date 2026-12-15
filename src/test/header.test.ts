import assert from "node:assert/strict";
import { test } from "node:test";
import { describeImports, describePreamble, findPreamble } from "../header";
import { getRenderer, type ImportsMode } from "../render";

test("a shared block splits the module header from the imports", () => {
  const lines = [
    "{-# LANGUAGE OverloadedStrings #-}",
    "module Main",
    "  ( main",
    "  ) where",
    "",
    "import Data.Text (Text)",
    "import qualified Data.Map as Map",
    "  ( fromList",
    "  )",
    "",
    "-- | Entry point.",
    "main :: IO ()",
  ];
  assert.deepEqual(findPreamble(lines), {
    headerEnd: 4,
    importEnd: 9,
    imports: 2,
    hasModule: true,
  });
});

test("leading pragmas stay with the header when only imports follow", () => {
  const lines = [
    "{-# LANGUAGE",
    "    LambdaCase #-}",
    "{- A comment",
    "   over two lines -}",
    "import Data.List",
    "x = 1",
  ];
  assert.deepEqual(findPreamble(lines), {
    headerEnd: 2,
    importEnd: 5,
    imports: 1,
    hasModule: false,
  });
});

test("a module on its own and imports on their own are each recognized", () => {
  assert.deepEqual(findPreamble(["module Main where", "main = pure ()"]), {
    headerEnd: 1,
    importEnd: 1,
    imports: 0,
    hasModule: true,
  });
  assert.deepEqual(findPreamble(["import Data.List", "import Data.Maybe"]), {
    headerEnd: 0,
    importEnd: 2,
    imports: 2,
    hasModule: false,
  });
});

test("blocks without a module line or imports have no preamble", () => {
  const empty = { headerEnd: 0, importEnd: 0, imports: 0, hasModule: false };
  assert.deepEqual(findPreamble(["{-# INLINE f #-}", "f = id"]), empty);
  assert.deepEqual(findPreamble(["main :: IO ()"]), empty);
});

test("summaries name the imports, and the whole preamble when folded", () => {
  assert.equal(describeImports(1), "1 import");
  assert.equal(
    describePreamble({
      headerEnd: 2,
      importEnd: 4,
      imports: 2,
      hasModule: true,
    }),
    "Module header and 2 imports",
  );
});

const source = [
  "> module Main where",
  "> import Data.List (sortOn)",
  ">",
  "> main :: IO ()",
  "> main = pure ()",
].join("\n");

/** The inner HTML of the Document or Code panel. */
function viewPanel(html: string, name: "document" | "code"): string {
  const marker = `<div class="view-panel" data-view-panel="${name}"`;
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, name);
  const from = html.indexOf(">", start);
  const next = html.indexOf('<div class="view-panel"', from);
  return html.slice(from + 1, next === -1 ? html.length : next);
}

async function render(text: string, imports: ImportsMode): Promise<string> {
  const renderer = await getRenderer();
  return renderer.render(text, { imports, resolveResource: (path) => path });
}

test("collapsed mode keeps the module header and folds the imports", async () => {
  const html = await render(source, "collapsed");
  assert.match(html, /data-line="0">[\s\S]*?>module</);
  assert.match(
    html,
    /<details class="collapsed-code" data-line="1"><summary>1 import<\/summary>/,
  );
  assert.match(
    html,
    /<\/details>\n<details class="collapsed-code" open data-line="3"><summary>2 lines of code<\/summary>/,
  );
  assert.match(html, /data-source-line="0"/);
  assert.match(html, /data-source-line="1"/);
  assert.match(html, /data-source-line="3"/);
  assert.match(html, /data-source-line="4"/);
  assert.doesNotMatch(viewPanel(html, "document"), /data-source-line="2"/);
});

test("a module block stays open and a separate import block folds", async () => {
  const html = await render(
    "> module Main where\n\nProse.\n\n> import Data.List\n> import Data.Maybe\n",
    "collapsed",
  );
  assert.match(
    html,
    /<details class="collapsed-code" open data-line="0"><summary>1 line of code<\/summary>/,
  );
  assert.equal(html.split("Prose")[0]!.match(/<details class="collapsed-code"/g)?.length, 1);
  assert.match(
    html,
    /<details class="collapsed-code" data-line="4"><summary>2 imports<\/summary>/,
  );
});

test("hidden mode drops the imports and expanded mode shows one block", async () => {
  const hidden = await render(source, "hidden");
  assert.match(hidden, /data-line="0">[\s\S]*?>module</);
  assert.doesNotMatch(viewPanel(hidden, "document"), /sortOn/);
  assert.match(viewPanel(hidden, "code"), /sortOn/);
  assert.doesNotMatch(hidden, /<details class="collapsed-code" data-line/);
  assert.match(hidden, /<details class="collapsed-code" open data-line="3">/);

  const expanded = await render(source, "expanded");
  assert.match(expanded, /<summary>5 lines of code<\/summary>/);
  assert.equal(expanded.match(/<details class="collapsed-code" open/g)?.length, 1);
  assert.equal(expanded.match(/<details class="collapsed-code"/g)?.length, 1);
  assert.equal(expanded.match(/class="code-block"/g)?.length, 1);
});

test("an expanded block is labeled with its line count", async () => {
  const html = await render('> s = "<tag>"\n> t = 1\n', "expanded");
  assert.match(
    html,
    /<details class="collapsed-code" open data-line="0"><summary>2 lines of code<\/summary>/,
  );
});

test("author comments override the setting for the next block only", async () => {
  const expand = await render(
    `<!-- codebird: expand -->\n\n${source}`,
    "collapsed",
  );
  assert.equal(expand.match(/<details class="collapsed-code" open/g)?.length, 1);
  assert.equal(expand.match(/<details class="collapsed-code"/g)?.length, 1);

  const collapse = await render(
    `<!-- codebird: collapse -->\n\n> f = 1\n> g = 2\n\n${source}`,
    "expanded",
  );
  assert.match(collapse, /<summary>2 lines of code<\/summary>/);
  assert.equal(collapse.match(/<details class="collapsed-code"/g)?.length, 2);
  assert.equal(collapse.match(/<details class="collapsed-code" open/g)?.length, 1);
});
