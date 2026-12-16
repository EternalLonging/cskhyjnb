const http = require("http");
const fs = require("fs");
const path = require("path");
const { resolveStaticPath } = require("./static-path");

const ROOT = path.resolve(__dirname);
const PORT = 3000;
const HOST = "127.0.0.1";
const AI_UPSTREAM = "https://api.deepseek.com/chat/completions";
const AI_MODEL = "deepseek-flash";

function loadLocalAiKey() {
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim();
  try {
    const envFile = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8");
    const line = envFile.split(/\r?\n/).find(entry => /^\s*DEEPSEEK_API_KEY\s*=/.test(entry));
    return line ? line.replace(/^\s*DEEPSEEK_API_KEY\s*=\s*/, "").replace(/^['"]|['"]$/g, "").trim() : "";
  } catch (_) {
    return "";
  }
}
const MIME = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
};

function createServer(rootDir = ROOT) {
  return http.createServer((req, res) => {
    if (req.method === "POST" && req.url.split("?")[0] === "/api/ai-chat") {
      handleDeepSeekProxy(req, res);
      return;
    }
    const resolved = resolveStaticPath(rootDir, req.url);
    if (!resolved.ok) {
      res.writeHead(resolved.statusCode);
      res.end(resolved.message);
      return;
    }

    const fp = resolved.filePath;
    try {
      const stat = fs.statSync(fp);
      const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      let ct = MIME[path.extname(fp).toLowerCase()] || "application/octet-stream";
      if (range && stat.isFile()) {
        const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2] || 0));
        const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
        if (start >= stat.size || start > end) {
          res.writeHead(416, { "Content-Range": `bytes */${stat.size}`, "Accept-Ranges": "bytes" });
          res.end();
          return;
        }
        res.writeHead(206, { "Content-Type": ct, "Content-Length": end - start + 1,
          "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
        fs.createReadStream(fp, { start, end }).pipe(res);
        return;
      }
      var data = fs.readFileSync(fp);
      if (ct.startsWith("text/") || ct === "application/javascript") ct += "; charset=utf-8";
      res.writeHead(200, { "Content-Type": ct, "Content-Length": data.length,
        "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
      res.end(data);
    } catch (e) {
      res.writeHead(404);
      res.end("Not found");
    }
  });
}

function handleDeepSeekProxy(req, res) {
  const apiKey = loadLocalAiKey();
  if (!apiKey) {
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "本地 AI 代理未配置 DEEPSEEK_API_KEY。" }));
    return;
  }

  (async () => {
    try {
      const rawBody = await new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", chunk => {
          size += chunk.length;
          if (size > 256 * 1024) {
            reject(new Error("AI 请求内容过大。"));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
      });
      let body;
      try {
        body = JSON.parse(rawBody || "{}");
      } catch (_) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "AI 请求格式无效。" }));
        return;
      }
      if (!body || !Array.isArray(body.messages) || !body.messages.length) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "AI 请求缺少对话内容。" }));
        return;
      }
      const upstream = await fetch(AI_UPSTREAM, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          ...body,
          model: AI_MODEL,
          max_tokens: Number(body.max_tokens) || 1400,
        }),
      });
      res.writeHead(upstream.status, {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      if (upstream.body) {
        for await (const chunk of upstream.body) res.write(chunk);
        res.end();
      } else {
        res.end(await upstream.text());
      }
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: error.message || "AI 服务连接失败。" }));
    }
  })();
}

function startServer({ rootDir = ROOT, port = PORT, logger = console.log } = {}) {
  const server = createServer(rootDir);
  return server.listen(port, HOST, () => logger(`Server: http://${HOST}:${server.address().port}`));
}

if (require.main === module) startServer();

module.exports = { createServer, startServer, HOST, PORT, ROOT };
