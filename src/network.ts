import { CapacitorHttp } from "@capacitor/core";
import { isNative } from "./native";
import { readSnapshot, writeSnapshot } from "./native-cache";

const ORIGIN = "https://readween.pages.dev";
export async function readingFetch(
  input: string,
  options: RequestInit = {},
): Promise<Response> {
  if (!isNative || !input.startsWith("/api/")) return fetch(input, options);
  if (options.signal?.aborted)
    throw new DOMException("Cancelled", "AbortError");
  const url = new URL(input, ORIGIN);
  if (
    url.origin !== ORIGIN ||
    !/^\/api\/(platform|health|catalog|comics\/\d+|covers\/\d+|archive\/\d+)$/.test(
      url.pathname,
    )
  )
    throw new Error("Unsupported reading request.");
  if (options.method && options.method !== "GET")
    throw new Error("Only reading requests are allowed.");
  const binary = /^\/api\/(archive|covers)\//.test(url.pathname);
  const request = CapacitorHttp.get({
    url: url.href,
    headers: Object.fromEntries(new Headers(options.headers)),
    responseType: binary ? "arraybuffer" : "json",
    connectTimeout: 15000,
    readTimeout: 45000,
    disableRedirects: true,
  });
  let onAbort: (() => void) | undefined;
  try {
    const result = await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        onAbort = () => reject(new DOMException("Cancelled", "AbortError"));
        options.signal?.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    const headers = new Headers(result.headers);
    let body: BodyInit;
    if (
      binary &&
      typeof result.data === "string" &&
      !headers.get("content-type")?.includes("json")
    ) {
      if (result.data.length > 136 * 1024 * 1024)
        throw new Error("This copy exceeds the download limit.");
      body = Uint8Array.from(atob(result.data), (char) => char.charCodeAt(0));
    } else body = JSON.stringify(result.data);
    return new Response(body, { status: result.status, headers });
  } finally {
    if (onAbort) options.signal?.removeEventListener("abort", onAbort);
  }
}
const refreshing = new Map<string, Promise<unknown>>();
export async function nativeJSON<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const cached = await readSnapshot(url);
  const fresh = () => {
    let task = refreshing.get(url);
    if (!task) {
      task = readingFetch(url)
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error || "The reading room is unavailable.");
          await writeSnapshot(url, data).catch(() => {});
          return data;
        })
        .finally(() => refreshing.delete(url));
      refreshing.set(url, task);
    }
    return task as Promise<T>;
  };
  if (options?.signal?.aborted)
    throw new DOMException("Cancelled", "AbortError");
  // Open the shelves immediately; update the snapshot for next visit in the background.
  if (cached) {
    if (navigator.onLine) void fresh().catch(() => {});
    return cached as T;
  }
  return fresh();
}
