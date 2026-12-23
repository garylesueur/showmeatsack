import type { KvClient } from "./share-store";

export type DomainRecord = {
  domain: string;
  shareId: string;
  attachedAt: string;
};

export type DomainStore = {
  save(record: DomainRecord): Promise<void>;
  get(domain: string): Promise<DomainRecord | null>;
  delete(domain: string): Promise<void>;
};

export function createMemoryDomainStore(): DomainStore {
  const domains = new Map<string, DomainRecord>();
  return {
    async save(record) {
      domains.set(record.domain, { ...record });
    },
    async get(domain) {
      const found = domains.get(domain);
      return found ? { ...found } : null;
    },
    async delete(domain) {
      domains.delete(domain);
    },
  };
}

function domainKey(domain: string): string {
  return `showmeatsack:domain:${domain}`;
}

export function createRedisDomainStore(kv: KvClient): DomainStore {
  return {
    async save(record) {
      await kv.set(domainKey(record.domain), record);
    },
    async get(domain) {
      return await kv.get<DomainRecord>(domainKey(domain));
    },
    async delete(domain) {
      await kv.del(domainKey(domain));
    },
  };
}
