import type { DomainStore } from "./domain-store";
import { SHARE_DEFAULT_TTL_SECONDS } from "./schema";
import { isCustomDomain } from "./share-host";
import type { ShareStore } from "./share-store";
import { isGone, type ShareServiceError } from "./shares";

export type DomainServiceDeps = {
  shares: ShareStore;
  domains: DomainStore;
  now: () => Date;
  productOrigin: string;
  viewOrigin: string;
};

export type DomainResult = {
  domain: string;
  url: string;
  shareId: string;
  viewUrl: string;
  attachedAt: string;
  /** "gone" when the share was deleted and the domain has nothing to show. */
  status: "live" | "gone";
};

export type DomainService = ReturnType<typeof createDomainService>;

/** Lowercases, and turns an international name into the form browsers send. */
function parseDomain(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.$/, "");
  if (!trimmed || /[/:@?#\\\s]/.test(trimmed)) {
    return null;
  }
  try {
    return new URL(`https://${trimmed}`).hostname;
  } catch {
    return null;
  }
}

const INVALID_DOMAIN: ShareServiceError = {
  status: 400,
  code: "invalid_domain",
  message: "Send a bare domain you own, like example.com or notes.example.com.",
};

const NOT_ATTACHED: ShareServiceError = {
  status: 404,
  code: "not_found",
  message: "That domain is not attached to a share.",
};

export function createDomainService(deps: DomainServiceDeps) {
  function usableDomain(raw: string): string | null {
    const domain = parseDomain(raw);
    return domain && isCustomDomain(domain, deps) ? domain : null;
  }

  /** The share stops being held up by this domain; its last one restarts the clock. */
  async function release(shareId: string, domain: string): Promise<void> {
    const share = await deps.shares.getById(shareId);
    if (!share?.domains?.includes(domain)) {
      return;
    }
    const remaining = share.domains.filter((other) => other !== domain);
    if (remaining.length > 0) {
      share.domains = remaining;
    } else {
      delete share.domains;
      share.expiresAt = new Date(
        deps.now().getTime() + SHARE_DEFAULT_TTL_SECONDS * 1000,
      ).toISOString();
    }
    await deps.shares.save(share);
  }

  async function describe(record: {
    domain: string;
    shareId: string;
    attachedAt: string;
  }): Promise<DomainResult> {
    const share = await deps.shares.getById(record.shareId);
    return {
      ...record,
      url: `https://${record.domain}/`,
      viewUrl: `${deps.viewOrigin}/s/${record.shareId}/`,
      status: share && !isGone(share, deps.now()) ? "live" : "gone",
    };
  }

  async function attach(
    rawDomain: string,
    shareId: string,
  ): Promise<DomainResult | ShareServiceError> {
    const domain = usableDomain(rawDomain);
    if (!domain) {
      return INVALID_DOMAIN;
    }
    const share = await deps.shares.getById(shareId);
    if (!share || isGone(share, deps.now())) {
      return { status: 404, code: "not_found", message: "Share not found, or it has expired." };
    }
    const previous = await deps.domains.get(domain);

    // Hold the share up before the domain shows it, so a failure part way
    // leaves a page that lives too long rather than a domain that goes dark.
    share.domains = [...new Set([...(share.domains ?? []), domain])];
    await deps.shares.save(share);
    const record = { domain, shareId, attachedAt: deps.now().toISOString() };
    await deps.domains.save(record);
    if (previous && previous.shareId !== shareId) {
      await release(previous.shareId, domain);
    }
    return describe(record);
  }

  async function detach(
    rawDomain: string,
  ): Promise<{ domain: string; status: "detached" } | ShareServiceError> {
    const domain = usableDomain(rawDomain);
    if (!domain) {
      return INVALID_DOMAIN;
    }
    const record = await deps.domains.get(domain);
    if (!record) {
      return NOT_ATTACHED;
    }
    // Release first: if it fails, the domain is still attached and detaching
    // again finishes the job.
    await release(record.shareId, domain);
    await deps.domains.delete(domain);
    return { domain, status: "detached" };
  }

  async function status(rawDomain: string): Promise<DomainResult | ShareServiceError> {
    const domain = usableDomain(rawDomain);
    if (!domain) {
      return INVALID_DOMAIN;
    }
    const record = await deps.domains.get(domain);
    return record ? describe(record) : NOT_ATTACHED;
  }

  /** Which share a visitor to this host should see. Null on any host of ours. */
  async function shareIdFor(hostname: string): Promise<string | null> {
    if (!isCustomDomain(hostname, deps)) {
      return null;
    }
    return (await deps.domains.get(hostname))?.shareId ?? null;
  }

  return { attach, detach, status, shareIdFor };
}
