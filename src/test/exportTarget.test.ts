import assert from "node:assert/strict";
import { test } from "node:test";
import { exportDocumentSource } from "../exportTarget";

const sourcePath = "/work/sample.lhs";
const otherPath = "/work/other.lhs";

const previewResource = {
  scheme: "webview-panel",
  path: "/webview-panel/webview-codebird.preview-6f1e4c2a-9b7d-4e18-a0c3-51d8e6b4f902",
};

const prefixedPreviewResource = {
  scheme: "webview-panel",
  path: "/webview-panel/webview-mainThreadWebview-codebird.preview-6f1e4c2a",
};

test("a source tab exports that literate file", () => {
  assert.deepEqual(
    exportDocumentSource({
      commandUri: { scheme: "file", path: sourcePath },
      activeTab: { kind: "text", path: sourcePath },
      activeTextPath: sourcePath,
    }),
    { kind: "command" },
  );
});

test("the rendered preview's title button exports the preview", () => {
  assert.deepEqual(
    exportDocumentSource({
      commandUri: previewResource,
      activeTab: { kind: "preview" },
      activeTextPath: otherPath,
    }),
    { kind: "preview" },
  );
});

test("a prefixed preview resource still exports the preview", () => {
  assert.deepEqual(
    exportDocumentSource({
      commandUri: prefixedPreviewResource,
      activeTab: { kind: "other" },
      activeTextPath: undefined,
    }),
    { kind: "preview" },
  );
});

test("the command palette on a rendered preview exports the preview", () => {
  assert.deepEqual(
    exportDocumentSource({
      commandUri: undefined,
      activeTab: { kind: "preview" },
      activeTextPath: undefined,
    }),
    { kind: "preview" },
  );
});

test("a rendered custom editor exports that document", () => {
  assert.deepEqual(
    exportDocumentSource({
      commandUri: undefined,
      activeTab: { kind: "rendered", path: sourcePath },
      activeTextPath: undefined,
    }),
    { kind: "tab" },
  );
});

test("an unrelated webview does not export another literate file", () => {
  assert.equal(
    exportDocumentSource({
      commandUri: {
        scheme: "webview-panel",
        path: "/webview-panel/webview-markdown.preview-abc",
      },
      activeTab: { kind: "other" },
      activeTextPath: undefined,
    }),
    undefined,
  );
});
