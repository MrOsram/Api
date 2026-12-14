/**
 * Static preview server for ./site with `Cache-Control: no-store`.
 *
 *   node scripts/preview.mjs [port]     (default 4173)
 *
 * python's http.server sends no cache headers, so a browser may keep serving a
 * stale index.html across rebuilds — which looks exactly like "the site does
 * not come up". Everything here is always revalidated.
 */
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "site");
const port = Number(process.argv[2] || 4173);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Allow: "GET, HEAD" }).end("405 Method Not Allowed");
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }).end("400 Bad Request");
    return;
  }
  try {
    let rel = normalize(pathname).replace(/^[/\\]+/, "");
    if (!rel || rel === ".") rel = "index.html";
    let file = join(root, rel);
    // path traversal guard
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403, { "Content-Type": "text/plain" }).end("403");
      return;
    }
    let status = 200;
    let st = null;
    try {
      st = statSync(file);
      if (st.isDirectory()) {
        file = join(file, "index.html");
        st = statSync(file);
      }
    } catch {
      status = 404;
      file = join(root, "404.html");
      st = statSync(file);
    }
    res.writeHead(status, {
      "Content-Type": TYPES[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      "Content-Length": st.size,
    });
    if (req.method === "HEAD") res.end();
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(500, { "Content-Type": "text/plain" }).end("500");
  }
}).listen(port, "0.0.0.0", () => {
  process.stdout.write(`preview: http://0.0.0.0:${port}  →  ${root}\n`);
});
