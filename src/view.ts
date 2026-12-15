import * as vscode from "vscode";
import {
  viewsToRefresh,
  type RefreshArgument,
  type RefreshView,
  type ViewKind,
} from "./refreshTarget";
import { getRenderer, type ImportsMode } from "./render";
import { webviewHtml } from "./webviewHtml";

type IncomingMessage =
  | { type: "ready" }
  | { type: "reveal"; line: number }
  | { type: "scrolled"; line: number };

const openViews = new Set<RenderedView>();

/**
 * Renders a literate Haskell document into a webview and keeps it in sync
 * with edits to the document.
 */
export class RenderedView implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly webview: vscode.Webview;
  private pendingUpdate: ReturnType<typeof setTimeout> | undefined;
  private ready = false;
  /** Document version last posted to the webview, if any. */
  private renderedVersion: number | undefined;
  /** Imports setting used for `renderedVersion`. */
  private renderedImports: ImportsMode | undefined;
  /** Bumps when a refresh supersedes an in-flight render. */
  private updateGeneration = 0;

  constructor(
    private readonly document: vscode.TextDocument,
    private readonly panel: vscode.WebviewPanel,
    private readonly onReveal: (line: number) => void,
    extensionUri: vscode.Uri,
    private readonly kind: ViewKind,
    private readonly onScroll?: (line: number) => void,
  ) {
    const webview = panel.webview;
    this.webview = webview;
    const dist = vscode.Uri.joinPath(extensionUri, "dist");
    webview.options = {
      enableScripts: true,
      localResourceRoots: localResourceRoots(document.uri, dist),
    };
    webview.html = webviewHtml(webview, {
      mermaid: webview.asWebviewUri(vscode.Uri.joinPath(dist, "mermaid.js")),
      client: webview.asWebviewUri(vscode.Uri.joinPath(dist, "webview.js")),
    });

    this.disposables.push(
      webview.onDidReceiveMessage((message: IncomingMessage) => {
        if (message.type === "ready") {
          this.ready = true;
          void this.update();
        } else if (message.type === "reveal") {
          this.onReveal(message.line);
        } else if (
          message.type === "scrolled" &&
          Number.isInteger(message.line) &&
          message.line >= 0
        ) {
          this.onScroll?.(message.line);
        }
      }),
      panel.onDidChangeViewState(() => {
        void this.update();
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() === document.uri.toString()) {
          this.scheduleUpdate();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("codebird", document.uri)) {
          void this.update();
        }
      }),
    );
    openViews.add(this);
  }

  /**
   * Draw the current document again.
   *
   * An ordinary edit skips the post when the version already matches, so a
   * stuck diagram or a dropped update would stay on screen. A hidden tab
   * cannot take the post; clearing the recorded version draws it the next
   * time the tab is shown.
   */
  refresh(): void {
    this.renderedVersion = undefined;
    this.renderedImports = undefined;
    clearTimeout(this.pendingUpdate);
    this.pendingUpdate = undefined;
    this.updateGeneration += 1;
    void this.update();
  }

  describe(): RefreshView {
    return {
      kind: this.kind,
      documentKey: this.document.uri.toString(),
      active: this.panel.active,
    };
  }

  /** Scroll the webview so that the given source line is at the top. */
  scrollToLine(line: number): void {
    if (this.ready) {
      void this.webview.postMessage({ type: "scroll", line });
    }
  }

  dispose(): void {
    this.ready = false;
    openViews.delete(this);
    clearTimeout(this.pendingUpdate);
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  private scheduleUpdate(): void {
    clearTimeout(this.pendingUpdate);
    this.pendingUpdate = setTimeout(() => void this.update(), 150);
  }

  /**
   * Post a rendering when the text or the imports setting changed.
   *
   * The webview is kept while its tab is hidden, so coming back does not
   * rebuild the page. VS Code drops messages sent to a hidden webview, so
   * a change made in the background is posted the next time the view is shown.
   */
  private async update(): Promise<void> {
    const generation = this.updateGeneration;
    if (!this.ready || !this.panel.visible) {
      return;
    }
    const imports = vscode.workspace
      .getConfiguration("codebird", this.document.uri)
      .get<ImportsMode>("imports", "collapsed");
    const version = this.document.version;
    if (this.renderedVersion === version && this.renderedImports === imports) {
      return;
    }

    const renderer = await getRenderer();
    if (
      generation !== this.updateGeneration ||
      !this.ready ||
      !this.panel.visible
    ) {
      return;
    }
    if (this.document.version !== version) {
      void this.update();
      return;
    }
    const directory = vscode.Uri.joinPath(this.document.uri, "..");
    const html = renderer.render(this.document.getText(), {
      imports,
      resolveResource: (path) => {
        const uri = path.startsWith("/")
          ? vscode.Uri.file(path)
          : vscode.Uri.joinPath(directory, path);
        return this.webview.asWebviewUri(uri).toString();
      },
    });
    this.renderedVersion = version;
    this.renderedImports = imports;
    void this.webview.postMessage({ type: "update", html });
  }
}

/**
 * Redraw the views selected by a tab context menu or the command palette.
 * `argument` is the resource of the tab that was clicked, when VS Code
 * supplies one.
 */
export function forceRefresh(argument: vscode.Uri | undefined): void {
  const target: RefreshArgument | undefined =
    argument === undefined
      ? undefined
      : {
          scheme: argument.scheme,
          path: argument.path,
          documentKey: argument.toString(),
        };
  const views = [...openViews];
  const descriptions: RefreshView[] = views.map((view) => view.describe());
  const selected = new Set(viewsToRefresh(target, descriptions));
  for (const [index, description] of descriptions.entries()) {
    if (selected.has(description)) {
      views[index]?.refresh();
    }
  }
}

function localResourceRoots(uri: vscode.Uri, dist: vscode.Uri): vscode.Uri[] {
  const roots = [vscode.Uri.joinPath(uri, ".."), dist];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    roots.push(folder.uri);
  }
  return roots;
}
