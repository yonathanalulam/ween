// Local-only integration harness for the free edge API, without a production login.
import express from "express";
import { Readable } from "node:stream";
import path from "node:path";
import { edgeApi, edgeHeaders } from "../edge/app";
const stored = new Map<string, Response>();
const cache = {
  match: async (key: string | Request) =>
    stored.get(typeof key === "string" ? key : key.url)?.clone(),
  put: async (key: string | Request, response: Response) => {
    if (stored.size > 100) stored.clear();
    stored.set(typeof key === "string" ? key : key.url, response.clone());
  },
} as unknown as Cache;
const app = express();
app.use((_req, res, next) => {
  for (const [name, value] of Object.entries(edgeHeaders))
    res.setHeader(name, value);
  next();
});
app.use("/api", async (req, res) => {
  try {
    const response = await edgeApi(
      new Request(`http://127.0.0.1:3003${req.originalUrl}`, {
        headers: req.headers.range ? { Range: req.headers.range } : {},
      }),
      cache,
    );
    res.status(response.status);
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (response.body)
      Readable.fromWeb(
        response.body as import("node:stream/web").ReadableStream,
      )
        .on("error", () => res.destroy())
        .pipe(res);
    else res.end();
  } catch {
    if (!res.headersSent)
      res.status(502).json({ error: "Source unavailable." });
    else res.destroy();
  }
});
app.use(express.static(path.resolve("dist")));
app.listen(3003, "127.0.0.1", () => console.log("Local edge harness on 3003"));
