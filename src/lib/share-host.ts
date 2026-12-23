export type ShareHostDecision =
  | { kind: "next" }
  | { kind: "redirect"; location: string }
  | { kind: "custom_domain"; pathname: string }
  | { kind: "not_found" };

export function hostnameFromOrigin(origin: string): string {
  return new URL(origin).hostname.toLowerCase();
}

export function hostnameFromHostHeader(host: string): string {
  const trimmed = host
    .trim()
    .toLowerCase()
    .replace(/\.(?=:\d+$|$)/, "");
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    if (end !== -1) {
      return trimmed.slice(1, end);
    }
  }
  const colon = trimmed.lastIndexOf(":");
  if (colon !== -1 && trimmed.includes(".") === false) {
    return trimmed.slice(0, colon);
  }
  if (colon !== -1 && /^\d+$/.test(trimmed.slice(colon + 1))) {
    return trimmed.slice(0, colon);
  }
  return trimmed;
}

/** Where middleware sends every request that arrives on a custom domain. */
export const CUSTOM_DOMAIN_ROUTE = "/on-domain";

const OWN_DOMAINS = ["imeatsack.com", "vercel.app", "localhost"];

/**
 * A public hostname that is not one of ours. Our own hosts, deployment URLs and
 * local addresses can never be attached to a share, nor be served as one.
 */
export function isCustomDomain(
  hostname: string,
  origins: { productOrigin: string; viewOrigin: string },
): boolean {
  return (
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(hostname) &&
    hostname.length <= 253 &&
    hostname !== hostnameFromOrigin(origins.productOrigin) &&
    hostname !== hostnameFromOrigin(origins.viewOrigin) &&
    !OWN_DOMAINS.some((own) => hostname === own || hostname.endsWith(`.${own}`))
  );
}

// Recovery pages need their public illustrations on hosts that only serve shares.
const RECOVERY_ASSETS = ["/lost-meatsack.webp", "/expired-meatsack.webp", "/silicon-failure.png"];

export function shareHostDecision(input: {
  host: string;
  pathname: string;
  search: string;
  productOrigin: string;
  viewOrigin: string;
}): ShareHostDecision {
  const productHost = hostnameFromOrigin(input.productOrigin);
  const viewHost = hostnameFromOrigin(input.viewOrigin);
  const requestHost = hostnameFromHostHeader(input.host);
  const onView = requestHost === viewHost;
  const onProduct = requestHost === productHost;

  // People drop the last slash when they copy a link. Without it a browser looks
  // for the page's own styles, images and links one folder too high.
  if ((onView || onProduct) && /^\/s\/[^/]+$/.test(input.pathname)) {
    return {
      kind: "redirect",
      location: `${input.viewOrigin}${input.pathname}/${input.search}`,
    };
  }

  if (productHost === viewHost) {
    return { kind: "next" };
  }

  const isSharePath = input.pathname === "/s" || input.pathname.startsWith("/s/");

  if (onProduct && isSharePath) {
    return {
      kind: "redirect",
      location: `${input.viewOrigin}${input.pathname}${input.search}`,
    };
  }

  if (isCustomDomain(requestHost, input)) {
    return RECOVERY_ASSETS.includes(input.pathname)
      ? { kind: "next" }
      : { kind: "custom_domain", pathname: `${CUSTOM_DOMAIN_ROUTE}${input.pathname}` };
  }

  if (
    onView &&
    (isSharePath || input.pathname === "/favicon.ico" || RECOVERY_ASSETS.includes(input.pathname))
  ) {
    return { kind: "next" };
  }

  if (onView && (input.pathname === "/" || input.pathname === "")) {
    return { kind: "redirect", location: `${input.productOrigin}/` };
  }

  if (onView) {
    return { kind: "not_found" };
  }

  return { kind: "next" };
}
