import { describe, expect, it } from "vitest";
import { shareHostDecision } from "./share-host";

const product = "https://show.imeatsack.com";
const view = "https://s.imeatsack.com";

describe("share host isolation", () => {
  it("B14 — product-origin view paths go to the view origin", () => {
    const decision = shareHostDecision({
      host: "show.imeatsack.com",
      pathname: "/s/shareid1/",
      search: "",
      productOrigin: product,
      viewOrigin: view,
    });
    expect(decision).toEqual({
      kind: "redirect",
      location: "https://s.imeatsack.com/s/shareid1/",
    });
  });

  it("B14 — the view origin serves share paths and not the product", () => {
    expect(
      shareHostDecision({
        host: "s.imeatsack.com",
        pathname: "/s/shareid1/",
        search: "",
        productOrigin: product,
        viewOrigin: view,
      }),
    ).toEqual({ kind: "next" });
    expect(
      shareHostDecision({
        host: "s.imeatsack.com",
        pathname: "/api/v1/shares",
        search: "",
        productOrigin: product,
        viewOrigin: view,
      }),
    ).toEqual({ kind: "not_found" });
    expect(
      shareHostDecision({
        host: "s.imeatsack.com",
        pathname: "/",
        search: "",
        productOrigin: product,
        viewOrigin: view,
      }),
    ).toEqual({ kind: "redirect", location: "https://show.imeatsack.com/" });
  });

  it("B14 — the same origin is a no-op", () => {
    expect(
      shareHostDecision({
        host: "localhost:3000",
        pathname: "/s/shareid1/",
        search: "",
        productOrigin: "http://localhost:3000",
        viewOrigin: "http://localhost:3000",
      }),
    ).toEqual({ kind: "next" });
  });

  it("B14 — the unavailable-page illustrations load on the isolated view host", () => {
    const input = {
      host: "s.imeatsack.com",
      pathname: "/lost-meatsack.webp",
      search: "",
      productOrigin: product,
      viewOrigin: view,
    };
    expect(shareHostDecision(input)).toEqual({ kind: "next" });
    expect(shareHostDecision({ ...input, pathname: "/expired-meatsack.webp" })).toEqual({
      kind: "next",
    });
    expect(shareHostDecision({ ...input, pathname: "/brand/hero.jpg" })).toEqual({
      kind: "not_found",
    });
  });

  /*
  Bug (2026-12-23): a view link without its last slash showed an unstyled page.
  Root cause: relative files resolved against /s/ instead of /s/{shareId}/.
  */
  it("B3 — a view link without its last slash goes to the one with it", () => {
    const input = { search: "?x=1", productOrigin: product, viewOrigin: view };
    for (const host of ["s.imeatsack.com", "show.imeatsack.com"]) {
      expect(shareHostDecision({ ...input, host, pathname: "/s/shareid1" })).toEqual({
        kind: "redirect",
        location: "https://s.imeatsack.com/s/shareid1/?x=1",
      });
    }
    for (const pathname of ["/s/shareid1/", "/s/shareid1/style.css"]) {
      expect(shareHostDecision({ ...input, host: "s.imeatsack.com", pathname })).toEqual({
        kind: "next",
      });
    }
    const local = "http://localhost:3000";
    expect(
      shareHostDecision({
        host: "localhost:3000",
        pathname: "/s/shareid1",
        search: "",
        productOrigin: local,
        viewOrigin: local,
      }),
    ).toEqual({ kind: "redirect", location: `${local}/s/shareid1/` });
  });

  it("custom domains B14 — a custom domain never reaches the product", () => {
    const input = { host: "Example.com.", search: "", productOrigin: product, viewOrigin: view };
    for (const pathname of ["/", "/style.css", "/api/v1/shares", "/mcp", "/s/shareid1/"]) {
      expect(shareHostDecision({ ...input, pathname })).toEqual({
        kind: "custom_domain",
        pathname: `/on-domain${pathname}`,
      });
    }
    expect(shareHostDecision({ ...input, pathname: "/lost-meatsack.webp" })).toEqual({
      kind: "next",
    });
  });

  it("custom domains B14 — deployment, sibling and local hosts are not custom domains", () => {
    for (const host of ["showmeatsack-abc.vercel.app", "imeatsack.com", "127.0.0.1", "localhost"]) {
      expect(
        shareHostDecision({
          host,
          pathname: "/",
          search: "",
          productOrigin: product,
          viewOrigin: view,
        }),
      ).toEqual({ kind: "next" });
    }
  });
});
