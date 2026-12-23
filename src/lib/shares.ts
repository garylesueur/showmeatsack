import { tableAsSite } from "./table-workbook";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FileStore } from "./file-store";
import { looksLikeHtml } from "./looks-like-html";
import { contentTypeForPath, isTextContentType } from "./mime";
import { qrAsSite } from "./qr-share";
import {
  type TablePayload,
  SHARE_DEFAULT_TTL_SECONDS,
  SHARE_MAX_BYTES,
  createShareSchema,
  replaceShareSchema,
  type QrShareInput,
} from "./schema";
import type { SharePreview, ShareRecord, ShareStore } from "./share-store";
import { normalizeSharePath } from "./site-paths";
import { htmlAsSite, markdownAsSite, unpackZipSite, type SiteFile } from "./zip-site";

export type ShareServiceError = {
  code: string;
  message: string;
  status: number;
};

export function isShareServiceError(value: unknown): value is ShareServiceError {
  return Boolean(
    value &&
    typeof value === "object" &&
    "code" in value &&
    "status" in value &&
    "message" in value,
  );
}

export type ShareServiceDeps = {
  store: ShareStore;
  files: FileStore;
  now: () => Date;
  createId: () => string;
  createToken: () => string;
  publicBaseUrl: string;
  viewPublicBaseUrl?: string;
};

export type CreateShareResult = {
  shareId: string;
  viewUrl: string;
  manageUrl: string;
  manageToken: string;
  /** Null while a custom domain keeps the share up. */
  expiresAt: string | null;
  status: "live";
};

export type ShareStatusResult = {
  shareId: string;
  status: "live" | "gone";
  expiresAt: string | null;
};

export type ViewFileResult = {
  kind: "file";
  path: string;
  bytes: Uint8Array;
  contentType: string;
  revision?: string;
  preview?: SharePreview;
};

export type ViewGoneResult = {
  kind: "expired" | "not_found" | "bad_path";
};

export type ViewResult = ViewFileResult | ViewGoneResult;

export type ReadShareResult = {
  shareId: string;
  path: string;
  contentType: string;
  byteLength: number;
} & ({ encoding: "utf-8"; content: string } | { encoding: "binary"; content?: undefined });

function error(status: number, code: string, message: string): ShareServiceError {
  return { status, code, message };
}

function tokensEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function decodeZip(zipBase64: string): Uint8Array | ShareServiceError {
  try {
    const bytes = Buffer.from(zipBase64, "base64");
    if (bytes.byteLength === 0) {
      return error(400, "invalid_payload", "Zip is empty.");
    }
    return new Uint8Array(bytes);
  } catch {
    return error(400, "invalid_payload", "Zip is not valid base64.");
  }
}

function unpackOrError(
  unpacked: { ok: true; files: SiteFile[] } | { ok: false; message: string },
): SiteFile[] | ShareServiceError {
  if (!unpacked.ok) {
    return error(400, "invalid_payload", unpacked.message);
  }
  return unpacked.files;
}

function payloadToFiles(input: {
  html?: string;
  markdown?: string;
  zipBase64?: string;
  table?: TablePayload;
}): SiteFile[] | ShareServiceError {
  const kinds =
    Number(input.html !== undefined) +
    Number(input.markdown !== undefined) +
    Number(input.zipBase64 !== undefined) +
    Number(input.table !== undefined);
  if (kinds !== 1) {
    return error(400, "invalid_payload", "Send html, markdown, zipBase64, or table — exactly one.");
  }
  if (input.table !== undefined) return unpackOrError(tableAsSite(input.table));
  if (input.markdown !== undefined) {
    if (Buffer.byteLength(input.markdown, "utf8") > SHARE_MAX_BYTES) {
      return error(400, "too_large", "Share is larger than 5 MB.");
    }
    return unpackOrError(markdownAsSite(input.markdown));
  }
  if (input.html !== undefined) {
    if (Buffer.byteLength(input.html, "utf8") > SHARE_MAX_BYTES) {
      return error(400, "too_large", "Share is larger than 5 MB.");
    }
    if (!looksLikeHtml(input.html)) {
      return unpackOrError(markdownAsSite(input.html));
    }
    return unpackOrError(htmlAsSite(input.html));
  }
  if (input.zipBase64 !== undefined) {
    const zipBytes = decodeZip(input.zipBase64);
    if (!(zipBytes instanceof Uint8Array)) {
      return zipBytes;
    }
    if (zipBytes.byteLength > SHARE_MAX_BYTES) {
      return error(400, "too_large", "Share is larger than 5 MB.");
    }
    const unpacked = unpackZipSite(zipBytes);
    if (!unpacked.ok) {
      const code = unpacked.message.includes("5 MB") ? "too_large" : "invalid_payload";
      return error(400, code, unpacked.message);
    }
    return unpacked.files;
  }
  return error(400, "invalid_payload", "Send html, markdown, zipBase64, or table — exactly one.");
}

function urlsFor(
  productBase: string,
  viewBase: string,
  shareId: string,
): { viewUrl: string; manageUrl: string } {
  return {
    // The slash makes this a directory URL, so browsers resolve a zip site's
    // sibling CSS, scripts, images, and fonts beneath this share.
    viewUrl: `${viewBase}/s/${shareId}/`,
    manageUrl: `${productBase}/api/v1/shares/${shareId}`,
  };
}

function isExpired(share: ShareRecord, now: Date): boolean {
  return !share.domains?.length && Date.parse(share.expiresAt) <= now.getTime();
}

function publicExpiry(share: ShareRecord): string | null {
  return share.domains?.length ? null : share.expiresAt;
}

export function isGone(share: ShareRecord, now: Date): boolean {
  return Boolean(share.deletedAt) || isExpired(share, now);
}

async function writeFiles(files: FileStore, shareId: string, siteFiles: SiteFile[]): Promise<void> {
  await files.deleteAll(shareId);
  for (const file of siteFiles) {
    await files.put(shareId, file.path, {
      bytes: file.bytes,
      contentType: contentTypeForPath(file.path),
    });
  }
}

export function createShareService(deps: ShareServiceDeps) {
  async function prepare(input: {
    html?: string;
    markdown?: string;
    zipBase64?: string;
    qr?: QrShareInput;
    table?: TablePayload;
  }): Promise<{ files: SiteFile[]; preview?: SharePreview } | ShareServiceError> {
    if (input.qr) {
      try {
        const prepared = await qrAsSite(input.qr);
        if (
          prepared.files.reduce((sum, file) => sum + file.bytes.byteLength, 0) > SHARE_MAX_BYTES
        ) {
          return error(400, "too_large", "Share is larger than 5 MB.");
        }
        return prepared;
      } catch {
        return error(
          503,
          "qr_generation_failed",
          "The QR code could not be generated. Try again later.",
        );
      }
    }
    const files = payloadToFiles(input);
    return Array.isArray(files) ? { files } : files;
  }

  async function create(
    raw: unknown,
    creator: { account?: string } = {},
  ): Promise<CreateShareResult | ShareServiceError> {
    const parsed = createShareSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return error(400, "invalid_payload", first?.message ?? "Payload is not usable.");
    }

    const prepared = await prepare(parsed.data);
    if (isShareServiceError(prepared)) {
      return prepared;
    }

    const now = deps.now();
    const ttl = parsed.data.expiresInSeconds ?? SHARE_DEFAULT_TTL_SECONDS;
    const shareId = deps.createId();
    const manageToken = deps.createToken();
    const share: ShareRecord = {
      id: shareId,
      createdAt: now.toISOString(),
      revision: randomBytes(16).toString("base64url"),
      expiresAt: new Date(now.getTime() + ttl * 1000).toISOString(),
      manageToken,
      ...(prepared.preview ? { preview: prepared.preview } : {}),
      ...(creator.account ? { account: creator.account } : {}),
    };
    await writeFiles(deps.files, shareId, prepared.files);
    await deps.store.save(share);
    const urls = urlsFor(deps.publicBaseUrl, deps.viewPublicBaseUrl ?? deps.publicBaseUrl, shareId);
    return {
      shareId,
      viewUrl: urls.viewUrl,
      manageUrl: urls.manageUrl,
      manageToken,
      expiresAt: share.expiresAt,
      status: "live",
    };
  }

  async function requireManage(
    shareId: string,
    manageToken: string | undefined,
  ): Promise<ShareRecord | ShareServiceError> {
    if (!manageToken) {
      return error(404, "not_found", "Share not found.");
    }
    const share = await deps.store.getById(shareId);
    if (!share || !tokensEqual(share.manageToken, manageToken)) {
      return error(404, "not_found", "Share not found.");
    }
    return share;
  }

  async function status(
    shareId: string,
    manageToken: string | undefined,
  ): Promise<ShareStatusResult | ShareServiceError> {
    const share = await requireManage(shareId, manageToken);
    if (isShareServiceError(share)) {
      return share;
    }
    if (isGone(share, deps.now())) {
      return { shareId: share.id, status: "gone", expiresAt: share.expiresAt };
    }
    return { shareId: share.id, status: "live", expiresAt: publicExpiry(share) };
  }

  async function replace(
    shareId: string,
    manageToken: string | undefined,
    raw: unknown,
  ): Promise<CreateShareResult | ShareServiceError> {
    const share = await requireManage(shareId, manageToken);
    if (isShareServiceError(share)) {
      return share;
    }
    if (isGone(share, deps.now())) {
      return error(404, "not_found", "Share not found.");
    }

    const parsed = replaceShareSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return error(400, "invalid_payload", first?.message ?? "Payload is not usable.");
    }

    const prepared = await prepare(parsed.data);
    if (isShareServiceError(prepared)) {
      return prepared;
    }

    await writeFiles(deps.files, share.id, prepared.files);
    if (prepared.preview) {
      share.preview = prepared.preview;
    } else {
      delete share.preview;
    }
    share.revision = randomBytes(16).toString("base64url");
    // Writing files takes a while. A domain attached or detached meanwhile must
    // survive this save, or the page would expire underneath its domain.
    const latest = await deps.store.getById(share.id);
    if (latest) {
      share.domains = latest.domains;
      share.expiresAt = latest.expiresAt;
    }
    await deps.store.save(share);
    const urls = urlsFor(
      deps.publicBaseUrl,
      deps.viewPublicBaseUrl ?? deps.publicBaseUrl,
      share.id,
    );
    return {
      shareId: share.id,
      viewUrl: urls.viewUrl,
      manageUrl: urls.manageUrl,
      manageToken: share.manageToken,
      expiresAt: publicExpiry(share),
      status: "live",
    };
  }

  async function remove(
    shareId: string,
    manageToken: string | undefined,
  ): Promise<{ status: "gone" } | ShareServiceError> {
    const share = await requireManage(shareId, manageToken);
    if (isShareServiceError(share)) {
      return share;
    }
    if (share.deletedAt) {
      return { status: "gone" };
    }
    share.deletedAt = deps.now().toISOString();
    delete share.domains;
    await deps.files.deleteAll(share.id);
    await deps.store.save(share);
    return { status: "gone" };
  }

  async function view(shareId: string, rawPath: string): Promise<ViewResult> {
    const path = normalizeSharePath(rawPath);
    if (!path) {
      return { kind: "bad_path" };
    }
    const share = await deps.store.getById(shareId);
    if (!share || share.deletedAt) {
      return { kind: "not_found" };
    }
    if (isExpired(share, deps.now())) {
      return { kind: "expired" };
    }
    let file = await deps.files.get(shareId, path);
    let resolvedPath = path;
    if (!file && path === "index.html") {
      file = await deps.files.get(shareId, "index.md");
      resolvedPath = "index.md";
    }
    if (!file) {
      return { kind: "not_found" };
    }
    return {
      kind: "file",
      path: resolvedPath,
      bytes: file.bytes,
      contentType: file.contentType,
      revision: share.revision ?? share.createdAt,
      ...(share.preview && resolvedPath === "index.html" ? { preview: share.preview } : {}),
    };
  }

  async function publicRevision(shareId: string) {
    const share = await deps.store.getById(shareId);
    if (!share || share.deletedAt) return { kind: "not_found" as const };
    if (isExpired(share, deps.now())) return { kind: "expired" as const };
    return { kind: "live" as const, revision: share.revision ?? share.createdAt };
  }

  async function read(
    shareId: string,
    rawPath: string,
  ): Promise<ReadShareResult | ShareServiceError> {
    const viewed = await view(shareId, rawPath);
    if (viewed.kind === "bad_path") {
      return error(400, "invalid_path", "Path is not usable.");
    }
    if (viewed.kind === "expired") {
      return error(410, "gone", "This share has expired.");
    }
    if (viewed.kind !== "file") {
      return error(404, "not_found", "Share not found.");
    }
    const base = {
      shareId,
      path: viewed.path,
      contentType: viewed.contentType,
      byteLength: viewed.bytes.byteLength,
    };
    if (!isTextContentType(viewed.contentType)) {
      return { ...base, encoding: "binary" };
    }
    return {
      ...base,
      encoding: "utf-8",
      content: new TextDecoder().decode(viewed.bytes),
    };
  }

  return { create, status, replace, remove, view, read, publicRevision };
}

export function createShareId(): string {
  return randomBytes(16).toString("base64url");
}

export function createShareToken(): string {
  return randomBytes(24).toString("base64url");
}
