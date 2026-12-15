import { randomBytes } from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  mimeTypeFor,
  standaloneHtml,
  toDataUrl,
  type RenderedDiagram,
} from "./exportHtml";
import {
  exportDocumentSource,
  type ExportTabRef,
} from "./exportTarget";
import { serveHtml, withWebviewPolicy } from "./exportOpen";
import { isPreviewViewType } from "./refreshTarget";
import { getRenderer, type ImportsMode } from "./render";

const renderedViewType = "codebird.renderedView";

const exportFont =
  '"Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif';

interface DiagramResultMessage {
  readonly id: string;
  readonly svg?: string;
  readonly error?: string;
}

/**
 * Draws Mermaid diagrams with the same browser bundle the preview uses.
 * Measuring the labels needs a browser, so the panel stays open only while
 * an export is rendering.
 */
class DiagramSession implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private listener: vscode.Disposable | undefined;
  private disposed = false;
  private readonly ready: Promise<void>;
  private resolveReady: (() => void) | undefined;
  private rejectReady: ((error: Error) => void) | undefined;
  private readonly pending = new Map<
    number,
    (error: Error | undefined, results: readonly DiagramResultMessage[]) => void
  >();
  private nextRequest = 0;

  constructor(private readonly extensionUri: vscode.Uri) {
    this.ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Diagram rendering failed to start."));
      }, 15_000);
      this.resolveReady = () => {
        clearTimeout(timeout);
        resolve();
      };
      this.rejectReady = (error: Error) => {
        clearTimeout(timeout);
        reject(error);
      };
    });
    void this.ready.catch(() => undefined);
    this.open();
  }

  async render(sources: readonly string[]): Promise<readonly RenderedDiagram[]> {
    await this.ready;
    if (this.disposed || this.panel === undefined) {
      throw new ExportCancelled();
    }
    const jobs = [
      ...sources.map((source, index) => ({
        id: `${index}-light`,
        source,
        theme: "default" as const,
      })),
      ...sources.map((source, index) => ({
        id: `${index}-dark`,
        source,
        theme: "dark" as const,
      })),
    ];
    const request = this.nextRequest;
    this.nextRequest += 1;
    const results = await new Promise<readonly DiagramResultMessage[]>(
      (resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pending.delete(request);
          reject(new Error("Diagram rendering timed out."));
        }, 60_000);
        this.pending.set(request, (error, value) => {
          clearTimeout(timeout);
          if (error !== undefined) {
            reject(error);
          } else {
            resolve(value);
          }
        });
        void this.panel?.webview.postMessage({ type: "render", request, jobs });
      },
    );
    return sources.map((_source, index) => {
      const light = results.find((result) => result.id === `${index}-light`);
      const dark = results.find((result) => result.id === `${index}-dark`);
      if (light?.svg === undefined && dark?.svg === undefined) {
        return {
          error: light?.error ?? dark?.error ?? "The diagram could not be rendered.",
        };
      }
      return { light: light?.svg, dark: dark?.svg };
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.failPending(new ExportCancelled());
    this.listener?.dispose();
    this.panel?.dispose();
    this.panel = undefined;
  }

  private open(): void {
    const panel = vscode.window.createWebviewPanel(
      "codebird.exportDiagrams",
      "Exporting HTML",
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: true },
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
      },
    );
    this.panel = panel;
    panel.onDidDispose(() => this.dispose());
    this.listener = panel.webview.onDidReceiveMessage((message: unknown) => {
      this.onMessage(message);
    });
    panel.webview.html = diagramWebviewHtml(panel.webview, this.extensionUri);
  }

  private onMessage(message: unknown): void {
    if (typeof message !== "object" || message === null || !("type" in message)) {
      return;
    }
    if (message.type === "ready") {
      this.resolveReady?.();
      return;
    }
    if (
      message.type !== "rendered" ||
      !("request" in message) ||
      typeof message.request !== "number"
    ) {
      return;
    }
    const finish = this.pending.get(message.request);
    if (finish === undefined) {
      return;
    }
    this.pending.delete(message.request);
    finish(undefined, readResults("results" in message ? message.results : undefined));
  }

  private failPending(error: Error): void {
    this.rejectReady?.(error);
    for (const finish of this.pending.values()) {
      finish(error, []);
    }
    this.pending.clear();
  }
}

class ExportCancelled extends Error {
  constructor() {
    super("Export was cancelled.");
    this.name = "ExportCancelled";
  }
}

export async function exportDocument(
  extensionUri: vscode.Uri,
  previews: { activePreviewUri(): vscode.Uri | undefined },
  uri?: vscode.Uri,
): Promise<void> {
  const target = documentUri(uri, previews);
  if (target === undefined) {
    return;
  }
  const document = await vscode.workspace.openTextDocument(target);
  const destination = await vscode.window.showSaveDialog({
    defaultUri: defaultExportUri(document),
    filters: { HTML: ["html"] },
    saveLabel: "Export",
    title: "Export HTML",
  });
  if (destination === undefined) {
    return;
  }

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Exporting HTML",
      },
      async () => {
        await writeExport(extensionUri, document, destination);
      },
    );
  } catch (error) {
    if (error instanceof ExportCancelled) {
      return;
    }
    const message = error instanceof Error ? error.message : "Export failed.";
    await vscode.window.showErrorMessage(message);
    return;
  }

  const written = path.basename(destination.fsPath);
  const action = await vscode.window.showInformationMessage(
    `Exported ${written}`,
    "Open in Browser",
  );
  if (action === "Open in Browser") {
    await openExportedHtml(destination);
  }
}

async function openExportedHtml(destination: vscode.Uri): Promise<void> {
  const opened = await openInSystemBrowser(destination);
  if (opened) {
    return;
  }
  try {
    await showExportedPage(destination);
    await vscode.window.showInformationMessage(
      "Showing the page in the editor. The system browser did not open it.",
    );
  } catch (error) {
    console.error(error);
    await vscode.commands.executeCommand("vscode.open", destination);
    const message = error instanceof Error ? error.message : "Could not open the exported file.";
    await vscode.window.showErrorMessage(message);
  }
}

// The saved file is on the extension host. Handing that file address to the
// system browser works only when the window is on the same machine. Serving
// the page and resolving the address works for a local window and for a
// remote window such as SSH: asExternalUri leaves a local address alone and
// tunnels a remote one to the machine that is showing the window.
async function openInSystemBrowser(destination: vscode.Uri): Promise<boolean> {
  try {
    const body = await vscode.workspace.fs.readFile(destination);
    const served = await serveHtml(body);
    try {
      const external = await vscode.env.asExternalUri(vscode.Uri.parse(served.url));
      const opened = await vscode.env.openExternal(external);
      if (!opened) {
        served.close();
        return false;
      }
      setTimeout(() => served.close(), 120_000);
      return true;
    } catch (error) {
      served.close();
      throw error;
    }
  } catch (error) {
    console.error(error);
    return false;
  }
}

async function showExportedPage(destination: vscode.Uri): Promise<void> {
  const bytes = await vscode.workspace.fs.readFile(destination);
  const html = withWebviewPolicy(new TextDecoder().decode(bytes));
  const panel = vscode.window.createWebviewPanel(
    "codebird.exportedHtml",
    path.basename(destination.fsPath),
    vscode.ViewColumn.Active,
    { enableScripts: false },
  );
  panel.webview.html = html;
}

async function writeExport(
  extensionUri: vscode.Uri,
  document: vscode.TextDocument,
  destination: vscode.Uri,
): Promise<void> {
  const imports = vscode.workspace
    .getConfiguration("codebird", document.uri)
    .get<ImportsMode>("imports", "collapsed");
  const renderer = await getRenderer();
  const fragment = await renderer.renderForExport(document.getText(), {
    imports,
    resolveResource: (imagePath) => imageDataUrl(document.uri, imagePath),
  });
  let session: DiagramSession | undefined;
  try {
    const html = await standaloneHtml(fragment, {
      title: htmlTitle(document.uri),
      renderDiagrams: async (sources) => {
        session ??= new DiagramSession(extensionUri);
        return session.render(sources);
      },
    });
    await vscode.workspace.fs.writeFile(destination, new TextEncoder().encode(html));
  } finally {
    session?.dispose();
  }
}

async function imageDataUrl(documentUri: vscode.Uri, imagePath: string): Promise<string> {
  let decoded = imagePath;
  try {
    decoded = decodeURIComponent(imagePath);
  } catch {
    decoded = imagePath;
  }
  const file = decoded.startsWith("/")
    ? vscode.Uri.file(decoded)
    : vscode.Uri.joinPath(vscode.Uri.joinPath(documentUri, ".."), decoded);
  try {
    const bytes = await vscode.workspace.fs.readFile(file);
    return toDataUrl(bytes, mimeTypeFor(decoded));
  } catch {
    return imagePath;
  }
}

function documentUri(
  uri: vscode.Uri | undefined,
  previews: { activePreviewUri(): vscode.Uri | undefined },
): vscode.Uri | undefined {
  const commandUri = uri instanceof vscode.Uri ? uri : undefined;
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const activeTextUri = vscode.window.activeTextEditor?.document.uri;
  const source = exportDocumentSource({
    commandUri:
      commandUri === undefined
        ? undefined
        : { scheme: commandUri.scheme, path: commandUri.path },
    activeTab: exportTab(input),
    activeTextPath: activeTextUri?.path,
  });
  if (source === undefined) {
    return undefined;
  }
  if (source.kind === "command") {
    return commandUri;
  }
  if (source.kind === "preview") {
    return previews.activePreviewUri();
  }
  if (source.kind === "textEditor") {
    return activeTextUri;
  }
  if (input instanceof vscode.TabInputCustom && isLhs(input.uri)) {
    return input.uri;
  }
  if (input instanceof vscode.TabInputText && isLhs(input.uri)) {
    return input.uri;
  }
  return undefined;
}

function exportTab(input: unknown): ExportTabRef {
  if (
    input instanceof vscode.TabInputWebview &&
    isPreviewViewType(input.viewType)
  ) {
    return { kind: "preview" };
  }
  if (
    input instanceof vscode.TabInputCustom &&
    input.viewType === renderedViewType
  ) {
    return { kind: "rendered", path: input.uri.path };
  }
  if (input instanceof vscode.TabInputText) {
    return { kind: "text", path: input.uri.path };
  }
  return { kind: "other" };
}

function isLhs(uri: vscode.Uri): boolean {
  return uri.path.toLowerCase().endsWith(".lhs");
}

function htmlTitle(uri: vscode.Uri): string {
  const base = path.basename(uri.fsPath).replace(/\.lhs$/i, "");
  return base === "" ? "Literate Haskell" : base;
}

function defaultExportUri(document: vscode.TextDocument): vscode.Uri | undefined {
  const name = `${htmlTitle(document.uri)}.html`;
  if (document.uri.scheme === "file" || document.uri.scheme === "vscode-remote") {
    return vscode.Uri.joinPath(vscode.Uri.joinPath(document.uri, ".."), name);
  }
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (folder !== undefined) {
    return vscode.Uri.joinPath(folder, name);
  }
  return undefined;
}

function diagramWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString("base64");
  const dist = vscode.Uri.joinPath(extensionUri, "dist");
  const mermaidSrc = escapeAttribute(
    webview.asWebviewUri(vscode.Uri.joinPath(dist, "mermaid.js")).toString(),
  );
  const scriptSrc = escapeAttribute(
    webview.asWebviewUri(vscode.Uri.joinPath(dist, "exportDiagrams.js")).toString(),
  );
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}' ${webview.cspSource}`,
    "worker-src blob:",
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>body { font-family: ${exportFont}; }</style>
</head>
<body>
<script nonce="${nonce}" src="${mermaidSrc}"></script>
<script nonce="${nonce}" src="${scriptSrc}"></script>
</body>
</html>`;
}

function readResults(value: unknown): readonly DiagramResultMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const results: DiagramResultMessage[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || !("id" in item) || typeof item.id !== "string") {
      continue;
    }
    const svg = "svg" in item && typeof item.svg === "string" ? item.svg : undefined;
    const error = "error" in item && typeof item.error === "string" ? item.error : undefined;
    results.push({ id: item.id, svg, error });
  }
  return results;
}

function escapeAttribute(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
