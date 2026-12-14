/**
 * Conversion of literate Haskell into plain Markdown.
 *
 * Prose is passed through untouched. Bird-style code (lines beginning with
 * '>') and LaTeX-style code (\begin{code} ... \end{code}, or the non-compiled
 * \begin{spec} ... \end{spec}) are rewritten as fenced `haskell` blocks.
 * Fenced blocks already present in the prose (the markdown-unlit style, and
 * mermaid diagrams) are left as they are.
 */

export interface ConvertedDocument {
  readonly markdown: string;
  /** Zero-based source line for each zero-based line of `markdown`. */
  readonly sourceLines: readonly number[];
}

interface CodeLine {
  readonly text: string;
  readonly sourceLine: number;
}

const latexBegin = /^\\begin\{(code|spec)\}\s*$/;
const latexEnd = /^\\end\{(code|spec)\}\s*$/;
const fenceOpen = /^ {0,3}(`{3,}|~{3,})/;
/** Same tags the renderer treats as Haskell. */
const haskellFenceLanguages = new Set(["haskell", "hs", "lhs"]);

export function convertLiterateHaskell(text: string): ConvertedDocument {
  const lines = text.split(/\r?\n/);
  const output: string[] = [];
  const sourceLines: number[] = [];

  const emit = (line: string, sourceLine: number): void => {
    output.push(line);
    sourceLines.push(sourceLine);
  };

  const emitCode = (
    code: readonly CodeLine[],
    openLine: number,
    closeLine: number,
  ): void => {
    const fence = fenceFor(code.map((line) => line.text));
    emit(`${fence}haskell`, openLine);
    for (const line of code) {
      emit(line.text, line.sourceLine);
    }
    emit(fence, closeLine);
  };

  let bird: CodeLine[] = [];
  let latex: { code: CodeLine[]; beginLine: number } | undefined;
  let proseFence: { marker: string; length: number } | undefined;

  const flushBird = (): void => {
    if (bird.length > 0) {
      const first = bird[0]!.sourceLine;
      const last = bird[bird.length - 1]!.sourceLine;
      emitCode(bird, first, last);
      bird = [];
    }
  };

  lines.forEach((line, index) => {
    if (latex !== undefined) {
      if (latexEnd.test(line)) {
        emitCode(latex.code, latex.beginLine, index);
        latex = undefined;
      } else {
        latex.code.push({ text: line, sourceLine: index });
      }
      return;
    }

    if (proseFence !== undefined) {
      emit(line, index);
      if (closesFence(line, proseFence.marker, proseFence.length)) {
        proseFence = undefined;
      }
      return;
    }

    if (line.startsWith(">")) {
      bird.push({ text: stripBirdTrack(line), sourceLine: index });
      return;
    }
    flushBird();

    if (latexBegin.test(line)) {
      latex = { code: [], beginLine: index };
      return;
    }

    const fence = fenceOpen.exec(line);
    if (fence !== null) {
      const run = fence[1]!;
      proseFence = { marker: run[0]!, length: run.length };
    }
    emit(line, index);
  });

  flushBird();
  if (latex !== undefined) {
    emitCode(latex.code, latex.beginLine, lines.length - 1);
  }

  return { markdown: output.join("\n"), sourceLines };
}

/**
 * Lines that hold Haskell code. Bird tracks, the body of a `code` or
 * `spec` block, and the body of a `haskell`, `hs`, or `lhs` fence.
 * Prose and other fences are left out. Line numbers are zero-based.
 */
export function haskellCodeLines(text: string): ReadonlySet<number> {
  const lines = text.split(/\r?\n/);
  const code = new Set<number>();
  let latex = false;
  let fence: { marker: string; length: number; haskell: boolean } | undefined;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (latex) {
      if (latexEnd.test(line)) {
        latex = false;
      } else {
        code.add(index);
      }
      continue;
    }
    if (fence !== undefined) {
      if (closesFence(line, fence.marker, fence.length)) {
        fence = undefined;
      } else if (fence.haskell) {
        code.add(index);
      }
      continue;
    }
    if (line.startsWith(">")) {
      code.add(index);
      continue;
    }
    if (latexBegin.test(line)) {
      latex = true;
      continue;
    }
    const opened = fenceOpen.exec(line);
    if (opened !== null) {
      const run = opened[1]!;
      const info = line.slice(opened[0].length).trim().split(/\s+/)[0] ?? "";
      fence = {
        marker: run[0]!,
        length: run.length,
        haskell: haskellFenceLanguages.has(info.toLowerCase()),
      };
    }
  }
  return code;
}

/** Remove the '>' and, if present, the single space that follows it. */
function stripBirdTrack(line: string): string {
  return line.startsWith("> ") ? line.slice(2) : line.slice(1);
}

/** A backtick fence longer than any backtick run inside the code. */
function fenceFor(code: readonly string[]): string {
  let longest = 0;
  for (const line of code) {
    for (const run of line.match(/`+/g) ?? []) {
      longest = Math.max(longest, run.length);
    }
  }
  return "`".repeat(Math.max(3, longest + 1));
}

function closesFence(line: string, marker: string, length: number): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length >= length &&
    [...trimmed].every((character) => character === marker) &&
    line.search(/\S/) <= 3
  );
}
