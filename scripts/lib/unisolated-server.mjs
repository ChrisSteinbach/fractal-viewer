/** The built app as the live site serves it: without the isolation headers,
 * which GitHub Pages cannot send. A first visit therefore installs the service
 * worker and reloads itself once (src/app/register-sw.ts); a server that sends
 * them never gets there. */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST_DIR = fileURLToPath(new URL("../../dist/app", import.meta.url));

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};
const DEFAULT_MIME_TYPE = "application/octet-stream";

/** Resolve a request pathname against the build, refusing to leave it: the
 * absolute path, or `null` if the request would escape (path traversal via
 * `..` segments, decoded or not). */
function resolveRequestPath(pathname) {
  const decoded = decodeURIComponent(pathname);
  const relative = decoded === "/" ? "index.html" : `.${decoded}`;
  const resolved = path.resolve(DIST_DIR, relative);
  if (resolved !== DIST_DIR && !resolved.startsWith(DIST_DIR + path.sep))
    return null;
  return resolved;
}

async function handleRequest(req, res, beforeWorker) {
  const { pathname } = new URL(req.url ?? "/", "http://unisolated.invalid");
  const refuse = (status, reason) => {
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`${reason}\n`);
  };
  let filePath = resolveRequestPath(pathname);
  if (!filePath) {
    refuse(403, "Forbidden: path traversal rejected");
    return;
  }
  let stats = await stat(filePath).catch(() => null);
  if (stats?.isDirectory()) {
    filePath = path.join(filePath, "index.html");
    stats = await stat(filePath).catch(() => null);
  }
  if (!stats?.isFile()) {
    refuse(404, `Not found: ${pathname}`);
    return;
  }
  const body = await readFile(filePath);
  if (pathname === "/sw.js") await beforeWorker();
  res.writeHead(200, {
    "Content-Type":
      MIME_TYPES[path.extname(filePath).toLowerCase()] ?? DEFAULT_MIME_TYPE,
    "Content-Length": body.length,
  });
  res.end(body);
}

/** Serve `dist/app` on a free port of this machine. The service worker's
 * script alone is held back until `beforeWorker` resolves: the first visit's
 * reload cannot come before that. */
export async function serveUnisolated(beforeWorker) {
  const server = createServer((req, res) => {
    handleRequest(req, res, beforeWorker).catch((err) => {
      console.error(
        `[unisolated-server] ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
      );
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      }
      res.end("Internal server error\n");
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
