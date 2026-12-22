import { beforeAll, afterAll, it, expect, vi } from "vitest";
import type { Server } from "node:http";
import { pixel, zipFile } from "./fixtures";

vi.mock("../server/network", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/network")>();
  return {
    ...actual,
    remote: vi.fn(async (value: string) => {
      const archive = value.includes("files.example.com");
      const body = archive
        ? zipFile([
            { name: "001.png", data: pixel },
            { name: "002.png", data: pixel },
          ])
        : Buffer.from(
            JSON.stringify({
              id: 42,
              title: { rendered: "Test comic #1 (2026)" },
              date: "2026-12-21",
              link: "https://getcomics.org/other-comics/test/",
              content: {
                rendered:
                  '<p>A long description of a comic that is used to verify the complete reading flow.</p><a href="https://files.example.com/comic.cbz">DOWNLOAD NOW</a>',
              },
            }),
          );
      return {
        url: value,
        headers: new Headers({
          "content-type": archive ? "application/zip" : "application/json",
          "content-length": String(body.length),
        }),
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(body);
            controller.close();
          },
        }),
      };
    }),
  };
});

let server: Server;
let base: string;
beforeAll(async () => {
  const { app } = await import("../server/index");
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

it("prepares a comic through the API, extracts in a subprocess, serves pages, and reuses the ready session", async () => {
  const response = await fetch(`${base}/api/reader`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ comicId: "42" }),
  });
  expect(response.status).toBe(200);
  const job = await response.json();
  let ready: { state: string; pages: string[]; error?: string };
  await vi.waitFor(
    async () => {
      ready = await (await fetch(`${base}/api/reader/${job.id}`)).json();
      expect(ready.state, ready.error).toBe("ready");
    },
    { timeout: 15000, interval: 50 },
  );
  expect(ready!.pages).toHaveLength(2);
  const page = await fetch(base + ready!.pages[0]);
  expect(page.status).toBe(200);
  expect(page.headers.get("content-type")).toContain("image/webp");
  expect((await page.arrayBuffer()).byteLength).toBeGreaterThan(0);
  const duplicate = await (
    await fetch(`${base}/api/reader`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comicId: "42" }),
    })
  ).json();
  expect(duplicate.id).toBe(job.id);
  expect(duplicate.state).toBe("ready");
});
it("rejects invalid copies and requests from another website", async () => {
  const response = await fetch(`${base}/api/reader`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ comicId: "42", linkIndex: 20 }),
  });
  expect(response.status).toBe(400);
  const crossSite = await fetch(`${base}/api/reader`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://another.example",
      "Sec-Fetch-Site": "cross-site",
    },
    body: JSON.stringify({ comicId: "42" }),
  });
  expect(crossSite.status).toBe(403);
  const invalidJson = await fetch(`${base}/api/reader`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{bad",
  });
  expect(invalidJson.status).toBe(400);
});
it('disables phone hardware access, framing, content sniffing, and non-JSON writes',async()=>{
 const response=await fetch(`${base}/api/health`);
 expect(response.headers.get('permissions-policy')).toContain('camera=()');
 expect(response.headers.get('permissions-policy')).toContain('microphone=()');
 expect(response.headers.get('permissions-policy')).toContain('geolocation=()');
 expect(response.headers.get('x-content-type-options')).toBe('nosniff');
 expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
 const upload=await fetch(`${base}/api/reader`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:'not an allowed upload'});expect(upload.status).toBe(415);
 const invalid=await fetch(`${base}/api/reader`,{method:'POST',headers:{'Content-Type':'application/json'},body:'null'});expect(invalid.status).toBe(400);
});
