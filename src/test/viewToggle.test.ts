import assert from "node:assert/strict";
import { test } from "node:test";
import { viewToggleTarget } from "../viewToggle";

const source = "file:///doc.lhs";
const otherSource = "file:///other.lhs";

test("a focused source file offers the rendered view", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "text", uri: source },
      focus: { kind: "literate", uri: source },
      visibleTextUri: source,
      visiblePreviewUri: undefined,
    }),
    { action: "rendered", uri: source },
  );
});

test("losing text focus does not relabel a current source tab", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "text", uri: source },
      focus: { kind: "none" },
      visibleTextUri: source,
      visiblePreviewUri: source,
    }),
    { action: "rendered", uri: source },
  );
});

test("another focused editor does not relabel a current source tab", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "text", uri: source },
      focus: { kind: "other" },
      visibleTextUri: source,
      visiblePreviewUri: source,
    }),
    { action: "rendered", uri: source },
  );
});

test("the rendered tab offers the source", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "preview", uri: source },
      focus: { kind: "none" },
      visibleTextUri: source,
      visiblePreviewUri: source,
    }),
    { action: "source", uri: source },
  );
});

test("chat keeps the literate text editor's rendered action", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "other" },
      focus: { kind: "literate", uri: source },
      visibleTextUri: source,
      visiblePreviewUri: undefined,
    }),
    { action: "rendered", uri: source },
  );
});

test("a non-literate file hides the button", () => {
  assert.equal(
    viewToggleTarget({
      activeTab: { kind: "other" },
      focus: { kind: "other" },
      visibleTextUri: source,
      visiblePreviewUri: undefined,
    }),
    undefined,
  );
});

test("with no text focus, an open source tab beats a background preview", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "other" },
      focus: { kind: "none" },
      visibleTextUri: source,
      visiblePreviewUri: otherSource,
    }),
    { action: "rendered", uri: source },
  );
});

test("a preview is the fallback when no source tab is open", () => {
  assert.deepEqual(
    viewToggleTarget({
      activeTab: { kind: "other" },
      focus: { kind: "none" },
      visibleTextUri: undefined,
      visiblePreviewUri: source,
    }),
    { action: "source", uri: source },
  );
});
