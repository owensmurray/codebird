import type { Mermaid, MermaidConfig } from "mermaid";

interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

type DiagramTheme = "default" | "dark";

interface DiagramJob {
  readonly id: string;
  readonly source: string;
  readonly theme: DiagramTheme;
}

interface DiagramResult {
  readonly id: string;
  readonly svg?: string;
  readonly error?: string;
}

const vscode = acquireVsCodeApi();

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

const isTheme = (value: unknown): value is DiagramTheme =>
  value === "default" || value === "dark";

const readJobs = (value: unknown): readonly DiagramJob[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const jobs: DiagramJob[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      return undefined;
    }
    if (
      !("id" in item) ||
      typeof item.id !== "string" ||
      !("source" in item) ||
      typeof item.source !== "string" ||
      !("theme" in item) ||
      !isTheme(item.theme)
    ) {
      return undefined;
    }
    jobs.push({ id: item.id, source: item.source, theme: item.theme });
  }
  return jobs;
};

const renderJobs = async (jobs: readonly DiagramJob[]): Promise<DiagramResult[]> => {
  const api = mermaidApi();
  if (api === undefined) {
    return jobs.map((job) => ({ id: job.id, error: "Mermaid failed to load." }));
  }

  const fontFamily = getComputedStyle(document.body).fontFamily;
  const results: DiagramResult[] = [];
  let theme: DiagramTheme | undefined;
  for (const job of jobs) {
    if (theme !== job.theme) {
      const config: MermaidConfig = {
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        logLevel: "error",
        theme: job.theme,
        fontFamily,
      };
      api.initialize(config);
      theme = job.theme;
    }
    const renderId = `codebird-export-${job.id}`;
    try {
      const result = await api.render(renderId, job.source);
      document.getElementById(renderId)?.remove();
      results.push({ id: job.id, svg: result.svg });
    } catch (error) {
      document.getElementById(renderId)?.remove();
      results.push({ id: job.id, error: errorText(error) });
    }
  }
  return results;
};

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  const message: unknown = event.data;
  if (
    typeof message !== "object" ||
    message === null ||
    !("type" in message) ||
    message.type !== "render" ||
    !("request" in message) ||
    typeof message.request !== "number"
  ) {
    return;
  }
  const jobs = readJobs("jobs" in message ? message.jobs : undefined);
  if (jobs === undefined) {
    return;
  }
  const request = message.request;
  void renderJobs(jobs)
    .then((results) => {
      vscode.postMessage({ type: "rendered", request, results });
    })
    .catch((error: unknown) => {
      vscode.postMessage({
        type: "rendered",
        request,
        results: jobs.map((job) => ({ id: job.id, error: errorText(error) })),
      });
    });
});

vscode.postMessage({ type: "ready" });
