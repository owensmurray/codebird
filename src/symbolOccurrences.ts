/**
 * Light highlight and scrollbar marks for the identifier under the
 * cursor in a literate Haskell source editor. Only Haskell code is
 * marked, so a mention in the prose stays unmarked.
 *
 * A document-highlight result replaces the editor's own occurrence
 * tint. That replacement was not drawn, so the tint disappeared and
 * the scrollbar stayed empty. While the cursor is on an identifier,
 * an empty result keeps the editor from marking the prose as well.
 * The decorations below draw the tint and a scrollbar mark for each
 * use in code.
 */

import * as vscode from "vscode";
import { identifierAt, identifierOccurrences } from "./occurrences";

const literateHaskell: vscode.DocumentSelector = {
  language: "literate haskell",
};

const occurrenceMark = vscode.window.createTextEditorDecorationType({
  backgroundColor: new vscode.ThemeColor("editor.wordHighlightTextBackground"),
  overviewRulerColor: new vscode.ThemeColor(
    "editorOverviewRuler.wordHighlightForeground",
  ),
  overviewRulerLane: vscode.OverviewRulerLane.Center,
  rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
});

interface MultiDocumentHighlightProvider {
  provideMultiDocumentHighlights(
    document: vscode.TextDocument,
    position: vscode.Position,
    otherDocuments: readonly vscode.TextDocument[],
    token: vscode.CancellationToken,
  ): vscode.ProviderResult<readonly unknown[]>;
}

type LanguagesWithMultiHighlights = typeof vscode.languages & {
  registerMultiDocumentHighlightProvider?(
    selector: vscode.DocumentSelector,
    provider: MultiDocumentHighlightProvider,
  ): vscode.Disposable;
};

export function registerSymbolOccurrences(): vscode.Disposable {
  const refresh = (editor: vscode.TextEditor | undefined): void => {
    const symbol = symbolAt(editor);
    for (const open of vscode.window.visibleTextEditors) {
      if (open.document.languageId !== "literate haskell") {
        continue;
      }
      open.setDecorations(
        occurrenceMark,
        symbol === undefined ? [] : ranges(open.document, symbol),
      );
    }
  };

  refresh(vscode.window.activeTextEditor);

  const disposables: vscode.Disposable[] = [
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeTextEditorSelection((event) => {
      if (event.textEditor.document.languageId === "literate haskell") {
        refresh(event.textEditor);
      }
    }),
    vscode.window.onDidChangeVisibleTextEditors(() => {
      refresh(vscode.window.activeTextEditor);
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      const editor = vscode.window.activeTextEditor;
      if (editor !== undefined && event.document === editor.document) {
        refresh(editor);
      }
    }),
    vscode.languages.registerDocumentHighlightProvider(literateHaskell, {
      provideDocumentHighlights(document, position, token) {
        return takenOver(document, position, token) ? [] : undefined;
      },
    }),
  ];
  const multi = keepProseUnmarkedAcrossFiles();
  if (multi !== undefined) {
    disposables.push(multi);
  }
  disposables.push(occurrenceMark);
  return vscode.Disposable.from(...disposables);
}

/**
 * When another editor is open and occurrence highlights span open
 * files, the editor asks this provider.
 */
function keepProseUnmarkedAcrossFiles(): vscode.Disposable | undefined {
  const languages = vscode.languages as LanguagesWithMultiHighlights;
  if (languages.registerMultiDocumentHighlightProvider === undefined) {
    return undefined;
  }
  try {
    return languages.registerMultiDocumentHighlightProvider(literateHaskell, {
      provideMultiDocumentHighlights(document, position, _other, token) {
        return takenOver(document, position, token) ? [] : undefined;
      },
    });
  } catch {
    // Editors that still hide this API throw when it is called.
    return undefined;
  }
}

/** True when this extension draws the occurrences itself. */
function takenOver(
  document: vscode.TextDocument,
  position: vscode.Position,
  token: vscode.CancellationToken,
): boolean {
  if (token.isCancellationRequested) {
    return false;
  }
  return (
    identifierAt(document.lineAt(position.line).text, position.character) !==
    undefined
  );
}

function symbolAt(editor: vscode.TextEditor | undefined): string | undefined {
  if (
    editor === undefined ||
    editor.document.languageId !== "literate haskell"
  ) {
    return undefined;
  }
  const position = editor.selection.active;
  return identifierAt(
    editor.document.lineAt(position.line).text,
    position.character,
  )?.text;
}

function ranges(
  document: vscode.TextDocument,
  symbol: string,
): readonly vscode.Range[] {
  return identifierOccurrences(document.getText(), symbol).map(
    (hit) => new vscode.Range(hit.line, hit.start, hit.line, hit.end),
  );
}
