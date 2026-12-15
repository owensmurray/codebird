import * as path from "node:path";
import * as vscode from "vscode";
import { exportDocument } from "./export";
import { registerHeadingSymbols } from "./headingSymbols";
import { isPreviewViewType, previewViewType } from "./refreshTarget";
import { ScrollLock, scrollEchoQuietMs } from "./scrollSync";
import { registerSymbolOccurrences } from "./symbolOccurrences";
import { forceRefresh, RenderedView } from "./view";
import {
  viewToggleTarget,
  type ViewToggleFocus,
  type ViewToggleTab,
} from "./viewToggle";

const renderedViewType = "codebird.renderedView";

export function activate(context: vscode.ExtensionContext): void {
  const previews = new PreviewManager(context.extensionUri);
  previewManager = previews;
  const viewButton = new ViewToggleButton();
  void replaceCustomRenderedTabs(previews);

  context.subscriptions.push(
    previews,
    viewButton,
    vscode.window.registerCustomEditorProvider(
      renderedViewType,
      new RenderedEditorProvider(context.extensionUri),
      {
        supportsMultipleEditorsPerDocument: true,
        webviewOptions: { retainContextWhenHidden: true },
      },
    ),
    vscode.commands.registerCommand("codebird.showRendered", showRendered),
    vscode.commands.registerCommand("codebird.showSource", (uri?: vscode.Uri) =>
      showSource(uri),
    ),
    vscode.commands.registerCommand(
      "codebird.openPreviewToSide",
      async (uri?: vscode.Uri) => {
        const target = uri ?? vscode.window.activeTextEditor?.document.uri;
        if (target !== undefined) {
          await previews.open(target);
        }
      },
    ),
    vscode.commands.registerCommand("codebird.exportHtml", (uri?: vscode.Uri) =>
      exportDocument(context.extensionUri, previews, uri),
    ),
    vscode.commands.registerCommand("codebird.forceRefresh", (...args: unknown[]) => {
      forceRefresh(uriFrom(args));
    }),
    registerSymbolOccurrences(),
    registerHeadingSymbols(),
  );
}

export function deactivate(): void {}

/**
 * One status-bar button for the active literate file. The editor title
 * actions collapse into an overflow menu, so this button stays visible.
 *
 * The active tab is often the chat, while the status bar still describes
 * the text editor. Follow that editor. A high priority keeps the entry
 * in the open space left of the line number; priority 100 sits with the
 * language mode and gets dropped when that side of the bar is full.
 *
 * The label follows the active tab, not text focus. Clicking this button
 * blurs the editor before the click arrives. Rewriting the label then
 * shifts the entry, and the pointer misses it.
 */
class ViewToggleButton implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];
  private applied:
    | { readonly action: "rendered" | "source"; readonly uri: string }
    | "hidden"
    | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      "codebird.viewToggle",
      vscode.StatusBarAlignment.Right,
      1000,
    );
    this.item.name = "Codebird View";
    this.disposables.push(
      this.item,
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
      vscode.window.tabGroups.onDidChangeTabs(() => this.update()),
    );
    this.update();
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  private update(): void {
    const choice = this.choice();
    if (choice === undefined) {
      if (this.applied !== "hidden") {
        this.item.hide();
        this.applied = "hidden";
      }
      return;
    }
    const key = choice.uri?.toString() ?? "";
    if (
      typeof this.applied === "object" &&
      this.applied.action === choice.action &&
      this.applied.uri === key
    ) {
      return;
    }
    if (choice.action === "rendered") {
      if (choice.uri === undefined) {
        return;
      }
      this.item.command = {
        command: "codebird.showRendered",
        title: "Show Rendered View",
        arguments: [choice.uri],
      };
      this.item.text = "$(open-preview) Rendered";
      this.item.tooltip = "Show Rendered View";
    } else {
      this.item.command =
        choice.uri === undefined
          ? "codebird.showSource"
          : {
              command: "codebird.showSource",
              title: "Show Source",
              arguments: [choice.uri],
            };
      this.item.text = "$(go-to-file) Source";
      this.item.tooltip = "Show Source";
    }
    this.applied = { action: choice.action, uri: key };
    this.item.show();
  }

  private choice():
    | {
        readonly action: "rendered" | "source";
        readonly uri: vscode.Uri | undefined;
      }
    | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (
      input instanceof vscode.TabInputCustom &&
      input.viewType === renderedViewType
    ) {
      return { action: "source", uri: input.uri };
    }
    if (isPreviewTab(input)) {
      return { action: "source", uri: previewManager?.activePreviewUri() };
    }

    const uris = new Map<string, vscode.Uri>();
    const remember = (uri: vscode.Uri | undefined): string | undefined => {
      if (uri === undefined) {
        return undefined;
      }
      const key = uri.toString();
      uris.set(key, uri);
      return key;
    };

    const activeTab = this.activeTab(remember);
    const focus = this.focus(remember);
    const visibleTextUri = remember(this.visibleTextUri());
    const visiblePreviewUri = remember(this.visiblePreviewUri());
    const target = viewToggleTarget({
      activeTab,
      focus,
      visibleTextUri,
      visiblePreviewUri,
    });
    if (target === undefined) {
      return undefined;
    }
    const uri = uris.get(target.uri);
    if (uri === undefined) {
      return undefined;
    }
    return { action: target.action, uri };
  }

  private activeTab(
    remember: (uri: vscode.Uri | undefined) => string | undefined,
  ): ViewToggleTab {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (input instanceof vscode.TabInputText && isLiterateHaskell(input.uri)) {
      const key = remember(input.uri);
      if (key !== undefined) {
        return { kind: "text", uri: key };
      }
    }
    return { kind: "other" };
  }

  private focus(
    remember: (uri: vscode.Uri | undefined) => string | undefined,
  ): ViewToggleFocus {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined) {
      return { kind: "none" };
    }
    if (isLiterateHaskell(editor.document.uri)) {
      const key = remember(editor.document.uri);
      if (key !== undefined) {
        return { kind: "literate", uri: key };
      }
    }
    return { kind: "other" };
  }

  private visibleTextUri(): vscode.Uri | undefined {
    return firstTabUri((input) =>
      input instanceof vscode.TabInputText && isLiterateHaskell(input.uri)
        ? input.uri
        : undefined,
    );
  }

  private visiblePreviewUri(): vscode.Uri | undefined {
    return firstTabUri((input) => {
      if (
        input instanceof vscode.TabInputCustom &&
        input.viewType === renderedViewType
      ) {
        return input.uri;
      }
      if (isPreviewTab(input)) {
        return previewManager?.activePreviewUri();
      }
      return undefined;
    });
  }
}

/** Active tab in the active group, otherwise the active tab of any group. */
function firstTabUri(
  uriOf: (input: unknown) => vscode.Uri | undefined,
): vscode.Uri | undefined {
  const active = uriOf(vscode.window.tabGroups.activeTabGroup.activeTab?.input);
  if (active !== undefined) {
    return active;
  }
  for (const group of vscode.window.tabGroups.all) {
    const uri = uriOf(group.activeTab?.input);
    if (uri !== undefined) {
      return uri;
    }
  }
  return undefined;
}

function isLiterateHaskell(uri: vscode.Uri): boolean {
  return uri.path.toLowerCase().endsWith(".lhs");
}

/** The file URI from a menu invocation, if one was passed. */
function uriFrom(args: readonly unknown[]): vscode.Uri | undefined {
  for (const arg of args) {
    if (arg instanceof vscode.Uri) {
      return arg;
    }
  }
  return undefined;
}

function isRenderedTab(input: unknown): boolean {
  return (
    input instanceof vscode.TabInputCustom &&
    input.viewType === renderedViewType
  );
}

function isPreviewTab(input: unknown): boolean {
  return (
    input instanceof vscode.TabInputWebview &&
    isPreviewViewType(input.viewType)
  );
}

/**
 * The rendered view of a literate file, opened in its own tab.
 * The title marks the tab so it stays distinct from the source.
 */
class RenderedEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
  ): void {
    const applyTitle = (): void => {
      panel.title = previewTitle(document.uri);
    };
    applyTitle();
    const view = new RenderedView(
      document,
      panel,
      (line) => void showSource(document.uri, line),
      this.extensionUri,
      "rendered",
    );
    const titleUpdates = panel.onDidChangeViewState(applyTitle);
    panel.onDidDispose(() => {
      titleUpdates.dispose();
      view.dispose();
    });
  }
}

/** Side-by-side previews, at most one per document. */
let previewManager: PreviewManager | undefined;

class PreviewManager implements vscode.Disposable {
  private readonly previews = new Map<
    string,
    {
      readonly uri: vscode.Uri;
      readonly panel: vscode.WebviewPanel;
      readonly view: RenderedView;
    }
  >();
  private readonly scrollLocks = new Map<string, ScrollLock>();
  private readonly disposables: vscode.Disposable[] = [];
  private focusedPreview: vscode.Uri | undefined;

  /**
   * The literate file of the preview the user is looking at.
   * A title-bar click blurs the webview before the command runs, so a
   * panel that is no longer active still counts when it was last focused.
   */
  activePreviewUri(): vscode.Uri | undefined {
    for (const preview of this.previews.values()) {
      if (preview.panel.active) {
        return preview.uri;
      }
    }
    return this.focusedPreview;
  }

  constructor(private readonly extensionUri: vscode.Uri) {
    this.disposables.push(
      vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
        const key = event.textEditor.document.uri.toString();
        const preview = this.previews.get(key);
        const range = event.visibleRanges[0];
        if (preview === undefined || range === undefined) {
          return;
        }
        const line = this.scrollLockFor(key).noteEditorScroll(
          editorScrollId(event.textEditor),
          range.start.line,
        );
        if (line !== undefined) {
          preview.view.scrollToLine(line);
        }
      }),
    );
  }

  async open(
    uri: vscode.Uri,
    placement: {
      readonly viewColumn: vscode.ViewColumn;
      readonly preserveFocus: boolean;
      /** Move an existing panel here. Omit to leave it where it is. */
      readonly moveExistingTo?: vscode.ViewColumn;
    } = {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: true,
      moveExistingTo: vscode.ViewColumn.Beside,
    },
  ): Promise<void> {
    const key = uri.toString();
    const existing = this.previews.get(key);
    if (existing !== undefined) {
      existing.panel.title = previewTitle(uri);
      existing.panel.reveal(
        placement.moveExistingTo ?? existing.panel.viewColumn,
        placement.preserveFocus,
      );
      this.rememberPreview(uri, existing.panel, placement.preserveFocus);
      return;
    }

    const document = await vscode.workspace.openTextDocument(uri);
    const panel = vscode.window.createWebviewPanel(
      previewViewType,
      previewTitle(uri),
      {
        viewColumn: placement.viewColumn,
        preserveFocus: placement.preserveFocus,
      },
      { retainContextWhenHidden: true },
    );
    const view = new RenderedView(
      document,
      panel,
      (line) => void revealInSource(document, line),
      this.extensionUri,
      "preview",
      (line) => this.scrollSource(document, line),
    );
    this.previews.set(key, { uri, panel, view });
    panel.onDidChangeViewState(() => {
      if (panel.active) {
        this.focusedPreview = uri;
      }
    });
    this.rememberPreview(uri, panel, placement.preserveFocus);
    panel.onDidDispose(() => {
      view.dispose();
      this.scrollLocks.get(key)?.dispose();
      this.scrollLocks.delete(key);
      this.previews.delete(key);
      if (this.focusedPreview?.toString() === key) {
        this.focusedPreview = undefined;
      }
    });
  }

  /**
   * Remember `uri` when this open asks for focus, or when the panel
   * already has it. The view-state event can fire before the listener
   * exists, and a later title-bar click clears `panel.active`.
   */
  private rememberPreview(
    uri: vscode.Uri,
    panel: vscode.WebviewPanel,
    preserveFocus: boolean,
  ): void {
    if (!preserveFocus || panel.active) {
      this.focusedPreview = uri;
    }
  }

  /**
   * Put `line` at the top of each visible source editor.
   * A hidden editor is left alone so focusing the preview does not
   * open the source. The scroll lock drops the visible-range report
   * this reveal produces, which would otherwise scroll the preview.
   */
  private scrollSource(document: vscode.TextDocument, line: number): void {
    const key = document.uri.toString();
    const editors = vscode.window.visibleTextEditors.filter(
      (editor) => editor.document.uri.toString() === key,
    );
    if (editors.length === 0) {
      return;
    }
    const last = Math.max(0, document.lineCount - 1);
    const clamped = Math.min(line, last);
    const position = new vscode.Position(clamped, 0);
    const destination = new vscode.Range(position, position);
    const moved = editors.some(
      (editor) => editor.visibleRanges[0]?.start.line !== clamped,
    );
    if (!moved) {
      return;
    }
    this.scrollLockFor(key).notePreviewScroll(clamped);
    for (const editor of editors) {
      if (editor.visibleRanges[0]?.start.line === clamped) {
        continue;
      }
      editor.revealRange(destination, vscode.TextEditorRevealType.AtTop);
    }
  }

  private scrollLockFor(key: string): ScrollLock {
    const existing = this.scrollLocks.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const lock = new ScrollLock(scrollEchoQuietMs, (line) => {
      this.previews.get(key)?.view.scrollToLine(line);
    });
    this.scrollLocks.set(key, lock);
    return lock;
  }

  dispose(): void {
    for (const { panel } of [...this.previews.values()]) {
      panel.dispose();
    }
    for (const lock of this.scrollLocks.values()) {
      lock.dispose();
    }
    this.scrollLocks.clear();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }
}

/** Distinguishes split editors of one document inside that document's lock. */
function editorScrollId(editor: vscode.TextEditor): string {
  return String(editor.viewColumn ?? -1);
}

/** Tab label for a rendered view, distinct from the source tab. */
function previewTitle(uri: vscode.Uri): string {
  return `(P) ${path.basename(uri.fsPath)}`;
}

/**
 * Open the rendered view in its own preview tab. The tab title is
 * `(P)` plus the file name. A custom editor tab cannot take that
 * title, so an existing one for this file is closed. The source tab
 * stays open.
 *
 * The editor tab menu passes the clicked file's URI, then the editor
 * group context. The command palette passes neither.
 */
async function showRendered(...args: unknown[]): Promise<void> {
  const manager = previewManager;
  if (manager === undefined) {
    return;
  }
  const target =
    uriFrom(args) ??
    vscode.window.activeTextEditor?.document.uri ??
    manager.activePreviewUri();
  if (target === undefined) {
    return;
  }
  const textTab = textTabFor(target);
  const column =
    textTab?.group.viewColumn ??
    vscode.window.activeTextEditor?.viewColumn ??
    vscode.ViewColumn.Active;
  if (textTab !== undefined) {
    await keepTab(textTab);
  }
  await closeCustomRenderedTabs(target);
  await manager.open(target, {
    viewColumn: column,
    preserveFocus: false,
  });
}

/**
 * The custom editor's tab label stays the file name. Replace those
 * tabs with a preview panel, whose title can start with `(P)`.
 */
async function replaceCustomRenderedTabs(
  manager: PreviewManager,
): Promise<void> {
  const open = new Map<string, { uri: vscode.Uri; column: vscode.ViewColumn }>();
  for (const tab of customRenderedTabs()) {
    const input = tab.input;
    if (input instanceof vscode.TabInputCustom) {
      open.set(input.uri.toString(), {
        uri: input.uri,
        column: tab.group.viewColumn,
      });
    }
  }
  for (const { uri, column } of open.values()) {
    await manager.open(uri, { viewColumn: column, preserveFocus: true });
    await closeCustomRenderedTabs(uri);
  }
}

async function closeCustomRenderedTabs(uri: vscode.Uri): Promise<void> {
  const key = uri.toString();
  const tabs = customRenderedTabs().filter((tab) => {
    const input = tab.input;
    return (
      input instanceof vscode.TabInputCustom && input.uri.toString() === key
    );
  });
  if (tabs.length > 0) {
    await vscode.window.tabGroups.close(tabs, true);
  }
}

function customRenderedTabs(): readonly vscode.Tab[] {
  return vscode.window.tabGroups.all.flatMap((group) =>
    group.tabs.filter((tab) => isRenderedTab(tab.input)),
  );
}

/**
 * Open the source in its own tab. An existing source tab is focused.
 * The rendered tab stays open. `line` places the cursor when it is given.
 */
async function showSource(uri?: vscode.Uri, line?: number): Promise<void> {
  const renderedTab = renderedTabFor(uri);
  const target =
    uri ?? tabUri(renderedTab) ?? previewManager?.activePreviewUri();
  if (target === undefined) {
    return;
  }
  const textTab = textTabFor(target);
  const column = textTab?.group.viewColumn ?? renderedTab?.group.viewColumn;
  const renderedColumn = renderedTab?.group.viewColumn;
  if (textTab === undefined && renderedTab !== undefined) {
    await keepTab(renderedTab);
  }
  await openSource(target, column, line, false);
  if (renderedColumn !== undefined && renderedTabFor(target) === undefined) {
    await focusRendered(target, renderedColumn);
    await openSource(target, column, line, false);
  }
}

/**
 * Keep `tab` from being replaced. Opening another editor in a group
 * drops the active preview tab, so a preview tab has to be kept first.
 */
async function keepTab(tab: vscode.Tab): Promise<void> {
  if (!tab.isPreview) {
    return;
  }
  const input = tab.input;
  if (input instanceof vscode.TabInputText) {
    await openSource(input.uri, tab.group.viewColumn, undefined, false);
    return;
  }
  if (
    input instanceof vscode.TabInputCustom &&
    input.viewType === renderedViewType
  ) {
    const column = tab.group.viewColumn;
    await focusRendered(input.uri, column);
    const current = renderedTabFor(input.uri);
    if (current?.isPreview === true) {
      await vscode.commands.executeCommand("workbench.action.keepEditor");
    }
  }
}

/** Focus the rendered view, opening it in `column` when it is absent. */
async function focusRendered(
  uri: vscode.Uri,
  column: vscode.ViewColumn | undefined,
): Promise<void> {
  await vscode.commands.executeCommand(
    "vscode.openWith",
    uri,
    renderedViewType,
    { viewColumn: column, preview: false },
  );
}

/**
 * Focus the source tab. `preserveFocus` leaves the keyboard in the
 * other editor, which is used when restoring a source tab that an
 * open just closed.
 */
async function openSource(
  uri: vscode.Uri,
  column: vscode.ViewColumn | undefined,
  line: number | undefined,
  preserveFocus: boolean,
): Promise<void> {
  const position = new vscode.Position(line ?? 0, 0);
  const selection =
    line === undefined ? undefined : new vscode.Range(position, position);
  const editor = await vscode.window.showTextDocument(uri, {
    viewColumn: column,
    preview: false,
    preserveFocus,
    selection,
  });
  if (selection !== undefined) {
    editor.revealRange(selection, vscode.TextEditorRevealType.AtTop);
  }
}

/** Show the source next to a side preview, with the cursor on `line`. */
async function revealInSource(
  document: vscode.TextDocument,
  line: number,
): Promise<void> {
  const existing = textTabFor(document.uri);
  await openSource(
    document.uri,
    existing?.group.viewColumn ?? vscode.ViewColumn.Beside,
    line,
    false,
  );
}

function textTabFor(uri: vscode.Uri): vscode.Tab | undefined {
  return findTab(
    (input) =>
      input instanceof vscode.TabInputText &&
      input.uri.toString() === uri.toString(),
  );
}

function renderedTabFor(uri: vscode.Uri | undefined): vscode.Tab | undefined {
  return findTab(
    (input) =>
      isRenderedTab(input) &&
      (uri === undefined ||
        (input instanceof vscode.TabInputCustom &&
          input.uri.toString() === uri.toString())),
  );
}

function tabUri(tab: vscode.Tab | undefined): vscode.Uri | undefined {
  const input = tab?.input;
  if (input instanceof vscode.TabInputCustom) {
    return input.uri;
  }
  return undefined;
}

/**
 * Prefer a matching tab in the active group, then any matching tab.
 * `column` limits the search to that group.
 */
function findTab(
  matches: (input: unknown) => boolean,
  column?: vscode.ViewColumn,
): vscode.Tab | undefined {
  const activeGroup = vscode.window.tabGroups.activeTabGroup;
  const active = activeGroup.activeTab;
  if (
    active !== undefined &&
    matches(active.input) &&
    (column === undefined || activeGroup.viewColumn === column)
  ) {
    return active;
  }
  for (const group of vscode.window.tabGroups.all) {
    if (column !== undefined && group.viewColumn !== column) {
      continue;
    }
    const tab = group.tabs.find((candidate) => matches(candidate.input));
    if (tab !== undefined) {
      return tab;
    }
  }
  return undefined;
}
