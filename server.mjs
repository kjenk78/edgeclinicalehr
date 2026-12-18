// Static delivery for the fictional-data prototype only.
// Google Cloud Run handles TLS and (when configured) IAM authentication.
import http from "node:http";
import { readFileSync } from "node:fs";

const port = Number(process.env.PORT || "8080");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port");
}

const asset = (name, contentType) => ({
  body: readFileSync(new URL("./dist/" + name, import.meta.url)),
  contentType
});
const home = asset("index.html", "text/html; charset=utf-8");
const assets = new Map([
  ["/", home],
  ["/index.html", home],
  ["/workspace.html", asset("workspace.html", "text/html; charset=utf-8")],
  ["/style.css", asset("style.css", "text/css; charset=utf-8")],
  ["/app.js", asset("app.js", "text/javascript; charset=utf-8")],
  ["/health", {body: Buffer.from("ok\n"), contentType: "text/plain; charset=utf-8"}],
  ["/healthz", {body: Buffer.from("ok\n"), contentType: "text/plain; charset=utf-8"}],
]);

// Public address. Other custom domains (www, edgeehr.com) redirect here.
const CANONICAL_HOST = "edgeclinicalehr.com";
const REDIRECT_HOSTS = new Set(["www.edgeclinicalehr.com", "edgeehr.com", "www.edgeehr.com"]);
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow"
};

const server = http.createServer((request, response) => {
  const send = (code, body, contentType = "text/plain; charset=utf-8", extra = {}) => {
    response.writeHead(code, {
      ...headers,
      ...extra,
      "Content-Type": contentType,
      "Content-Length": body.length
    });
    response.end(request.method === "HEAD" ? undefined : body);
  };
  if (!["GET", "HEAD"].includes(request.method)) {
    return send(405, Buffer.from("Method not allowed\n"), undefined, {"Allow": "GET, HEAD"});
  }

  const host = String(request.headers.host || "").toLowerCase().replace(/:\d+$/, "");
  if (REDIRECT_HOSTS.has(host)) {
    const target = "https://" + CANONICAL_HOST + (request.url || "/");
    return send(301, Buffer.from("Moved to " + target + "\n"), undefined, {"Location": target});
  }

  // Serve only the explicitly-listed prototype files. No arbitrary filesystem access.
  const path = (request.url || "").split("?")[0];
  const entry = assets.get(path);
  if (!entry) return send(404, Buffer.from("Not found\n"));
  send(200, entry.body, entry.contentType);
});
server.listen(port, "0.0.0.0", () => {
  console.log("EdgeClinical fictional-data preview listening on port " + port);
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
