import assert from "node:assert/strict";
import { test } from "node:test";
import { serveHtml, withWebviewPolicy } from "../exportOpen";

test("the exported page is served only at the tunnel address", async () => {
  const body = new TextEncoder().encode("<!DOCTYPE html><title>Sample</title>");
  const served = await serveHtml(body);
  try {
    assert.match(served.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const response = await fetch(served.url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
    assert.equal(await response.text(), "<!DOCTYPE html><title>Sample</title>");
    const missing = await fetch(new URL("favicon.ico", served.url));
    assert.equal(missing.status, 404);
    served.close();
    served.close();
  } finally {
    served.close();
  }
});

test("an editor preview can show embedded images and styles", () => {
  const html = withWebviewPolicy("<head>\n<title>Sample</title>\n</head>");
  assert.match(html, /<head>\n<meta http-equiv="Content-Security-Policy"/);
  assert.match(html, /img-src data:/);
  assert.match(html, /style-src 'unsafe-inline'/);
  assert.match(html, /<title>Sample<\/title>/);
});
