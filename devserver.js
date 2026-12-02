// Local check only; not used on Vercel. It mimics the public/ (static) + api/ (functions) layout.
// Start with FLASH_API_KEY and CMC_API_KEY set in the environment:  node devserver.js
const http = require("http");
const fs = require("fs");
const path = require("path");
const handlers = { "/api/news": require("./api/news.js"), "/api/chart": require("./api/chart.js") };
const TYPES = { ".html": "text/html; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
                ".ico": "image/x-icon", ".gif": "image/gif", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json" };
const PUBLIC = path.join(__dirname, "public");

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");
  if (handlers[u.pathname]) {
    req.query = Object.fromEntries(u.searchParams);
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); return res; };
    return handlers[u.pathname](req, res);
  }
  const f = path.join(PUBLIC, u.pathname === "/" ? "index.html" : u.pathname);
  if (!f.startsWith(PUBLIC)) { res.statusCode = 404; return res.end("not found"); }
  fs.readFile(f, (e, b) => {
    if (e) { res.statusCode = 404; return res.end("not found"); }
    res.setHeader("Content-Type", TYPES[path.extname(f)] || "application/octet-stream");
    res.setHeader("Cache-Control", u.pathname.startsWith("/s/") ? "max-age=3600" : "no-store");
    res.end(b);
  });
});
const PORT = Number(process.env.PORT) || 8480;
server.listen(PORT, () => console.log("dev server on http://localhost:" + PORT));
