import assert from "node:assert/strict";
import { test } from "node:test";
import {
  headingSymbolName,
  markdownHeadings,
  type MarkdownHeading,
} from "../headings";

test("nested headings name the section that contains a line", () => {
  const lines = [
    "# Codebird",
    "",
    "intro",
    "",
    "## Export",
    "",
    "the browser on the machine",
    "",
    "## Agent skill",
    "",
    "skills/codebird-syntax/",
  ];
  const headings = markdownHeadings(lines.join("\n"));

  assert.equal(headings.length, 1);
  const top = headings[0]!;
  assert.equal(headingSymbolName(top.level, top.text), "# Codebird");
  assert.equal(top.line, 0);
  assert.equal(top.endLine, lines.length);
  assert.deepEqual(
    top.children.map((heading) => ({
      name: headingSymbolName(heading.level, heading.text),
      line: heading.line,
      endLine: heading.endLine,
    })),
    [
      { name: "## Export", line: 4, endLine: 8 },
      { name: "## Agent skill", line: 8, endLine: lines.length },
    ],
  );
});

test("a deeper heading stays inside its parent until the parent ends", () => {
  const headings = markdownHeadings(
    ["# A", "## B", "### C", "body", "## D", "# E"].join("\n"),
  );
  const top = headings[0]!;
  const next = headings[1]!;
  assert.equal(top.text, "A");
  assert.equal(top.endLine, next.line);
  assert.equal(top.children[0]!.text, "B");
  assert.equal(top.children[0]!.endLine, top.children[1]!.line);
  assert.equal(top.children[0]!.children[0]!.text, "C");
  assert.equal(top.children[0]!.children[0]!.endLine, top.children[1]!.line);
  assert.equal(top.children[1]!.text, "D");
  assert.equal(top.children[1]!.endLine, next.line);
  assert.equal(next.text, "E");
  assert.equal(next.children.length, 0);
});

test("a heading inside code is not a section", () => {
  const headings = markdownHeadings(
    [
      "# Real",
      "",
      "> # bird",
      "> x = 1",
      "",
      "\\begin{code}",
      "# latex",
      "\\end{code}",
      "",
      "\\begin{spec}",
      "# spec",
      "\\end{spec}",
      "",
      "```haskell",
      "# fenced",
      "```",
      "",
      "```mermaid",
      "flowchart",
      "# diagram",
      "```",
      "",
      "## After",
    ].join("\n"),
  );
  assert.deepEqual(
    flat(headings).map((heading) => heading.text),
    ["Real", "After"],
  );
});

test("closing hashes and a missing space follow CommonMark", () => {
  const headings = markdownHeadings(
    ["## Export ##", "#NoHeading", "   # Indented", "    # Code"].join("\n"),
  );
  assert.deepEqual(
    headings.map((heading) => heading.text),
    ["Export", "Indented"],
  );
  assert.deepEqual(
    headings.map((heading) => heading.level),
    [2, 1],
  );
});

test("a setext heading uses the paragraph above the underline", () => {
  const headings = markdownHeadings(
    ["Export", "details", "=======", "", "Agent skill", "", "---"].join("\n"),
  );
  assert.equal(headings.length, 1);
  assert.equal(headings[0]!.level, 1);
  assert.equal(headings[0]!.text, "Export details");
  assert.equal(headings[0]!.line, 0);
  assert.equal(headingSymbolName(1, headings[0]!.text), "# Export details");
});

test("a dash line after a blank line or a code block is not a heading", () => {
  const headings = markdownHeadings(
    ["Title", "", "---", "", "Caption", "> x = 1", "---"].join("\n"),
  );
  assert.deepEqual(headings, []);
});

function flat(headings: readonly MarkdownHeading[]): readonly MarkdownHeading[] {
  return headings.flatMap((heading) => [heading, ...flat(heading.children)]);
}
