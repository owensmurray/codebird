/**
 * Document symbols for the headings in a literate Haskell source file.
 *
 * The breadcrumb and sticky scroll read the outline. Each symbol's
 * selection is the heading line, and its range runs to the next
 * heading of the same or higher level, so that line stays pinned
 * while the viewport is inside the section.
 */

import * as vscode from "vscode";
import {
  headingSymbolName,
  markdownHeadings,
  type MarkdownHeading,
} from "./headings";

const literateHaskell: vscode.DocumentSelector = {
  language: "literate haskell",
};

export function registerHeadingSymbols(): vscode.Disposable {
  return vscode.languages.registerDocumentSymbolProvider(literateHaskell, {
    provideDocumentSymbols(
      document: vscode.TextDocument,
    ): vscode.DocumentSymbol[] {
      return markdownHeadings(document.getText()).map((heading) =>
        toSymbol(document, heading),
      );
    },
  });
}

function toSymbol(
  document: vscode.TextDocument,
  heading: MarkdownHeading,
): vscode.DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(
    headingSymbolName(heading.level, heading.text),
    "",
    vscode.SymbolKind.String,
    sectionRange(document, heading.line, heading.endLine),
    lineRange(document, heading.line),
  );
  symbol.children = heading.children.map((child) => toSymbol(document, child));
  return symbol;
}

/**
 * The section, ending at the start of the next heading. The last
 * section ends on the last line of the file.
 */
function sectionRange(
  document: vscode.TextDocument,
  start: number,
  endExclusive: number,
): vscode.Range {
  const last = document.lineCount - 1;
  if (endExclusive > last) {
    return new vscode.Range(
      start,
      0,
      last,
      document.lineAt(last).text.length,
    );
  }
  return new vscode.Range(start, 0, endExclusive, 0);
}

function lineRange(document: vscode.TextDocument, line: number): vscode.Range {
  return new vscode.Range(line, 0, line, document.lineAt(line).text.length);
}
