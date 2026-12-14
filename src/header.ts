/**
 * Recognition of the preamble at the start of a Haskell code block.
 * The module header (language pragmas and the `module ... where`
 * declaration) and the imports are reported separately, so each can be
 * rendered on its own. Comments and blank lines between them stay with
 * whichever part follows.
 */

export interface Preamble {
  /**
   * Exclusive end of the module header. Zero when the block has no module
   * declaration. Leading pragmas before a run of imports count as the
   * header, so they stay visible while the imports fold.
   */
  readonly headerEnd: number;
  /**
   * Exclusive end of the imports. Equal to `headerEnd` when there are
   * none. Both ends are zero when the block has neither a module
   * declaration nor any imports.
   */
  readonly importEnd: number;
  readonly imports: number;
  readonly hasModule: boolean;
}

const lineComment = /^--+(?![!#$%&*+./<=>?@\\^|~:])/;
const indentedOrCpp = /^(#|\s|\))/;

export function findPreamble(lines: readonly string[]): Preamble {
  let headerEnd = 0;
  let importEnd = 0;
  let imports = 0;
  let hasModule = false;
  let section: "none" | "header" | "import" = "none";
  let blockComment: "comment" | "pragma" | undefined;

  const extend = (index: number): void => {
    const end = index + 1;
    if (section === "import") {
      importEnd = end;
    } else {
      headerEnd = end;
    }
  };

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();

    if (blockComment !== undefined) {
      if (blockComment === "pragma") {
        extend(index);
      }
      if (trimmed.includes("-}")) {
        blockComment = undefined;
      }
      continue;
    }

    if (trimmed === "" || lineComment.test(trimmed)) {
      continue;
    }

    if (trimmed.startsWith("{-#")) {
      if (section === "import") {
        break;
      }
      section = "header";
      extend(index);
      if (!trimmed.includes("#-}")) {
        blockComment = "pragma";
      }
      continue;
    }

    if (trimmed.startsWith("{-")) {
      if (!trimmed.includes("-}")) {
        blockComment = "comment";
      }
      continue;
    }

    if (/^module\b/.test(line)) {
      if (section === "import") {
        break;
      }
      section = "header";
      hasModule = true;
      extend(index);
      continue;
    }

    if (/^import\b/.test(line)) {
      section = "import";
      imports += 1;
      extend(index);
      continue;
    }

    const continuesHeader =
      section === "header" &&
      (/^where\b/.test(line) || indentedOrCpp.test(line));
    const continuesImport = section === "import" && indentedOrCpp.test(line);
    if (continuesHeader || continuesImport) {
      extend(index);
      continue;
    }

    break;
  }

  if (!hasModule && imports === 0) {
    return { headerEnd: 0, importEnd: 0, imports: 0, hasModule: false };
  }
  if (imports === 0) {
    importEnd = headerEnd;
  }
  return { headerEnd, importEnd, imports, hasModule };
}

export function describeImports(count: number): string {
  return `${count} import${count === 1 ? "" : "s"}`;
}

/** Summary used when an author folds an entire block. */
export function describePreamble(preamble: Preamble): string {
  if (!preamble.hasModule) {
    return describeImports(preamble.imports);
  }
  if (preamble.imports === 0) {
    return "Module header";
  }
  return `Module header and ${describeImports(preamble.imports)}`;
}
