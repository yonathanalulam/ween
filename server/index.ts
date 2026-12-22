import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalog, comicById } from "./source";
import { boundedBody, remote } from "./network";
import { cacheRoot, cleanCache, jobById, prepare, publicJob } from "./reader";
import { normaliseImage } from "./images";
import { browserBoundary, sameSiteWrites, clientError } from "./security";

export const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        frameSrc: ["'none'"],
        workerSrc: ["'self'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests:
          process.env.NODE_ENV === "production" ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(browserBoundary);
app.use("/api", sameSiteWrites);
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 600,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);
app.use(express.json({ limit: "12kb" }));
app.use("/api", (req, res, next) => {
  if (req.method === "POST") {
    const origin = req.get("origin");
    const allowed = process.env.PUBLIC_ORIGIN;
    if (
      req.get("sec-fetch-site") === "cross-site" ||
      (origin && new URL(origin).host !== req.get("host") && origin !== allowed)
    ) {
      res
        .status(403)
        .json({ error: "This request must come from the reading room." });
      return;
    }
  }
  next();
});
app.get("/api/health", (_, res) => res.json({ ok: true }));
app.get("/api/catalog", async (req, res) => {
  const q = String(req.query.q || "").slice(0, 160);
  const publisher = String(req.query.publisher || "All");
  const page = Math.max(1, Math.min(500, Number(req.query.page) || 1));
  res.json(await catalog(q, page, publisher));
});
app.get("/api/comics/:id", async (req, res) =>
  res.json(await comicById(req.params.id)),
);
app.get("/api/covers/:id", async (req, res) => {
  const comic = await comicById(req.params.id);
  if (!comic.cover) {
    res.sendStatus(404);
    return;
  }
  const host = new URL(comic.cover).hostname;
  if (!(
    host === "getcomics.org" ||
    host.endsWith(".getcomics.org") ||
    /^i\d\.wp\.com$/.test(host)
  )) {
    res.sendStatus(404);
    return;
  }
  const response = await remote(comic.cover);
  const type = response.headers.get("content-type") || "";
  if (!/^image\/(jpeg|png|webp|gif|avif)/.test(type)) {
    await response.body?.cancel();
    res.sendStatus(404);
    return;
  }
  res
    .set({
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=86400",
    })
    .send(
      await normaliseImage(await boundedBody(response, 12 * 1024 * 1024), true),
    );
});
app.post(
  "/api/reader",
  rateLimit({ windowMs: 60_000, limit: 12 }),
  async (req, res) => {
    if (
      !req.body ||
      Array.isArray(req.body) ||
      typeof req.body.comicId !== "string" ||
      !/^\d{1,10}$/.test(req.body.comicId) ||
      Object.keys(req.body).some(
        (key) => !["comicId", "linkIndex"].includes(key),
      )
    ) {
      res.status(400).json({ error: "Choose a valid comic." });
      return;
    }
    const comic = await comicById(String(req.body.comicId));
    const option = req.body.linkIndex;
    if (
      option !== undefined &&
      (!Number.isInteger(option) || option < 0 || option >= comic.links.length)
    ) {
      res.status(400).json({ error: "Choose a valid copy." });
      return;
    }
    res.json(prepare(comic, option));
  },
);
app.get("/api/reader/:id", (req, res) => {
  const job = jobById(req.params.id);
  if (!job) {
    res.status(404).json({
      error:
        "This reading session has expired. Close the reader and open the comic again.",
    });
    return;
  }
  res.json(publicJob(job));
});
app.use(
  "/api/pages",
  (req, res, next) => {
    const id = req.path.split("/")[1];
    const job = jobById(id);
    if (!job || job.state !== "ready") {
      res.sendStatus(404);
      return;
    }
    next();
  },
  express.static(cacheRoot, {
    maxAge: "1h",
    setHeaders(res) {
      res.setHeader("Cache-Control", "private, max-age=3600");
    },
    dotfiles: "deny",
    index: false,
    fallthrough: false,
  }),
);
app.use("/api", (_, res) =>
  res.status(404).json({ error: "That page could not be found." }),
);
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
app.use(express.static(path.join(root, "dist")));
app.get("/{*path}", (_, res) =>
  res.sendFile(path.join(root, "dist/index.html")),
);
app.use(
  (
    error: Error & { status?: number },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error("Reader request failed:", error.name);
    res
      .status(
        error.status && error.status >= 400 && error.status < 500
          ? error.status
          : 502,
      )
      .json({
        error: clientError(error),
      });
  },
);
if (process.env.VITEST !== "true") {
  await cleanCache();
  setInterval(
    () => void cleanCache().catch(console.error),
    15 * 60_000,
  ).unref();
  app.listen(Number(process.env.PORT) || 3001, "0.0.0.0", () =>
    console.log(`Ween is ready on port ${process.env.PORT || 3001}`),
  );
}
