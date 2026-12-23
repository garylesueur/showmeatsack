import { blobStoreAvailable, createBlobFileStore } from "./blob-file-store";
import { createMemoryFileStore, type FileStore } from "./file-store";
import { publicOrigin, viewPublicOrigin } from "./public-origin";
import { createR2FileStoreFromEnv } from "./r2-file-store";
import { createDomainService, type DomainService } from "./domains";
import { createMemoryDomainStore, createRedisDomainStore, type DomainStore } from "./domain-store";
import { createMemoryShareStore, createRedisShareStore, type ShareStore } from "./share-store";
import {
  createShareId,
  createShareService,
  createShareToken,
  type ShareServiceError,
} from "./shares";
import { createUpstashKvFromEnv } from "./upstash-kv";

export type ShareService = ReturnType<typeof createShareService>;

const globalForShares = globalThis as typeof globalThis & {
  showmeatsackShares?: ShareService;
  showmeatsackDomains?: DomainService;
  showmeatsackStores?: { shares: ShareStore; domains: DomainStore };
};

const now = () => new Date();

/** Both services must see the same records, including in memory on a laptop. */
function defaultStores(): { shares: ShareStore; domains: DomainStore } {
  if (!globalForShares.showmeatsackStores) {
    const kv = createUpstashKvFromEnv();
    globalForShares.showmeatsackStores = kv
      ? { shares: createRedisShareStore(kv, now), domains: createRedisDomainStore(kv) }
      : { shares: createMemoryShareStore(), domains: createMemoryDomainStore() };
  }
  return globalForShares.showmeatsackStores;
}

export function getDefaultDomainService(): DomainService {
  globalForShares.showmeatsackDomains ??= createDomainService({
    ...defaultStores(),
    now,
    productOrigin: publicOrigin(),
    viewOrigin: viewPublicOrigin(),
  });
  return globalForShares.showmeatsackDomains;
}

export function getDefaultShareService(): ShareService {
  if (globalForShares.showmeatsackShares) {
    return globalForShares.showmeatsackShares;
  }

  const service = createShareService({
    store: defaultStores().shares,
    files: createConfiguredFileStore(),
    now,
    createId: createShareId,
    createToken: createShareToken,
    publicBaseUrl: publicOrigin(),
    viewPublicBaseUrl: viewPublicOrigin(),
  });

  // Cached everywhere, not just outside production. The check used to be
  // inverted, so production built a fresh S3Client and Redis client for every
  // request while development reused one. askmeatsack has always done this.
  globalForShares.showmeatsackShares = service;
  return service;
}

export function createConfiguredFileStore(): FileStore {
  return (
    createR2FileStoreFromEnv() ??
    (blobStoreAvailable() ? createBlobFileStore() : createMemoryFileStore())
  );
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
): Response {
  return Response.json({ error: { code, message } }, { status, headers });
}

export function jsonFromError(error: ShareServiceError): Response {
  return jsonError(error.status, error.code, error.message);
}
