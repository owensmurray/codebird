import assert from "node:assert/strict";
import { test } from "node:test";
import { identifierAt, identifierOccurrences } from "../occurrences";

const source = [
  "The renderReport function folds the text.",
  "",
  "> renderReport :: String -> String",
  "> renderReport text = text",
  "> renderReports = ()",
  "",
  "See `renderReport` above.",
].join("\n");

test("a cursor inside an identifier names that identifier", () => {
  const line = "> renderReport text = text";
  const start = line.indexOf("renderReport");
  assert.deepEqual(identifierAt(line, start), {
    text: "renderReport",
    start,
    end: start + "renderReport".length,
  });
  assert.deepEqual(identifierAt(line, start + 4), {
    text: "renderReport",
    start,
    end: start + "renderReport".length,
  });
});

test("a cursor resting just after an identifier still names it", () => {
  const line = "> renderReport";
  const end = line.length;
  assert.equal(identifierAt(line, end)?.text, "renderReport");
  assert.equal(identifierAt(line, end + 1), undefined);
});

test("a bird track and a dot are not symbols", () => {
  assert.equal(identifierAt("> renderReport", 0), undefined);
  const dotted = "foo.bar";
  const dot = dotted.indexOf(".");
  assert.equal(identifierAt(dotted, dot)?.text, "foo");
  assert.equal(identifierAt(dotted, dot + 1)?.text, "bar");
  assert.equal(identifierAt("", 0), undefined);
});

test("occurrences mark code and skip prose", () => {
  const hits = identifierOccurrences(source, "renderReport");
  assert.deepEqual(
    hits.map((hit) => hit.line),
    [2, 3],
  );
  assert.deepEqual(
    hits.map((hit) => source.split("\n")[hit.line]!.slice(hit.start, hit.end)),
    ["renderReport", "renderReport"],
  );
});

test("a shorter identifier does not mark a longer one", () => {
  const hits = identifierOccurrences(source, "text");
  assert.deepEqual(
    hits.map((hit) => hit.line),
    [3, 3],
  );
  const reports = identifierOccurrences("> map mapM", "map");
  assert.deepEqual(
    reports.map((hit) => hit.start),
    [2],
  );
});

test("primed names and magic hash are their own identifiers", () => {
  const line = "> foo foo' foo# bar";
  assert.equal(identifierAt(line, line.indexOf("foo'"))?.text, "foo'");
  assert.deepEqual(
    identifierOccurrences(line, "foo").map((hit) => hit.start),
    [2],
  );
  assert.equal(identifierOccurrences(line, "foo#").length, 1);
  assert.equal(identifierOccurrences(line, "foo'").length, 1);
});

test("matching is case sensitive and keeps Windows line breaks", () => {
  const text = "> Foo\r\n> foo Foo\r\n";
  assert.deepEqual(
    identifierOccurrences(text, "Foo").map((hit) => [hit.line, hit.start]),
    [
      [0, 2],
      [1, 6],
    ],
  );
  assert.deepEqual(
    identifierOccurrences(text, "foo").map((hit) => [hit.line, hit.start]),
    [[1, 2]],
  );
});

test("code, spec, and Haskell fences count, and other fences do not", () => {
  const text = [
    "renderReport is explained here.",
    "> renderReport = ()",
    "\\begin{code}",
    "renderReport",
    "\\end{code}",
    "\\begin{spec}",
    "renderReport",
    "\\end{spec}",
    "```haskell",
    "renderReport",
    "```",
    "```Haskell extra",
    "renderReport",
    "```",
    "```mermaid",
    "renderReport",
    "> renderReport",
    "```",
    "```python",
    "renderReport",
    "```",
    "See `renderReport`.",
  ].join("\n");
  assert.deepEqual(
    identifierOccurrences(text, "renderReport").map((hit) => hit.line),
    [1, 3, 6, 9, 12],
  );
});
