import { getDefaultDomainService } from "@/lib/app-shares";
import { hostnameFromHostHeader } from "@/lib/share-host";
import { headShare, viewShare } from "@/lib/share-view-request";
import {
  internalErrorShareResponse,
  responseForView,
  VIEW_CACHE_HEADERS,
} from "@/lib/share-view-response";

/**
 * Serves the share attached to the domain the visitor asked for. Middleware
 * sends custom domains here. The domain comes from the Host header, never the
 * path, so opening /on-domain on one of our own hosts finds nothing.
 */
type Context = { params: Promise<{ path?: string[] }> };

function hostOf(request: Request): string {
  return hostnameFromHostHeader(request.headers.get("host") ?? "");
}

/**
 * Somebody chose to publish this page at this address, so search engines may
 * list it. Missing and failed pages stay out, as does the same page's view link.
 */
function searchable(response: Response): Response {
  if (response.ok) {
    response.headers.delete("X-Robots-Tag");
  }
  return response;
}

export async function HEAD(request: Request, context: Context): Promise<Response> {
  const { path } = await context.params;
  try {
    const shareId = await getDefaultDomainService().shareIdFor(hostOf(request));
    return shareId
      ? searchable(await headShare(shareId, path))
      : new Response(null, { status: 404, headers: VIEW_CACHE_HEADERS });
  } catch {
    return new Response(null, { status: 503, headers: VIEW_CACHE_HEADERS });
  }
}

export async function GET(request: Request, context: Context): Promise<Response> {
  const { path } = await context.params;
  const domain = hostOf(request);
  try {
    const shareId = await getDefaultDomainService().shareIdFor(domain);
    return shareId
      ? searchable(await viewShare({ request, shareId, domainOrigin: `https://${domain}` }, path))
      : responseForView({ kind: "not_found" });
  } catch (error) {
    console.error("Custom domain view failed", { domain, error });
    return internalErrorShareResponse();
  }
}
