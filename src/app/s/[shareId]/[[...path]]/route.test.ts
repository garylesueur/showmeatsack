/*
Regression — a broken share renderer must return a useful, safe error page.

Bug (2026-08-23): a markdown rendering exception produced an empty HTTP 500 response.
Root cause: the share route allowed rendering exceptions to escape to the platform.
These tests lock the fix: unexpected failures show the branded recovery screen without leaking details.
Spec context: sharing/pages/publishing error handling.
*/
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryFileStore } from "@/lib/file-store";
import { SHARE_MAX_BYTES } from "@/lib/schema";
import { createMemoryShareStore } from "@/lib/share-store";
import { EXPIRED_SHARE_HTML, NOT_FOUND_SHARE_HTML } from "@/lib/share-view-response";
import { installTestShareService, zipBase64 } from "@/lib/share-test-helpers";
import { createShareService, isShareServiceError } from "@/lib/shares";
import { GET, HEAD } from "./route";

function clearInstalledService() {
  const globalForShares = globalThis as typeof globalThis & {
    showmeatsackShares?: unknown;
  };
  delete globalForShares.showmeatsackShares;
}

async function view(shareId: string, path?: string[]): Promise<Response> {
  return GET(new Request(`https://show.imeatsack.com/s/${shareId}/`), {
    params: Promise.resolve({ shareId, path }),
  });
}

const checkRevision = () =>
  HEAD(new Request("https://show.imeatsack.com/s/shareid1/", { method: "HEAD" }), {
    params: Promise.resolve({ shareId: "shareid1" }),
  });

describe("GET /s/[shareId]", () => {
  afterEach(() => {
    clearInstalledService();
  });

  it("returns a formatted markdown document", async () => {
    const shares = installTestShareService();
    await shares.create({ markdown: "# Isolation\n\nA safety net." });
    const response = await view("shareid1");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    const body = await response.text();
    expect(body).toContain("<title>Isolation</title>");
    expect(body).toContain("<h1");
    expect(body).toContain("A safety net.");
  });

  it("returns the uploaded HTML as the page", async () => {
    const html = `<script>alert(1)</script><h1>Hello</h1>`;
    const shares = installTestShareService();
    await shares.create({ html });

    const response = await view("shareid1");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const body = await response.text();
    expect(body).toContain(html);
    expect(body).toContain("data-showmeatsack-viewer");
    expect(body).not.toContain("managetoken1");
  });

  it("B23 — public version checks detect replacement without exposing manage details", async () => {
    const shares = installTestShareService();
    await shares.create({ html: "<p>First</p>" });
    const first = await checkRevision();
    const revision = first.headers.get("X-Showmeatsack-Revision");
    expect(first.status).toBe(200);
    expect(revision).toBeTruthy();
    expect(await first.text()).toBe("");
    expect(JSON.stringify([...first.headers])).not.toContain("managetoken1");
    const firstPage = await (await view("shareid1")).text();
    expect(firstPage).toContain(revision);

    await shares.replace("shareid1", "managetoken1", { html: "<p>Second</p>" });
    const second = await checkRevision();
    expect(second.headers.get("X-Showmeatsack-Revision")).not.toBe(revision);
    expect(second.headers.get("Cache-Control")).toContain("no-cache");
    await shares.replace("shareid1", "managetoken1", { html: "" });
    expect((await checkRevision()).headers.get("X-Showmeatsack-Revision")).toBe(
      second.headers.get("X-Showmeatsack-Revision"),
    );
    await shares.remove("shareid1", "managetoken1");
    const gone = await checkRevision();
    expect(gone.status).toBe(404);
    expect(gone.headers.has("X-Showmeatsack-Revision")).toBe(false);
  });

  it("B23 — older shares have a stable public version without reading their files", async () => {
    const store = createMemoryShareStore();
    await store.save({
      id: "shareid1",
      createdAt: "2026-08-17T10:00:00.000Z",
      expiresAt: "2026-08-18T10:00:00.000Z",
      manageToken: "managetoken1",
    });
    const files = createMemoryFileStore();
    files.get = async () => {
      throw new Error("Version checks must not read files");
    };
    const shares = installTestShareService({ store, files });
    const first = await checkRevision();
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Showmeatsack-Revision")).toBe("2026-08-17T10:00:00.000Z");
    expect((await checkRevision()).headers.get("X-Showmeatsack-Revision")).toBe(
      first.headers.get("X-Showmeatsack-Revision"),
    );
    await shares.replace("shareid1", "managetoken1", { html: "<p>Updated</p>" });
    expect((await checkRevision()).headers.get("X-Showmeatsack-Revision")).not.toBe(
      first.headers.get("X-Showmeatsack-Revision"),
    );
  });

  it("returns a useful error screen when rendering fails", async () => {
    const shares = installTestShareService();
    shares.view = async () => {
      throw new Error("private infrastructure detail");
    };

    const response = await view("shareid1");
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(body).toContain("The silicon has let us down");
    expect(body).toContain("/silicon-failure.png");
    expect(body).not.toContain("private infrastructure detail");
  });

  it("returns 404 for an unknown share and a missing file", async () => {
    const shares = installTestShareService();
    await shares.create({
      zipBase64: zipBase64({
        "index.html": "<p>Home</p>",
        "style.css": "p{}",
      }),
    });

    const unknown = await view("no-such-share");
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toBe(NOT_FOUND_SHARE_HTML);

    const missing = await view("shareid1", ["nope.js"]);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe(NOT_FOUND_SHARE_HTML);
  });

  it("returns 404 for a path that tries to leave the share", async () => {
    const shares = installTestShareService();
    await shares.create({ html: "<p>Stay</p>" });
    const response = await view("shareid1", ["..", "other", "index.html"]);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe(NOT_FOUND_SHARE_HTML);
  });

  it("returns 410 when the share has expired", async () => {
    let nowMs = Date.parse("2026-08-17T10:00:00.000Z");
    const shares = createShareService({
      store: createMemoryShareStore(),
      files: createMemoryFileStore(),
      now: () => new Date(nowMs),
      createId: () => "shareid1",
      createToken: () => "managetoken1",
      publicBaseUrl: "https://show.imeatsack.com",
    });
    const globalForShares = globalThis as typeof globalThis & {
      showmeatsackShares?: typeof shares;
    };
    globalForShares.showmeatsackShares = shares;
    await shares.create({ html: "<p>Temp</p>", expiresInSeconds: 60 });
    nowMs += 61_000;

    const revision = await HEAD(
      new Request("https://show.imeatsack.com/s/shareid1/", { method: "HEAD" }),
      { params: Promise.resolve({ shareId: "shareid1" }) },
    );
    expect(revision.status).toBe(410);
    expect(revision.headers.has("X-Showmeatsack-Revision")).toBe(false);
    const response = await view("shareid1");
    expect(response.status).toBe(410);
    expect(await response.text()).toBe(EXPIRED_SHARE_HTML);
  });

  it("returns 404 after delete, not the old page", async () => {
    const shares = installTestShareService();
    await shares.create({ html: "<p>Bye</p>" });
    await shares.remove("shareid1", "managetoken1");
    const response = await view("shareid1");
    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).toBe(NOT_FOUND_SHARE_HTML);
    expect(body).not.toContain("Bye");
  });

  it("serves a zip asset with its own type and nosniff", async () => {
    const shares = installTestShareService();
    await shares.create({
      zipBase64: zipBase64({
        "index.html": "<link rel='stylesheet' href='style.css'>",
        "style.css": "p{color:red}",
      }),
    });
    const css = await view("shareid1", ["style.css"]);
    expect(css.status).toBe(200);
    expect(css.headers.get("Content-Type")).toBe("text/css; charset=utf-8");
    expect(css.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await css.text()).toBe("p{color:red}");
    const head = await HEAD(
      new Request("https://show.imeatsack.com/s/shareid1/style.css", { method: "HEAD" }),
      { params: Promise.resolve({ shareId: "shareid1", path: ["style.css"] }) },
    );
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Type")).toBe(css.headers.get("Content-Type"));
    const missing = await HEAD(
      new Request("https://show.imeatsack.com/s/shareid1/missing.css", { method: "HEAD" }),
      { params: Promise.resolve({ shareId: "shareid1", path: ["missing.css"] }) },
    );
    expect(missing.status).toBe(404);
  });

  it("does not treat a huge create as a published page", async () => {
    const shares = installTestShareService();
    const created = await shares.create({
      html: "x".repeat(SHARE_MAX_BYTES + 1),
    });
    expect(isShareServiceError(created)).toBe(true);
    const response = await view("shareid1");
    expect(response.status).toBe(404);
  });
});

/*
Regression — a link preview for a page inside a multi-page share describes that page.

Bug (2026-12-23): sharing /s/<id>/kaur.html unfurled with that page's title but the front
page's address and image, and an author's own og:* tags were ignored.
Root cause: og:url and og:image were always built for the share root, and the service's tags
went in ahead of the author's, so apps that read the first tag used ours.
Spec context: sharing/pages/publishing B17 and B25.
*/
async function crawl(path: string[] | undefined): Promise<string> {
  const response = await GET(
    new Request(`https://s.imeatsack.com/s/shareid1/${path?.join("/") ?? ""}`, {
      headers: { "user-agent": "WhatsApp/2.23" },
    }),
    { params: Promise.resolve({ shareId: "shareid1", path }) },
  );
  expect(response.status).toBe(200);
  return response.text();
}

function metaContents(html: string, key: string): string[] {
  const pattern = new RegExp(`<meta\\b[^>]*(?:property|name)="${key}"[^>]*>`, "gi");
  return [...html.matchAll(pattern)].map((match) => match[0].match(/content="([^"]*)"/)?.[1] ?? "");
}

async function createSite() {
  vi.stubEnv("VIEW_PUBLIC_BASE_URL", "https://s.imeatsack.com");
  const shares = installTestShareService();
  await shares.create({
    zipBase64: zipBase64({
      "index.html": "<html><head><title>Front</title></head><body>Home</body></html>",
      "kaur.html": "<html><head><title>Kaur</title></head><body>Kaur page</body></html>",
      "own.html": `<html><head><title>Own</title>
<meta property="og:title" content="Author title">
<meta property="og:url" content="own.html">
<meta property="og:image" content="pics/card.png">
</head><body>Own page</body></html>`,
      "blog/post.md": "# Post\n\nWords.",
    }),
  });
}

describe("GET /s/[shareId]/<page> for a link-preview crawler", () => {
  afterEach(() => {
    clearInstalledService();
    vi.unstubAllEnvs();
  });

  it("B17 — an inner page's preview has that page's address and image", async () => {
    await createSite();
    const body = await crawl(["kaur.html"]);
    expect(metaContents(body, "og:title")).toEqual(["Kaur"]);
    expect(metaContents(body, "og:url")).toEqual(["https://s.imeatsack.com/s/shareid1/kaur.html"]);
    expect(metaContents(body, "og:image")).toEqual([
      "https://s.imeatsack.com/s/shareid1/opengraph-image?page=kaur.html",
    ]);
    expect(metaContents(body, "twitter:image")).toEqual([
      "https://s.imeatsack.com/s/shareid1/opengraph-image?page=kaur.html",
    ]);
  });

  it("B17 — an inner markdown page in a folder has its own address and image", async () => {
    await createSite();
    const body = await crawl(["blog", "post.md"]);
    expect(metaContents(body, "og:title")).toEqual(["Post"]);
    expect(metaContents(body, "og:url")).toEqual([
      "https://s.imeatsack.com/s/shareid1/blog/post.md",
    ]);
    expect(metaContents(body, "og:image")).toEqual([
      "https://s.imeatsack.com/s/shareid1/opengraph-image?page=blog%2Fpost.md",
    ]);
  });

  it("B17 — the front page keeps the share root address and image", async () => {
    await createSite();
    const bodies = await Promise.all([crawl(undefined), crawl(["index.html"])]);
    for (const body of bodies) {
      expect(metaContents(body, "og:url")).toEqual(["https://s.imeatsack.com/s/shareid1/"]);
      expect(metaContents(body, "og:image")).toEqual([
        "https://s.imeatsack.com/s/shareid1/opengraph-image",
      ]);
    }
  });

  it("B25 — an author's own preview tags win, with relative addresses made absolute", async () => {
    await createSite();
    const body = await crawl(["own.html"]);
    expect(metaContents(body, "og:title")).toEqual(["Author title"]);
    expect(metaContents(body, "og:url")).toEqual(["https://s.imeatsack.com/s/shareid1/own.html"]);
    expect(metaContents(body, "og:image")).toEqual([
      "https://s.imeatsack.com/s/shareid1/pics/card.png",
    ]);
    expect(metaContents(body, "og:image:width")).toEqual([]);
    expect(metaContents(body, "og:image:type")).toEqual([]);
    expect(metaContents(body, "twitter:image")).toEqual([]);
    expect(metaContents(body, "og:description")).toHaveLength(1);
    expect(metaContents(body, "og:site_name")).toEqual(["show.imeatsack.com"]);
  });
});
