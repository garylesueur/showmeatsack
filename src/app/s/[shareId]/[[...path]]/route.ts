import { headShare, viewShare } from "@/lib/share-view-request";

type Context = { params: Promise<{ shareId: string; path?: string[] }> };

export async function HEAD(_request: Request, context: Context): Promise<Response> {
  const { shareId, path } = await context.params;
  return headShare(shareId, path);
}

export async function GET(request: Request, context: Context): Promise<Response> {
  const { shareId, path } = await context.params;
  return viewShare({ request, shareId }, path);
}
