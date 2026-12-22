import { createRemoteJWKSet, jwtVerify } from "jose";
import { edgeCatalog, edgeComic } from "./catalog";
export type EdgeEnv = {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ALLOWED_EMAILS?: string;
};
export const edgeHeaders: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; font-src 'self'; manifest-src 'self'",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), accelerometer=(), gyroscope=(), magnetometer=(), bluetooth=(), usb=(), serial=(), hid=(), midi=(), payment=(), display-capture=(), clipboard-read=(), local-network-access=(), fullscreen=(self), screen-wake-lock=(self)",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000",
  "Cache-Control": "private,no-cache",
  "X-DNS-Prefetch-Control": "off",
};
const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
export async function requireAccess(request: Request, env: EdgeEnv) {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ALLOWED_EMAILS)
    return false;
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN))
    return false;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || token.length > 16384) return false;
  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  let jwks = keys.get(issuer);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keys.set(issuer, jwks);
  }
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ["RS256"],
    });
    return (
      typeof payload.email === "string" &&
      env.ALLOWED_EMAILS.toLowerCase()
        .split(",")
        .map((s) => s.trim())
        .includes(payload.email.toLowerCase())
    );
  } catch {
    return false;
  }
}
export function safeUpstream(value: string) {
  const url = new URL(value);
  // Only source-owned download hosts; never proxy client-supplied arbitrary URLs.
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !["80", "443"].includes(url.port))
  )
    throw new Error("Unsupported comic host.");
  const host = url.hostname.toLowerCase();
  if (!(
    host === "getcomics.org" ||
    host.endsWith(".getcomics.org") ||
    host === "getcomics.info" ||
    host.endsWith(".comicfiles.ru") ||
    host === "comicfiles.ru" ||
    host === "pixeldrain.com" ||
    host === "pixeldrain.net" ||
    /^i\d\.wp\.com$/.test(host)
  ))
    throw new Error(
      "This copy is not supported by the free reader. Choose a direct or Pixeldrain copy.",
    );
  if (url.protocol === "http:") {
    url.protocol = "https:";
    url.port = "";
  }
  return url;
}
async function upstream(
  value: string,
  range?: string,
  redirects = 0,
): Promise<Response> {
  let url = safeUpstream(value);
  const pixel =
    url.hostname.match(/^pixeldrain\.(com|net)$/) &&
    url.pathname.match(/^\/u\/([a-zA-Z0-9]+)$/);
  if (pixel)
    url = new URL(`https://pixeldrain.com/api/file/${pixel[1]}?download`);
  const response = await fetch(url, {
    redirect: "manual",
    headers: {
      ...(range ? { Range: range } : {}),
      "Accept-Encoding": "identity",
    },
    signal: AbortSignal.timeout(45000),
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || redirects >= 6)
      throw new Error("This copy has too many redirects.");
    return upstream(new URL(location, url).href, range, redirects + 1);
  }
  return response;
}
export async function edgeApi(
  request: Request,
  cache: Cache,
): Promise<Response> {
  const url = new URL(request.url);
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  if (request.method !== "GET")
    return json({ error: "Only reading requests are supported." }, 405);
  if (url.pathname === "/api/platform")
    return json({ archiveMode: "browser", maxFullArchiveMB: 96 });
  if (url.pathname === "/api/health") return json({ ok: true, mode: "free" });
  if (url.pathname === "/api/catalog")
    return json(await edgeCatalog(url, cache));
  const id = url.pathname.match(
    /^\/api\/(?:comics|covers|archive)\/(\d{1,10})$/,
  )?.[1];
  if (!id) return json({ error: "Not found." }, 404);
  const comic = await edgeComic(id, cache);
  if (url.pathname.startsWith("/api/comics/")) return json(comic);
  if (url.pathname.startsWith("/api/covers/")) {
    if (!comic.cover) return new Response(null, { status: 404 });
    const response = await upstream(comic.cover);
    if (
      !response.ok ||
      !/^image\/(jpeg|png|webp|gif|avif)/.test(
        response.headers.get("content-type") || "",
      ) ||
      Number(response.headers.get("content-length")) > 12 * 1024 * 1024
    ) {
      await response.body?.cancel();
      return new Response(null, { status: 404 });
    }
    return new Response(response.body, {
      headers: {
        "Content-Type": response.headers.get("content-type")!,
        "Cache-Control": "private,max-age=86400",
      },
    });
  }
  const copy = Number(url.searchParams.get("copy") || 0);
  if (!Number.isInteger(copy) || copy < 0 || copy >= comic.links.length)
    return json({ error: "Choose a valid copy." }, 400);
  const range = request.headers.get("range");
  if (range && !/^bytes=(?:\d+-\d+|-\d+)$/.test(range))
    return json({ error: "Invalid page range." }, 400);
  if (range) {
    const match = range.match(/^bytes=(\d+)-(\d+)$/);
    if (
      match &&
      (Number(match[2]) < Number(match[1]) ||
        Number(match[2]) - Number(match[1]) > 34 * 1024 * 1024)
    )
      return json({ error: "Page range exceeds the reading limit." }, 400);
    if (range.startsWith("bytes=-") && Number(range.slice(7)) > 2 * 1024 * 1024)
      return json({ error: "Invalid archive index range." }, 400);
  }
  const response = await upstream(comic.links[copy].url, range || undefined);
  if (
    !response.ok ||
    /text\/html|application\/json/.test(
      response.headers.get("content-type") || "",
    )
  ) {
    await response.body?.cancel();
    return json(
      {
        error:
          "This host requires verification or has no direct file. Choose another copy.",
      },
      502,
    );
  }
  if (
    response.status === 200 &&
    Number(response.headers.get("content-length")) > 96 * 1024 * 1024
  ) {
    await response.body?.cancel();
    return json(
      {
        error:
          "This host cannot stream this large comic. Choose another direct copy.",
      },
      413,
    );
  }
  const headers = new Headers({
    "Content-Type": "application/octet-stream",
    "Cache-Control": "private,no-store",
  });
  for (const name of ["content-length", "content-range", "accept-ranges"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}
