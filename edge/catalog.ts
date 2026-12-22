import { parse } from "node-html-parser";
import type { Comic } from "../src/types";
const SOURCE = "https://getcomics.org";
const text = (value = "") =>
  parse(value).textContent.replace(/\s+/g, " ").trim();
type Post = {
  id: number;
  title: { rendered: string };
  content?: { rendered: string };
  excerpt?: { rendered: string };
  link: string;
  date: string;
  jetpack_featured_media_url?: string;
};
export function postComic(post: Post): Comic {
  const title = text(post.title.rendered);
  const root = parse(post.content?.rendered || post.excerpt?.rendered || "");
  const anchors = root
    .querySelectorAll("a")
    .map((a) => ({
      label: text(a.innerHTML),
      url: a.getAttribute("href") || "",
    }))
    .filter((a) => /^https?:\/\//.test(a.url));
  const description =
    root
      .querySelectorAll("p")
      .map((p) => text(p.innerHTML))
      .find(
        (p) =>
          p.length > 50 &&
          !/Language\s*:|If you have|All of the comic|To extract|Want to see|broken links/i.test(
            p,
          ),
      ) || "";
  return {
    id: String(post.id),
    title,
    description,
    publisher: post.link.includes("/marvel/")
      ? "Marvel"
      : post.link.includes("/dc/")
        ? "DC"
        : "Independent",
    year: Number(title.match(/\((\d{4})\)/)?.[1]) || undefined,
    sourceUrl: post.link,
    cover: post.jetpack_featured_media_url || "",
    date: post.date,
    size: text(root.innerHTML).match(/Size\s*:\s*([\d.,]+\s*[GMK]B)/i)?.[1],
    links: anchors
      .filter((a) =>
        /download now|download link|main server|mirror|pixeldrain|mediafire|vikingfile|datanodes|terabox|mega|google drive/i.test(
          a.label,
        ),
      )
      .filter((a, i, list) => list.findIndex((b) => b.url === a.url) === i),
    readOnline: anchors.find((a) => /read online/i.test(a.label))?.url,
  };
}
export async function sourceJson(url: string, cache: Cache) {
  const cached = await cache.match(url);
  if (cached)
    return {
      data: await cached.json(),
      pages: Number(cached.headers.get("x-wp-totalpages")) || 1,
    };
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw new Error(
      `Comic source returned ${response.status}. Try again later.`,
    );
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Comic source returned no data.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024)
        throw new Error("Comic source response is too large.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  }
  const bytes = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, position);
    position += chunk.byteLength;
  }
  const data = JSON.parse(new TextDecoder().decode(bytes));
  await cache.put(
    url,
    new Response(bytes, {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public,max-age=300",
        "x-wp-totalpages": response.headers.get("x-wp-totalpages") || "1",
      },
    }),
  );
  return { data, pages: Number(response.headers.get("x-wp-totalpages")) || 1 };
}
export async function edgeComic(id: string, cache: Cache) {
  if (!/^\d{1,10}$/.test(id)) throw new Error("Invalid comic identifier.");
  return postComic(
    (
      await sourceJson(
        `${SOURCE}/wp-json/wp/v2/posts/${id}?_fields=id,title,content,link,date,jetpack_featured_media_url`,
        cache,
      )
    ).data as Post,
  );
}
export async function edgeCatalog(url: URL, cache: Cache) {
  const params = new URLSearchParams({
    per_page: "12",
    page: String(
      Math.max(1, Math.min(500, Number(url.searchParams.get("page")) || 1)),
    ),
    _fields: "id,title,excerpt,link,date,jetpack_featured_media_url",
  });
  const q = (url.searchParams.get("q") || "").slice(0, 160);
  if (q) {
    params.set("search", q);
    params.set("search_columns[]", "post_title");
  }
  const pub = url.searchParams.get("publisher");
  if (pub && ["Marvel", "DC", "Independent"].includes(pub)) {
    const { data } = await sourceJson(
      `${SOURCE}/wp-json/wp/v2/categories?slug=${pub === "Independent" ? "other-comics" : pub.toLowerCase()}`,
      cache,
    );
    const id = (data as { id: number }[])[0]?.id;
    if (id) params.set("categories", String(id));
  }
  const result = await sourceJson(
    `${SOURCE}/wp-json/wp/v2/posts?${params}`,
    cache,
  );
  return {
    items: (result.data as Post[])
      .map(postComic)
      .filter(
        (c) =>
          !/site update|support getcomics|how to download|mobile gambling/i.test(
            c.title,
          ),
      ),
    hasMore: Number(params.get("page")) < result.pages,
  };
}
