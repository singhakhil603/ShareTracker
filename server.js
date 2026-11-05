// A tiny local web server for ShareTracker. Run: node server.js
const http = require("http");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const contentTypes = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" };

http.createServer((request, response) => {
  const requestedPath = request.url === "/" ? "/index.html" : decodeURIComponent(request.url);
  const filePath = path.resolve(root, `.${requestedPath}`);
  if (!filePath.startsWith(root)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end("Not found");
      return;
    }
    response.writeHead(200, { "Content-Type": `${contentTypes[path.extname(filePath)] || "application/octet-stream"}; charset=utf-8` });
    response.end(content);
  });
}).listen(8000, () => console.log("ShareTracker is running at http://localhost:8000"));
