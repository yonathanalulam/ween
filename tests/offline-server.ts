// A deterministic origin for real service-worker tests. Never included in production.
import express from "express";
import path from "node:path";
import { comic, pixel, zipFile } from "./fixtures";
const app = express();
const bundle = path.resolve(
  process.env.WEEN_TEST_BUNDLE === "ios" ? "dist-ios" : "dist",
);
app.use(express.json());
app.get("/api/health", (_, res) => res.json({ ok: true }));
app.get("/api/platform", (req, res) =>
  res.json({
    archiveMode: req.headers.cookie?.includes("ween_test_browser=1")
      ? "browser"
      : "server",
  }),
);
const archive = zipFile(
  [1, 2, 3].map((n) => ({ name: `${n}.png`, data: pixel })),
);
app.get("/api/archive/42", (req, res) => {
  const range = req.headers.range;
  let start = 0,
    end = archive.length - 1;
  if (range) {
    const suffix = range.match(/^bytes=-(\d+)$/),
      explicit = range.match(/^bytes=(\d+)-(\d+)$/);
    if (suffix) start = Math.max(0, archive.length - Number(suffix[1]));
    else if (explicit) {
      start = Number(explicit[1]);
      end = Number(explicit[2]);
    }
    res
      .status(206)
      .set("Content-Range", `bytes ${start}-${end}/${archive.length}`);
  }
  res.type("application/octet-stream").send(archive.subarray(start, end + 1));
});
app.get("/api/catalog", (_, res) =>
  res.json({ items: [comic], hasMore: false }),
);
app.get("/api/comics/42", (_, res) => res.json(comic));
app.get("/api/comics/99", (_, res) =>
  res.json({ ...comic, id: "99", title: "A Slow Adventure #1 (2026)" }),
);
app.get("/api/covers/:id", (_, res) => res.type("png").send(pixel));
app.post("/api/reader", (req, res) =>
  res.json({
    id: `offline-fixture-${req.body.comicId}`,
    state: "ready",
    progress: 100,
    pages: [1, 2, 3].map(
      (n) =>
        `/api/pages/${req.body.comicId === "99" ? "slow" : "fixture"}/${n}.png`,
    ),
  }),
);
app.get("/api/pages/fixture/:page", (_, res) => res.type("png").send(pixel));
app.get("/api/pages/slow/:page", (req, res) => {
  setTimeout(
    () => res.type("png").send(pixel),
    req.params.page === "2.png" ? 1800 : 0,
  );
});
app.use(express.static(bundle));
app.get("/{*path}", (_, res) => res.sendFile(path.join(bundle, "index.html")));
app.listen(Number(process.env.WEEN_TEST_PORT) || 3002, "127.0.0.1", () =>
  console.log("Offline fixture origin ready"),
);
