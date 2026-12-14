/**
 * Identifier occurrences in a literate Haskell source file.
 *
 * The source editor marks these when the cursor rests on a symbol. A
 * match is a whole Haskell identifier in code, so prose is left unmarked,
 * `map` does not mark `mapM`, and a bird track is not a symbol.
 */

import { haskellCodeLines } from "./lhs";

export interface IdentifierSpan {
  readonly text: string;
  /** Inclusive start, as a column in `line`. */
  readonly start: number;
  /** Exclusive end, as a column in `line`. */
  readonly end: number;
}

export interface IdentifierOccurrence {
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

const identifierSource = String.raw`[\p{L}_][\p{L}\p{Nd}_']*#*`;

function identifiersIn(line: string): readonly IdentifierSpan[] {
  const pattern = new RegExp(identifierSource, "gu");
  const found: IdentifierSpan[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    const text = match[0];
    const start = match.index;
    found.push({ text, start, end: start + text.length });
    if (text.length === 0) {
      pattern.lastIndex += 1;
    }
  }
  return found;
}

/**
 * The identifier under a cursor. `column` is the gap before that character,
 * and a cursor resting just after the last character still counts.
 * Columns are zero-based.
 */
export function identifierAt(
  line: string,
  column: number,
): IdentifierSpan | undefined {
  if (column < 0) {
    return undefined;
  }
  for (const span of identifiersIn(line)) {
    if (span.start <= column && column <= span.end) {
      return span;
    }
  }
  return undefined;
}

/** Every whole-identifier use of `symbol` in the Haskell code of `text`. */
export function identifierOccurrences(
  text: string,
  symbol: string,
): readonly IdentifierOccurrence[] {
  if (symbol.length === 0) {
    return [];
  }
  const lines = text.split(/\r?\n/);
  const codeLines = haskellCodeLines(text);
  const found: IdentifierOccurrence[] = [];
  for (let line = 0; line < lines.length; line += 1) {
    if (!codeLines.has(line)) {
      continue;
    }
    for (const span of identifiersIn(lines[line] ?? "")) {
      if (span.text === symbol) {
        found.push({ line, start: span.start, end: span.end });
      }
    }
  }
  return found;
}
