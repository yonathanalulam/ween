import { requireAccess, edgeApi, edgeHeaders, type EdgeEnv } from "../edge/app";
export const onRequest: PagesFunction<EdgeEnv> = async (context) => {
  if (!(await requireAccess(context.request, context.env)))
    return new Response(
      "Private reading room. Sign in through Cloudflare Access to continue.",
      { status: 403, headers: edgeHeaders },
    );
  try {
    const response = new URL(context.request.url).pathname.startsWith("/api/")
      ? await edgeApi(
          context.request,
          (caches as unknown as { default: Cache }).default,
        )
      : await context.next();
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
};
