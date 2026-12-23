import { SHARE_MAX_BYTES } from "./schema";
import { SITE_TAGLINE, SITE_TITLE } from "./agent-docs";
import type { StoredFile } from "./file-store";
import { isMarkdownContentType } from "./mime";
import { normalizeSharePath } from "./site-paths";

export const SHARE_OPENGRAPH_PATH = "opengraph-image";

export const OPENGRAPH_SIZE = {
  width: 1200,
  height: 630,
} as const;

export type ShareOpenGraph = {
  title: string;
  description: string;
  imageUrl: string;
  pageUrl: string;
  imageSize?: { width: number; height: number };
};

const FRONT_PAGE_PATHS = new Set(["index.html", "index.md"]);

/**
 * The address and preview image of one page in a share. The front page keeps
 * the share root; any other page names itself, and its image is asked for with
 * `?page=` so each page is pictured rather than the front page.
 */
export function shareOpenGraphUrls(
  origin: string,
  shareId: string,
  pagePath = "index.html",
): { pageUrl: string; imageUrl: string } {
  const root = `${origin.replace(/\/$/, "")}/s/${shareId}/`;
  if (FRONT_PAGE_PATHS.has(pagePath)) {
    return { pageUrl: root, imageUrl: `${root}${SHARE_OPENGRAPH_PATH}` };
  }
  return {
    pageUrl: `${root}${pagePath.split("/").map(encodeURIComponent).join("/")}`,
    imageUrl: `${root}${SHARE_OPENGRAPH_PATH}?page=${encodeURIComponent(pagePath)}`,
  };
}

/** Pages get a link preview; stylesheets, images and other assets do not. */
export function isSharePageContentType(contentType: string): boolean {
  return isMarkdownContentType(contentType) || contentType.toLowerCase().includes("text/html");
}

export function titleFromHtml(html: string): string {
  const titled = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const fromTitle = textOf(titled?.[1]);
  if (fromTitle) {
    return fromTitle;
  }
  const heading = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const fromHeading = textOf(heading?.[1]);
  if (fromHeading) {
    return fromHeading;
  }
  const visible = textOf(
    html.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " "),
  );
  if (visible) {
    return visible.slice(0, 120);
  }
  return "Shared page";
}

export function descriptionFromHtml(html: string): string {
  const meta = html.match(/<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*>/i);
  const fromName = meta?.[0] ? attributeValue(meta[0], "content") : null;
  const description = fromName ? decodeHtmlEntities(fromName).trim() : "";
  return description || SITE_TAGLINE;
}

// Text read out of markup is plain text: decode it here, because it is
// escaped again when it is written into a tag.
function textOf(markup: string | undefined): string {
  if (!markup) {
    return "";
  }
  return decodeHtmlEntities(markup.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, name: string) => {
    if (name.startsWith("#")) {
      const code =
        name[1] === "x" || name[1] === "X"
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
  });
}

// Tags whose content is an address; an author's relative one is resolved
// against the page, since they cannot know the share's URL in advance.
const ADDRESS_TAGS = new Set([
  "og:url",
  "og:image",
  "og:image:url",
  "og:image:secure_url",
  "twitter:image",
  "twitter:image:src",
]);
const AUTHOR_IMAGE_TAGS = ["og:image", "og:image:url", "og:image:secure_url"];
// Our image's details describe our image, so they go only with our image.
const OUR_IMAGE_TAGS = new Set([
  "og:image",
  "og:image:type",
  "og:image:width",
  "og:image:height",
  "twitter:image",
]);

export function openGraphMetaTags(og: ShareOpenGraph, authorTags = new Set<string>()): string {
  const size = og.imageSize ?? OPENGRAPH_SIZE;
  const authorImage = AUTHOR_IMAGE_TAGS.some((key) => authorTags.has(key));
  const tags: [attribute: "property" | "name", key: string, content: string][] = [
    ["property", "og:site_name", SITE_TITLE],
    ["property", "og:title", og.title],
    ["property", "og:description", og.description],
    ["property", "og:type", "website"],
    ["property", "og:url", og.pageUrl],
    ["property", "og:image", og.imageUrl],
    ["property", "og:image:type", "image/png"],
    ["property", "og:image:width", String(size.width)],
    ["property", "og:image:height", String(size.height)],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:image", og.imageUrl],
  ];
  return tags
    .filter(([, key]) => !authorTags.has(key) && !(authorImage && OUR_IMAGE_TAGS.has(key)))
    .map(
      ([attribute, key, content]) =>
        `<meta ${attribute}="${escapeAttr(key)}" content="${escapeAttr(content)}">`,
    )
    .join("");
}

/**
 * Adds the preview tags a page is missing. An author's own og:* and
 * twitter:* tags are kept and win; only what they left out is filled in.
 */
export function withOpenGraphMeta(html: string, og: ShareOpenGraph): string {
  const authorTags = new Set<string>();
  const page = html.replace(/<meta\b[^>]*>/gi, (tag) => {
    const key = (attributeValue(tag, "property") ?? attributeValue(tag, "name"))
      ?.trim()
      .toLowerCase();
    if (!key || !/^(?:og|twitter):/.test(key)) {
      return tag;
    }
    authorTags.add(key);
    return ADDRESS_TAGS.has(key) ? withAbsoluteContent(tag, og.pageUrl) : tag;
  });
  const tags = openGraphMetaTags(og, authorTags);
  if (!tags) {
    return page;
  }
  if (/<head[\s>]/i.test(page)) {
    return page.replace(/<head([^>]*)>/i, `<head$1>${tags}`);
  }
  if (/<html[\s>]/i.test(page)) {
    return page.replace(/<html([^>]*)>/i, `<html$1><head>${tags}</head>`);
  }
  return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8">${tags}</head><body>${page}</body></html>`;
}

function withAbsoluteContent(tag: string, pageUrl: string): string {
  const content = attributeValue(tag, "content");
  if (content === null) {
    return tag;
  }
  let absolute: string;
  try {
    absolute = new URL(decodeHtmlEntities(content).trim(), pageUrl).href;
  } catch {
    return tag;
  }
  return tag.replace(/\bcontent\s*=\s*(["'])[^"']*\1/i, () => `content="${escapeAttr(absolute)}"`);
}

/**
 * Inlines the page's own stylesheets and images so a screenshot can be taken
 * with the network shut. Relative addresses resolve from `pagePath`'s folder,
 * and those inside a stylesheet from the stylesheet's folder, as a browser would.
 */
export async function inlineLocalShareAssets(
  html: string,
  load: (path: string) => Promise<StoredFile | null>,
  pagePath = "index.html",
): Promise<string> {
  const cache = new Map<string, Promise<StoredFile | null>>();
  const skipped = new Set<string>();
  const counted = new Set<string>();
  let inlinedBytes = 0;

  async function loadOnce(path: string): Promise<StoredFile | null> {
    if (skipped.has(path)) {
      return null;
    }
    let pending = cache.get(path);
    if (!pending) {
      pending = load(path);
      cache.set(path, pending);
    }
    const file = await pending;
    if (!file) {
      return null;
    }
    if (!counted.has(path)) {
      if (inlinedBytes + file.bytes.byteLength > SHARE_MAX_BYTES) {
        skipped.add(path);
        return null;
      }
      counted.add(path);
      inlinedBytes += file.bytes.byteLength;
    }
    return file;
  }

  const withSheets = await replaceAsync(html, /<link\b[^>]*>/gi, async (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet["']?/i.test(tag)) {
      return tag;
    }
    const href = attributeValue(tag, "href");
    const path = href ? localSharePath(href, pagePath) : null;
    if (!path) {
      return tag;
    }
    const file = await loadOnce(path);
    if (!file) {
      return tag;
    }
    const css = await inlineCssUrls(new TextDecoder().decode(file.bytes), loadOnce, path);
    return `<style>${css}</style>`;
  });

  const withImages = await replaceAsync(withSheets, /<img\b[^>]*>/gi, async (tag) => {
    const src = attributeValue(tag, "src");
    const path = src ? localSharePath(src, pagePath) : null;
    if (!path) {
      return tag;
    }
    const file = await loadOnce(path);
    if (!file) {
      return tag;
    }
    return tag.replace(/\bsrc\s*=\s*["'][^"']*["']/i, `src="${asDataUri(file)}"`);
  });

  return inlineCssUrls(withImages, loadOnce, pagePath);
}

async function inlineCssUrls(
  css: string,
  load: (path: string) => Promise<StoredFile | null>,
  fromPath: string,
): Promise<string> {
  return replaceAsync(css, /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, async (match) => {
    const raw = match.replace(/^url\(\s*['"]?/i, "").replace(/['"]?\s*\)$/i, "");
    const path = localSharePath(raw, fromPath);
    if (!path) {
      return match;
    }
    const file = await load(path);
    if (!file) {
      return match;
    }
    return `url("${asDataUri(file)}")`;
  });
}

/**
 * The share path `href` points at from the file at `fromPath`, or null for a
 * remote, inline, or out-of-share address. A leading slash means the share root.
 */
export function localSharePath(href: string, fromPath = "index.html"): string | null {
  const trimmed = href.trim();
  if (
    trimmed === "" ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("javascript:") ||
    trimmed.startsWith("blob:")
  ) {
    return null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }
  const target = (trimmed.split("?")[0]?.split("#")[0] ?? trimmed).replaceAll("\\", "/");
  const parts = target.startsWith("/") ? [] : fromPath.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "" || part === ".") {
      continue;
    }
    if (part === "..") {
      if (parts.length === 0) {
        return null;
      }
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return normalizeSharePath(parts.join("/"));
}

function asDataUri(file: StoredFile): string {
  const mime = file.contentType.split(";")[0]?.trim() || "application/octet-stream";
  return `data:${mime};base64,${Buffer.from(file.bytes).toString("base64")}`;
}

function attributeValue(tag: string, name: string): string | null {
  const quoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"));
  return quoted?.[1] ?? null;
}

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

async function replaceAsync(
  input: string,
  pattern: RegExp,
  replace: (match: string) => Promise<string>,
): Promise<string> {
  const matches = [...input.matchAll(pattern)];
  if (matches.length === 0) {
    return input;
  }
  let output = "";
  let last = 0;
  for (const match of matches) {
    const at = match.index ?? 0;
    output += input.slice(last, at);
    output += await replace(match[0]);
    last = at + match[0].length;
  }
  output += input.slice(last);
  return output;
}
