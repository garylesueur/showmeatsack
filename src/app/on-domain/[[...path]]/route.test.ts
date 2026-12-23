import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET as STATUS, PUT } from "@/app/api/v1/domains/[domain]/route";
import { GET, HEAD } from "./route";
import { createMemoryDomainStore } from "@/lib/domain-store";
import { createDomainService } from "@/lib/domains";
import { createMemoryFileStore } from "@/lib/file-store";
import { createMemoryShareStore, createRedisShareStore, type ShareRecord } from "@/lib/share-store";
import { viewShare } from "@/lib/share-view-request";
import { zipBase64 } from "@/lib/share-test-helpers";
import { createShareService } from "@/lib/shares";

const DAY = 24 * 60 * 60 * 1000;
const globals = globalThis as { showmeatsackShares?: unknown; showmeatsackDomains?: unknown };

function setup() {
  const clock = { now: Date.parse("2026-12-23T10:00:00.000Z") };
  const now = () => new Date(clock.now);
  const store = createMemoryShareStore();
  let count = 0;
  const files = createMemoryFileStore();
  const shares = createShareService({
    store,
    files,
    now,
    createId: () => `share${++count}`,
    createToken: () => "managetoken1",
    publicBaseUrl: "https://show.imeatsack.com",
    viewPublicBaseUrl: "https://s.imeatsack.com",
  });
  const domains = createDomainService({
    shares: store,
    domains: createMemoryDomainStore(),
    now,
    productOrigin: "https://show.imeatsack.com",
    viewOrigin: "https://s.imeatsack.com",
  });
  globals.showmeatsackShares = shares;
  globals.showmeatsackDomains = domains;
  return { clock, shares, domains, files };
}

function open(host: string, path?: string[], userAgent = "Mozilla/5.0"): Promise<Response> {
  return GET(
    new Request(`https://${host}/`, { headers: { Host: host, "User-Agent": userAgent } }),
    { params: Promise.resolve({ path }) },
  );
}

afterEach(() => {
  delete globals.showmeatsackShares;
  delete globals.showmeatsackDomains;
  vi.unstubAllEnvs();
});

describe("custom domains", () => {
  it("B14 — shows the attached page at the root, with its files beneath", async () => {
    const { shares, domains } = setup();
    await shares.create({
      zipBase64: zipBase64({ "index.html": "<p>Article</p>", "style.css": "p{}" }),
    });
    expect((await open("example.com")).status).toBe(404);

    await domains.attach("Example.com", "share1");
    const page = await open("example.com");
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(body).toContain("<p>Article</p>");
    expect(body).toContain('"revisionPath":"/"');
    expect(await (await open("example.com", ["style.css"])).text()).toBe("p{}");

    const head = await HEAD(
      new Request("https://example.com/", { method: "HEAD", headers: { Host: "example.com" } }),
      { params: Promise.resolve({}) },
    );
    expect(head.headers.get("X-Showmeatsack-Revision")).toBeTruthy();
  });

  it("B16 — search engines may list the domain, not its view link or missing pages", async () => {
    const { shares, domains } = setup();
    await shares.create({ html: "<p>Article</p>" });
    expect((await open("example.com")).headers.get("X-Robots-Tag")).toContain("noindex");
    await domains.attach("example.com", "share1");
    expect((await open("example.com")).headers.has("X-Robots-Tag")).toBe(false);
    expect((await open("example.com", ["nope"])).headers.get("X-Robots-Tag")).toContain("noindex");
    const viewLink = await viewShare(
      { request: new Request("https://s.imeatsack.com/s/share1/"), shareId: "share1" },
      undefined,
    );
    expect(viewLink.headers.get("X-Robots-Tag")).toContain("noindex");
  });

  it("B14 — a link preview names the custom domain", async () => {
    const { shares, domains } = setup();
    await shares.create({ html: "<p>Article</p>" });
    await domains.attach("example.com", "share1");
    const body = await (await open("example.com", undefined, "Slackbot-LinkExpanding 1.0")).text();
    expect(body).toContain('content="https://example.com/"');

    await shares.replace("share1", "managetoken1", {
      zipBase64: zipBase64({
        "index.html": "<p>Home</p>",
        "notes/about.html": '<meta property="og:image" content="card.png"><p>About</p>',
      }),
    });
    const inner = await (
      await open("example.com", ["notes", "about.html"], "Slackbot-LinkExpanding 1.0")
    ).text();
    expect(inner).toContain('content="https://example.com/notes/about.html"');
    expect(inner).toContain('content="https://example.com/notes/card.png"');
  });

  it("B14 — repointing shows the new page and restarts the old one's expiry", async () => {
    const { clock, shares, domains } = setup();
    await shares.create({ html: "<p>One</p>" });
    await shares.create({ html: "<p>Two</p>" });
    await domains.attach("example.com", "share1");
    await domains.attach("example.com", "share2");
    expect(await (await open("example.com")).text()).toContain("<p>Two</p>");
    clock.now += 31 * DAY;
    expect((await shares.view("share1", "")).kind).toBe("expired");
    expect((await shares.view("share2", "")).kind).toBe("file");
  });

  it("B15 — a page stays up until its last domain is detached, then gets 30 days", async () => {
    const { clock, shares, domains } = setup();
    await shares.create({ html: "<p>Article</p>", expiresInSeconds: 60 });
    await domains.attach("example.com", "share1");
    await domains.attach("www.example.com", "share1");
    clock.now += 400 * DAY;
    expect((await open("example.com")).status).toBe(200);
    expect(await shares.status("share1", "managetoken1")).toMatchObject({
      status: "live",
      expiresAt: null,
    });

    await domains.detach("example.com");
    expect((await open("example.com")).status).toBe(404);
    clock.now += 31 * DAY;
    expect((await shares.view("share1", "")).kind).toBe("file");

    await domains.detach("www.example.com");
    clock.now += 29 * DAY;
    expect((await shares.view("share1", "")).kind).toBe("file");
    clock.now += 2 * DAY;
    expect((await shares.view("share1", "")).kind).toBe("expired");
    expect(await domains.attach("example.com", "share1")).toMatchObject({ status: 404 });
  });

  it("B15 — a domain attached while the page is being replaced is kept", async () => {
    const { clock, shares, domains, files } = setup();
    await shares.create({ html: "<p>One</p>" });
    const put = files.put;
    files.put = async (...args) => {
      await domains.attach("example.com", "share1");
      await put(...args);
    };
    await shares.replace("share1", "managetoken1", { html: "<p>Two</p>" });
    clock.now += 60 * DAY;
    expect(await (await open("example.com")).text()).toContain("<p>Two</p>");
  });

  it("B15 — deleting the page takes the domain down too", async () => {
    const { shares, domains } = setup();
    await shares.create({ html: "<p>Article</p>" });
    await domains.attach("example.com", "share1");
    await shares.remove("share1", "managetoken1");
    expect((await open("example.com")).status).toBe(404);
    expect(await domains.status("example.com")).toMatchObject({ status: "gone" });
  });

  it("B15 — the stored record outlives its expiry only while a domain is attached", async () => {
    const saved: unknown[] = [];
    const store = createRedisShareStore(
      {
        get: async () => null,
        del: async () => 0,
        set: async (_key, _value, opts) => saved.push(opts),
      },
      () => new Date("2026-12-23T10:00:00.000Z"),
    );
    const share: ShareRecord = {
      id: "share1",
      createdAt: "2026-12-23T10:00:00.000Z",
      expiresAt: "2026-12-24T10:00:00.000Z",
      manageToken: "managetoken1",
    };
    await store.save({ ...share, domains: ["example.com"] });
    await store.save(share);
    expect(saved).toEqual([undefined, { ex: 2 * 24 * 60 * 60 }]);
  });

  it("B14 — refuses our own hosts and anything that is not a bare domain", async () => {
    const { shares, domains } = setup();
    await shares.create({ html: "<p>Article</p>" });
    for (const domain of [
      "show.imeatsack.com",
      "s.imeatsack.com",
      "new.imeatsack.com",
      "x.vercel.app",
      "localhost",
      "127.0.0.1",
      "https://example.com",
      "example.com/path",
      "",
    ]) {
      expect(await domains.attach(domain, "share1")).toMatchObject({ code: "invalid_domain" });
    }
    expect((await open("show.imeatsack.com")).status).toBe(404);
  });

  it("B14 — only the operator can manage a domain", async () => {
    const { shares } = setup();
    await shares.create({ html: "<p>Article</p>" });
    const context = { params: Promise.resolve({ domain: "example.com" }) };
    const request = (method: string, token: string) =>
      new Request("https://show.imeatsack.com/api/v1/domains/example.com", {
        method,
        headers: { Authorization: `Bearer ${token}` },
        body: method === "PUT" ? JSON.stringify({ shareId: "share1" }) : undefined,
      });

    vi.stubEnv("OPERATOR_TOKEN", "");
    expect((await PUT(request("PUT", ""), context)).status).toBe(404);
    vi.stubEnv("OPERATOR_TOKEN", "operator-secret");
    for (const token of ["", "wrong", "managetoken1"]) {
      expect((await PUT(request("PUT", token), context)).status).toBe(404);
      expect((await STATUS(request("GET", token), context)).status).toBe(404);
      expect((await DELETE(request("DELETE", token), context)).status).toBe(404);
    }
    expect((await open("example.com")).status).toBe(404);

    expect((await PUT(request("PUT", "operator-secret"), context)).status).toBe(200);
    expect((await STATUS(request("GET", "operator-secret"), context)).status).toBe(200);
    expect((await DELETE(request("DELETE", "operator-secret"), context)).status).toBe(200);
  });
});
