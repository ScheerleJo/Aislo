import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

/** Kleiner HTTP-Server, der die Test-Seiten ausliefert (statt echter Rezeptseiten). */
export async function startFixtureServer(): Promise<{ url: string; server: Server; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/weiter") {
      res.writeHead(302, { location: "/rezept/emmi-rosenkohlsuppe" });
      return res.end();
    }
    if (url.pathname === "/schleife") {
      res.writeHead(302, { location: "/schleife" });
      return res.end();
    }
    if (url.pathname === "/bild.jpg") {
      res.writeHead(200, { "content-type": "image/jpeg" });
      return res.end("JPEG");
    }
    if (url.pathname === "/riesig") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end("x".repeat(200_000));
    }
    if (url.pathname === "/langsam") {
      setTimeout(() => res.end("<html></html>"), 2000);
      return;
    }
    const match = url.pathname.match(/^\/rezept\/([\w-]+)$/);
    if (match) {
      try {
        const html = readFileSync(path.join(dir, `${match[1]}.html`));
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(html);
      } catch {
        /* 404 unten */
      }
    }
    res.writeHead(404, { "content-type": "text/html" });
    res.end("<h1>404</h1>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    server,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
