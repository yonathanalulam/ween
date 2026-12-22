const SHELL = "ween-shell-__VERSION__";
const SHELL_FILES = __ASSETS__;
const RUNTIME = "ween-catalog-v1";
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("ween-shell-") && key !== SHELL)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
async function networkFirst(request, navigation = false) {
  try {
    const response = await fetch(
      request,
      navigation ? { signal: AbortSignal.timeout(4000) } : undefined,
    );
    if (!response.ok) throw new Error("Unavailable");
    if (!navigation && !response.redirected && (response.headers.get("content-type") || "").includes("application/json")) {
      const cache = await caches.open(RUNTIME);
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - 30)))
        await cache.delete(key);
    }
    return response;
  } catch {
    const cached = navigation
      ? await (await caches.open(SHELL)).match("/index.html")
      : await caches.match(request);
    return (
      cached ||
      new Response(
        JSON.stringify({
          error:
            "You’re offline. Open My library to read comics kept on this device.",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      )
    );
  }
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/__offline/")) {
    event.respondWith(
      caches
        .match(request)
        .then(
          (response) =>
            response ||
            new Response(
              "This page is no longer stored. Connect and resume its download.",
              { status: 404 },
            ),
        ),
    );
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, true));
    return;
  }
  if (
    url.pathname.startsWith("/assets/") ||
    SHELL_FILES.includes(url.pathname)
  ) {
    event.respondWith(
      caches
        .open(SHELL)
        .then(async (cache) => (await cache.match(request)) || fetch(request)),
    );
    return;
  }
  if (url.pathname.startsWith("/api/covers/")) {
    event.respondWith(
      caches.match(request).then((response) => response || fetch(request)),
    );
    return;
  }
  if (
    url.pathname.startsWith("/api/catalog") ||
    /^\/api\/comics\/\d+$/.test(url.pathname)
  )
    event.respondWith(networkFirst(request));
});
