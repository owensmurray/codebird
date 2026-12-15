import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  isPreviewTabArgument,
  isPreviewViewType,
  previewViewType,
  viewsToRefresh,
  type RefreshArgument,
  type RefreshView,
} from "../refreshTarget";

const previewArgument: RefreshArgument = {
  scheme: "webview-panel",
  path: "/webview-panel/webview-codebird.preview-6f1e4c2a-9b7d-4e18-a0c3-51d8e6b4f902",
  documentKey:
    "webview-panel:/webview-panel/webview-codebird.preview-6f1e4c2a-9b7d-4e18-a0c3-51d8e6b4f902",
};

const renderedArgument: RefreshArgument = {
  scheme: "file",
  path: "/work/sample.lhs",
  documentKey: "file:///work/sample.lhs",
};

const otherWebview: RefreshArgument = {
  scheme: "webview-panel",
  path: "/webview-panel/webview-mainThreadWebview-markdown.preview-abc",
  documentKey: "webview-panel:/webview-panel/webview-mainThreadWebview-markdown.preview-abc",
};

const views: readonly RefreshView[] = [
  { kind: "preview", documentKey: "file:///work/sample.lhs", active: true },
  { kind: "preview", documentKey: "file:///work/notes.lhs", active: false },
  { kind: "rendered", documentKey: "file:///work/sample.lhs", active: false },
  { kind: "rendered", documentKey: "file:///work/other.lhs", active: true },
];

test("a preview tab resource names the preview view type", () => {
  assert.equal(previewViewType, "codebird.preview");
  assert.equal(isPreviewTabArgument(previewArgument), true);
  assert.equal(isPreviewTabArgument(renderedArgument), false);
  assert.equal(isPreviewTabArgument(otherWebview), false);
  assert.equal(
    isPreviewTabArgument({
      scheme: "webview-panel",
      path: "/webview-panel/webview-mainThreadWebview-codebird.preview-abc",
      documentKey:
        "webview-panel:/webview-panel/webview-mainThreadWebview-codebird.preview-abc",
    }),
    true,
  );
});

test("a preview tab reports either view type spelling", () => {
  assert.equal(isPreviewViewType("codebird.preview"), true);
  assert.equal(isPreviewViewType("mainThreadWebview-codebird.preview"), true);
  assert.equal(isPreviewViewType("mainThreadWebview-markdown.preview"), false);
  assert.equal(isPreviewViewType("codebird.renderedView"), false);
});

test("refreshing a preview tab redraws every open preview", () => {
  assert.deepEqual(viewsToRefresh(previewArgument, views), [
    views[0],
    views[1],
  ]);
});

test("refreshing a rendered tab redraws that document only", () => {
  assert.deepEqual(viewsToRefresh(renderedArgument, views), [views[2]]);
});

test("another webview tab is left alone", () => {
  assert.deepEqual(viewsToRefresh(otherWebview, views), []);
});

test("the command palette redraws the active view", () => {
  assert.deepEqual(viewsToRefresh(undefined, views), [views[0], views[3]]);
});

interface MenuEntry {
  readonly command: string;
  readonly when?: string;
}

function menuEntries(section: string): readonly MenuEntry[] {
  const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"));
  if (typeof manifest !== "object" || manifest === null) {
    return [];
  }
  const contributes: unknown = Reflect.get(manifest, "contributes");
  if (typeof contributes !== "object" || contributes === null) {
    return [];
  }
  const menus: unknown = Reflect.get(contributes, "menus");
  if (typeof menus !== "object" || menus === null) {
    return [];
  }
  const entries: unknown = Reflect.get(menus, section);
  if (!Array.isArray(entries)) {
    return [];
  }
  return entries.filter(
    (entry: unknown): entry is MenuEntry =>
      typeof entry === "object" &&
      entry !== null &&
      typeof Reflect.get(entry, "command") === "string",
  );
}

test("the tab context menu offers Force Refresh on a preview tab", () => {
  const entry = menuEntries("editor/title/context").find(
    (item) => item.command === "codebird.forceRefresh",
  );
  assert.ok(entry !== undefined);
  const when = entry.when ?? "";
  assert.match(when, /resourceScheme == webview-panel/);
  assert.match(when, /\\\/webview-codebird\\.preview-/);
  assert.match(when, /activeCustomEditorId == codebird\.renderedView/);
  assert.match(when, /resourceExtname == \.lhs/);
});
