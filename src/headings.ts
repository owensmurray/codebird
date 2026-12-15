/**
 * Markdown headings in a literate Haskell source file.
 *
 * The source editor's outline uses these. Sticky scroll pins the
 * heading line of each section that contains the viewport, and the
 * breadcrumb shows that same path. A heading owns the lines up to the
 * next heading of the same or higher level.
 *
 * Bird tracks, LaTeX `code` and `spec` blocks, and fenced blocks are
 * not prose, so a `#` inside them is not a heading.
 */

export interface MarkdownHeading {
  readonly level: number;
  readonly text: string;
  /** Zero-based line the heading starts on. */
  readonly line: number;
  /**
   * Zero-based line where this section ends, exclusive. The next
   * heading of the same or higher level, or the line count.
   */
  readonly endLine: number;
  readonly children: readonly MarkdownHeading[];
}

/** The label Markdown uses in the breadcrumb and outline. */
export function headingSymbolName(level: number, text: string): string {
  return `${"#".repeat(level)} ${text}`;
}

interface FoundHeading {
  readonly level: number;
  readonly text: string;
  readonly line: number;
}

interface OpenHeading {
  level: number;
  text: string;
  line: number;
  endLine: number;
  children: OpenHeading[];
}

const atxHeading = /^( {0,3})(#{1,6})(?:[ \t]+(.*))?$/;
const setextUnderline = /^( {0,3})(=+|-+)[ \t]*$/;
const fenceOpen = /^ {0,3}(`{3,}|~{3,})/;
const latexBegin = /^\\begin\{(code|spec)\}\s*$/;
const latexEnd = /^\\end\{(code|spec)\}\s*$/;

export function markdownHeadings(text: string): readonly MarkdownHeading[] {
  const lines = text.split(/\r?\n/);
  return nest(findHeadings(lines), lines.length);
}

function findHeadings(lines: readonly string[]): readonly FoundHeading[] {
  const found: FoundHeading[] = [];
  let latex = false;
  let fence: { marker: string; length: number } | undefined;
  let paragraphStart: number | undefined;
  let paragraph: string[] = [];

  const clearParagraph = (): void => {
    paragraphStart = undefined;
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    if (latex) {
      clearParagraph();
      if (latexEnd.test(line)) {
        latex = false;
      }
      continue;
    }
    if (fence !== undefined) {
      clearParagraph();
      if (closesFence(line, fence.marker, fence.length)) {
        fence = undefined;
      }
      continue;
    }
    if (line.startsWith(">") || latexBegin.test(line)) {
      clearParagraph();
      latex = latexBegin.test(line);
      continue;
    }
    const opened = fenceOpen.exec(line);
    if (opened !== null) {
      clearParagraph();
      const run = opened[1]!;
      fence = { marker: run[0]!, length: run.length };
      continue;
    }
    if (line.trim() === "") {
      clearParagraph();
      continue;
    }

    const atx = atxHeading.exec(line);
    if (atx !== null) {
      clearParagraph();
      found.push({
        level: atx[2]!.length,
        text: headingText(atx[3] ?? ""),
        line: index,
      });
      continue;
    }

    const underline = setextUnderline.exec(line);
    if (underline !== null) {
      if (paragraphStart !== undefined) {
        const marks = underline[2]!;
        found.push({
          level: marks.startsWith("=") ? 1 : 2,
          text: paragraph.join(" ").trim(),
          line: paragraphStart,
        });
      }
      clearParagraph();
      continue;
    }

    if (paragraphStart === undefined) {
      paragraphStart = index;
    }
    paragraph.push(line.trim());
  }

  return found;
}

/** Drop the optional closing sequence of `#` characters. */
function headingText(raw: string): string {
  return raw.replace(/[ \t]+#+\s*$/, "").trim();
}

function closesFence(line: string, marker: string, length: number): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length >= length &&
    [...trimmed].every((character) => character === marker) &&
    line.search(/\S/) <= 3
  );
}

function nest(
  found: readonly FoundHeading[],
  lineCount: number,
): readonly MarkdownHeading[] {
  const roots: OpenHeading[] = [];
  const stack: OpenHeading[] = [];

  for (const heading of found) {
    while (
      stack.length > 0 &&
      stack[stack.length - 1]!.level >= heading.level
    ) {
      stack.pop();
    }
    const node: OpenHeading = {
      level: heading.level,
      text: heading.text,
      line: heading.line,
      endLine: lineCount,
      children: [],
    };
    const parent = stack[stack.length - 1];
    if (parent === undefined) {
      roots.push(node);
    } else {
      parent.children.push(node);
    }
    stack.push(node);
  }

  closeSections(roots, lineCount);
  return roots;
}

function closeSections(nodes: readonly OpenHeading[], end: number): void {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!;
    const next = nodes[index + 1];
    node.endLine = next === undefined ? end : next.line;
    closeSections(node.children, node.endLine);
  }
}
