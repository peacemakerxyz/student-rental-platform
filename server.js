const http = require("http"),
  fs = require("fs"),
  path = require("path");
const root = __dirname,
  up = path.join(root, "uploads");
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".gif": "image/gif",
};
fs.mkdirSync(up, { recursive: true });
http
  .createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/upload") {
      const name = (req.headers["x-filename"] || "photo.jpg").replace(
        /[^a-zA-Z0-9._-]/g,
        "_",
      );
      const file = Date.now() + "-" + name;
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > 8e6) {
          res.writeHead(413);
          res.end();
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => {
        fs.writeFile(path.join(up, file), Buffer.concat(chunks), (err) => {
          res.writeHead(err ? 500 : 200, {
            "Content-Type": "application/json",
          });
          res.end(
            JSON.stringify(
              err ? { error: "save failed" } : { url: "/uploads/" + file },
            ),
          );
        });
      });
      return;
    }
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    const f = path.join(root, path.normalize(p));
    if (!f.startsWith(root)) {
      res.writeHead(403);
      return res.end();
    }
    fs.readFile(f, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end("Not found");
      }
      res.writeHead(200, {
        "Content-Type":
          types[path.extname(f).toLowerCase()] || "application/octet-stream",
      });
      res.end(data);
    });
  })
  .listen(3000, () => console.log("http://localhost:3000"));
