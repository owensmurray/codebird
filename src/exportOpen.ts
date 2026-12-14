import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface ServedHtml {
  readonly url: string;
  close(): void;
}

/** Serves one HTML document on loopback for the local browser to read. */
export function serveHtml(body: Uint8Array): Promise<ServedHtml> {
  const server = createServer((request, response) => {
    const path = request.url?.split("?", 1)[0] ?? "/";
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405);
      response.end();
      return;
    }
    if (path !== "/") {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": body.byteLength,
      "Cache-Control": "no-store",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    response.end(body);
  });

  return new Promise((resolve, reject) => {
    const fail = (error: Error) => {
      server.close();
      reject(error);
    };
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", fail);
      const address = server.address();
      if (!isAddress(address)) {
        server.close();
        reject(new Error("Could not open a local address for the exported file."));
        return;
      }
      let closed = false;
      resolve({
        url: `http://127.0.0.1:${address.port}/`,
        close: () => {
          if (closed) {
            return;
          }
          closed = true;
          server.close();
        },
      });
    });
  });
}

function isAddress(address: string | AddressInfo | null): address is AddressInfo {
  return address !== null && typeof address !== "string";
}

/** Lets a webview show the exported page, including its embedded images. */
export function withWebviewPolicy(html: string): string {
  const policy = [
    `<meta http-equiv="Content-Security-Policy" content="`,
    `default-src 'none'; `,
    `img-src data:; `,
    `style-src 'unsafe-inline'; `,
    `font-src data:;">`,
  ].join("");
  const head = /<head[^>]*>/i.exec(html);
  if (head === null || head.index === undefined) {
    return `${policy}\n${html}`;
  }
  const at = head.index + head[0].length;
  return `${html.slice(0, at)}\n${policy}${html.slice(at)}`;
}
