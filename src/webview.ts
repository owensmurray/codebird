import type { Mermaid, MermaidConfig } from "mermaid";
import { codeRowAt } from "./codeRow";

interface VsCodeApi {
  postMessage(message: { type: "ready" } | { type: "reveal"; line: number }): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

type DiagramTheme = "default" | "dark";

const vscode = acquireVsCodeApi();
const content = document.getElementById("content");
if (content === null) {
  throw new Error("Missing content element");
}

const blocks = (): HTMLElement[] =>
  Array.from(content.querySelectorAll<HTMLElement>("[data-line]"));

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
    scheduleRender();
  } else if (message.type === "scroll" && "line" in message && typeof message.line === "number") {
    let target: HTMLElement | undefined;
    for (const element of blocks()) {
      if (Number(element.dataset.line) > message.line) {
        break;
      }
      target = element;
    }
    if (target !== undefined) {
      expandTo(target);
    }
    window.scrollTo({ top: target ? target.offsetTop : 0 });
  }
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
  if (target === null || target.closest("summary, .section-toggle, .section-control") !== null) {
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
