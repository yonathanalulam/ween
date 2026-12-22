import { edgeApi, edgeHeaders } from "./app";

// Best-effort per-isolate limits: no paid bindings or user identifiers are stored.
export class FreeRateLimiter {
  private clients = new Map<
    string,
    { reset: number; requests: number; archives: number }
  >();
  allow(request: Request, now = Date.now()) {
    const ip = (request.headers.get("cf-connecting-ip") || "unknown").slice(
      0,
      128,
    );
    let client = this.clients.get(ip);
    if (!client || client.reset <= now) {
      if (this.clients.size >= 2048)
        for (const [key, value] of this.clients)
          if (value.reset <= now) this.clients.delete(key);
      if (this.clients.size >= 2048 && !this.clients.has(ip)) return false;
      client = { reset: now + 60_000, requests: 0, archives: 0 };
      this.clients.set(ip, client);
    }
    client.requests++;
    if (new URL(request.url).pathname.startsWith("/api/archive/"))
      client.archives++;
    return client.requests <= 600 && client.archives <= 480;
  }
}
const limiter = new FreeRateLimiter();
export async function publicHandler(
  request: Request,
  cache: Cache,
  next: () => Promise<Response>,
) {
  const url = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method))
    return Response.json(
      { error: "This site only accepts reading requests." },
      { status: 405, headers: { ...edgeHeaders, Allow: "GET, HEAD" } },
    );
  if (url.pathname.startsWith("/api/")) {
    if (request.headers.get("sec-fetch-site") === "cross-site")
      return Response.json(
        { error: "Open Ween to use its reader." },
        { status: 403, headers: edgeHeaders },
      );
    if (!limiter.allow(request))
      return Response.json(
        { error: "Too many reading requests. Wait a minute and try again." },
        { status: 429, headers: { ...edgeHeaders, "Retry-After": "60" } },
      );
  }
  try {
    const response = url.pathname.startsWith("/api/")
      ? await edgeApi(request, cache)
      : await next();
    const safe = new Response(response.body, response);
    for (const [name, value] of Object.entries(edgeHeaders))
      if (name !== "Cache-Control" || !safe.headers.has(name))
        safe.headers.set(name, value);
    return safe;
  } catch {
    return Response.json(
      { error: "This reading copy is unavailable. Try another direct copy." },
      { status: 502, headers: edgeHeaders },
    );
  }
}
