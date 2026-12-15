export const previewViewType = "codebird.preview";

/**
 * `TabInputWebview.viewType` is the extension view type with this
 * prefix. `activeWebviewPanelId` and `WebviewPanel.viewType` omit it.
 */
const previewTabViewTypePrefix = "mainThreadWebview-";

/** True for this extension's rendered preview tab, in either spelling. */
export function isPreviewViewType(viewType: string): boolean {
  return (
    viewType === previewViewType ||
    viewType === `${previewTabViewTypePrefix}${previewViewType}`
  );
}

export type ViewKind = "preview" | "rendered";

export interface RefreshView {
  readonly kind: ViewKind;
  readonly documentKey: string;
  readonly active: boolean;
}

/**
 * The resource passed from the editor tab context menu.
 * `documentKey` is the URI identity of a rendered custom editor.
 */
export interface RefreshArgument {
  readonly scheme: string;
  readonly path: string;
  readonly documentKey: string;
}

/**
 * VS Code names a webview tab `webview-<viewType>-<id>`. The id is not
 * available on `WebviewPanel`, so the path can only tell us the view type.
 * That view type is sometimes prefixed with `mainThreadWebview-`.
 * `package.json` matches the unprefixed fragment in `editor/title/context`.
 */
export function isPreviewTabArgument(argument: RefreshArgument): boolean {
  if (argument.scheme !== "webview-panel") {
    return false;
  }
  const path = argument.path;
  return (
    path.includes(`/webview-${previewViewType}-`) ||
    path.includes(`/webview-${previewTabViewTypePrefix}${previewViewType}-`)
  );
}

/**
 * Choose which open views a Force Refresh command redraws.
 *
 * A preview tab's resource does not identify which panel was clicked, so
 * every open preview is redrawn. A rendered custom editor's resource is
 * the document, so only that document's rendered tabs are redrawn. The
 * command palette passes no resource, and then the active view is redrawn.
 */
export function viewsToRefresh(
  argument: RefreshArgument | undefined,
  views: readonly RefreshView[],
): readonly RefreshView[] {
  if (argument === undefined) {
    return views.filter((view) => view.active);
  }
  if (isPreviewTabArgument(argument)) {
    return views.filter((view) => view.kind === "preview");
  }
  if (argument.scheme === "webview-panel") {
    return [];
  }
  return views.filter(
    (view) =>
      view.kind === "rendered" && view.documentKey === argument.documentKey,
  );
}
