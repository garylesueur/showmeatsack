import { describe, expect, it } from "vitest";
import {
  descriptionFromHtml,
  inlineLocalShareAssets,
  shareOpenGraphUrls,
  titleFromHtml,
  withOpenGraphMeta,
} from "./share-open-graph";

const png = {
  bytes: new Uint8Array([1, 2, 3]),
  contentType: "image/png",
};

describe("share Open Graph", () => {
  it("B17 — preview image URL is on that share, not the homepage", () => {
    expect(shareOpenGraphUrls("https://show.imeatsack.com", "shareid1")).toEqual({
      pageUrl: "https://show.imeatsack.com/s/shareid1/",
      imageUrl: "https://show.imeatsack.com/s/shareid1/opengraph-image",
    });
  });

  it("B17 — prefers the page title, then an h1", () => {
    expect(titleFromHtml("<title>Report</title><h1>Other</h1>")).toBe("Report");
    expect(titleFromHtml("<h1>Chart</h1>")).toBe("Chart");
    expect(titleFromHtml("<p>No title</p>")).toBe("No title");
    expect(titleFromHtml("<div></div>")).toBe("Shared page");
  });

  it("B17 — wraps a fragment so crawlers can read the tags", () => {
    const html = withOpenGraphMeta("<h1>Hello</h1>", {
      title: "Hello",
      description: "A page",
      imageUrl: "https://show.imeatsack.com/s/shareid1/opengraph-image",
      pageUrl: "https://show.imeatsack.com/s/shareid1/",
    });
    expect(html).toContain('property="og:image"');
    expect(html).toContain("https://show.imeatsack.com/s/shareid1/opengraph-image");
    expect(html).toContain("<h1>Hello</h1>");
    expect(html).toContain('name="twitter:card"');
  });

  it("B17 — inlines local CSS and images before a screenshot", async () => {
    const html = await inlineLocalShareAssets(
      `<link rel="stylesheet" href="style.css"><p>Hi</p><img src="pic.png">`,
      async (path) => {
        if (path === "style.css") {
          return {
            bytes: new TextEncoder().encode("p{color:red}"),
            contentType: "text/css; charset=utf-8",
          };
        }
        if (path === "pic.png") {
          return png;
        }
        return null;
      },
    );
    expect(html).toContain("p{color:red}");
    expect(html).not.toContain('href="style.css"');
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain('src="pic.png"');
  });

  it("loads a repeated local asset once", async () => {
    const loads: string[] = [];
    await inlineLocalShareAssets(`<img src="pic.png"><img src="pic.png">`, async (path) => {
      loads.push(path);
      return png;
    });
    expect(loads).toEqual(["pic.png"]);
  });

  it("does not fetch remote assets", async () => {
    const html = await inlineLocalShareAssets(
      `<img src="https://evil.example/x.png">`,
      async () => png,
    );
    expect(html).toContain("https://evil.example/x.png");
    expect(html).not.toContain("data:image/png");
  });

  it("reads a meta description when the page has one", () => {
    expect(descriptionFromHtml(`<meta name="description" content="Quarterly chart">`)).toBe(
      "Quarterly chart",
    );
  });

  it("B17 — text taken from the page is not escaped twice", () => {
    const html = withOpenGraphMeta("<p>x</p>", {
      title: titleFromHtml("<title>A &amp; B &lt;3 &#39;C&#x27;</title>"),
      description: descriptionFromHtml(`<meta name="description" content="Q&amp;A">`),
      imageUrl: "https://show.imeatsack.com/s/shareid1/opengraph-image",
      pageUrl: "https://show.imeatsack.com/s/shareid1/",
    });
    expect(titleFromHtml("<title>A &amp; B &lt;3 &#39;C&#x27;</title>")).toBe("A & B <3 'C'");
    expect(html).toContain('property="og:title" content="A &amp; B &lt;3 \'C\'"');
    expect(html).toContain('property="og:description" content="Q&amp;A"');
    expect(html).not.toContain("&amp;amp;");
  });

  it("B17 — assets resolve from the page's own folder", async () => {
    const loads: string[] = [];
    await inlineLocalShareAssets(
      `<link rel="stylesheet" href="../style.css"><img src="pic.png"><img src="/top.png"><img src="../../escape.png">`,
      async (path) => {
        loads.push(path);
        return path.endsWith(".css")
          ? { bytes: new TextEncoder().encode("a{}"), contentType: "text/css" }
          : png;
      },
      "blog/post.html",
    );
    expect(loads.toSorted()).toEqual(["blog/pic.png", "style.css", "top.png"]);
  });
});
