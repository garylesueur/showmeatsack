import { isMarkdownContentType } from "@/lib/mime";
import { renderMarkdownDocument } from "@/lib/markdown-document";
import { markdownFromLegacyShell } from "@/lib/legacy-markdown-shell";
import { getDefaultShareService } from "@/lib/app-shares";
import { shareFallbackCard } from "@/lib/share-fallback-card";
import {
  descriptionFromHtml,
  inlineLocalShareAssets,
  isSharePageContentType,
  titleFromHtml,
} from "@/lib/share-open-graph";
import { screenshotHtmlPreview } from "@/lib/share-preview-image";
import { sharePreviewCaptures } from "@/lib/share-preview-limit";
import { responseForView } from "@/lib/share-view-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// A crawler fetches this once and caches it for a long time, so the shared
// concurrency limiter is only ever hit by a burst on a brand new link.
const PREVIEW_IMAGE_HEADERS = {
  "Content-Type": "image/png",
  "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

// `?page=` names the page to picture, so each page of a multi-page share has
// its own preview. Without it, the front page is pictured.
export async function GET(
  request: Request,
  context: { params: Promise<{ shareId: string }> },
): Promise<Response> {
  const { shareId } = await context.params;
  const requested = new URL(request.url).searchParams.get("page") || "index.html";
  const shares = getDefaultShareService();
  const page = await shares.view(shareId, requested);
  if (page.kind !== "file") {
    return responseForView(page);
  }
  if (!isSharePageContentType(page.contentType)) {
    return responseForView({ kind: "not_found" });
  }

  if (page.preview) {
    const image = await shares.view(shareId, page.preview.path);
    return responseForView(image);
  }

  const source = new TextDecoder().decode(page.bytes);
  const markdown = isMarkdownContentType(page.contentType)
    ? source
    : markdownFromLegacyShell(source);
  const html = markdown ? renderMarkdownDocument(markdown) : source;
  const card = () =>
    shareFallbackCard({
      title: titleFromHtml(html),
      description: descriptionFromHtml(html),
    });

  // A crawler that gets a 503 shows no preview at all, and most never come
  // back. The card is a worse preview than the screenshot but a far better one
  // than nothing.
  if (!sharePreviewCaptures.tryEnter()) {
    return card();
  }

  try {
    const inlined = await inlineLocalShareAssets(
      html,
      async (path) => {
        const file = await shares.view(shareId, path);
        if (file.kind !== "file") {
          return null;
        }
        return { bytes: file.bytes, contentType: file.contentType };
      },
      page.path,
    );

    const png = await screenshotHtmlPreview(inlined);
    return new Response(Buffer.from(png), {
      status: 200,
      headers: PREVIEW_IMAGE_HEADERS,
    });
  } catch (error) {
    console.error("share preview capture failed", { shareId, page: page.path, error });
    return card();
  } finally {
    sharePreviewCaptures.leave();
  }
}
