import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryFileStore } from "@/lib/file-store";
import { createMemoryShareStore } from "@/lib/share-store";
import { EXPIRED_SHARE_HTML, NOT_FOUND_SHARE_HTML } from "@/lib/share-view-response";
import { installTestShareService, zipBase64 } from "@/lib/share-test-helpers";
import { createShareService } from "@/lib/shares";
import { sharePreviewCaptures } from "@/lib/share-preview-limit";
import { screenshotHtmlPreview } from "@/lib/share-preview-image";
import { GET } from "./route";

vi.mock("@/lib/share-preview-image", () => ({
  screenshotHtmlPreview: vi.fn(),
}));

const capture = vi.mocked(screenshotHtmlPreview);

function clearInstalledService() {
  const globalForShares = globalThis as typeof globalThis & {
    showmeatsackShares?: unknown;
  };
  delete globalForShares.showmeatsackShares;
}

async function preview(shareId: string, page?: string): Promise<Response> {
  const query = page === undefined ? "" : `?page=${encodeURIComponent(page)}`;
  return GET(new Request(`https://s.imeatsack.com/s/${shareId}/opengraph-image${query}`), {
    params: Promise.resolve({ shareId }),
  });
}

describe("GET /s/[shareId]/opengraph-image", () => {
  it.each(["classic", "brand", "action"] as const)(
    "QR B4 B7 B9 — serves the stored %s code even when captures are busy, and observes deletion/expiry",
    async (style) => {
      let now = Date.parse("2026-10-09T12:00:00Z");
      const shares = installTestShareService({ now: () => new Date(now) });
      await shares.create({ qr: { url: "https://example.com/", style }, expiresInSeconds: 60 });
      const image = await shares.view("shareid1", style === "classic" ? "qr.png" : "preview.png");
      const held: boolean[] = [];
      while (sharePreviewCaptures.tryEnter()) held.push(true);
      capture.mockRejectedValue(new Error("Browser unavailable"));
      try {
        const response = await preview("shareid1");
        expect(response.headers.get("content-type")).toBe("image/png");
        expect(response.headers.get("cache-control")).toContain("no-cache");
        if (image.kind === "file")
          expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(image.bytes));
        expect(capture).not.toHaveBeenCalled();
      } finally {
        for (const _ of held) sharePreviewCaptures.leave();
      }
      now += 60_000;
      expect((await preview("shareid1")).status).toBe(410);
      await shares.create({ qr: { url: "https://example.com/" } });
      await shares.remove("shareid1", "managetoken1");
      expect((await preview("shareid1")).status).toBe(404);
    },
  );
  afterEach(() => {
    clearInstalledService();
    capture.mockReset();
  });

  it("B17 — expired and unknown shares do not preview another page", async () => {
    const missing = await preview("no-such-share");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe(NOT_FOUND_SHARE_HTML);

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
    await shares.create({ html: "<p>Secret page</p>", expiresInSeconds: 60 });
    nowMs += 61_000;

    const expired = await preview("shareid1");
    expect(expired.status).toBe(410);
    const body = await expired.text();
    expect(body).toBe(EXPIRED_SHARE_HTML);
    expect(body).not.toContain("Secret page");
  });

  it("B17 — a deleted share's preview is gone", async () => {
    const shares = installTestShareService();
    await shares.create({ html: "<p>Bye</p>" });
    await shares.remove("shareid1", "managetoken1");
    const response = await preview("shareid1");
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Bye");
  });

  it("a page that cannot be captured still gets a card, not an error", async () => {
    const shares = installTestShareService();
    await shares.create({
      html: "<html><head><title>Quarterly numbers</title></head><body>hi</body></html>",
    });
    capture.mockRejectedValue(new Error("Chromium said no"));

    const response = await preview("shareid1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/png");
  });

  it("a busy capture queue serves a card rather than a 503 a crawler would drop", async () => {
    const shares = installTestShareService();
    await shares.create({ html: "<html><title>Busy</title><body>hi</body></html>" });

    const held: boolean[] = [];
    while (sharePreviewCaptures.tryEnter()) {
      held.push(true);
    }
    try {
      const response = await preview("shareid1");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("image/png");
      expect(capture).not.toHaveBeenCalled();
    } finally {
      for (let i = 0; i < held.length; i += 1) {
        sharePreviewCaptures.leave();
      }
    }
  });

  it("B17 — a page parameter pictures that page, with assets beside it", async () => {
    const shares = installTestShareService();
    await shares.create({
      zipBase64: zipBase64({
        "index.html": "<title>Front</title><p>Front page</p>",
        "style.css": "p{color:red}",
        "blog/post.html":
          '<link rel="stylesheet" href="../style.css"><link rel="stylesheet" href="post.css"><p>Inner page</p><img src="pic.png">',
        "blog/post.css": "body{background:url(bg.png)}",
        "blog/pic.png": new Uint8Array([1, 2, 3]),
        "blog/bg.png": new Uint8Array([4, 5, 6]),
      }),
    });
    capture.mockResolvedValue(new Uint8Array([9]));

    const response = await preview("shareid1", "blog/post.html");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    const html = capture.mock.calls[0]?.[0] ?? "";
    expect(html).toContain("Inner page");
    expect(html).not.toContain("Front page");
    expect(html).toContain("p{color:red}");
    expect(html).toContain(`data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}`);
    expect(html).toContain(`data:image/png;base64,${Buffer.from([4, 5, 6]).toString("base64")}`);
  });

  it("B17 — without a page parameter the front page is pictured", async () => {
    const shares = installTestShareService();
    await shares.create({
      zipBase64: zipBase64({
        "index.html": "<p>Front page</p>",
        "kaur.html": "<p>Kaur page</p>",
      }),
    });
    capture.mockResolvedValue(new Uint8Array([9]));
    expect((await preview("shareid1")).status).toBe(200);
    expect(capture.mock.calls[0]?.[0]).toContain("Front page");
  });

  it("B17 — a missing, unsafe, or non-page path gets the normal not-found response", async () => {
    const shares = installTestShareService();
    await shares.create({
      zipBase64: zipBase64({
        "index.html": "<p>Front page</p>",
        "style.css": "p{color:red}",
        "pic.png": new Uint8Array([1, 2, 3]),
      }),
    });
    const pages = ["missing.html", "../index.html", "style.css", "pic.png"];
    const responses = await Promise.all(pages.map((page) => preview("shareid1", page)));
    expect(responses.map((response) => response.status)).toEqual([404, 404, 404, 404]);
    const bodies = await Promise.all(responses.map((response) => response.text()));
    expect(new Set(bodies)).toEqual(new Set([NOT_FOUND_SHARE_HTML]));
    expect(capture).not.toHaveBeenCalled();
  });
});
