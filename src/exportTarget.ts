import { isPreviewTabArgument } from "./refreshTarget";

/** Which open document an Export HTML command should read. */
export type ExportDocumentSource =
  | { readonly kind: "command" }
  | { readonly kind: "tab" }
  | { readonly kind: "textEditor" }
  | { readonly kind: "preview" };

export interface ExportUriRef {
  readonly scheme: string;
  readonly path: string;
}

/** The active tab, already classified by view type. */
export type ExportTabRef =
  | { readonly kind: "text"; readonly path: string }
  | { readonly kind: "rendered"; readonly path: string }
  | { readonly kind: "preview" }
  | { readonly kind: "other" };

/**
 * Choose which open document Export HTML writes.
 *
 * The editor title of a rendered preview passes a webview resource,
 * not the `.lhs` file. That file is the preview that was showing.
 * The command palette passes no resource, so the active tab decides.
 * A webview resource must not fall through to some other text editor.
 */
export function exportDocumentSource(input: {
  readonly commandUri: ExportUriRef | undefined;
  readonly activeTab: ExportTabRef;
  readonly activeTextPath: string | undefined;
}): ExportDocumentSource | undefined {
  const commandUri = input.commandUri;
  if (commandUri !== undefined && isLhsPath(commandUri.path)) {
    return { kind: "command" };
  }
  if (
    commandUri !== undefined &&
    isPreviewTabArgument({
      scheme: commandUri.scheme,
      path: commandUri.path,
      documentKey: commandUri.path,
    })
  ) {
    return { kind: "preview" };
  }
  if (input.activeTab.kind === "preview") {
    return { kind: "preview" };
  }
  if (input.activeTab.kind === "rendered" && isLhsPath(input.activeTab.path)) {
    return { kind: "tab" };
  }
  if (input.activeTextPath !== undefined && isLhsPath(input.activeTextPath)) {
    return { kind: "textEditor" };
  }
  if (input.activeTab.kind === "text" && isLhsPath(input.activeTab.path)) {
    return { kind: "tab" };
  }
  return undefined;
}

function isLhsPath(path: string): boolean {
  return path.toLowerCase().endsWith(".lhs");
}
