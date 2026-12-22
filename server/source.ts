import { parse } from "node-html-parser";
import type { Comic } from "../src/types";
import { boundedBody, remote } from "./network";

const BASE = "https://getcomics.org";
const cache = new Map<string, { at: number; value: unknown }>();
export const comics = new Map<string, Comic>();
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const text = (s: string) => clean(parse(s).textContent);
type Post = {
  id: number;
  title: { rendered: string };
  content: { rendered: string };
  link: string;
  date: string;
  jetpack_featured_media_url?: string;
  _embedded?: { "wp:featuredmedia"?: { source_url?: string }[] };
};
export function parsePost(post: Post): Comic {
  const root = parse(post.content.rendered);
  const title = text(post.title.rendered);
  const links = root
    .querySelectorAll("a")
    .map((a) => ({
      label: clean(a.textContent),
      url: a.getAttribute("href") || "",
    }))
    .filter((a) => /^https?:\/\//.test(a.url));
  const description =
    root
      .querySelectorAll("p")
      .map((p) => clean(p.textContent))
      .find(
        (p) =>
          p.length > 50 &&
          !/Language\s*:|If you have|All of the comic|To extract|Want to see|broken links/i.test(
            p,
          ),
      ) || "";
  const cover =
    post.jetpack_featured_media_url ||
    post._embedded?.["wp:featuredmedia"]?.[0]?.source_url ||
    root.querySelector("img")?.getAttribute("src") ||
    "";
  const publisher = /\/marvel\//.test(post.link)
    ? "Marvel"
    : /\/dc\//.test(post.link)
      ? "DC"
      : /\bimage\b|spawn|invincible|saga|monstress|romulus/i.test(title)
        ? "Image"
        : "Independent";
  return {
    id: String(post.id),
    title,
    description: description.replace(
      new RegExp(
        "^" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*:\\s*",
      ),
      "",
    ),
    cover,
    publisher,
    sourceUrl: post.link,
    date: post.date,
    year: Number(title.match(/\((\d{4})\)/)?.[1]) || undefined,
    size: clean(root.textContent).match(/Size\s*:\s*([\d.,]+\s*[GMK]B)/i)?.[1],
    readOnline: links.find((l) => /read online/i.test(l.label))?.url,
    links: links
      .filter((l) =>
        /download now|download link|main server|mirror|pixeldrain|mediafire|vikingfile|datanodes|terabox|mega|google drive/i.test(
          l.label,
        ),
      )
      .filter((l, i, a) => a.findIndex((x) => x.url === l.url) === i),
  };
}
async function json(url: string) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 300_000)
    return hit.value as { data: unknown; pages: number };
  const response = await remote(url);
  const result = {
    data: JSON.parse((await boundedBody(response)).toString()),
    pages: Number(response.headers.get("x-wp-totalpages")) || 1,
  };
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  cache.set(url, { at: Date.now(), value: result });
  return result;
}
export async function catalog(query: string, page: number, publisher: string) {
  const params = new URLSearchParams({
    per_page: "24",
    page: String(page),
    _embed: "wp:featuredmedia",
    _fields:
      "id,title,content,link,date,jetpack_featured_media_url,_links,_embedded",
  });
  if (query) {
    params.set("search", query);
    params.set("search_columns[]", "post_title");
  }
  if (["Marvel", "DC", "Independent"].includes(publisher)) {
    const slug =
      publisher === "Independent" ? "other-comics" : publisher.toLowerCase();
    const cats = await json(`${BASE}/wp-json/wp/v2/categories?slug=${slug}`);
    const id = (cats.data as { id: number }[])[0]?.id;
    if (id) params.set("categories", String(id));
  }
  const result = await json(`${BASE}/wp-json/wp/v2/posts?${params}`);
  const items = (result.data as Post[])
    .map(parsePost)
    .filter(
      (c) =>
        (c.links.length > 0 || c.readOnline) &&
        !/site update|support getcomics|how to download/i.test(c.title),
    );
  items.forEach((c) => {
    comics.set(c.id, c);
  });
  while (comics.size > 2500) comics.delete(comics.keys().next().value!);
  return { items, page, hasMore: page < result.pages };
}
export async function comicById(id: string) {
  if (!/^\d{1,10}$/.test(id)) throw new Error("Invalid comic identifier.");
  const existing = comics.get(id);
  if (existing) return existing;
  const { data } = await json(
    `${BASE}/wp-json/wp/v2/posts/${id}?_embed=wp:featuredmedia`,
  );
  const comic = parsePost(data as Post);
  comics.set(id, comic);
  return comic;
}
