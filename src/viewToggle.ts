/** The status-bar action for one literate file. */
export type ViewToggleTarget = {
  readonly action: "rendered" | "source";
  readonly uri: string;
};

/** The active tab in the active editor group. */
export type ViewToggleTab =
  | { readonly kind: "text"; readonly uri: string }
  | { readonly kind: "rendered"; readonly uri: string }
  | { readonly kind: "preview"; readonly uri: string }
  | { readonly kind: "other" };

/**
 * The text editor that currently has focus. `none` means focus is in
 * the status bar, the chat, or a webview.
 */
export type ViewToggleFocus =
  | { readonly kind: "literate"; readonly uri: string }
  | { readonly kind: "other" }
  | { readonly kind: "none" };

/**
 * Pick the status-bar action.
 *
 * The active tab wins. A click on the status bar takes focus out of
 * the text editor before the click is delivered. That must not switch
 * the label from Rendered to Source, and must not hide the button,
 * while the literate file is still the active tab. Either change moves
 * the button out from under the pointer.
 */
export function viewToggleTarget(state: {
  readonly activeTab: ViewToggleTab;
  readonly focus: ViewToggleFocus;
  readonly visibleTextUri: string | undefined;
  readonly visiblePreviewUri: string | undefined;
}): ViewToggleTarget | undefined {
  const activeTab = state.activeTab;
  if (activeTab.kind === "text") {
    return { action: "rendered", uri: activeTab.uri };
  }
  if (activeTab.kind === "rendered" || activeTab.kind === "preview") {
    return { action: "source", uri: activeTab.uri };
  }

  const focus = state.focus;
  if (focus.kind === "literate") {
    return { action: "rendered", uri: focus.uri };
  }
  if (focus.kind === "other") {
    return undefined;
  }
  if (state.visibleTextUri !== undefined) {
    return { action: "rendered", uri: state.visibleTextUri };
  }
  if (state.visiblePreviewUri !== undefined) {
    return { action: "source", uri: state.visiblePreviewUri };
  }
  return undefined;
}
