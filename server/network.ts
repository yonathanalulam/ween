import { lookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch } from "undici";

export function isPublicAddress(address: string) {
  try {
    return ipaddr.process(address).range() === "unicast";
  } catch {
    return false;
  }
}
const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true })
    .then((addresses) => {
      if (
        !addresses.length ||
        addresses.some((a) => !isPublicAddress(a.address))
      )
        throw new Error("This host is not a public internet address.");
      const args = options.all
        ? [null, addresses]
        : [null, addresses[0].address, addresses[0].family];
      Reflect.apply(callback, null, args);
    })
    .catch((error) => callback(error, "", 4));
};
const dispatcher = new Agent({
  connect: { lookup: safeLookup, timeout: 20_000 },
});
export function checkedUrl(value: string) {
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !["80", "443"].includes(url.port))
  )
    throw new Error("Unsupported link.");
  if (url.hostname === "localhost" || url.hostname.endsWith(".local"))
    throw new Error("Private hosts are not supported.");
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (ipaddr.isValid(literal) && !isPublicAddress(literal))
    throw new Error("Private hosts are not supported.");
  return url;
}
export async function remote(
  value: string,
  signal = AbortSignal.timeout(45_000),
  redirects = 0,
): Promise<Awaited<ReturnType<typeof fetch>>> {
  const url = checkedUrl(value);
  const response = await fetch(url, {
    dispatcher,
    redirect: "manual",
    signal,
    headers: {
      "User-Agent": "Ween/1.0 (personal comic reader)",
      Accept: "*/*",
    },
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || redirects >= 6)
      throw new Error("Too many redirects from the comic host.");
    return remote(new URL(location, url).href, signal, redirects + 1);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      response.status === 403
        ? "This host requires browser verification. Try another copy or open the source."
        : `The comic host returned ${response.status}. Try another copy.`,
    );
  }
  return response;
}
export async function boundedBody(
  response: Awaited<ReturnType<typeof remote>>,
  max = 8 * 1024 * 1024,
) {
  const chunks: Buffer[] = [];
  let size = 0;
  if (!response.body) throw new Error("The source returned an empty response.");
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > max) {
      await response.body.cancel().catch(() => {});
      throw new Error("The source response is too large.");
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
