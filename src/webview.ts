import type { Mermaid, MermaidConfig } from "mermaid";
import { codeRowAt } from "./codeRow";
import {
  markerIndexAtLine,
  sourceLineAtScroll,
  type LineMarker,
} from "./scrollSync";

interface VsCodeApi {
  postMessage(
    message:
      | { type: "ready" }
      | { type: "reveal"; line: number }
      | { type: "scrolled"; line: number },
  ): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

type DiagramTheme = "default" | "dark";

const vscode = acquireVsCodeApi();
const content = document.getElementById("content");
if (content === null) {
  throw new Error("Missing content element");
}

interface PlacedMarker extends LineMarker {
  readonly element: HTMLElement;
}

const sourceLineOf = (element: HTMLElement): number | undefined => {
  const raw = element.dataset.sourceLine ?? element.dataset.line;
  if (raw === undefined) {
    return undefined;
  }
  const line = Number(raw);
  if (!Number.isInteger(line) || line < 0) {
    return undefined;
  }
  return line;
};

/** A folded code block's rows have no position until the block is opened. */
const inClosedDetails = (element: Element): boolean => {
  const details = element.closest("details:not([open])");
  return details !== null && details !== element;
};

const insideHidden = (element: Element): boolean =>
  element.closest("[hidden]") !== null;

/** The sticky Document/Code bar covers this many pixels at the top. */
const viewSwitchOffset = (): number => {
  const bar = content.querySelector(".view-switch");
  return bar instanceof HTMLElement ? bar.offsetHeight : 0;
};

const scrollTopFor = (element: HTMLElement | undefined): number => {
  if (element === undefined) {
    return 0;
  }
  return Math.max(0, element.offsetTop - viewSwitchOffset());
};

const markerElements = (): HTMLElement[] =>
  Array.from(
    content.querySelectorAll<HTMLElement>("[data-line], [data-source-line]"),
  );

/** Markers on screen, in document order, measured like the preview scrolls. */
const visibleMarkers = (): PlacedMarker[] => {
  const markers: PlacedMarker[] = [];
  for (const element of markerElements()) {
    if (insideHidden(element) || element.getClientRects().length === 0) {
      continue;
    }
    const line = sourceLineOf(element);
    if (line === undefined) {
      continue;
    }
    markers.push({ line, top: element.offsetTop, element });
  }
  return markers;
};

/**
 * The element the preview should put at the top for source `line`.
 * Rows inside an open code block count, so the preview can follow one
 * source line instead of stopping at the block.
 */
const elementAtLine = (line: number): HTMLElement | undefined => {
  const markers: { line: number; element: HTMLElement }[] = [];
  for (const element of markerElements()) {
    if (insideHidden(element) || inClosedDetails(element)) {
      continue;
    }
    const markerLine = sourceLineOf(element);
    if (markerLine === undefined) {
      continue;
    }
    markers.push({ line: markerLine, element });
  }
  const index = markerIndexAtLine(markers, line);
  return index === undefined ? undefined : markers[index]?.element;
};

const eventTarget = (event: Event): Element | null =>
  event.target instanceof Element ? event.target : null;

const toggleButton = (section: Element): HTMLElement | null =>
  section.querySelector<HTMLElement>(
    ":scope > :is(h1, h2, h3, h4, h5, h6) > .section-toggle",
  );

const setCollapsed = (section: HTMLElement, collapsed: boolean): void => {
  section.classList.toggle("collapsed", collapsed);
  const button = toggleButton(section);
  if (button === null) {
    return;
  }
  const label = collapsed ? "Expand section" : "Collapse section";
  button.setAttribute("aria-expanded", collapsed ? "false" : "true");
  button.setAttribute("aria-label", label);
  button.title = label;
};

// One render at a time. A theme change or a new document queues a second pass.
let rendering = false;
let renderAgain = false;
let diagramSerial = 0;

const diagramTheme = (): DiagramTheme => {
  const body = document.body;
  if (
    body.classList.contains("vscode-light") ||
    body.classList.contains("vscode-high-contrast-light")
  ) {
    return "default";
  }
  return "dark";
};

const mermaidApi = (): Mermaid | undefined => {
  const host = globalThis as typeof globalThis & { mermaid?: Mermaid };
  const candidate = host.mermaid;
  if (candidate === undefined || typeof candidate.render !== "function") {
    return undefined;
  }
  return candidate;
};

const errorText = (error: unknown): string => {
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && error !== null) {
    if ("str" in error && typeof error.str === "string") {
      return error.str;
    }
    if ("message" in error && typeof error.message === "string") {
      return error.message;
    }
  }
  return "The diagram could not be rendered.";
};

const showDiagramError = (
  diagram: HTMLElement,
  canvas: Element,
  source: HTMLElement,
  message: string,
): void => {
  canvas.replaceChildren();
  const paragraph = document.createElement("p");
  paragraph.className = "mermaid-error";
  paragraph.textContent = message;
  canvas.append(paragraph);
  source.hidden = false;
  diagram.dataset.error = "true";
};

const renderOne = async (
  api: Mermaid,
  diagram: HTMLElement,
  theme: DiagramTheme,
): Promise<void> => {
  const source = diagram.querySelector<HTMLElement>(".mermaid-source");
  const canvas = diagram.querySelector(".mermaid-canvas");
  if (source === null || canvas === null) {
    return;
  }
  const id = `codebird-mermaid-${diagramSerial}`;
  diagramSerial += 1;
  try {
    const result = await api.render(id, source.textContent ?? "");
    if (!diagram.isConnected) {
      return;
    }
    if (diagramTheme() !== theme) {
      delete diagram.dataset.renderedTheme;
      return;
    }
    canvas.innerHTML = result.svg;
    source.hidden = true;
    delete diagram.dataset.error;
    diagram.dataset.renderedTheme = theme;
  } catch (error) {
    if (!diagram.isConnected) {
      return;
    }
    showDiagramError(diagram, canvas, source, errorText(error));
  }
};

const renderVisible = async (): Promise<void> => {
  const api = mermaidApi();
  const diagrams = Array.from(
    content.querySelectorAll<HTMLElement>(".mermaid-diagram"),
  );
  if (api === undefined) {
    for (const diagram of diagrams) {
      const source = diagram.querySelector<HTMLElement>(".mermaid-source");
      const canvas = diagram.querySelector(".mermaid-canvas");
      if (source === null || canvas === null || canvas.childElementCount > 0) {
        continue;
      }
      showDiagramError(diagram, canvas, source, "Mermaid failed to load.");
    }
    return;
  }

  const theme = diagramTheme();
  const pending = diagrams.filter(
    (diagram) =>
      diagram.dataset.error !== "true" &&
      diagram.dataset.renderedTheme !== theme &&
      !insideHidden(diagram) &&
      diagram.closest(".md-section.collapsed") === null,
  );
  if (pending.length === 0) {
    return;
  }

  const fontFamily = getComputedStyle(document.body).fontFamily;
  const config: MermaidConfig = {
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    logLevel: "error",
    theme,
    fontFamily,
  };
  api.initialize(config);
  for (const diagram of pending) {
    await renderOne(api, diagram, theme);
  }
};

const scheduleRender = (): void => {
  if (rendering) {
    renderAgain = true;
    return;
  }
  rendering = true;
  void renderVisible()
    .catch((error: unknown) => {
      console.error(error);
    })
    .finally(() => {
      rendering = false;
      if (renderAgain) {
        renderAgain = false;
        scheduleRender();
      }
    });
};

// Open every section whose body contains element, so a hidden target can scroll into view.
const expandTo = (element: Element): void => {
  let body = element.closest(".md-section-body");
  while (body !== null) {
    const section = body.parentElement;
    if (section instanceof HTMLElement && section.classList.contains("md-section")) {
      setCollapsed(section, false);
    }
    body = section?.parentElement?.closest(".md-section-body") ?? null;
  }
  scheduleRender();
};

const expandSection = (id: string): void => {
  const heading = document.getElementById(id);
  if (heading === null) {
    return;
  }
  const section = heading.closest(".md-section");
  if (section instanceof HTMLElement) {
    setCollapsed(section, false);
  }
  expandTo(heading);
};

let observedTheme = diagramTheme();
new MutationObserver(() => {
  const next = diagramTheme();
  if (next === observedTheme) {
    return;
  }
  observedTheme = next;
  for (const diagram of content.querySelectorAll<HTMLElement>(".mermaid-diagram")) {
    delete diagram.dataset.renderedTheme;
  }
  scheduleRender();
}).observe(document.body, { attributes: true, attributeFilter: ["class"] });

let activeView: "document" | "code" = "document";

/** Show one panel. The choice survives a re-render of the document. */
const applyView = (view: "document" | "code"): void => {
  activeView = view;
  for (const button of content.querySelectorAll<HTMLElement>(".view-switch-button")) {
    const selected = button.dataset.view === view;
    button.setAttribute("aria-selected", selected ? "true" : "false");
  }
  for (const panel of content.querySelectorAll<HTMLElement>(".view-panel")) {
    panel.hidden = panel.dataset.viewPanel !== view;
  }
};

// A scroll the editor applied must not be reported back as the reader's.
let applyingEditorScroll = false;
let editorScrollGeneration = 0;
// True while the reader is wheeling, dragging the bar, or using scroll keys.
let readerScrolling = false;
let postedLine: number | undefined;
let scrollFrame = 0;
let readerScrollTimer = 0;
let draggingScrollbar = false;

const scrollKeys = new Set([
  " ",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
]);

const markReaderScroll = (): void => {
  readerScrolling = true;
  window.clearTimeout(readerScrollTimer);
  readerScrollTimer = window.setTimeout(() => {
    readerScrolling = false;
  }, 200);
};

/** Overlay scrollbars take no gutter, so the last few pixels count too. */
const onScrollbar = (event: PointerEvent): boolean => {
  if (document.documentElement.scrollHeight <= window.innerHeight) {
    return false;
  }
  const gutter = window.innerWidth - document.documentElement.clientWidth;
  const width = gutter > 0 ? gutter : 16;
  return event.clientX >= window.innerWidth - width;
};

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  const message: unknown = event.data;
  if (typeof message !== "object" || message === null || !("type" in message)) {
    return;
  }
  if (message.type === "update" && "html" in message && typeof message.html === "string") {
    const linesOf = (selector: string): Set<string> =>
      new Set(
        Array.from(content.querySelectorAll<HTMLElement>(selector))
          .map((element) => element.dataset.line)
          .filter((line): line is string => line !== undefined),
      );
    // Remember both states. A block that starts open must stay folded
    // after a re-render when the reader has closed it.
    const closedCode = linesOf("details[data-line]:not([open])");
    const openCode = linesOf("details[open][data-line]");
    const collapsed = new Set(
      Array.from(
        content.querySelectorAll<HTMLElement>(".md-section.collapsed"),
      )
        .map((element) => element.dataset.section)
        .filter((id): id is string => id !== undefined && id !== ""),
    );
    content.innerHTML = message.html;
    for (const element of content.querySelectorAll<HTMLDetailsElement>(
      "details[data-line]",
    )) {
      const line = element.dataset.line;
      if (line === undefined) {
        continue;
      }
      if (closedCode.has(line)) {
        element.open = false;
      } else if (openCode.has(line)) {
        element.open = true;
      }
    }
    for (const section of content.querySelectorAll<HTMLElement>(".md-section")) {
      if (section.dataset.section !== undefined && collapsed.has(section.dataset.section)) {
        setCollapsed(section, true);
      }
    }
    applyView(activeView);
    if (activeView === "document") {
      scheduleRender();
    }
  } else if (message.type === "scroll" && "line" in message && typeof message.line === "number") {
    // The editor caused this scroll. Reporting it back would move the
    // editor again, and the two panes would chase each other.
    editorScrollGeneration += 1;
    const generation = editorScrollGeneration;
    applyingEditorScroll = true;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    try {
      const target = elementAtLine(message.line);
      if (target !== undefined) {
        expandTo(target);
      }
      window.scrollTo({ top: scrollTopFor(target) });
    } finally {
      // Keep the hold through the scroll event this turn just caused.
      // An older hold must not release a newer one.
      requestAnimationFrame(() => {
        if (generation !== editorScrollGeneration) {
          return;
        }
        applyingEditorScroll = false;
        postedLine = sourceLineAtScroll(visibleMarkers(), window.scrollY);
      });
    }
  }
});

const publishScroll = (): void => {
  scrollFrame = 0;
  if (applyingEditorScroll || !readerScrolling) {
    return;
  }
  const line = sourceLineAtScroll(visibleMarkers(), window.scrollY);
  if (line === undefined || line === postedLine) {
    return;
  }
  postedLine = line;
  vscode.postMessage({ type: "scrolled", line });
};

window.addEventListener(
  "scroll",
  () => {
    if (applyingEditorScroll || !readerScrolling) {
      return;
    }
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(publishScroll);
  },
  { passive: true },
);

window.addEventListener("wheel", () => markReaderScroll(), { passive: true });
window.addEventListener("touchmove", () => markReaderScroll(), {
  passive: true,
});
window.addEventListener("keydown", (event) => {
  if (scrollKeys.has(event.key)) {
    markReaderScroll();
  }
});
window.addEventListener("pointerdown", (event) => {
  if (!onScrollbar(event)) {
    return;
  }
  draggingScrollbar = true;
  markReaderScroll();
});
window.addEventListener("pointermove", () => {
  if (draggingScrollbar) {
    markReaderScroll();
  }
});
window.addEventListener("pointerup", () => {
  draggingScrollbar = false;
});
window.addEventListener("pointercancel", () => {
  draggingScrollbar = false;
});

const selectingText = (element: Element): boolean => {
  const selection = window.getSelection();
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.anchorNode !== null &&
    element.contains(selection.anchorNode)
  );
};

document.addEventListener("click", (event: MouseEvent) => {
  const target = eventTarget(event);
  if (target === null) {
    return;
  }
  const viewButton = target.closest<HTMLElement>(".view-switch-button");
  if (viewButton !== null && content.contains(viewButton)) {
    const next = viewButton.dataset.view === "code" ? "code" : "document";
    if (next !== activeView) {
      const line = sourceLineAtScroll(visibleMarkers(), window.scrollY);
      applyView(next);
      if (next === "document") {
        scheduleRender();
      }
      const lineElement = line === undefined ? undefined : elementAtLine(line);
      window.scrollTo({ top: scrollTopFor(lineElement) });
    }
    event.preventDefault();
    return;
  }
  const heading = target.closest("h1, h2, h3, h4, h5, h6");
  const section = heading?.parentElement ?? null;
  if (
    heading !== null &&
    section instanceof HTMLElement &&
    section.classList.contains("md-section") &&
    content.contains(heading) &&
    target.closest("a") === null &&
    !selectingText(heading)
  ) {
    const collapsed = !section.classList.contains("collapsed");
    setCollapsed(section, collapsed);
    if (!collapsed) {
      scheduleRender();
    }
    event.preventDefault();
    return;
  }
  const control = target.closest<HTMLElement>(".section-control");
  if (control !== null && content.contains(control)) {
    const collapsed = control.dataset.action === "collapse";
    for (const item of content.querySelectorAll<HTMLElement>(".md-section")) {
      setCollapsed(item, collapsed);
    }
    if (!collapsed) {
      scheduleRender();
    }
    event.preventDefault();
    return;
  }
  const link = target.closest("a");
  if (link === null || !content.contains(link)) {
    return;
  }
  const href = link.getAttribute("href");
  if (href === null || !href.startsWith("#")) {
    return;
  }
  let id = href.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // Keep the raw fragment when it is not valid percent-encoding.
  }
  expandSection(id);
});

/**
 * Source line for the row under `clientY`.
 * Rows are the highlighted lines of one code block.
 */
const sourceLineInBlock = (block: Element, clientY: number): number | null => {
  const rows = Array.from(
    block.querySelectorAll<HTMLElement>(".line[data-source-line]"),
  );
  if (rows.length === 0) {
    return null;
  }
  const firstTop = rows[0]!.getBoundingClientRect().top;
  let step = 0;
  for (let index = 1; index < rows.length; index += 1) {
    const delta = rows[index]!.getBoundingClientRect().top - firstTop;
    if (delta > 0.5) {
      step = delta / index;
      break;
    }
  }
  const style = getComputedStyle(rows[0]!);
  const fontSize = Number.parseFloat(style.fontSize);
  const lineHeight = Number.parseFloat(style.lineHeight);
  const halfLeading =
    Number.isFinite(fontSize) && Number.isFinite(lineHeight)
      ? Math.max(0, (lineHeight - fontSize) / 2)
      : 0;
  const index = codeRowAt(clientY, firstTop, step, rows.length, halfLeading);
  const line = Number(rows[index]!.dataset.sourceLine);
  return Number.isFinite(line) ? line : null;
};

document.addEventListener("dblclick", (event: MouseEvent) => {
  const target = eventTarget(event);
  if (
    target === null ||
    target.closest("summary, .section-toggle, .section-control, .view-switch") !==
      null
  ) {
    return;
  }
  const block = target.closest(".code-block");
  if (block !== null) {
    const line = sourceLineInBlock(block, event.clientY);
    if (line !== null) {
      vscode.postMessage({ type: "reveal", line });
      return;
    }
  }
  const element = target.closest<HTMLElement>("[data-line]");
  if (element !== null && element.dataset.line !== undefined) {
    vscode.postMessage({ type: "reveal", line: Number(element.dataset.line) });
  }
});

vscode.postMessage({ type: "ready" });
