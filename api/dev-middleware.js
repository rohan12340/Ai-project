// Connect middleware for `vite dev`: runs the same API code as Lambda, using the in-memory store.
import { dispatch } from "./handler.js";

export default function devApi(req, res, next) {
  if (!req.url.startsWith("/api/")) return next();
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; if (raw.length > 64 * 1024) req.destroy(); });
  req.on("end", async () => {
    const [path, query = ""] = req.url.split("?");
    const result = await dispatch({
      method: req.method,
      path,
      query,
      headers: req.headers,
      cookies: req.headers.cookie ? [req.headers.cookie] : [],
      rawBody: raw,
      sourceIp: req.socket.remoteAddress,
    });
    res.statusCode = result.status;
    if (!result.binary) res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    for (const [k, v] of Object.entries(result.headers || {})) res.setHeader(k, v);
    if (result.cookies?.length) res.setHeader("Set-Cookie", result.cookies);
    res.end(result.binary ? Buffer.from(result.binary) : JSON.stringify(result.body));
  });
}
