/**
 * Conversion of literate Haskell into plain Markdown.
 *
 * Prose is passed through untouched. Bird-style code (lines beginning with
 * '>') and LaTeX-style code (\begin{code} ... \end{code}, or the non-compiled
 * \begin{spec} ... \end{spec}) are rewritten as fenced `haskell` blocks.
 * Fenced blocks already present in the prose (the markdown-unlit style, and
 * mermaid diagrams) are left as they are.
 *
 * `compilerProgram` is the text a compiler keeps. GHC's literate mode
 * keeps bird-style lines and `\begin{code}` blocks. A file with neither
 * is read as markdown-unlit, so its Haskell fences are the program.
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
/**
 * A preprocessor directive in column 1. Markdown headings are left
 * out: `# Title` does not match, and a heading used with CPP is indented.
 */
const cppDirective =
  /^#\s*(?:if|ifdef|ifndef|else|elif|endif|define|undef|include|error|warning|pragma|line)\b/;
/** Same tags the renderer treats as Haskell. */
const haskellFenceLanguages = new Set(["haskell", "hs", "lhs"]);

/** One line of the program a compiler would compile. */
export interface ProgramLine {
  readonly text: string;
  /**
   * Zero-based line in the literate source. Absent for a blank line
   * inserted between two program blocks.
   */
  readonly sourceLine: number | undefined;
}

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

/**
 * Haskell a compiler keeps, with the literate markup removed.
 *
 * Bird-style lines lose the `>` (and the one space after it, when
 * present). Lines inside `\begin{code}` are copied as written, without
 * the markers. Prose, `\begin{spec}` blocks, diagrams, and other fences
 * are commentary. When the file has no bird-style line and no `code`
 * block, `haskell`, `hs`, and `lhs` fences are the program instead.
 * A `#` preprocessor directive stays; a markdown heading does not.
 * Separate blocks are joined by one blank line.
 */
export function compilerProgram(text: string): readonly ProgramLine[] {
  const lines = text.split(/\r?\n/);
  const ghc: ProgramLine[][] = [];
  const fenced: ProgramLine[][] = [];
  let ghcBlock: ProgramLine[] | undefined;
  let fenceBlock: ProgramLine[] | undefined;
  let latex: "code" | "spec" | undefined;
  let fence: { marker: string; length: number; haskell: boolean } | undefined;
  let sawGhc = false;

  const finishGhc = (): void => {
    const done = trimProgram(ghcBlock);
    if (done !== undefined) {
      ghc.push(done);
    }
    ghcBlock = undefined;
  };

  const finishFence = (): void => {
    const done = trimProgram(fenceBlock);
    if (done !== undefined) {
      fenced.push(done);
    }
    fenceBlock = undefined;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    if (latex !== undefined) {
      if (latexKind(line, latexEnd) !== undefined) {
        latex = undefined;
      } else if (latex === "code") {
        ghcBlock = pushProgram(ghcBlock, line, index);
      }
      continue;
    }

    if (fence !== undefined) {
      if (closesFence(line, fence.marker, fence.length)) {
        if (fence.haskell) {
          finishFence();
        }
        fence = undefined;
      } else if (fence.haskell) {
        fenceBlock = pushProgram(fenceBlock, line, index);
      }
      continue;
    }

    if (line.startsWith(">")) {
      sawGhc = true;
      ghcBlock = pushProgram(ghcBlock, stripBirdTrack(line), index);
      continue;
    }

    if (line.trim() === "") {
      ghcBlock = pushProgram(ghcBlock, "", index);
      continue;
    }

    if (cppDirective.test(line)) {
      ghcBlock = pushProgram(ghcBlock, line, index);
      continue;
    }

    const begin = latexKind(line, latexBegin);
    if (begin === "code") {
      sawGhc = true;
      latex = begin;
      continue;
    }
    if (begin === "spec") {
      finishGhc();
      latex = begin;
      continue;
    }

    const opened = fenceOpen.exec(line);
    if (opened !== null) {
      finishGhc();
      const run = opened[1]!;
      const info = line.slice(opened[0].length).trim().split(/\s+/)[0] ?? "";
      fence = {
        marker: run[0]!,
        length: run.length,
        haskell: haskellFenceLanguages.has(info.toLowerCase()),
      };
      continue;
    }

    finishGhc();
  }

  finishGhc();
  if (fence?.haskell === true) {
    finishFence();
  }

  return joinProgram(sawGhc ? ghc : fenced);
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

function latexKind(
  line: string,
  pattern: RegExp,
): "code" | "spec" | undefined {
  const kind = pattern.exec(line)?.[1];
  if (kind === "code" || kind === "spec") {
    return kind;
  }
  return undefined;
}

/** Skip blank lines until the block has code, then keep later blank lines. */
function pushProgram(
  block: ProgramLine[] | undefined,
  text: string,
  sourceLine: number,
): ProgramLine[] | undefined {
  const blank = text.trim() === "";
  const started = block !== undefined && block.some((line) => line.text.trim() !== "");
  if (blank && !started) {
    return block;
  }
  const next = block ?? [];
  next.push({ text, sourceLine });
  return next;
}

/** Drop blank lines at the ends. An all-blank block is discarded. */
function trimProgram(block: ProgramLine[] | undefined): ProgramLine[] | undefined {
  if (block === undefined) {
    return undefined;
  }
  let end = block.length;
  while (end > 0 && block[end - 1]!.text.trim() === "") {
    end -= 1;
  }
  if (end === 0) {
    return undefined;
  }
  return block.slice(0, end);
}

function joinProgram(
  blocks: readonly (readonly ProgramLine[])[],
): readonly ProgramLine[] {
  const joined: ProgramLine[] = [];
  for (const block of blocks) {
    if (joined.length > 0) {
      joined.push({ text: "", sourceLine: undefined });
    }
    joined.push(...block);
  }
  return joined;
}
